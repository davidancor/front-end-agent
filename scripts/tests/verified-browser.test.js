const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { runExperience, runScript } = require("./harness");

for (const driver of ["playwright", "puppeteer"]) {
  test(`${driver}: a redirect in a new tab reaches the verified Returns document`, async (t) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-proof-"));
    const server = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      if (req.url === "/start") {
        res.writeHead(302, { Location: "/returns" });
        return res.end();
      }
      if (req.url === "/returns") return res.end('<main><h1>Help</h1><p id="result">Returns policy</p><img src="/broken"></main>');
      if (req.url === "/broken") { res.statusCode = 404; return res.end(); }
      res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><main><h1>Help</h1><a id="returns" target="_blank" href="/start">Returns</a></main>');
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    const fixture = path.join(work, "fixture.json");
    fs.writeFileSync(fixture, JSON.stringify({
      schema_version: 1, name: "returns", status: "approved", goal: "Read Returns", path: "/",
      steps: [{ id: "returns", do: "click", on: { css: "#returns" }, window: "returns" }],
      verification: {
        first_visit: { mode: "none", banner: "#consent" }, themes: ["light"],
        outcomes: [{ step: "returns", kind: "document", destination: "/returns", fields: { result: { css: "#result", value: "Returns policy" } } }],
      },
    }));
    const run = await runExperience([fixture, "--base", base, "--out", work, "--driver", driver, "--themes", "light"]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.ledger.driver.tool, driver);
    for (const walk of run.ledger.experiences) {
      assert.deepEqual(walk.windows.map((w) => w.visit_id), ["@arrival", "returns:1"]);
      assert.equal(walk.outcomes[0].navigation.destination, base + "/returns");
      assert.equal(walk.outcomes[0].navigation.status, 200);
      assert.equal(walk.outcomes[0].navigation.tab, 1);
      assert.match(walk.steps[0].failed_requests.join("\n"), /404.*broken/);
    }
    const diff = await runScript("window-diff.js", [run.line.run_dir, run.line.run_dir, "--expected", fixture]);
    assert.equal(diff.code, 0, diff.stderr);
  });
}

async function serve(t, handler) {
  const server = http.createServer(handler);
  t.after(() => server.close());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

const proofField = (id, value) => ({ css: `#${id}`, value });
const click = (id) => ({ id, do: "click", on: { css: `#${id}` } });
const headline = '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Help</title><main><h1>Help</h1>';
const json = (filename, body) => fs.writeFileSync(filename, JSON.stringify(body));
const firstVisit = { mode: "none", banner: "#consent" };
const stateOutcome = { step: "show", kind: "state", fields: { result: proofField("result", "Returns policy") } };
const fixture = (name, steps, outcomes, consent = firstVisit, start) => ({
  schema_version: 1, name, status: "approved", path: "/" + name, goal: "Complete the task",
  steps, verification: { first_visit: consent, outcomes, themes: ["light"], ...(start && { start }) },
});

for (const driver of ["playwright", "puppeteer"]) {
  test(`${driver}: first visits and public outcome failures`, async (t) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-public-proof-"));
    const consentClicks = [];
    const base = await serve(t, (req, res) => {
      res.setHeader("content-type", "text/html");
      if (req.url.startsWith("/chose/")) { consentClicks.push(req.url); return res.end("Recorded"); }
      if (req.url === "/not-found") {
        res.statusCode = 404;
        return res.end(headline + '<p id="result">Returns policy</p></main>');
      }
      if (req.url === "/soft-error") return res.end(headline + '<p id="result">Unavailable</p></main>');
      const consent = ["/accept", "/reject", "/hidden", "/setup"].includes(req.url) ?
        `<div id="consent"${req.url === "/hidden" ? " hidden" : ""}><button id="accept">Accept</button><button id="reject">Reject</button></div>` : "";
      const href = req.url === "/bad-status" ? "/not-found" : req.url === "/bad-content" ? "/soft-error" : "#returns";
      res.end(headline + consent + `<a id="show" href="${href}">Returns</a><p id="result" hidden>Returns policy</p></main>
        <script>
          document.querySelector("#show").onclick = () => { document.querySelector("#result").hidden = false }
          for (const button of document.querySelectorAll("#consent button")) button.onclick = async () => {
            await fetch("/chose/" + button.id);
            document.querySelector("#consent").hidden = true;
          };
        </script>`);
    });
    const consent = (choice) => ({ mode: "choices", banner: "#consent", accept: "#accept", reject: "#reject", choice, step: choice });
    const navigation = (kind, destination) => ({ ...stateOutcome, kind, destination });
    const exp = [
      fixture("accept", [click("accept"), click("show")], [navigation("same-document", "/accept#returns")], consent("accept")),
      fixture("reject", [click("reject"), click("show")], [navigation("same-document", "/reject#returns")], consent("reject")),
      fixture("no-banner", [click("show")], [navigation("same-document", "/no-banner#returns")]),
      fixture("hidden", [click("accept"), click("show")], [stateOutcome], consent("accept")),
      fixture("setup", [{ id: "prepare", do: "setup", steps: [{ do: "setup", steps: [click("accept")] }] }, click("show")], [stateOutcome]),
      fixture("bad-status", [click("show")], [navigation("document", "/not-found")]),
      fixture("bad-content", [click("show")], [navigation("document", "/soft-error")]),
    ];
    const approved = path.join(work, "green");
    const negatives = path.join(work, "red");
    fs.mkdirSync(approved);
    fs.mkdirSync(negatives);
    const invalidSetup = path.join(work, "setup.json");
    exp.forEach((item, i) => json(item.name === "setup" ? invalidSetup :
      path.join(i < 3 ? approved : negatives, `${item.name}.json`), item));
    const invoke = (dir) => runExperience([dir, "--base", base, "--out", work, "--driver", driver, "--themes", "light"]);
    const green = await invoke(approved);
    assert.equal(green.code, 0, green.stderr);
    assert.equal(green.ledger.driver.tool, driver);
    for (const e of green.ledger.experiences.filter((w) => w.first_visit.mode === "choices")) {
      assert.deepEqual(e.first_visit.choices, ["accept", "reject"]);
      assert.equal(e.windows[1].cost.clicks, 1);
      assert.equal(e.totals.clicks, 2);
      assert.equal(e.outcomes[0].navigation.status, undefined);
    }
    const diff = await runScript("window-diff.js", [green.line.run_dir, green.line.run_dir, "--expected", approved]);
    assert.equal(diff.code, 0, diff.stderr);
    const invalid = await invoke(invalidSetup);
    assert.equal(invalid.code, 2);
    assert.match(invalid.stderr, /steps.*do must be equal/);
    assert.equal(invalid.ledger, undefined);
    const red = await invoke(negatives);
    assert.equal(red.code, 2, red.stderr);
    assert.ok(red.ledger, red.stderr);
    assert.equal(red.ledger.result.errors, 6, red.stderr);
    assert.deepEqual(consentClicks.sort(), ["/chose/accept", "/chose/accept", "/chose/reject", "/chose/reject"]);
  });

  test(`${driver}: protected retry reads saved identity after reload`, async (t) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-save-proof-"));
    const start = { actor: proofField("actor", "actor-1"), workspace: proofField("workspace", "workspace-1") };
    const fields = {
      ...start, provider: proofField("provider", "HubSpot"), object: proofField("object", "contact-1"),
      version: proofField("version", "v2"), outcome: proofField("outcome", "Saved"),
    };
    const base = await serve(t, (req, res) => {
      if (!req.headers.cookie?.includes("fixture_session=synthetic")) {
        if (req.url === "/expired") {
          res.writeHead(401);
          return res.end("Expired");
        }
        res.writeHead(302, { Location: "/expired" });
        return res.end();
      }
      res.setHeader("content-type", "text/html");
      res.setHeader("cache-control", "no-store");
      res.end(headline + `<span id="actor">actor-1</span><span id="workspace">workspace-1</span>
        <button id="retry">Retry</button><p id="provider"></p><p id="object"></p><p id="version"></p><p id="outcome">Delivery failed. Retry.</p>
        <script>
        if (localStorage.getItem("saved")) {
          document.querySelector("#provider").textContent = "HubSpot";
          document.querySelector("#object").textContent = "contact-1";
          document.querySelector("#version").textContent = "v2";
          document.querySelector("#outcome").textContent = "Saved";
        }
        document.querySelector("#retry").onclick = () => localStorage.setItem("saved", "1");
        </script></main>`);
    });
    const file = path.join(work, "member.json");
    json(file, fixture("member", [click("retry"), { id: "reload", do: "reload" }], [
      { step: "reload", kind: "persisted", save: "retry", fields },
    ], firstVisit, start));
    const state = path.join(work, "session.json");
    json(state, { origin: base, origins: [], cookies: [{
      name: "fixture_session", value: "synthetic", domain: "127.0.0.1", path: "/",
      expires: -1, httpOnly: true, secure: false, sameSite: "Lax",
    }] });
    const run = await runExperience([file, "--base", base, "--out", work, "--driver", driver, "--themes", "light",
      "--storage-state", state, "--expect-selector", "#actor", "--expect-path", "/member"]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.ledger.driver.tool, driver);
    for (const e of run.ledger.experiences) {
      assert.equal(e.steps[1].do, "reload");
      assert.deepEqual(e.outcomes[0], {
        step: "reload", index: 1, reloaded: true,
        fields: Object.fromEntries(Object.entries(fields).map(([name, spec]) => [name, spec.value])),
      });
    }
  });
}
