import json
import runpy
import subprocess
from pathlib import Path

import pytest


SCRIPT = Path(__file__).with_name("release-check.py")
CHECK = runpy.run_path(str(SCRIPT))
ROOT = SCRIPT.parent.parent


@pytest.fixture
def catalog():
    paths = [*ROOT.glob(".claude-plugin/*.json"), ROOT / "gemini-extension.json"]
    paths.extend(ROOT / "skills" / name / "SKILL.md" for name in CHECK["SKILLS"])
    return {path.relative_to(ROOT).as_posix(): path.read_bytes() for path in paths}


def result(files, code):
    return next(errors for check, _, errors in CHECK["checks"](files) if check == code)


def test_notice_credits_ux_motion_principles():
    notice = (ROOT / "NOTICE").read_bytes()
    files = {"LICENSE": b"MIT License\nCopyright (c) 2026 David Ancor\n", "NOTICE": notice}
    assert notice.count(b"Permission is hereby granted") == 3
    assert b"Copyright (c) 2026 Chase Builds" in notice
    assert b"chasebuilds/ux-motion-principles" in notice
    assert result(files, "RC1") == []
    stripped = notice.replace(b"Chase Builds", b"Nobody")
    assert result({**files, "NOTICE": stripped}, "RC1")


def test_release_catalog(catalog):
    assert CHECK["skill_problems"](catalog) == []


def test_product_ux_is_an_original_release_skill(catalog):
    path = "skills/product-ux/SKILL.md"
    assert "product-ux" in CHECK["ORIGINAL"]
    assert path in catalog
    version = json.loads(catalog[".claude-plugin/plugin.json"])["version"]
    assert CHECK["yaml"].safe_load(catalog[path].decode().split("---", 2)[1])["metadata"]["version"] == version
    del catalog[path]
    assert any("product-ux" in error for error in result(catalog, "RC9"))
    assert f"{path}: missing" in result(catalog, "RC10")


@pytest.mark.parametrize(("source", "expected"), [
    ('description: Plain description: with colon', "mapping values are not allowed"),
    ('description: "One"\ndescription: "Two"', "duplicate frontmatter key"),
    ('description: "One"\ndisable-model-invocation: true', "expected fields"),
    ('description: false', "description must contain"),
])
def test_invalid_frontmatter_fails(catalog, source, expected):
    path = "skills/design/SKILL.md"
    text = catalog[path].decode().splitlines()
    text[2] = source
    catalog[path] = "\n".join(text).encode()
    assert any(path in error and expected in error for error in CHECK["skill_problems"](catalog))


def test_multiline_compatibility_fails(catalog):
    path = "skills/design/SKILL.md"
    text = catalog[path].decode().splitlines()
    text[4] = "compatibility: >-\n  One line in YAML value only"
    catalog[path] = "\n".join(text).encode()
    assert any("compatibility must be on one line" in error for error in CHECK["skill_problems"](catalog))


def test_mismatched_version_and_inventory(catalog):
    path = "gemini-extension.json"
    manifest = json.loads(catalog[path])
    manifest["version"] = "9.0.0"
    catalog[path] = json.dumps(manifest).encode()
    catalog["skills/extra/SKILL.md"] = b"extra"
    assert any(path in error and "version" in error for error in result(catalog, "RC10"))
    assert any("extra" in error for error in result(catalog, "RC9"))


def test_links_check_paths_and_fragments():
    files = {
        "README.md": b"[good](guide/intro.md#start-here) [bad](guide/intro.md#absent)\n"
                     b"\n[missing](lost.md) ![photo](<guide/my photo.png>)\n"
                     b"\n[ref]: guide/intro.md#start-here\n```md\n[ignored](code.md)\n```\n",
        "guide/intro.md": b"# Start here\n<a href='../README.md'>Home</a>\n",
        "guide/my photo.png": b"",
    }
    assert CHECK["broken_links"](files) == [
        "README.md: missing link anchor guide/intro.md#absent",
        "README.md: missing link target lost.md",
    ]


def test_leaks_and_secrets():
    files = {
        "path.json": br'{"path":"\u002fhome\u002fperson\u002fproject"}',
        "README.md": b"https://github.com/" + CHECK["PUBLIC_SLUG"].encode(),
        "owner.md": CHECK["AUTHOR_HANDLE"].encode() + b"@example.com",
        "config.json": b'{"api_key": "' + b"x" * 24 + b'"}',
        ".verify/output.json": b"{}",
    }
    assert result(files, "RC3") == ["path.json"]
    assert result(files, "RC4") == ["owner.md"]
    assert result(files, "RC5") == ["config.json"]
    assert result(files, "RC6") == [".verify/output.json"]


@pytest.mark.parametrize("layout", ["archive", "checkout"])
def test_symlink_is_reported(tmp_path, capsys, layout):
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "target.md").write_text("# Target\n")
    (tmp_path / "docs" / "shortcut.md").symlink_to("target.md")
    if layout == "checkout":
        subprocess.run(["git", "-C", str(tmp_path), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(tmp_path), "add", "-A"], check=True)
    CHECK["main"](["--root", str(tmp_path)])
    assert "docs/shortcut.md" in capsys.readouterr().out


@pytest.mark.parametrize("layout", ["archive", "checkout"])
def test_symlinked_folder_is_reported_and_not_read(tmp_path, capsys, layout):
    root = tmp_path / "release"
    (root / "docs").mkdir(parents=True)
    (root / "docs" / "guide.md").write_text("# Guide\n")
    if layout == "checkout":
        subprocess.run(["git", "-C", str(root), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(root), "add", "-A"], check=True)
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "guide.md").write_text("/".join(["", "home", "person", "project"]))
    (root / "docs" / "guide.md").unlink()
    (root / "docs").rmdir()
    (root / "docs").symlink_to(outside, target_is_directory=True)
    CHECK["main"](["--root", str(root)])
    printed = capsys.readouterr().out
    assert "docs: symlink" in printed
    assert "docs/guide.md" not in printed


def test_requested_release_version(catalog):
    version = json.loads(catalog[".claude-plugin/plugin.json"])["version"]
    assert CHECK["version_problems"](catalog, version) == []
    assert CHECK["version_problems"](catalog, "999.0.0")
    path = "skills/product-ux/SKILL.md"
    catalog[path] = catalog[path].replace(version.encode(), b"999.0.0")
    assert any(path in error for error in result(catalog, "RC10"))
