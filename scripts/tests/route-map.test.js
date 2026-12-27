// node --test tests/route-map.test.js
// Reads a small fictional Next.js app written to a temporary folder. No browser, and no packages in the app itself.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "route-map.js");
const { experiencesDirOf, isRegularFileInside, loadExperiencesCatalog, loadInput, validExperienceStems } = require("../lib/load");
const page = (body, head = "") => `import Link from "next/link";\n${head}\nexport default function Page() { return <main>${body}</main>; }\n`;
const validExperience = (name, route = "/orders") => JSON.stringify({
  schema_version: 1,
  name,
  status: "proposed",
  goal: `Walk ${name}`,
  path: route,
  steps: [{ id: "s1", do: "shot" }],
});

const APP = {
  "tsconfig.json": '{ "compilerOptions": { "jsx": "preserve", "paths": { "@/*": ["./*"] } } }',
  "proxy.ts": `import { NextResponse } from "next/server";
    export function proxy(request) {
      const out = () => NextResponse.redirect(new URL(request.device ? "/sign-in?next=device" : "/sign-in", request.url));
      return request.session ? NextResponse.next() : out();
    }`,
  "app/layout.tsx": "export default function Root({ children }) { return <html><body>{children}</body></html>; }",
  "app/sign-in/page.tsx": page("Sign in"),
  "app/(shop)/layout.tsx": `import { Menu } from "@/components/menu";
    export default function Shop({ children }) { return <><Menu />{children}</>; }`,
  "components/menu.tsx": `import Link from "next/link";
    export const ITEMS = [{ name: "Orders", href: "/orders", match: ["/orders", "/ghost"] }, { name: "Old deals", href: "/deals" }];
    const LISTS = [["Kits", "/kits"]] as const;
    export function Menu() {
      return <nav>
        <Link href="/help"><span><b>Chat</b></span></Link>
        <button type="button" aria-label="Show helper"><span>Chat</span></button>
        <Link href="/orders">Orders</Link>
        <Link href="/orders?all=1">Orders</Link>
        {ITEMS.map((item) => <Link key={item.href} href={item.href}>{item.name}</Link>)}
        {LISTS.map(([name, href]) => <Link key={href} href={href}>{name}</Link>)}
      </nav>;
    }
    export function RetiredMenu() { return <Link href="/retired">Retired</Link>; }`,
  "components/dormant.tsx": 'export function Dormant() { return <a href="/templates/old">Old</a>; }',
  "lib/links.ts": `export const reviewHref = (item) => \`/review/\${encodeURIComponent(item.kind)}/\${item.id}\`;`,
  "app/(shop)/help/page.tsx": page("Help"),
  "app/(shop)/kits/page.tsx": page('<Link href="/orders" target="_blank">See orders</Link>'),
  "app/(shop)/deals/page.tsx": 'import { redirect } from "next/navigation";\nexport default function Deals() { redirect("/kits?deal=1"); }',
  "app/(shop)/old-deals/page.tsx": 'import { permanentRedirect } from "next/navigation";\nexport default function Old() { permanentRedirect("/kits"); }',
  "app/(shop)/orders/page.tsx": `import Link from "next/link";
    import { redirect } from "next/navigation";
    import { reviewHref } from "@/lib/links";
    export default async function Orders({ session, item, url }) {
      if (!session) redirect("/sign-in");
      return <main><Link href={reviewHref(item)}>Review order</Link><Link href={\`/tasks/run/\${item.id}\`}>Task</Link><a href="/nowhere">Lost</a><a href={url}>Site</a></main>;
    }`,
  "app/(shop)/review/[kind]/[id]/page.tsx": page("Review"),
  "app/(shop)/tasks/[kind]/[id]/page.tsx": page("Task"),
  "app/(shop)/alone/page.tsx": 'import { redirect } from "next/navigation";\nexport default function Alone({ q }) { if (q) redirect(`/alone?${q}`); return <p>Alone</p>; }',
  "app/api/done/route.ts": 'import { NextResponse } from "next/server";\nexport function GET(request) { return NextResponse.redirect(new URL("/kits", request.url)); }',
};

function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
}

function run(files, args = () => [], setup = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "route-map-"));
  try {
    write(root, files);
    setup(root);
    const out = path.join(root, "out");
    const r = spawnSync(process.execPath, [SCRIPT, root, "--out", out, ...args(root)], { encoding: "utf8" });
    const file = path.join(out, "route-map.json");
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, map: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const shop = run(APP);
const to = (target) => shop.map.edges.filter((e) => e.target === target);

test("bug 1: the reader parses an app that has no TypeScript package of its own", () => {
  assert.equal(shop.code, 0, shop.stderr);
  assert.equal(shop.map.pages.length, 9);
  assert.equal(JSON.parse(shop.stdout).pages, 9);
});

test("bug 2: both redirects of the sign-in gate are read, and so is the one in a route handler", () => {
  assert.deepEqual(shop.map.edges.filter((e) => e.from.includes("proxy.ts")).map((e) => e.target).sort(), ["/sign-in", "/sign-in?next=device"]);
  assert.ok(to("/kits").some((e) => e.via === "redirect" && e.from.includes("/api/done")));
});

test("bug 3: a filled-in link reaches its dynamic page, and a page that only links to itself has no way in", () => {
  assert.deepEqual(to("/tasks/run/*")[0].routes, ["/tasks/[kind]/[id]"]);
  assert.deepEqual(to("/review/*/*")[0].routes, ["/review/[kind]/[id]"]);
  assert.deepEqual(shop.map.checks.no_way_in.map((p) => p.route), ["/alone"]);
});

test("bug 4: links on screen, link data and unused code stay apart", () => {
  assert.ok(to("/deals").every((e) => e.via === "data"));
  assert.ok(to("/kits").some((e) => e.via === "data" && e.label === "Kits"));
  assert.deepEqual([...to("/ghost"), ...to("/retired"), ...to("/templates/old")], []);
  assert.ok(shop.map.buttons.some((b) => b.label === "Chat"));
  assert.equal(to("/help")[0].label, "Chat");
});

test("bug 5: one label with one destination is no clash, and a link and a button that share a label are", () => {
  assert.deepEqual(shop.map.checks.same_label.map((c) => c.label), ["Chat"]);
  assert.equal(shop.map.checks.same_label[0].uses.length, 2);
});

test("a link to a page that only redirects, a missing page and an internal new tab are listed", () => {
  assert.deepEqual(shop.map.pages.find((p) => p.route === "/deals").redirects_to, ["/kits?deal=1"]);
  assert.equal(shop.map.pages.find((p) => p.route === "/orders").redirects_to, undefined);
  assert.deepEqual(shop.map.checks.extra_hop.map((e) => e.target), ["/deals"]);
  assert.deepEqual(shop.map.checks.missing_page.map((e) => e.target), ["/nowhere"]);
  assert.deepEqual(shop.map.checks.new_tab.map((e) => e.target), ["/orders"]);
});

test("a target the reader cannot work out is listed with its place in the code", () => {
  const lost = shop.map.unresolved.find((u) => u.file === "app/(shop)/orders/page.tsx");
  assert.equal(lost.code, "url");
  assert.equal(lost.line, 6);
});

test("bug 6: saved funnels say which pages and stages have no walk", () => {
  const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
    { id: "order", paths: ["/orders"], experiences: ["orders-populated"] },
    { id: "review", paths: ["/review/kit/7", "/gone"], experiences: [] },
  ] };
  const { map, code } = run(
    {
      ...APP,
      "saved/buy.json": JSON.stringify(funnel),
      "saved/customer.json": "{}",
      "experiences/orders-populated.json": validExperience("orders-populated"),
    },
    (root) => ["--funnels", path.join(root, "saved")]
  );
  assert.equal(code, 0);
  assert.deepEqual(map.pages.find((p) => p.route === "/review/[kind]/[id]").stages, ["buy/review"]);
  assert.deepEqual(map.checks.stage_without_walk, ["buy/review"]);
  assert.deepEqual(map.checks.stage_path_missing, [{ stage: "buy/review", path: "/gone" }]);
  assert.ok(map.checks.page_without_stage.includes("/kits"));
  assert.ok(!map.checks.page_without_stage.includes("/deals"));
});

test("PF-1A: missing experiences directory flags listed stages in stage_without_walk", () => {
  const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
    { id: "order", paths: ["/orders"], experiences: ["orders-populated"] },
    { id: "review", paths: ["/review/kit/7"], experiences: [] },
  ] };
  const { map, code, stdout } = run(
    { ...APP, "saved/buy.json": JSON.stringify(funnel) },
    (root) => ["--funnels", path.join(root, "saved")]
  );
  assert.equal(code, 0);
  assert.deepEqual(map.checks.stage_without_walk, ["buy/order", "buy/review"]);
  assert.equal(JSON.parse(stdout).checks.stage_without_walk, 2);
});

test("PF-1B: stage listing two walks with one missing on disk stays in stage_without_walk", () => {
  const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
    { id: "order", paths: ["/orders"], experiences: ["orders-empty", "orders-populated"] },
  ] };
  const { map, code } = run(
    {
      ...APP,
      "saved/buy.json": JSON.stringify(funnel),
      "experiences/orders-empty.json": validExperience("orders-empty"),
    },
    (root) => ["--funnels", path.join(root, "saved")]
  );
  assert.equal(code, 0);
  assert.ok(map.checks.stage_without_walk.includes("buy/order"));
});

test("PF-1C: empty stub JSON and directory masquerading as experience file are rejected", () => {
  const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
    { id: "order", paths: ["/orders"], experiences: ["orders-populated"] },
  ] };
  const stub = run(
    {
      ...APP,
      "saved/buy.json": JSON.stringify(funnel),
      "experiences/orders-populated.json": "{}",
    },
    (root) => ["--funnels", path.join(root, "saved")]
  );
  assert.equal(stub.code, 0);
  assert.ok(stub.map.checks.stage_without_walk.includes("buy/order"));

  const dirCase = run(
    { ...APP, "saved/buy.json": JSON.stringify(funnel) },
    (root) => ["--funnels", path.join(root, "saved")],
    (root) => {
      fs.mkdirSync(path.join(root, "experiences", "orders-populated.json"), { recursive: true });
    }
  );
  assert.equal(dirCase.code, 0);
  assert.ok(dirCase.map.checks.stage_without_walk.includes("buy/order"));
});

test("PF-1D: external symlink and broken symlink are rejected without ENOENT", () => {
  const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
    { id: "order", paths: ["/orders"], experiences: ["orders-populated"] },
  ] };
  const { map, code, stderr } = run(
    {
      ...APP,
      "saved/buy.json": JSON.stringify(funnel),
      "outside/orders-populated.json": validExperience("orders-populated"),
    },
    (root) => ["--funnels", path.join(root, "saved")],
    (root) => {
      fs.mkdirSync(path.join(root, "experiences"), { recursive: true });
      fs.symlinkSync(path.join(root, "outside", "orders-populated.json"), path.join(root, "experiences", "orders-populated.json"));
      fs.symlinkSync(path.join(root, "outside", "nonexistent.json"), path.join(root, "experiences", "dangling.json"));
    }
  );
  assert.equal(code, 0, stderr);
  assert.ok(!stderr.includes("ENOENT"));
  assert.ok(map.checks.stage_without_walk.includes("buy/order"));
});

test("load.js authority helpers resolve experiences dir, reject symlinks, index by stem and name, and preserve surface", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "load-auth-"));
  try {
    const funnel = { schema_version: 1, name: "buy", surface: "app", goal: "Buy", stages: [
      { id: "order", paths: ["/orders"], experiences: ["saved-orders"] },
    ] };
    write(root, {
      "saved/buy.json": JSON.stringify(funnel),
      "experiences/saved-orders.json": validExperience("orders-populated"),
      "outside/ext.json": validExperience("ext"),
    });
    fs.symlinkSync(path.join(root, "outside", "ext.json"), path.join(root, "experiences", "ext.json"));
    fs.symlinkSync(path.join(root, "outside", "missing.json"), path.join(root, "experiences", "broken.json"));

    const savedDir = path.join(root, "saved");
    const funnelFile = path.join(savedDir, "buy.json");
    const expDir = path.join(root, "experiences");

    assert.equal(experiencesDirOf(savedDir), expDir);
    assert.equal(experiencesDirOf(funnelFile), expDir);
    assert.equal(isRegularFileInside(expDir, path.join(expDir, "saved-orders.json")), true);
    assert.equal(isRegularFileInside(expDir, path.join(expDir, "ext.json")), false);
    assert.equal(isRegularFileInside(expDir, path.join(expDir, "broken.json")), false);

    const catalog = loadExperiencesCatalog(funnelFile);
    assert.equal(catalog.dir, expDir);
    assert.equal(catalog.byStem.get("saved-orders").experience.name, "orders-populated");
    assert.equal(catalog.byName.get("orders-populated").stem, "saved-orders");
    assert.ok(catalog.invalidStems.has("ext"));
    assert.ok(catalog.invalidStems.has("broken"));
    assert.deepEqual([...validExperienceStems(savedDir)], ["saved-orders"]);

    const loadedFunnel = loadInput(funnelFile);
    assert.deepEqual(loadedFunnel.problems, []);
    assert.equal(loadedFunnel.surface, "app");

    const loadedSingle = loadInput(path.join(expDir, "saved-orders.json"));
    assert.deepEqual(loadedSingle.problems, []);
    assert.equal(loadedSingle.surface, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a repo with no Next.js app folder stops with exit 2 and writes nothing", () => {
  const { code, stderr, map } = run({ "src/index.js": "" });
  assert.equal(code, 2);
  assert.match(stderr, /app folder/);
  assert.equal(map, null);
});
