const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {verify} = require("../verify-release");
const root = path.resolve(__dirname,"../..");
const hash = data => createHash("sha256").update(data).digest("hex");

test("a copied prompt must use the matching checkout and shared rules", t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"release-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const prompt = "skills/verify-ui/SKILL.md";
  const reference = "skills/improve-ui/references/customer-effort.md";
  const files = {};
  for (const f of [prompt,reference,"scripts/window-diff.js","scripts/verify-release.js",".claude-plugin/plugin.json"]) {
    fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});
    const data=fs.readFileSync(path.join(root,f));
    fs.writeFileSync(path.join(dir,f),data);
    files[f]=hash(data);
  }
  const version = require("../../.claude-plugin/plugin.json").version;
  const manifest = {version,revision:"abc",files};
  const run = () => verify(dir,path.join(root,prompt),manifest);
  assert.equal(run().version,version);
  for(const file of ["scripts/window-diff.js",reference,prompt]) {
    const target=path.join(dir,file);
    fs.appendFileSync(target,"stale");
    assert.throws(run,/mismatch/);
    fs.copyFileSync(path.join(root,file),target);
  }
  assert.throws(()=>verify(dir,path.join(root,prompt),{...manifest,version:"0.0.1"}),/version/);
});
