// Local demo for the Edit wish sheet: Alexis has a few wishes with different details filled in.
// In-memory database, nothing touches live data.
//   node --no-warnings scripts/dev-edit-demo.mjs   then open http://localhost:8794/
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
const kendall = w.person("Kendall", { circle: fam, managedBy: alexis });
w.household([alexis, mike, kendall]);
const friends = w.circle("Friends");
w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", friends, alexis.id, new Date().toISOString());
for (const n of ["Grandma Jo", "Richie", "Sam"]) w.person(n, { circle: fam });
// A specific thing with a link, brand, size, color and notes.
const boots = w.item(alexis, "Chelsea boots", 14999);
w.run("UPDATE items SET url = ?, brand = ?, size = ?, color = ?, notes = ?, category = ?, priority = 'must' WHERE id = ?",
  "https://example.com/boots", "Blundstone", "8", "Rustic brown", "Half size up if they run small", "shoes", boots);
// An idea with a price range.
const socks = w.item(alexis, "Cozy wool socks", null);
w.run("UPDATE items SET price_range = 'u25', flex = 'similar', category = 'clothing' WHERE id = ?", socks);
w.item(alexis, "Pasta maker", 7900);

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
    if (path === "/index.html") data = Buffer.from(String(data).replace("<head>", `<head><script>localStorage.setItem("wishlist-token", "${alexis.token}");</script>`));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(8794, () => console.log("Edit demo on http://localhost:8794/"));
