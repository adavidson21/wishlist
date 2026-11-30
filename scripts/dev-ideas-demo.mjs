// Local demo for gift ideas: Alexis's ideas (with pictures, links, notes, one being bought) for people in the circle,
// plus one from Mike (same household). In-memory database, nothing touches live data.
//   node --no-warnings scripts/dev-ideas-demo.mjs   then open http://localhost:8792/   (?as=mike for Mike)
// Pictures: set DEMO_IMG to a folder of PNGs (served at /demo-img/<name>.png); without it ideas show drawings.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { routes } from "../src/wishlist.js";
import { world, xmasCode } from "../test/harness.mjs";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const IMG = process.env.DEMO_IMG;
const w = world();
const X = xmasCode();
const crew = w.circle("Holiday Crew");
const alexis = w.person("Alexis", { circle: crew });
const mike = w.person("Mike", { circle: crew });
const kendall = w.person("Kendall", { circle: crew });
const richie = w.person("Richie", { circle: crew });
w.household([alexis, mike], "Davidsons");
for (const [t, p] of [["Wool throw blanket", 6800], ["Pour-over coffee set", 4200], ["Running headlamp", 3500]]) w.item(alexis, t, p);
for (const [t, p] of [["Hiking socks", 2400], ["Vinyl record cleaner", 3500]]) w.item(kendall, t, p);

const idea = async (who, author, title, o = {}) => {
  const { id } = await w.api(author, "POST idea/save", { subjectId: who.id, title, price: o.price, note: o.note, url: o.url, bought: o.bought, occasion: o.bought ? X : undefined });
  if (o.img && IMG) w.run("UPDATE private_ideas SET image_url = ?, image_checked_at = ?, price_checked_at = ? WHERE id = ?", `/demo-img/${o.img}.png`, "2026-11-01", "2026-11-01", id);
  else w.run("UPDATE private_ideas SET image_checked_at = ?, price_checked_at = ?, price_est_cents = 0 WHERE id = ?", "2026-11-01", "2026-11-01", id);
  for (const k of ["size", "color", "category", "price_range"]) if (o[k]) try { w.run(`UPDATE private_ideas SET ${k} = ? WHERE id = ?`, o[k], id); } catch {}
  return id;
};
await idea(kendall, alexis, "Brass reading lamp", { price: "89", img: "lamp2", url: "https://www.westelm.com/products/brass-lamp", note: "Her corner by the window is too dark" });
await idea(kendall, alexis, "Wool scarf", { price: "42", img: "scarf", url: "https://www.madewell.com/scarf", note: "Something green, she wears a lot of camel", size: "One size", color: "Forest green" });
await idea(kendall, alexis, "1000 piece puzzle", { price: "24", img: "puzzle", url: "https://www.target.com/p/puzzle", bought: true });
await idea(kendall, alexis, "Pottery class for two", { note: "The studio on Main has Saturday classes", price_range: "50-100", category: "experiences" });
await idea(kendall, alexis, "Matcha starter kit", { price: "38", img: "tea", url: "https://www.amazon.com/dp/matcha" });
await idea(kendall, mike, "Trail running shoes", { price: "130", img: "boots", url: "https://www.rei.com/product/trail", note: "She's a 8.5" });
await idea(richie, alexis, "Chef's knife", { price: "75", img: "knife", url: "https://www.surlatable.com/knife" });
await idea(richie, alexis, "Jazz record", { price: "30", img: "record" });

const people = { alexis, mike, kendall, richie };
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
    let data = IMG && path.startsWith("/demo-img/") ? await readFile(join(IMG, path.slice(10))) : await readFile(join(ROOT, "public", path));
    if (path === "/index.html") data = Buffer.from(String(data).replace("<head>", `<head><script>localStorage.setItem("wishlist-token", "${who.token}");localStorage.setItem("wishlist-budget-tour","1");localStorage.setItem("wishlist-person-tour","1");localStorage.setItem("wishlist-circles-intro","1");</script>`));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(8792, () => console.log(`Ideas demo on http://localhost:8792/#person/${kendall.id}`));
