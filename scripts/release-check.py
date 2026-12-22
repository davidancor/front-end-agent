#!/usr/bin/env python3
"""Check the public checkout. Run from any directory with --root PATH."""

import argparse
import html
import json
import posixpath
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

import yaml


ORIGINAL = frozenset("boardui brand design funnels kit product-ux references teardown verify-ui".split())
ADAPTED = frozenset("improve-ui better-ui better-writing break explain-interface variant".split())
OPTIONAL = frozenset(
    "create-design-md better-accessibility better-colors better-layout better-typography "
    "make-interfaces-feel-better shadcn".split()
)
SKILLS = ORIGINAL | ADAPTED
AGENT = "agents/front-end.md"
PUBLIC_SLUG = "davidancor/front-end-agent"
AUTHOR_HANDLE = PUBLIC_SLUG.split("/")[0]
PERSONAL_PATH = re.compile(
    r"[/\\](?:Users|home)[/\\][^/\\\s]+[/\\]|/private/tmp/(?:[a-z]+-)?\d+|"
    r"file:///(?:home|Users|[A-Z]:)/", re.I
)
PERSONAL_ID = re.compile(re.escape(AUTHOR_HANDLE) + r"(?!/front-end-agent\b(?!-))", re.I)
PRIVATE_DIRS = {".claude", ".codex", ".verify", ".impeccable", ".worktrees", "node_modules"}
PRIVATE_FILES = {
    ".mcp.json", "brands.json", "CONTEXT.md", "HOW-TO.md", "HOW-TO.html", "skills-lock.json",
    "scripts/allow-boardui.py", "scripts/release.js", "scripts/export.py",
    "scripts/export-allowlist.txt", "scripts/test_export.py",
}
SECRET = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|"
    r"github_pat_[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{35}|"
    r"xox[baprs]-[A-Za-z0-9-]{10,}|sk-(?:(?:ant|proj)-)?[A-Za-z0-9_-]{32,})\b"
    r"|(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)[\"']?\s*[:=]\s*"
    r"[\"'][A-Za-z0-9_./+=-]{20,}[\"']",
    re.I,
)
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---(?:\r?\n|$)", re.S)
FENCED = re.compile(r"^ {0,3}(`{3,}|~{3,})[^\n]*\n.*?^ {0,3}\1[`~]*[ \t]*(?:\n|$)", re.M | re.S)
CODESPAN = re.compile(r"(`+).*?\1", re.S)
DESTINATION = r"(?:<([^<>\n]+)>|((?:\\.|[^\s()\\]|\([^()]*\))+))"
MD_LINK = re.compile(r"(?<!\\)\[(?:[^\[\]\n]|\[[^\]\n]*\])*\]\(\s*" + DESTINATION)
MD_REFERENCE = re.compile(r"^ {0,3}\[[^\]\n]+\]:[ \t]*" + DESTINATION, re.M)
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


class HtmlLinks(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.links = []
        self.anchors = set()
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if not value:
                continue
            if key in {"href", "src", "poster"}:
                self.links.append(value)
            if key == "id" or (tag == "a" and key == "name"):
                self.anchors.add(value)


def tree_files(root):
    """Collect release files and report symlinks without following them."""
    if (root / ".git").exists():
        tracked = subprocess.check_output(["git", "-C", root, "ls-files", "-z"], text=True)
        paths = [root / name for name in tracked.split("\0") if name]
    else:
        paths = sorted(root.rglob("*"))
    files = {}
    symlinks = set()
    for path in paths:
        relative = path.relative_to(root)
        component = root
        for part in relative.parts:
            if part in {".git", "__pycache__", ".pytest_cache"}:
                break
            component /= part
            if component.is_symlink():
                symlinks.add(component.relative_to(root).as_posix())
                break
        else:
            if path.is_file():
                files[relative.as_posix()] = path.read_bytes()
    return files, sorted(symlinks)


def scan_text(path, data):
    """Scan file names, bytes, and JSON escape sequences."""
    contents = data.decode("utf-8", errors="replace")
    if path.endswith(".json"):
        contents += "\n" + re.sub(
            r"\\u([0-9a-fA-F]{4})", lambda hit: chr(int(hit[1], 16)), contents
        ).replace(r"\/", "/")
    return path + "\n" + contents


def markdown_body(text):
    match = FRONTMATTER.match(text)
    return FENCED.sub("", text[match.end():] if match else text)


def anchors(path, text):
    if path.endswith((".md", ".html")):
        result = HtmlLinks(text).anchors
    else:
        return set()
    if path.endswith(".md"):
        body = markdown_body(text)
        headings = [*re.findall(r"^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$", body, re.M),
                    *re.findall(r"^([^\n]+)\n {0,3}[=-]{2,}[ \t]*$", body, re.M)]
        for heading in headings:
            heading = re.sub(r"\[([^\]]+)\]\([^)]*\)|<[^>]+>", lambda hit: hit[1] or "", heading)
            slug = re.sub(r"[^\w -]", "", html.unescape(heading).lower()).replace(" ", "-")
            candidate = slug
            suffix = 0
            while candidate in result:
                suffix += 1
                candidate = f"{slug}-{suffix}"
            result.add(candidate)
    return result


def broken_links(files):
    problems = []
    directories = {str(parent) for path in files for parent in PurePosixPath(path).parents}
    documents = {path: data.decode("utf-8") for path, data in files.items() if path.endswith((".md", ".html"))}
    fragments = {path: anchors(path, source) for path, source in documents.items()}
    for path, source in documents.items():
        body = CODESPAN.sub("", markdown_body(source)) if path.endswith(".md") else source
        links = HtmlLinks(body).links
        if path.endswith(".md"):
            links.extend(hit[1] or hit[2] for pattern in (MD_LINK, MD_REFERENCE) for hit in pattern.finditer(body))
        for link in links:
            try:
                url = urlsplit(re.sub(r"\\([() ])", r"\1", html.unescape(link)))
            except ValueError:
                problems.append(f"{path}: invalid link {link}")
                continue
            if url.scheme or url.netloc or url.path.startswith("/"):
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(url.path))) if url.path else path
            if target not in files and target not in directories:
                problems.append(f"{path}: missing link target {link}")
            elif url.fragment and target in fragments and unquote(url.fragment) not in fragments[target]:
                problems.append(f"{path}: missing link anchor {link}")
    return problems


def json_object(files, path, problems):
    try:
        value = json.loads(files[path])
        if isinstance(value, dict):
            return value
    except (KeyError, ValueError):
        pass
    problems.append(f"{path}: expected a JSON object")
    return {}


def manifest_version(files, problems):
    plugin_path = ".claude-plugin/plugin.json"
    market_path = ".claude-plugin/marketplace.json"
    gemini_path = "gemini-extension.json"
    plugin = json_object(files, plugin_path, problems)
    market = json_object(files, market_path, problems)
    gemini = json_object(files, gemini_path, problems)
    version = plugin.get("version")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        problems.append(f"{plugin_path}: version must have three numeric components")
    if "dependencies" in plugin:
        problems.append(f"{plugin_path}: companions must be optional")
    entries = market.get("plugins")
    entry = entries[0] if isinstance(entries, list) and len(entries) == 1 and isinstance(entries[0], dict) else {}
    if entry.get("name") != plugin.get("name") or entry.get("source") != "./":
        problems.append(f"{market_path}: expected one entry for the root plugin")
    metadata = market.get("metadata")
    declarations = {
        plugin_path: plugin,
        gemini_path: gemini,
        f"{market_path} metadata": metadata if isinstance(metadata, dict) else {},
        f"{market_path} plugin": entry,
    }
    inventory = f"{len(SKILLS)} skills and 1 agent"
    for path, doc in declarations.items():
        if doc.get("version") != version:
            problems.append(f"{path}: version must match {plugin_path}")
        description = doc.get("description", "")
        if not isinstance(description, str) or not re.search(rf"\b{inventory}\b", description):
            problems.append(f"{path}: description must advertise {inventory}")
    return version


def skill_problems(files):
    problems = []
    version = manifest_version(files, problems)
    expected = {"name", "description", "license", "compatibility", "metadata"}
    for name in sorted(SKILLS):
        path = f"skills/{name}/SKILL.md"
        if path not in files:
            problems.append(f"{path}: missing")
            continue
        try:
            text = files[path].decode("utf-8")
            match = FRONTMATTER.match(text)
            if not match:
                raise ValueError("expected a delimited YAML header")
            header = yaml.safe_load(match[1])
            if not isinstance(header, dict) or set(header) != expected:
                raise ValueError(f"expected fields {', '.join(sorted(expected))}")
            node = yaml.compose(match[1], Loader=yaml.SafeLoader)
            if len(node.value) != len(header):
                raise ValueError("duplicate frontmatter key")
            if header["name"] != name or header["license"] != "MIT":
                raise ValueError("expected the directory name and MIT license")
            for field, limit in (("description", 1024), ("compatibility", 500)):
                value = header[field]
                if not isinstance(value, str) or not value.strip() or len(value) > limit:
                    raise ValueError(f"{field} must contain 1–{limit} characters")
            compatibility = next(value for key, value in node.value if key.value == "compatibility")
            if compatibility.start_mark.line != compatibility.end_mark.line or "\n" in header["compatibility"]:
                raise ValueError("compatibility must be on one line")
            if header["metadata"] != {"author": "David Ancor", "version": version}:
                raise ValueError("metadata must contain the release author and version as strings")
            metadata = next(value for key, value in node.value if key.value == "metadata")
            if not isinstance(metadata, yaml.MappingNode) or len(metadata.value) != 2:
                raise ValueError("metadata must contain two unique keys")
            if not text[match.end():].strip():
                raise ValueError("skill body is empty")
        except (ValueError, yaml.YAMLError) as error:
            problems.append(f"{path}: {str(error).splitlines()[0]}")
    return problems


def checks(files, symlinks=()):
    license_text = files.get("LICENSE", b"")
    notice = files.get("NOTICE", b"")
    readme = files.get("README.md", b"")
    text = {path: scan_text(path, data) for path, data in files.items()}
    skills = {parts[1] for path in files if (parts := path.split("/"))[0] == "skills" and len(parts) > 2}
    agents = {path for path in files if path.startswith("agents/")}
    inventory = []
    if skills != SKILLS:
        inventory.append(f"expected exactly the shipped skills (missing: {sorted(SKILLS - skills)}; extra: {sorted(skills - SKILLS)})")
    if agents != {AGENT}:
        inventory.append("expected one agent at " + AGENT)
    vendored = json_object(files, "skills/vendored.json", inventory)
    for name in sorted(ADAPTED | OPTIONAL):
        entry = vendored.get(name)
        if not isinstance(entry, dict) or entry.get("ours") is not (name in ADAPTED):
            inventory.append(f"skills/vendored.json: incorrect adaptation status for {name}")
    png = "skills/funnels/reference/journey-page-example.png"
    fixture = png.removesuffix(".png") + ".html"
    return [
        ("RC1", "MIT license and upstream notices", [] if (
            b"MIT License" in license_text and b"Copyright (c) 2026 David Ancor" in license_text
            and notice.count(b"Permission is hereby granted") == 3
            and all(term in notice for term in (b"Julien Thibeaut", b"Jakub Krehel", b"Copyright (c) 2026 Chase Builds", b"Open Design contributors", b"END OF TERMS AND CONDITIONS"))
        ) else ["missing project license or upstream license text"]),
        ("RC2", "Public installation guide", [] if (
            b"{{REPO}}" not in readme and all(term in readme for term in (
                b"/plugin marketplace add ", b"/plugin install ", b"gemini extensions install ",
                b"npx skills add ", b"Cursor", b"Codex", b"FRONT_END_BRANDS",
            ))
        ) else ["README.md needs resolved install, client, and registry instructions"]),
        ("RC3", "No personal paths", [path for path, value in text.items() if PERSONAL_PATH.search(value)]),
        ("RC4", "No private owner identifiers", [path for path, value in text.items() if PERSONAL_ID.search(value)]),
        ("RC5", "No secrets", [path for path, value in text.items() if SECRET.search(value)]),
        ("RC6", "No private files or symlinks", [f"{path}: symlink" for path in symlinks] + [path for path in files if (
            path in PRIVATE_FILES or PurePosixPath(path).name == ".mcp.json"
            or set(PurePosixPath(path).parts) & PRIVATE_DIRS
        )]),
        ("RC7", "Relative links resolve", broken_links(files)),
        ("RC8", "Synthetic example is bundled", [] if (
            b"Acme Example" in files.get(fixture, b"") and b"synthetic" in files.get(fixture, b"")
            and files.get(png, b"").startswith(PNG_SIGNATURE)
            and b'"acme"' in files.get("brands.example.json", b"")
        ) else ["expected a synthetic journey fixture, its PNG, and example brand"]),
        ("RC9", "Public skill and agent inventory", inventory),
        ("RC10", "Agent Skills metadata and manifest parity", skill_problems(files)),
    ]


def version_problems(files, requested):
    problems = []
    version = manifest_version(files, problems)
    if requested != version:
        problems.append(f"requested {requested}, manifest declares {version}")
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--version", help="expected release version")
    args = parser.parse_args(argv)
    files, symlinks = tree_files(args.root)
    results = list(checks(files, symlinks))
    if args.version:
        results.append(("RC11", "Requested release", version_problems(files, args.version)))
    for code, label, problems in results:
        print(f"{code} {'FAIL' if problems else 'PASS'} {label}")
        for problem in problems:
            print(f"  {problem}")
    return int(any(problems for _, _, problems in results))


if __name__ == "__main__":
    sys.exit(main())
