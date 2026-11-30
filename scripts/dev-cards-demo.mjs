// Local demo for checking wish card and gift card sizes with messy real-world data (long names, no price, notes,
// size/color, store links, bought, Maybe). In-memory database, nothing touches live data.
//   node --no-warnings scripts/dev-cards-demo.mjs   then open http://localhost:8791/  (?as=richie for someone else)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { routes } from "../src/wishlist.js";
import { world } from "../test/harness.mjs";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const w = world();
const crew = w.circle("Holiday Crew");
const alexis = w.person("Alexis", { circle: crew });
const richie = w.person("Richie", { circle: crew });

const WISHES = [
  ["Columbia Women's Minx Shorty IV Boot", 12000, { url: "https://www.columbia.com/x", brand: "Columbia", size: "8.5", color: "Dark Stone, Fig (White)", category: "shoes", price_auto: 2 }],
  ["Coffee grinder", 4500, { url: "https://www.amazon.com/dp/x", brand: "Baratza", notes: "The burr one, not blade" }],
  ["Fuzzy socks", null, {}],
  ["Le Creuset Signature Enameled Cast Iron Round Dutch Oven, 5.5 Qt, Cerise", 41995, { url: "https://www.williams-sonoma.com/x", size: "5.5 qt", color: "Cerise", category: "home" }],
  ["Book", 1800, { notes: "Anything by Tana French. I have read In the Woods and The Likeness already so not those two please, thanks!" }],
  ["Hiking boots", 12000, { url: "https://www.rei.com/x", size: "8.5 wide", color: "Brown", priority: "must" }],
  ["Candle", null, { price_range: "25-50" }],
  ["Spa day gift certificate for a massage and facial at the place downtown", 15000, {}],
  ["Lego Botanical Orchid", 4999, { url: "https://www.lego.com/x", category: "toys" }],
  ["Yoga mat", 3000, { color: "Sage green" }],
  ["AirPods Pro (2nd generation) with MagSafe Charging Case USB-C", 24900, { url: "https://www.apple.com/x", brand: "Apple" }],
];
const mk = (who) => WISHES.map(([t, p, o]) => {
  const i = w.item(who, t, p);
  for (const [k, v] of Object.entries(o)) w.run(`UPDATE items SET ${k} = ? WHERE id = ?`, v, i);
  return i;
});
mk(alexis);
const rich = mk(richie);
w.buy(alexis, rich[1]);
w.buy(alexis, rich[4]);
const d1 = w.item(alexis, "Weighted blanket maybe? Not sure yet", 9000);
w.run("UPDATE items SET draft = 1 WHERE id = ?", d1);
for (const who of [alexis, richie]) for (const b of ["target", "starbucks", "amex", "amazon", "ulta", "cheesecakefactory"])
  w.run("INSERT INTO gift_cards (member_id, brand, created_at) VALUES (?, ?, ?)", who.id, b, "2026-11-01T00:00:00Z");

const people = { alexis, richie };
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
  const who = people[url.searchParams.get("as")] || alexis;
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  try {
    let data = await readFile(join(ROOT, "public", path));
    if (path === "/index.html") data = Buffer.from(String(data).replace("<head>", `<head><script>localStorage.setItem("wishlist-token", "${who.token}");</script>`));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(8791, () => console.log("Cards demo on http://localhost:8791/"));
