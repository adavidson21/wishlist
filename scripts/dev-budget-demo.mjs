// Local demo for trying the Budget tab without a real account: the real API (src/wishlist.js) on an in-memory
// database (test/harness.mjs), seeded with a small family, plus the built app from dist/ (npm run build first). Nothing touches live data.
//   node --no-warnings scripts/dev-budget-demo.mjs   then open http://localhost:8790/#budget
// The page signs in as Alexis automatically (?as=<name> picks someone else).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { routes } from "../src/wishlist.js";
import { world, xmasCode } from "../test/harness.mjs";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");

const w = world();
const X = xmasCode();
const crew = w.circle("Holiday Crew");
const alexis = w.person("Alexis", { circle: crew });
const mike = w.person("Mike", { circle: crew });
const maria = w.person("Maria", { circle: crew });
const nolan = w.person("Nolan", { circle: crew });
const richie = w.person("Richie", { circle: crew, birthday: "12-14" });
const emily = w.person("Emily", { circle: crew });
const olivia = w.person("Olivia", { circle: crew, birthday: "01-20" });
w.household([alexis, mike], "Davidsons");
w.household([maria, nolan]);
// Three in one household with one Christmas budget (not split): editing one of them from their list picks
// just them or the whole household.
const kendall = w.person("Kendall", { circle: crew });
const sofia = w.person("Sofia", { circle: crew });
const vinny = w.person("Vinny", { circle: crew });
w.household([kendall, sofia, vinny]);
const grandma = w.person("Grandma", { circle: crew, managedBy: alexis });
const { id: leeId } = await w.api(alexis, "POST managed/add", { name: "Mrs. Lee", justMe: true });
const lee = { id: leeId, name: "Mrs. Lee" };

// Budgets (shared with Mike for people outside the household).
const budget = (who, amount, occasion = X) => w.api(alexis, "POST budget", { subjectId: who.id, amount, occasion });
await budget(richie, "100");
await budget(emily, "60");
await budget(grandma, "60");
await budget(olivia, "40");
await budget(lee, "20");
await budget(kendall, "100");
await w.api(alexis, "POST budget/split", { subjectId: maria.id, occasion: X, on: true });
await budget(maria, "60");
await budget(nolan, "60");
// Kendall's household sheet: gifts for one of them, and one for all three.
await w.api(alexis, "POST idea/save", { subjectId: sofia.id, title: "Pottery mug", price: "30", bought: true, occasion: X });
await w.api(alexis, "POST idea/save", { subjectId: vinny.id, title: "Board game night kit", price: "45", bought: true, occasion: X });
await w.api(alexis, "POST idea/save", { subjectId: sofia.id, title: "Wireless earbuds", price: "60" });

// Wishes and purchases.
for (const [who, t, p] of [[richie, "Coffee grinder", 4500], [richie, "Hiking boots", 12000], [richie, "Grill tongs", 1800], [emily, "Yoga mat", 3000], [emily, "Novel", 1800],
  [maria, "Cozy socks", 1500], [nolan, "Lego set", 4000]]) w.item(who, t, p);
w.buy(alexis, w.item(richie, "Wireless speaker", 6000));
w.item(alexis, "Cozy blanket", 5000);
w.item(alexis, "Running shoes", 12000);
const art = w.item(olivia, "Art set", 4000);
w.buy(alexis, art);
w.run("UPDATE claims SET status = 'wrapped', stash = 'Hall closet' WHERE item_id = ?", art);
const scarf = w.item(grandma, "Wool scarf", null);
w.run("UPDATE items SET price_range = '25-50' WHERE id = ?", scarf);
w.buy(mike, scarf);
w.run("UPDATE claims SET status = 'home', stash = 'Trunk of the car' WHERE item_id = ?", scarf);
await w.api(alexis, "POST idea/save", { subjectId: lee.id, title: "Candle", price: "15", bought: true, occasion: X });
await w.api(alexis, "POST idea/save", { subjectId: richie.id, title: "Smoker wood chips", price: "25" });
await w.api(alexis, "POST idea/save", { subjectId: emily.id, title: "Pottery class", price: "65" });
await w.api(alexis, "POST idea/save", { subjectId: nolan.id, title: "Dinosaur book", price: "18" });
await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Cozy reading lamp", price: "40", note: "She keeps saying her corner is too dark" });
// Gift cards to pick up at the store (planned, not bought yet). Mike planned Richie's, so it shows as his plan.
await w.api(alexis, "POST idea/save", { subjectId: emily.id, title: "Target gift card", price: "25" });
await w.api(alexis, "POST idea/save", { subjectId: nolan.id, title: "Target gift card", price: "25" });
await w.api(alexis, "POST idea/save", { subjectId: lee.id, title: "Starbucks gift card", price: "15" });
await w.api(mike, "POST idea/save", { subjectId: richie.id, title: "Amazon gift card", price: "20" });
await w.api(alexis, "POST done", { subjectIds: [olivia.id], occasion: X, done: true });
// Follow-along details for the To do tab: one late order, one shipped with tracking, one arriving soon.
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const mug = (await w.api(alexis, "GET tracker")).people.flatMap((p) => p.occasions.flatMap((o) => o.purchases)).find((x) => x.title === "Pottery mug");
if (mug) await w.api(alexis, "POST purchase/progress", { kind: "idea", id: mug.id, occasion: X, arrivesOn: inDays(-3) });
const kit = (await w.api(alexis, "GET tracker")).people.flatMap((p) => p.occasions.flatMap((o) => o.purchases)).find((x) => x.title === "Board game night kit");
if (kit) await w.api(alexis, "POST purchase/progress", { kind: "idea", id: kit.id, occasion: X, status: "shipped", arrivesOn: inDays(1), trackUrl: "https://example.com/track/123" });
const candle = (await w.api(alexis, "GET tracker")).people.flatMap((p) => p.occasions.flatMap((o) => o.purchases)).find((x) => x.title === "Candle");
if (candle) await w.api(alexis, "POST purchase/progress", { kind: "idea", id: candle.id, occasion: X, arrivesOn: inDays(4) });

// Last Christmas: budgets and what was given (gift history).
const last = X - 10000;
for (const [who, c] of [[richie, 9000], [emily, 5000], [grandma, 6000], [olivia, 4000]]) {
  w.run("INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at) VALUES ((SELECT household_id FROM members WHERE id = ?), ?, ?, ?, ?, ?)",
    alexis.id, `m:${who.id}`, last, c, alexis.id, "2025-11-20T00:00:00Z");
}
let g = 0;
for (const [who, t, c] of [[richie, "Fleece jacket", 8500], [emily, "Candle set", 4200], [grandma, "Photo book", 5500], [olivia, "Paint kit", 3800], [maria, "Mug", 2000], [nolan, "Puzzle", 2500],
  [kendall, "Throw blanket", 4500], [sofia, "Watercolor set", 3200], [vinny, "Card game", 1800]]) {
  w.run("INSERT INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, spent_cents, created_at) VALUES (?, ?, ?, 'idea', ?, ?, ?, ?)",
    alexis.id, who.id, last, `hist${++g}`, t, c, "2025-12-20T00:00:00Z");
}

// Sam is in no circle and shops for two people on their own (My people is their home page): ?as=sam
const sam = w.person("Sam");
for (const n of ["Coach Diaz", "Ms. Park"]) await w.api(sam, "POST managed/add", { name: n, justMe: true });

const people = { alexis, mike, maria, richie, sam };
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
    let data = await readFile(join(ROOT, "dist", path));
    if (path === "/index.html") data = Buffer.from(String(data).replace("<head>", `<head><script>localStorage.setItem("wishlist-token", "${who.token}");localStorage.setItem("wishlist-budget-tour","1");</script>`));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(8790, () => console.log("Budget demo on http://localhost:8790/#budget"));
