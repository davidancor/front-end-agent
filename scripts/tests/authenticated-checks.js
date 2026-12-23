// Run with node --test scripts/tests/authenticated-checks.js.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { runScript } = require("./harness");

const MARKER = "#member";
const MEMBER = "Synthetic Approver";
const DRIVERS = ["playwright", "puppeteer", "shot"];

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
}

function writeJson(dir, name, data) {
  const file = path.join(dir, name + ".json");
  fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
  return file;
}

// The same member moves to a second page by a link on the first.
function writeMove(dir) {
  return writeJson(dir, "move", {
    schema_version: 1, name: "move", status: "approved", goal: "See the selected approver on the review", path: "/member",
    read: { version: { css: "#waiting", prop: "text" } },
    steps: [
      { id: "open", do: "click", on: { role: "link", name: "Review" } },
      { id: "version", do: "expect", read: "version", matches: "^Version 7 waits$" },
      { id: "shown", do: "shot", window: "review" },
    ],
  });
}

function writeExperience(dir) {
  return writeJson(dir, "member", {
    schema_version: 1, name: "member", status: "approved", goal: "See the selected approver", path: "/member",
    read: { actor: { css: MARKER, prop: "text" } },
    steps: [{ id: "actor", do: "expect", read: "actor", matches: `^${MEMBER}$` }],
  });
}

test("signed-in CLI validates before opening a browser", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fe1-cli-"));
  const origin = "http://127.0.0.1:9";
  const state = {
    origin, cookies: [], origins: [{ origin, localStorage: [{ name: "fixture_actor", value: "synthetic" }] }],
  };
  const auth = (file) => ["--storage-state", file, "--expect-selector", MARKER, "--expect-path", "/member"];
  const experience = writeExperience(root);
  const out = path.join(root, "out");
  const walk = [experience, "--base", origin, "--out", out];
  const png = path.join(out, "shot.png");
  const valid = writeJson(root, "state", state);
  const foreign = writeJson(root, "wrong-origin-state", { ...state, origin: "http://127.0.0.1:10" });
  for (const [label, script, args, reason] of [
    ["experience rejects a sweep", "experience.js", [...walk, "--sweep", ...auth(valid)], /sweep/i],
    ["experience rejects a wrong origin", "experience.js", [...walk, ...auth(foreign)], /fixture origin/i],
    ["experience rejects a sign-in page in the list", "experience.js", [...walk, ...auth(valid).slice(0, -1), "/member,/sign-in"], /protected/i],
    ["shot rejects a wrong origin", "shot.js", [origin + "/member", png, ...auth(foreign)], /fixture origin/i],
  ]) {
    await t.test(label, async () => {
      const run = await runScript(script, args);
      assert.equal(run.code, 2);
      assert.doesNotMatch(run.stderr, /unknown flag|usage:/i);
      assert.match(run.stderr, reason);
      assert.ok(!fs.existsSync(out), "invalid arguments are refused before allocating output");
    });
  }
});

function checkPng(file, width) {
  const png = fs.readFileSync(file);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), width, "PNG width in device pixels");
}

test("authenticated review on a local HTTP fixture", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fe1-auth-"));
  const cookie = randomUUID();
  const storage = randomUUID();
  const redirect = randomUUID();
  const requests = [];
  let memberVisitsBeforeRedirect = Infinity;
  let redirectToOther = false;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, origin).pathname;
    const signedIn = (req.headers.cookie || "").split("; ").includes(`fixture_session=${cookie}`);
    requests.push({ pathname, signedIn });
    if (pathname === "/member" && (!signedIn || memberVisitsBeforeRedirect-- <= 0)) {
      res.writeHead(302, { Location: `/sign-in?attempt=${redirect}` });
      return res.end();
    }
    if (pathname === "/member" && redirectToOther) {
      res.writeHead(302, { Location: "/other" });
      return res.end();
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    const marker = signedIn && ["/member", "/other"].includes(pathname) ? `
      <script>
        if (localStorage.getItem("fixture_actor") === ${JSON.stringify(storage)}) {
          document.querySelector("h1").id = "member";
          document.querySelector("h1").textContent = ${JSON.stringify(MEMBER)};
          document.querySelector("button").hidden = false;
        }
      </script>` : "";
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">
      <title>Review fixture</title><main><h1>Review fixture</h1><button hidden>Open decision</button> <a href="/other">Review</a>${marker}
      ${pathname === "/other" ? "<h2 id=\"waiting\">Version 7 waits</h2>\n<p>Two checks passed</p>\n<p>Sent today</p>" : ""}</main>
      <img hidden alt="" src="${foreignOrigin}/unexpected">`);
  });
  let foreignRequests = 0;
  const foreign = http.createServer((_req, res) => {
    foreignRequests++;
    res.end();
  });
  t.after(() => { server.close(); foreign.close(); });
  const origin = await listen(server);
  const foreignOrigin = await listen(foreign);
  t.diagnostic(`Evidence directory: ${root}`);

  const state = {
    origin,
    cookies: [{
      name: "fixture_session", value: cookie, domain: "127.0.0.1", path: "/",
      expires: -1, httpOnly: true, secure: false, sameSite: "Lax",
    }],
    origins: [{ origin, localStorage: [{ name: "fixture_actor", value: storage }] }],
  };
  const valid = writeJson(root, "state", state);
  const expired = writeJson(root, "expired-state", { ...state, cookies: [] });
  const missingStorage = writeJson(root, "missing-marker-state", { ...state, origins: [] });
  const wrongOrigin = writeJson(root, "wrong-origin-state", { ...state, origin: foreignOrigin });
  const experience = writeExperience(root);
  const move = writeMove(root);

  async function invoke(driver, label, { file = valid, width = 1280, both = false, target = origin, sweep = false, walk = experience, paths = "/member" } = {}) {
    const out = path.join(root, `${driver}-${label}`);
    const png = path.join(out, `member-${width}.png`);
    const auth = ["--storage-state", file, "--expect-selector", MARKER, "--expect-path", paths];
    const run = driver === "shot"
      ? await runScript("shot.js", [target + "/member", png, "--width", String(width), "--selector", MARKER, "--regex", `^${MEMBER}$`, ...auth])
      : await runScript("experience.js", [walk, "--base", target, "--out", out, "--driver", driver,
        "--sizes", both ? "phone,desktop" : "desktop", "--themes", "dark", "--block-analytics", "on", ...auth, ...(sweep ? ["--sweep"] : [])]);
    const files = fs.existsSync(out)
      ? fs.readdirSync(out, { recursive: true }).map((name) => path.join(out, name)).filter((file) => fs.statSync(file).isFile())
      : [];
    const evidence = [run.stdout, run.stderr, ...files.map((file) => fs.readFileSync(file))];
    for (const value of [cookie, storage, redirect, file]) {
      assert.ok(evidence.every((item) => !item.includes(value)), "fixture credential or state path leaked into evidence");
    }
    return { ...run, png, files };
  }

  function checkExit(run, code) {
    assert.equal(run.code, code, run.stderr.trim() || "CLI exit status");
  }

  function checkRejected(run) {
    checkExit(run, 2);
    assert.ok(run.stderr.trim(), "diagnostic explains refusal");
    assert.ok(run.files.every((file) => !file.endsWith(".png")), "refused page must not be captured");
  }

  for (const driver of DRIVERS) {
    await t.test(`${driver}: authenticated evidence at 375 and 1280`, async () => {
      const start = requests.length;
      const before = foreignRequests;
      if (driver === "shot") {
        for (const width of [375, 1280]) {
          const run = await invoke(driver, `valid-${width}`, { width });
          checkExit(run, 0);
          assert.equal(JSON.parse(run.stdout).found, MEMBER);
          checkPng(run.png, width * 2);
        }
      } else {
        const run = await invoke(driver, "valid", { both: true });
        checkExit(run, 0);
        const { run_dir, driver: actualDriver } = JSON.parse(run.stdout);
        assert.equal(actualDriver.tool, driver);
        const { experiences } = JSON.parse(fs.readFileSync(path.join(run_dir, "ledger.json"), "utf8"));
        assert.deepEqual(experiences.map((entry) => entry.viewport.width).sort((a, b) => a - b), [375, 1280]);
        for (const entry of experiences) {
          assert.deepEqual(entry.expectations.map((expectation) => expectation.state), ["pass"]);
          assert.ok(entry.page.tab_order.stops.some(({ text }) => text === "Open decision"),
            "authenticated scratch tab measured the member-only button");
          const deviceWidth = entry.size === "phone" ? 750 : 1280;
          checkPng(path.join(run_dir, entry.windows[0].shot), deviceWidth);
          checkPng(path.join(run_dir, entry.page.first_paint.shot), deviceWidth);
        }
      }
      const visits = requests.slice(start).filter(({ pathname }) => pathname === "/member");
      assert.ok(visits.length >= (driver === "shot" ? 2 : 4), "expected member page requests including scratch tabs");
      assert.ok(visits.every(({ signedIn }) => signedIn), "the cookie must reach every member navigation");
      assert.equal(requests.slice(start).filter(({ pathname }) => pathname === "/sign-in").length, 0);
      assert.equal(foreignRequests, before, "authenticated page loads must stay inside the fixture origin");
    });

    if (driver !== "shot") {
      await t.test(`${driver}: rejects a sign-in redirect from a scratch tab`, async () => {
        const start = requests.length;
        // Allow the first member document and redirect subsequent member navigations.
        memberVisitsBeforeRedirect = 1;
        try {
          const run = await invoke(driver, "scratch-sign-in");
          checkExit(run, 2);
          const visits = requests.slice(start).map(({ pathname }) => pathname);
          assert.ok(visits.filter((pathname) => pathname === "/member").length >= 2);
          assert.ok(visits.includes("/sign-in"));
          const { run_dir } = JSON.parse(run.stdout);
          const { experiences } = JSON.parse(fs.readFileSync(path.join(run_dir, "ledger.json"), "utf8"));
          assert.ok(experiences[0].error, "a scratch redirect fails the walk");
          assert.equal(experiences[0].expectations.length, 0, "the failed walk never reaches goal scoring");
        } finally {
          memberVisitsBeforeRedirect = Infinity;
        }
      });
    }

    if (driver !== "shot") {
      await t.test(`${driver}: follows a move to a listed page only`, async () => {
        const start = requests.length;
        const run = await invoke(driver, "listed-move", { walk: move, paths: "/member,/other" });
        checkExit(run, 0);
        const { experiences: [entry] } = JSON.parse(fs.readFileSync(path.join(JSON.parse(run.stdout).run_dir, "ledger.json"), "utf8"));
        assert.equal(entry.windows.at(-1).window, "review");
        assert.ok(requests.slice(start).some(({ pathname, signedIn }) => pathname === "/other" && signedIn), "the walk reached the second page signed in");
        checkExit(await invoke(driver, "unlisted-move", { walk: move }), 2);
      });
    }

    for (const [label, options, expectedVisit] of [
      ["wrong declared origin", { file: wrongOrigin }, null],
      ["foreign target", { target: foreignOrigin }, null],
      ["expired sign-in redirect", { file: expired }, "/sign-in"],
      ["missing DOM marker", { file: missingStorage }, "/member"],
      ["wrong final pathname with marker", {}, "/other"],
      ...(driver === "shot" ? [] : [["signed-in sweep", { sweep: true }, null]]),
    ]) {
      await t.test(`${driver}: rejects ${label}`, async () => {
        const start = requests.length;
        const before = foreignRequests;
        redirectToOther = expectedVisit === "/other";
        const run = await invoke(driver, label.replaceAll(" ", "-"), options).finally(() => { redirectToOther = false; });
        checkRejected(run);
        const visited = requests.slice(start).filter(({ pathname }) => pathname !== "/favicon.ico");
        if (expectedVisit) assert.ok(visited.some(({ pathname }) => pathname === expectedVisit), "fixture reached the relevant page");
        else assert.equal(visited.length, 0, "refusal must precede navigation");
        assert.equal(foreignRequests, before, "foreign listener must receive no requests");
      });
    }
  }
});
