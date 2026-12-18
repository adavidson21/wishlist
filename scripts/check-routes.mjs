// Fails when two API handlers share a route key ("POST claim" twice). In an object literal the later one
// silently replaces the earlier, so this is otherwise invisible until something breaks in the app.
// The routes live in src/api/*.js and src/wishlist.js spreads them into one object, where a repeat across files
// would silently win the same way.
import { readFileSync, readdirSync } from "node:fs";
const dir = new URL("../src/api/", import.meta.url);
const seen = new Map();
let bad = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".js")).sort()) {
  readFileSync(new URL(f, dir), "utf8").split("\n").forEach((line, i) => {
    const m = line.match(/^ {2}async "((?:GET|POST) [^"]+)"\(/);
    if (!m) return;
    const at = `src/api/${f}:${i + 1}`;
    if (seen.has(m[1])) { console.error(`Duplicate route "${m[1]}" at ${seen.get(m[1])} and ${at}`); bad++; }
    else seen.set(m[1], at);
  });
}
if (bad) process.exit(1);
console.log(`Routes OK (${seen.size})`);
