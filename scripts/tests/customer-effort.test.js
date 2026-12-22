const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withDriver } = require("../lib/driver");
const L = require("../lib/driver/locator");
const root = path.resolve(__dirname, "../..");
const read = file => fs.readFileSync(path.join(root,file),"utf8");

test("seven skills load the same decision rules", () => {
  for (const name of ["product-ux","improve-ui","better-writing","better-ui","design","variant","verify-ui"])
    assert.ok(read("skills/"+name+"/SKILL.md").includes("references/customer-effort.md"), name);
});
test("routing rejects reversed and universal routes", () => {
  const check = require("../lib/checks/skills").find(([name])=>name==="routing")[1];
  const agent = read("agents/front-end.md");
  check(root,{cleanups:[]});
  assert.throws(()=>check(root, {}, agent.replace("product-ux → improve-ui","improve-ui → product-ux")));
  assert.throws(()=>check(root, {}, agent+"\nA review ask goes to `improve-ui`, whichever skill the user named."));
  assert.throws(()=>check(root, {}, agent+"\nAll reviews go to `improve-ui`."));
});

for (const driver of ["playwright","puppeteer"]) test(driver+" measures nested panels and inventories unseen content", async () => {
  await withDriver({driver}, async browser=>{
    const page = await browser.newPage({viewport:{width:375,height:800,mobile:true,scale:1},theme:"light",block:()=>false});
    try {
      await page.evaluate(()=>{
        document.body.innerHTML = '<button>Visible</button><div id="panel" style="overflow:auto;width:160px;height:80px"><div style="width:900px;height:200px"></div><button style="margin-left:650px">Clipped</button></div>'+
          '<p>'+ "word ".repeat(900) +'LastWord</p><article><svg aria-label="Plug"></svg><button>Connect</button><button>Connect</button></article>'+
          '<div data-sensitive>private-value</div><input value="secret-value"><div style="height:2500px"></div><div id="nested" style="height:80px;overflow:auto"><div style="height:1600px"></div><button>End</button></div>';
      });
      const offsets = () => page.evaluate(()=>[scrollY,document.querySelector("#panel").scrollTop,
        document.querySelector("#panel").scrollLeft,document.querySelector("#nested").scrollTop]);
      async function measure(name) {
        const target = await page.locate({role:"button",name},{visible:true});
        assert.ok(target,name);
        const before = await offsets();
        const cost = await page.evaluateOn(target,L.scrollToTarget);
        await target.dispose();
        const after = await offsets();
        assert.equal(cost,after.reduce((sum,v,i)=>sum+Math.abs(v-before[i]),0));
        return cost;
      }
      assert.equal(await measure("Visible"),0);
      assert.ok(await measure("Clipped")>0);
      const start = await offsets();
      assert.ok(start[1]>0 && start[2]>0 && start[0]===0);
      const result = await page.evaluate(L.inventoryInPage);
      assert.deepEqual(await offsets(), start);
      assert.equal(result.items.filter(i=>i.text==="Connect").length,2);
      assert.ok(result.items.some(i=>i.name==="Plug"));
      assert.ok(result.items.some(i=>i.text.includes("LastWord")));
      assert.doesNotMatch(JSON.stringify(result),/private-value|secret-value/);
      assert.ok(await measure("End")>0);
      const finish = await offsets();
      assert.ok(finish[0]>0 && finish[3]>0,JSON.stringify(finish));
      assert.ok(await measure("Visible")>0);
      await page.evaluate(()=>document.body.insertAdjacentHTML("beforeend",'<iframe></iframe><canvas></canvas>'));
      assert.ok((await page.evaluate(L.inventoryInPage)).incomplete.length);
    } finally { await page.close(); }
  });
});
