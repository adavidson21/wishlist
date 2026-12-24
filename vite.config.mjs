// Builds the app page for deploy (npm run build, run by wrangler before every deploy and upload): public/ -> dist/.
// index.html's module (js/app.js and everything it imports) and app.css are bundled into dist/assets/ with a
// content hash in each name, so a changed file always gets a new URL (src/worker.js lets browsers keep them for a
// year). Every other file in public/ is copied as it is. Tests and the local dev scripts still serve public/ as it
// is, since the browser runs the modules natively; the browser tests run against dist/ (npm run test:browser).
import { defineConfig } from "vite";
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const ROOT = new URL("./public/", import.meta.url).pathname;
const OUT = new URL("./dist/", import.meta.url).pathname;
// Built from public/ by Vite itself; everything else is copied.
const BUILT = new Set(["index.html", "app.css", "css", "js"]);

// After the build: copy the other files, then point the service worker's offline list (SHELL) at the built files
// and name its cache after them, so a new build replaces the old offline copy.
const finish = {
  name: "hints-finish",
  apply: "build",
  closeBundle() {
    for (const f of readdirSync(ROOT)) if (!BUILT.has(f)) cpSync(join(ROOT, f), join(OUT, f), { recursive: true });
    // What the built page loads: its script, styles and preloaded fonts (not every font weight, not source maps).
    const page = readFileSync(join(OUT, "index.html"), "utf8");
    const built = [...new Set([...page.matchAll(/"(\/assets\/[^"]+)"/g)].map((m) => m[1]))].sort();
    const sw = readFileSync(join(OUT, "sw.js"), "utf8");
    const shell = /const SHELL = (\[[^\]]*\]);/.exec(sw);
    if (!shell) throw new Error("public/sw.js has no SHELL list");
    // The rest of the list, minus what the build replaced (app.css and css/, js/, and brand files now bundled into assets/).
    const keep = JSON.parse(shell[1]).filter((p) => p !== "/app.css" && !p.startsWith("/css/") && !p.startsWith("/js/") && (!p.startsWith("/brand/") || page.includes(`"${p}"`)));
    const files = [...keep, ...built];
    const v = createHash("sha256").update(files.join("\n") + page).digest("hex").slice(0, 10);
    const out = sw.replace(shell[0], `const SHELL = ${JSON.stringify(files)};`).replace(/const CACHE = "wishlist-[^"]*";/, `const CACHE = "wishlist-${v}";`);
    if (out === sw || !out.includes(`wishlist-${v}`)) throw new Error("couldn't rewrite SHELL and CACHE in dist/sw.js");
    writeFileSync(join(OUT, "sw.js"), out);
  },
};

export default defineConfig({
  root: ROOT,
  publicDir: false,
  logLevel: "warn",
  // One bundle of about 175 KB gzipped, the same code the page already loaded as 12 files.
  build: { outDir: OUT, emptyOutDir: true, assetsDir: "assets", target: "es2022", sourcemap: true, chunkSizeWarningLimit: 800 },
  plugins: [finish],
});
