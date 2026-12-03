// Turns the pages a crawl loaded into nodes and edges, a Mermaid chart, and proposed experiences. Pure, no browser.
// A node is failed when it has an error: a thrown navigation, no response, or a status of 400 or more.
const { pathOf } = require("./site-url");

const NAV_ZONES = new Set(["nav", "header"]);
const hasWords = (text) => /[\p{L}\p{N}]/u.test(text);

// pages: [{ key, depth, status, title, final, error, links: [{ key, text, zone }], shot }] in load order.
// One edge per pair of pages, with every zone the link sat in. A link to the same page, or to a page
// the crawl did not load, makes no edge. A page counts as reached by nav when a nav or header link points at it.
function buildGraph(pages) {
  const nodes = pages.map((p, i) => ({
    id: `n${i + 1}`,
    url: p.key,
    title: p.title,
    status: p.status,
    depth: p.depth,
    in_nav: false,
    screenshot: p.shot,
    ...(p.final && p.final !== p.key ? { final_url: p.final } : {}),
    ...(p.error ? { error: p.error } : {}),
  }));
  const byKey = new Map(pages.map((p, i) => [p.key, nodes[i]]));
  pages.forEach((p, i) => p.final && !byKey.has(p.final) && byKey.set(p.final, nodes[i]));

  const edges = new Map();
  pages.forEach((p, i) => {
    for (const link of p.links) {
      const to = byKey.get(link.key);
      if (!to || to === nodes[i]) continue;
      const id = `${nodes[i].id}>${to.id}`;
      if (!edges.has(id)) edges.set(id, { from: nodes[i].id, to: to.id, text: "", zones: [] });
      const edge = edges.get(id);
      if (!edge.text || (!hasWords(edge.text) && hasWords(link.text))) edge.text = link.text;
      if (!edge.zones.includes(link.zone)) edge.zones.push(link.zone);
      if (NAV_ZONES.has(link.zone)) to.in_nav = true;
    }
  });
  return { nodes, edges: [...edges.values()] };
}

// Keeps letters, digits, and a few plain marks. Quotes, brackets, pipes, hashes, backticks, and line breaks
// would end a Mermaid label early, so they are removed, not escaped.
const label = (text, max) => String(text || "").replace(/[^\p{L}\p{N} .,:/_-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);

function toMermaid({ nodes, edges }) {
  const lines = ["flowchart TD"];
  for (const n of nodes) lines.push(`  ${n.id}["${label([pathOf(n.url), n.error || n.title].filter(Boolean).join(": "), 48)}"]`);
  for (const e of edges) {
    const words = label(e.text, 24);
    lines.push(`  ${e.from} -->${words ? `|${words}|` : ""} ${e.to}`);
  }
  const failed = nodes.filter((n) => n.error).map((n) => n.id);
  if (failed.length) lines.push("  classDef failed stroke:#c00,stroke-dasharray:4 3", `  class ${failed.join(",")} failed`);
  return lines.join("\n") + "\n";
}

// One proposed experience per page that loaded. The name comes from the path, and a repeat gets a number.
function draftExperiences(nodes) {
  const used = new Set();
  return nodes.filter((n) => !n.error).map((n) => {
    const path = pathOf(n.url);
    const slug = path.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 60).replace(/-+$/, "") || "home";
    let name = slug;
    for (let i = 2; used.has(name); i++) name = `${slug}-${i}`;
    used.add(name);
    const title = n.title.slice(0, 80);
    return {
      name,
      experience: {
        schema_version: 1,
        name,
        status: "proposed",
        goal: `A visitor opens ${path}${title ? ` (${title})` : ""} and sees what the page offers.`,
        path,
        steps: [{ id: "s1", do: "shot" }],
      },
    };
  });
}

module.exports = { buildGraph, toMermaid, draftExperiences };
