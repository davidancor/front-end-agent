const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { runExperience, runScript } = require("./harness");

const page = `<!doctype html><html lang="en"><title>Connections</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<main><h1><svg width="20" height="20" aria-label="Plug"><path d="M0 0L10 10"/></svg>Connections</h1>
<p>0 connected of 2 accounts</p>
<nav><button>All 2</button><button>Connected 0</button><button>Needs setup 2</button></nav>
<input aria-label="Search sources" oninput="document.querySelector('#crm').hidden = this.value === 'Instagram'">
<article id="crm"><h2>CRM</h2>Delivery paused. <button>Retry</button></article>
<article><h2>Meta</h2>Instagram<button>Connect</button></article>
<p>${"word ".repeat(850)}Retention</p><button aria-label="Help"></button></main></html>`;
for (const driver of ["playwright", "puppeteer"]) test(driver+" captures every Connections visit before ranking", async t=>{
  const work=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"connections-"));
  t.after(()=>fs.rmSync(work,{recursive:true,force:true}));
  const server=http.createServer((req,res)=>res.end(page));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const fixture=path.join(work,"connections.json");
  fs.writeFileSync(fixture, JSON.stringify({schema_version:1,name:"connections",goal:"Find Instagram",status:"approved",path:"/",
    steps:[{id:"filter",do:"type",on:{css:"input"},text:"Instagram",window:"filtered"}]}));
  const run=await runExperience([fixture,"--base","http://127.0.0.1:"+server.address().port,"--out",work,"--driver",driver,"--themes","light"]);
  assert.equal(run.code,0,run.stderr);
  const {review_id,experiences}=run.ledger;
  assert.match(review_id,/^[a-f0-9-]{36}$/);
  const decisions=[];
  for (const {name,size,theme,windows} of experiences) {
    assert.equal(windows.length,2);
    const [before,after]=windows.map(w=>w.inventory.items);
    assert.ok(before.some(i=>i.name==="Retry"));
    assert.ok(!after.some(i=>i.name==="Retry"));
    assert.ok(after.some(i=>i.name==="Plug") && after.some(i=>i.text==="Instagram"));
    for(const {visit_id,inventory} of windows) {
      assert.ok(inventory.items.some(i=>i.text.endsWith("Retention")));
      assert.deepEqual(inventory.incomplete,[]);
      decisions.push({state:{name,size,theme,visit_id},action:"keep",reason:"Exercise complete fixture coverage",targets:inventory.items.map(({id})=>({id}))});
    }
  }
  const check=async()=>{
    fs.writeFileSync(path.join(run.line.run_dir,"decisions.json"),JSON.stringify({review_id,decisions}));
    return runScript("check-findings.js",["--before-ranking",run.line.run_dir]);
  };
  const first=await check();
  assert.equal(first.code,0,first.stdout+first.stderr);
  decisions[0].targets.pop();
  assert.equal((await check()).code,2);
});
