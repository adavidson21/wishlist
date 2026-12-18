// The app page loads its code as plain (classic) scripts, in order: public/index.html lists them, all sharing one
// global scope, so a function in core.js can call one in budget.js. That only works once every file has loaded.
// Code that runs WHILE a file loads (top-level statements, and the functions they call) may only use names from
// that file or earlier ones. This check fails when it reaches for a later file, and when the service worker's
// offline list (SHELL in public/sw.js) is missing a file the page needs.
import { readFileSync, readdirSync } from "node:fs";
import * as acorn from "acorn";

const root = new URL("../public/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const files = [...html.matchAll(/<script src="\/(js\/[^"]+)"><\/script>/g)].map((m) => m[1]);
let bad = 0;
const fail = (msg) => { console.error(msg); bad++; };

const onDisk = readdirSync(new URL("js/", root)).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`);
for (const f of onDisk) if (!files.includes(f)) fail(`public/${f} isn't loaded by public/index.html`);

const sw = readFileSync(new URL("sw.js", root), "utf8");
for (const f of [...files, "app.css"]) if (!sw.includes(`"/${f}"`)) fail(`SHELL in public/sw.js is missing "/${f}"`);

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

const where = new Map(); // name -> index of the file that declares it
const fns = new Map(); // function name -> its node
const asts = files.map((f, i) => {
  const ast = acorn.parse(readFileSync(new URL(f, root), "utf8"), { ecmaVersion: "latest", sourceType: "script", locations: true });
  for (const s of ast.body) {
    if (s.type === "FunctionDeclaration" || s.type === "ClassDeclaration") {
      if (where.has(s.id.name)) fail(`${s.id.name} is declared in both public/${files[where.get(s.id.name)]} and public/${f}`);
      where.set(s.id.name, i);
      if (s.type === "FunctionDeclaration") fns.set(s.id.name, s);
    }
    if (s.type === "VariableDeclaration") for (const d of s.declarations) {
      for (const n of names(d.id)) {
        if (where.has(n)) fail(`${n} is declared in both public/${files[where.get(n)]} and public/${f}`);
        where.set(n, i);
      }
      if (d.id.type === "Identifier" && d.init && isFn(d.init)) fns.set(d.id.name, d.init);
    }
  }
  return ast;
});

asts.forEach((ast, i) => {
  for (const s of ast.body) {
    if (s.type === "FunctionDeclaration") continue;
    if (s.type === "VariableDeclaration" && s.declarations.every((d) => !d.init || isFn(d.init))) continue;
    const seen = new Set();
    const queue = [...used(s)];
    while (queue.length) {
      const n = queue.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      const at = where.get(n);
      if (at > i) fail(`public/${files[i]}:${s.loc.start.line} runs while the page loads and needs ${n}, which public/${files[at]} declares later. Move one of them.`);
      else if (fns.has(n)) queue.push(...used(fns.get(n), true));
    }
  }
});

if (bad) process.exit(1);
console.log(`App scripts OK (${files.length} files)`);
