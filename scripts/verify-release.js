// Validate the loaded prompt, shared references and runner against one release.
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const sha = data => createHash("sha256").update(data).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file,"utf8"));

function verify(directory, loaded, manifest) {
  const root = fs.realpathSync(directory);
  const prompt = fs.realpathSync(loaded);
  const skill = "skills/"+path.basename(path.dirname(prompt))+"/SKILL.md";
  const {version,revision,files} = manifest;
  if (!revision || !version || read(path.join(root,".claude-plugin/plugin.json")).version !== version)
    throw Error("Release version mismatch");
  if (path.basename(prompt)!=="SKILL.md" || sha(fs.readFileSync(prompt))!==files[skill])
    throw Error("Loaded prompt mismatch: "+prompt);
  for (const key of [skill,".claude-plugin/plugin.json","skills/improve-ui/references/customer-effort.md",
    "scripts/verify-release.js","scripts/window-diff.js"]) {
    if (!Object.hasOwn(files,key)) throw Error("Missing release entry: "+key);
  }
  for (const [name,expected] of Object.entries(files)) {
    if (!/^(scripts|skills|agents|\.claude-plugin)\//.test(name)) continue;
    const file = path.resolve(root,name);
    if (!file.startsWith(root+path.sep) || fs.realpathSync(file)!==file || sha(fs.readFileSync(file))!==expected)
      throw Error("Release checksum mismatch: "+name);
  }
  return {version,revision,root,prompt,checksum:files[skill],verified:Object.keys(files).length};
}

function approved(root) {
  const file = process.env.FRONT_END_MANIFEST || path.join(root,"release-manifest.json");
  if (fs.existsSync(file) || process.env.FRONT_END_MANIFEST) return read(file);
  if (!fs.existsSync(path.join(root,".git"))) throw Error("Missing release manifest. Use the approved full package.");
  const git = (...args)=>execFileSync("git",["-C",root,...args],{encoding:"utf8"}).trim();
  const revision = git("rev-parse","HEAD");
  if (git("status","--porcelain","--untracked-files=no","--","scripts","skills","agents",".claude-plugin"))
    throw Error("Checkout differs from "+revision);
  const files = {};
  for (const name of git("ls-files","--","scripts","skills","agents",".claude-plugin").split("\n"))
    files[name] = sha(fs.readFileSync(path.join(root,name)));
  return {revision,files,version:read(path.join(root,".claude-plugin/plugin.json")).version};
}

if (require.main === module) {
  try {
    const [root,prompt] = process.argv.slice(2);
    console.log(JSON.stringify(verify(root,prompt,approved(root))));
  } catch(e) { console.error(e.message); process.exitCode=2; }
}
module.exports = {verify};
