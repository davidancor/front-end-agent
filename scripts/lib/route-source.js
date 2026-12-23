// Reads the routes and links of a Next.js App Router repo from its source. Never runs the app and never writes to it.
// Uses the TypeScript in this plugin, because the repo under review can hold a version with no parser API.
// Only code that a page, layout, route handler, or gate reaches is read, one declaration at a time, so an unused
// component adds no links. A part of an address that only exists at run time becomes "*".
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ANY = "*";
const MAX_TEXTS = 16;
const MAX_DEPTH = 8;
const CODE = /\.[jt]sx?$/;
const SCREEN_FILES = /^(page|layout|template|default|error|not-found|loading|global-error)\.[jt]sx?$/;
const HANDLER = /^route\.[jt]sx?$/;

function walkFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") || e.name === "node_modules") return [];
    const file = path.join(dir, e.name);
    return e.isDirectory() ? walkFiles(file) : [file];
  });
}

const first = (root, names) => names.map((n) => path.join(root, n)).find((f) => fs.existsSync(f));

function layoutOf(root) {
  const app = first(root, ["app", "src/app"]);
  const entries = app ? walkFiles(app).filter((f) => SCREEN_FILES.test(path.basename(f)) || HANDLER.test(path.basename(f))) : [];
  if (!entries.some((f) => path.basename(f).startsWith("page."))) throw new Error(`${root} has no Next.js app folder with a page in it. route-map.js reads the App Router only.`);
  const base = path.dirname(app);
  const gate = first(base, ["proxy.ts", "proxy.js", "middleware.ts", "middleware.js"]);
  return { app, entries, gate, config: first(root, ["next.config.ts", "next.config.js", "next.config.mjs"]) };
}

// Folders in (brackets) group files and @folders are slots. Neither shows in the address.
function routeOf(app, file) {
  const parts = path.relative(app, path.dirname(file)).split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@"));
  return "/" + parts.join("/");
}

function openProgram(root, files) {
  const config = first(root, ["tsconfig.json", "jsconfig.json"]);
  const read = config ? ts.readConfigFile(config, ts.sys.readFile).config || {} : {};
  const { baseUrl, paths } = read.compilerOptions || {};
  const options = {
    allowJs: true, noLib: true, noEmit: true, types: [], jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true,
    ...(baseUrl && { baseUrl: path.resolve(root, baseUrl) }), ...(paths && { paths, pathsBasePath: root }),
  };
  const host = ts.createCompilerHost(options, true);
  const cache = ts.createModuleResolutionCache(root, (f) => f, options);
  host.resolveModuleNameLiterals = (names, from) => names.map((name) => {
    const found = ts.resolveModuleName(name.text, from, options, host, cache).resolvedModule;
    return { resolvedModule: found && !found.isExternalLibraryImport && CODE.test(found.resolvedFileName) ? found : undefined };
  });
  return ts.createProgram(files, options, host);
}

function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isAwaitExpression(node))) node = node.expression;
  return node;
}

const isFunction = (n) => n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n));

// Every value a function can return, without looking into the functions inside it.
function returnsOf(fn) {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const found = [];
  (function visit(n) {
    if (isFunction(n)) return;
    if (ts.isReturnStatement(n) && n.expression) found.push(n.expression);
    ts.forEachChild(n, visit);
  })(fn.body);
  return found;
}

function makeReader(checker) {
  const declarationOf = (id) => {
    let symbol = ts.isShorthandPropertyAssignment(id.parent) ? checker.getShorthandAssignmentValueSymbol(id.parent) : checker.getSymbolAtLocation(id);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.declarations || [];
  };
  const valueOf = (node) => {
    node = unwrap(node);
    if (!node || !ts.isIdentifier(node)) return node;
    const [d] = declarationOf(node);
    if (d && ts.isFunctionDeclaration(d)) return d;
    return d && ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && d.initializer && d.parent.flags & ts.NodeFlags.Const ? unwrap(d.initializer) : null;
  };
  const join = (a, b) => a.flatMap((x) => b.map((y) => x + y));

  // Every text the expression can be. "*" stands for a part known only at run time. An empty list means no text at all.
  function texts(raw, depth = 0) {
    const node = unwrap(raw);
    const next = (n) => texts(n, depth + 1);
    const all = () => {
      if (!node || depth > MAX_DEPTH) return [ANY];
      if (ts.isStringLiteralLike(node)) return [node.text];
      if (ts.isTemplateExpression(node)) return node.templateSpans.reduce((sum, s) => join(join(sum, next(s.expression)), [s.literal.text]), [node.head.text]);
      if (ts.isConditionalExpression(node)) return [...next(node.whenTrue), ...next(node.whenFalse)];
      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        if (op === ts.SyntaxKind.PlusToken) return join(next(node.left), next(node.right));
        if (op === ts.SyntaxKind.AmpersandAmpersandToken) return next(node.right);
        if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return [...next(node.left), ...next(node.right)];
      }
      if (node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword || (ts.isIdentifier(node) && node.text === "undefined")) return [];
      if (ts.isIdentifier(node)) {
        const value = valueOf(node);
        return value && !isFunction(value) ? next(value) : [ANY];
      }
      if (ts.isPropertyAccessExpression(node)) {
        const object = valueOf(node.expression);
        const property = object && ts.isObjectLiteralExpression(object) && object.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === node.name.text);
        return property ? next(property.initializer) : [ANY];
      }
      if (ts.isNewExpression(node) && node.expression.getText() === "URL" && node.arguments?.length) return next(node.arguments[0]);
      if (ts.isCallExpression(node)) {
        const fn = valueOf(node.expression);
        const returned = isFunction(fn) ? returnsOf(fn) : [];
        return returned.length ? returned.flatMap(next) : [ANY];
      }
      return [ANY];
    };
    const found = [...new Set(all().map((t) => t.replace(/\*+/g, ANY)))];
    return found.length > MAX_TEXTS ? [ANY] : found;
  }
  return { declarationOf, valueOf, texts };
}

const importedFrom = (id, names) => {
  const spec = id.getSourceFile().statements.filter(ts.isImportDeclaration).find((s) => names.includes(s.moduleSpecifier.text)
    && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && s.importClause.namedBindings.elements.some((e) => e.name.text === id.text));
  return Boolean(spec);
};

// The words a person sees on a control. aria-label counts only when there are none.
function labelOf(element, attrs, texts) {
  const words = [];
  const add = (node) => {
    if (ts.isJsxText(node)) words.push(node.text);
    else if (ts.isJsxExpression(node) && node.expression) {
      const known = texts(node.expression);
      if (known.length === 1 && !known[0].includes(ANY)) words.push(known[0]);
    } else if (ts.isJsxElement(node) || ts.isJsxFragment(node)) node.children.forEach(add);
  };
  if (ts.isJsxOpeningElement(element)) element.parent.children.forEach(add);
  const seen = words.join(" ").replace(/\s+/g, " ").trim();
  if (seen) return seen.slice(0, 80);
  const aria = attrs["aria-label"] || attrs.label;
  const known = aria ? texts(aria) : [];
  return known.length === 1 && known[0] !== ANY ? known[0].slice(0, 80) : "";
}

function attributesOf(element) {
  const pairs = element.attributes.properties.filter((p) => ts.isJsxAttribute(p) && p.initializer)
    .map((p) => [p.name.getText(), ts.isJsxExpression(p.initializer) ? p.initializer.expression : p.initializer]);
  return Object.fromEntries(pairs.filter(([, value]) => value));
}

const NOT_LINKS = new Set(["link", "use", "image", "feImage"]);
const LABELS = ["name", "label", "title"];

// What one node sends a person to, as { via, target, label, new_tab } with `target` still an expression.
function sendsTo(node, reader) {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    const attrs = attributesOf(node);
    if (!attrs.href || NOT_LINKS.has(node.tagName.getText())) return null;
    return { via: "link", target: attrs.href, label: labelOf(node, attrs, reader.texts), new_tab: Boolean(attrs.target) && reader.texts(attrs.target).includes("_blank") };
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    if (ts.isIdentifier(callee) && importedFrom(callee, ["next/navigation"]) && /^(permanentR|r)edirect$/.test(callee.text)) return { via: "redirect", target: node.arguments[0] };
    if (!ts.isPropertyAccessExpression(callee)) return null;
    const owner = callee.expression.getText();
    if (callee.name.text === "redirect" && /^(Next)?Response$/.test(owner)) return { via: "redirect", target: node.arguments[0] };
    if (/^(push|replace)$/.test(callee.name.text)) {
      const value = reader.valueOf(callee.expression);
      if (value && ts.isCallExpression(value) && value.expression.getText() === "useRouter") return { via: "push", target: node.arguments[0] };
    }
    if (/^(assign|replace)$/.test(callee.name.text) && /(^|\.)location$/.test(owner)) return { via: "push", target: node.arguments[0] };
    return null;
  }
  // Data a component may turn into a link: { name, href } and [name, "/path"].
  if (ts.isObjectLiteralExpression(node)) {
    const get = (names) => node.properties.find((p) => ts.isPropertyAssignment(p) && names.includes(p.name.getText()))?.initializer;
    const target = get(["href"]);
    if (!target) return null;
    const label = get(LABELS);
    return { via: "data", target, label: label ? reader.texts(label).filter((t) => !t.includes(ANY))[0] : "" };
  }
  if (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && node.elements.every((e) => ts.isStringLiteralLike(e))) {
    const [name, href] = node.elements;
    if (href.text.startsWith("/") && !name.text.startsWith("/")) return { via: "data", target: href, label: name.text };
  }
  return null;
}

// The part of a file one declaration owns: a top-level function, class, or variable.
function ownerOf(node) {
  let own = node;
  while (own.parent && !ts.isSourceFile(own.parent)) {
    if (ts.isVariableDeclaration(own) && ts.isSourceFile(own.parent.parent.parent)) return own;
    own = own.parent;
  }
  return own;
}

function readSource(root) {
  const { app, entries, gate, config } = layoutOf(root);
  const program = openProgram(root, [...entries, ...(gate ? [gate] : []), ...(config ? [config] : [])]);
  const checker = program.getTypeChecker();
  const reader = makeReader(checker);
  const rel = (file) => path.relative(root, file).split(path.sep).join("/");
  const place = (node) => {
    const file = node.getSourceFile();
    return { file: rel(file.fileName), line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1 };
  };
  const exportsOf = (source) => {
    const symbol = checker.getSymbolAtLocation(source);
    return symbol ? checker.getExportsOfModule(symbol).flatMap((s) => (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s).declarations || []) : [];
  };

  const read = new Map();
  // What one declaration holds: where it sends people, its buttons, whether it draws anything, and what else it uses.
  function contentsOf(owner) {
    if (read.has(owner)) return read.get(owner);
    const own = { sends: [], buttons: [], draws: false, uses: new Set() };
    read.set(owner, own);
    const use = (declarations) => declarations.forEach((d) => {
      if (ts.isSourceFile(d)) return exportsOf(d).forEach((e) => own.uses.add(ownerOf(e)));
      const target = ownerOf(d);
      if (target !== owner && !ts.isImportDeclaration(target)) own.uses.add(target);
    });
    (function visit(n) {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
      if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
      const sent = sendsTo(n, reader);
      if (sent?.target) own.sends.push({ ...sent, node: n });
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        own.draws = true;
        const attrs = attributesOf(n);
        const label = /(^|\.)(button|[A-Z]\w*Button)$/i.test(n.tagName.getText()) && !attrs.href ? labelOf(n, attrs, reader.texts) : "";
        if (label) own.buttons.push({ label, ...place(n) });
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0]) {
        const symbol = checker.getSymbolAtLocation(n.arguments[0]);
        use(symbol?.declarations || []);
      }
      if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n) && !ts.isJsxAttribute(n.parent)) use(reader.declarationOf(n));
      ts.forEachChild(n, visit);
    })(owner);
    return own;
  }

  function reachedFrom(file) {
    const source = program.getSourceFile(file);
    const seen = new Set(exportsOf(source).map(ownerOf));
    for (const owner of seen) contentsOf(owner).uses.forEach((next) => seen.add(next));
    return seen;
  }

  // A page that draws nothing and returns nothing, and whose code redirects, only passes people on.
  function onlyRedirects(file, reached) {
    const main = exportsOf(program.getSourceFile(file)).map((d) => (ts.isExportAssignment(d) ? reader.valueOf(d.expression) : d)).find((d) => isFunction(d)
      && (ts.isArrowFunction(d) || ts.isFunctionExpression(d) || d.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)));
    if (!main || returnsOf(main).length || contentsOf(ownerOf(main)).draws) return null;
    const targets = [...reached].flatMap((o) => contentsOf(o).sends).filter((s) => s.via === "redirect").flatMap((s) => reader.texts(s.target));
    return targets.length ? [...new Set(targets)] : null;
  }

  const pages = [];
  const layouts = [];
  const handlers = [];
  const sources = new Map();
  const buttons = new Map();
  for (const file of [...entries, ...(gate ? [gate] : [])]) {
    const name = path.basename(file);
    const route = file === gate ? null : routeOf(app, file);
    const isPage = name.startsWith("page.");
    const from = isPage || HANDLER.test(name) ? route : rel(file);
    const reached = reachedFrom(file);
    if (isPage) {
      const passes = onlyRedirects(file, reached);
      pages.push({ route, file: rel(file), ...(passes && { redirects_to: passes }) });
    } else if (HANDLER.test(name)) handlers.push(route);
    else if (/^(layout|template)\./.test(name)) layouts.push(rel(file));
    for (const owner of reached) {
      for (const send of contentsOf(owner).sends) sources.set(send.node, { send, from: [...(sources.get(send.node)?.from || []), from] });
      for (const button of contentsOf(owner).buttons) buttons.set(button, [...(buttons.get(button) || []), from]);
    }
  }

  // Addresses next.config answers itself, so a link to one is not a missing page.
  const configured = [];
  if (config) (function visit(n) {
    if (ts.isPropertyAssignment(n) && n.name.getText() === "source") configured.push(...reader.texts(n.initializer));
    ts.forEachChild(n, visit);
  })(program.getSourceFile(config));

  const links = [...sources.values()].map(({ send, from }) => ({
    from: [...new Set(from)], ...place(send.node), via: send.via, label: send.label || "", new_tab: Boolean(send.new_tab),
    code: send.target.getText().replace(/\s+/g, " ").slice(0, 120), targets: reader.texts(send.target),
  }));
  return {
    gate: gate ? rel(gate) : null, pages: pages.sort((a, b) => a.route.localeCompare(b.route)), layouts: layouts.sort(), handlers, configured, links,
    buttons: [...buttons].map(([b, from]) => ({ ...b, from: [...new Set(from)] })),
    hasPublicFile: (target) => fs.existsSync(path.join(root, "public", target)),
  };
}

module.exports = { readSource, ANY };
