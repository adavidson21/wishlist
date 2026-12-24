// The app page's code is ES modules in public/js/: index.html loads app.js, which imports every area, and each file
// imports what it uses from the others. Files import each other in circles (core calls screens, screens call core),
// which is fine for code inside functions, but code that runs WHILE a file loads (top-level statements, and the
// functions they call) may only use a const or let from a file that has already run. This check works out the order
// the browser runs the files in, and fails when load-time code reaches a name that isn't ready yet. Function
// declarations are ready from the start, so it follows their bodies instead. It also fails when a file isn't
// loaded at all, or when the service worker's offline list (SHELL in public/sw.js) is missing one.
import { readFileSync, readdirSync } from "node:fs";
import * as acorn from "acorn";

const root = new URL("../public/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
let bad = 0;
const fail = (msg) => { console.error(msg); bad++; };

const entries = [...html.matchAll(/<script type="module" src="\/(js\/[^"]+)"><\/script>/g)].map((m) => m[1]);
if (entries.length !== 1) fail(`public/index.html should load exactly one module (js/app.js), found ${entries.length}`);
if (/<script src="\/js\//.test(html)) fail("public/index.html loads a file in js/ as a classic script; it's a module now (import it from js/app.js)");

const isFn = (n) => /Function/.test(n.type);
const names = (p, out = []) => {
  if (!p) return out;
  if (p.type === "Identifier") out.push(p.name);
  else if (p.type === "ObjectPattern") p.properties.forEach((q) => names(q.value || q.argument, out));
  else if (p.type === "ArrayPattern") p.elements.forEach((q) => names(q, out));
  else if (p.type === "AssignmentPattern") names(p.left, out);
  else if (p.type === "RestElement") names(p.argument, out);
  return out;
};
// Names a piece of code touches right away (not inside functions it only defines).
function used(node, isBody = false) {
  const out = new Set();
  const visit = (n, top) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((c) => visit(c, false));
    if (!top && isFn(n)) return;
    if (n.type === "Identifier") out.add(n.name);
    if (n.type === "MemberExpression" && !n.computed) return visit(n.object, false);
    if (n.type === "Property" && !n.computed) return visit(n.value, false);
    if (n.type === "MethodDefinition" || n.type === "PropertyDefinition") return n.computed && visit(n.key, false);
    for (const k in n) if (k !== "type" && k !== "start" && k !== "end" && k !== "loc") visit(n[k], false);
  };
  if (isBody) visit(node.body, false); else visit(node, true);
  return out;
}

// Each file: its imports (in order), what it declares, and its load-time statements.
const mods = new Map();
function load(file) {
  if (mods.has(file)) return mods.get(file);
  const m = { file, deps: [], imported: new Map(), decl: new Map(), hoisted: new Set(), fns: new Map(), top: [] };
  mods.set(file, m);
  const ast = acorn.parse(readFileSync(new URL(file, root), "utf8"), { ecmaVersion: "latest", sourceType: "module", locations: true });
  for (let s of ast.body) {
    if (s.type === "ImportDeclaration") {
      if (!s.source.value.startsWith(".")) continue; // a package (lit-html), bundled by the build
      const dep = new URL(s.source.value, new URL(file, root)).href.slice(root.href.length);
      m.deps.push(dep);
      for (const sp of s.specifiers) m.imported.set(sp.local.name, { dep, name: sp.imported?.name ?? sp.local.name });
      continue;
    }
    if (s.type === "ExportNamedDeclaration") { if (!s.declaration) continue; s = s.declaration; }
    if (s.type === "FunctionDeclaration") { m.decl.set(s.id.name, true); m.hoisted.add(s.id.name); m.fns.set(s.id.name, s); continue; }
    if (s.type === "ClassDeclaration") { m.decl.set(s.id.name, true); m.top.push(s); continue; }
    if (s.type === "VariableDeclaration") {
      for (const d of s.declarations) {
        for (const n of names(d.id)) m.decl.set(n, true);
        if (d.id.type === "Identifier" && d.init && isFn(d.init)) m.fns.set(d.id.name, d.init);
      }
      if (s.declarations.every((d) => !d.init || isFn(d.init))) continue;
    }
    m.top.push(s);
  }
  for (const d of m.deps) load(d);
  return m;
}
for (const e of entries) load(e);

const onDisk = readdirSync(new URL("js/", root)).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`);
for (const f of onDisk) if (!mods.has(f)) fail(`public/${f} isn't imported by anything js/app.js loads`);
const sw = readFileSync(new URL("sw.js", root), "utf8");
for (const f of [...mods.keys(), "app.css"]) if (!sw.includes(`"/${f}"`)) fail(`SHELL in public/sw.js is missing "/${f}"`);
// Styles: app.css imports every file in public/css/ (in the order they apply), and each is in the offline list.
const appCss = readFileSync(new URL("app.css", root), "utf8");
for (const f of readdirSync(new URL("css/", root)).filter((n) => n.endsWith(".css"))) {
  if (!appCss.includes(`@import "./css/${f}";`)) fail(`public/app.css doesn't import css/${f}`);
  if (!sw.includes(`"/css/${f}"`)) fail(`SHELL in public/sw.js is missing "/css/${f}"`);
}

// The order the browser runs them: depth first through each file's imports, a file after everything it imports
// (a file already on the way is skipped, which is how circles are broken).
const ran = new Map(); // file -> position it ran in
const onTheWay = new Set();
function run(file) {
  if (ran.has(file) || onTheWay.has(file)) return;
  onTheWay.add(file);
  for (const d of mods.get(file).deps) run(d);
  onTheWay.delete(file);
  // Everything this file's load-time code touches must be ready by now.
  const m = mods.get(file);
  for (const s of m.top) {
    const seen = new Set();
    const queue = [...used(s)].map((name) => ({ file, name }));
    while (queue.length) {
      let { file: f, name } = queue.pop();
      // Follow imports to the file that declares the name.
      for (let hop = 0; hop < 20 && !mods.get(f).decl.has(name) && mods.get(f).imported.has(name); hop++) ({ dep: f, name } = mods.get(f).imported.get(name));
      const key = `${f}:${name}`;
      const owner = mods.get(f);
      if (seen.has(key) || !owner.decl.has(name)) continue; // a global (document, GIFT_CARDS) or a local
      seen.add(key);
      if (f !== file && !owner.hoisted.has(name) && !ran.has(f)) {
        fail(`public/${file}:${s.loc.start.line} runs while the page loads and needs ${name} from public/${f}, which hasn't run yet. Move ${name} to a file that runs earlier (js/base.js imports nothing, so it always runs first), or use it inside a function.`);
      }
      if (owner.fns.has(name)) queue.push(...[...used(owner.fns.get(name), true)].map((n) => ({ file: f, name: n })));
    }
  }
  ran.set(file, ran.size);
}
for (const e of entries) run(e);

if (bad) process.exit(1);
console.log(`App modules OK (${mods.size} files, run order: ${[...ran.keys()].map((f) => f.slice(3, -3)).join(", ")})`);
