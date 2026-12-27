// Joins the links read from source to the pages they open, and lists what is worth a look. Pure, no files and no parser.
// Every entry in `checks` is a place to walk in the browser, not a finding.
const { ANY } = require("./route-source");

const bare = (target) => target.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");
const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
const isDynamic = (part) => part.startsWith("[");

// One part of a route against one part of a target. "*" alone fills a whole part. "plan*" is a page plus a run-time query.
function partMatches(part, wanted) {
  if (isDynamic(part) || wanted === ANY) return true;
  return new RegExp(`^${wanted.split(ANY).map(escape).join("[^/]*")}$`).test(part);
}

function matches(route, target) {
  const parts = route.split("/").filter(Boolean);
  const wanted = target.split("/").filter(Boolean);
  const rest = parts.findIndex((p) => /^\[{1,2}\.\.\./.test(p));
  if (rest >= 0) {
    const least = rest + (parts[rest].startsWith("[[") ? 0 : 1);
    return wanted.length >= least && parts.slice(0, rest).every((p, i) => partMatches(p, wanted[i]));
  }
  return parts.length === wanted.length && parts.every((p, i) => partMatches(p, wanted[i]));
}

// Next.js opens the page with the fewest filled-in parts, so a fixed page wins over a dynamic one.
function routesFor(target, routes) {
  const wanted = bare(target);
  if (routes.includes(wanted)) return [wanted];
  const found = routes.filter((r) => matches(r, wanted));
  const dynamic = (r) => r.split("/").filter(isDynamic).length;
  return wanted.includes(ANY) || found.length < 2 ? found : [found.sort((a, b) => dynamic(a) - dynamic(b))[0]];
}

const once = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()];
const brief = ({ file, line, label, target, via }) => ({ file, line, via, ...(label && { label }), target });

// Labels a layout shows, or may show, that lead to more than one place. A button has no address, so its place in the code stands for one.
function sameLabel(layouts, edges, buttons) {
  const clashes = new Map();
  for (const layout of layouts) {
    const byLabel = new Map();
    const add = (label, place, use) => {
      const key = label.toLowerCase();
      if (!byLabel.has(key)) byLabel.set(key, { label, uses: new Map() });
      if (!byLabel.get(key).uses.has(place)) byLabel.get(key).uses.set(place, use);
    };
    edges.filter((e) => e.label && e.from.includes(layout)).forEach((e) => add(e.label, bare(e.target), brief(e)));
    buttons.filter((b) => b.from.includes(layout)).forEach((b) => add(b.label, `button ${b.file}`, { file: b.file, line: b.line, via: "button" }));
    for (const { label, uses } of byLabel.values()) if (uses.size > 1) clashes.set(JSON.stringify([label, [...uses.keys()].sort()]), { label, layout, uses: [...uses.values()] });
  }
  return [...clashes.values()];
}

function stageChecks(funnels, routes, pages, existingExperiences = null) {
  const stages = funnels.flatMap((f) => f.stages.map((s) => ({
    id: `${f.name}/${s.id}`,
    paths: s.paths.filter((p) => p !== ANY),
    hasWalks: s.experiences.length > 0 && (!existingExperiences || s.experiences.every((stem) => existingExperiences.has(stem))),
  })));
  const missing = [];
  const byRoute = new Map();
  for (const stage of stages) for (const p of stage.paths) {
    const [route] = routesFor(p, routes);
    if (!route) missing.push({ stage: stage.id, path: p });
    else byRoute.set(route, [...new Set([...(byRoute.get(route) || []), stage.id])]);
  }
  return {
    byRoute,
    checks: {
      page_without_stage: pages.filter((p) => !p.redirects_to && !byRoute.has(p.route)).map((p) => p.route),
      stage_without_walk: stages.filter((s) => !s.hasWalks).map((s) => s.id),
      stage_path_missing: missing,
    },
  };
}

// source: what readSource returns. funnels: the saved funnel files, or null when none were given.
function buildRouteMap(source, funnels = null, existingExperiences = null) {
  const { pages, layouts, handlers, configured, buttons, hasPublicFile } = source;
  const routes = pages.map((p) => p.route);
  const edges = [];
  const unresolved = [];
  for (const { targets, code, ...link } of source.links) {
    for (const target of targets) {
      if (target.startsWith(ANY)) unresolved.push({ from: link.from, file: link.file, line: link.line, via: link.via, code });
      else if (/^\/(?!\/)/.test(target)) edges.push({ ...link, target, routes: routesFor(target, routes) });
    }
  }
  const answered = (e) => e.routes.length || routesFor(e.target, [...handlers, ...configured]).length || hasPublicFile(bare(e.target));
  const passesOn = new Set(pages.filter((p) => p.redirects_to).map((p) => p.route));
  const reached = new Set(edges.flatMap((e) => e.routes.filter((r) => e.from.some((f) => f !== r))));
  const listed = (keep) => once(edges.filter(keep), (e) => `${e.file}:${e.line} ${bare(e.target)}`).map(brief);
  const shown = edges.filter((e) => e.via === "link" || e.via === "data");
  const stage = funnels && stageChecks(funnels, routes, pages, existingExperiences);
  return {
    gate: source.gate,
    pages: pages.map((p) => ({ ...p, linked_from: [...new Set(edges.filter((e) => e.routes.includes(p.route)).flatMap((e) => e.from).filter((f) => f !== p.route))], ...(stage && { stages: stage.byRoute.get(p.route) || [] }) })),
    layouts, edges, buttons, unresolved: once(unresolved, (u) => `${u.file}:${u.line} ${u.code}`),
    checks: {
      // A page that only passes people on is an old address kept alive, so nothing has to link to it.
      no_way_in: pages.filter((p) => p.route !== "/" && !p.redirects_to && !reached.has(p.route)).map(({ route, file }) => ({ route, file })),
      extra_hop: listed((e) => shown.includes(e) && e.routes.length && e.routes.every((r) => passesOn.has(r))),
      missing_page: listed((e) => !answered(e)),
      new_tab: listed((e) => e.new_tab && e.routes.length),
      same_label: sameLabel(layouts, shown, buttons),
      ...stage?.checks,
    },
  };
}

module.exports = { buildRouteMap, routesFor };
