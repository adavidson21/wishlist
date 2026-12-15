// Local demo for Settings > People you look after, Ask for wishes and the Add sheet: Alexis runs the circle, looks
// after Kendall (a kid), Grandma Jo (empty list) and Mr Lee (just her), and helps with Richie's dad.
// In-memory database, nothing touches live data.
//   node --no-warnings scripts/dev-looked-demo.mjs   then open http://localhost:8796/#settings/looked
//   ?as=mike signs in as Mike instead (Grandma Jo's page shows Ask Alexis for wishes).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { routes } from "../src/wishlist.js";
import { world } from "../test/harness.mjs";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const w = world();
const fam = w.circle("Family");
const alexis = w.person("Alexis", { circle: fam });
const mike = w.person("Mike", { circle: fam });
const richie = w.person("Richie", { circle: fam });
const kendall = w.person("Kendall", { circle: fam, managedBy: alexis, birthday: "04-12" });
w.household([alexis, mike, kendall]);
const jo = w.person("Grandma Jo", { circle: fam, managedBy: alexis });
const dave = w.person("Dave", { circle: fam, managedBy: richie });
const lee = w.person("Mr Lee", { managedBy: alexis });
w.run("UPDATE members SET is_kid = 1 WHERE id = ?", kendall.id);
w.run("UPDATE members SET just_me = 1 WHERE id = ?", lee.id);
w.run("UPDATE members SET claim_hash = 'x' WHERE id = ?", dave.id);
for (const n of ["Aunt Maria", "Sam", "Priya"]) w.person(n, { circle: fam });
for (const [t, p] of [["Lego Friends treehouse", 4999], ["Art easel", 3500], ["Pink rain boots", 2800]]) w.item(kendall, t, p);
w.item(dave, "Fishing reel", 6000);
w.run("UPDATE items SET created_at = '2025-02-01T00:00:00Z', updated_at = '2025-02-01T00:00:00Z' WHERE owner_id = ?", dave.id);
w.item(lee, "Coffee gift card", 2500);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".json": "application/json" };
createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const handler = routes[url.pathname];
    if (!handler) { res.writeHead(404, { "content-type": "application/json" }); return res.end('{"error":"No such route"}'); }
    const r = new Request(`https://hints.test${url.pathname}${url.search}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.9" }, body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
    try {
      const out = await handler(r, w.env, { waitUntil() {} });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer()));
    } catch (e) { console.error(e); res.writeHead(500); return res.end("{}"); }
  }
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  try {
    let data = await readFile(join(ROOT, "public", path));
    if (path === "/index.html") data = Buffer.from(String(data).replace("<head>", `<head><script>localStorage.setItem("wishlist-token", location.search.includes("as=mike") ? "${mike.token}" : "${alexis.token}");</script>`));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(8796, () => console.log(`Looked-after demo on http://localhost:8796/#settings/looked (Grandma Jo: #person/${jo.id})`));
