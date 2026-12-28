// Links by store (src/lib/link-stats.js): one write per new lookup, never who or which link, few-link stores held back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { countLink, linkStats, linkStatsSweep } from "../src/lib/link-stats.js";

test("counts per store and day; remembered answers and category pages don't count; rare stores stay hidden; old days go", async () => {
  const w = world();
  const ok = { site: "target.com", found: true, guessed: false, price: 20, priceGuess: false };
  for (let k = 0; k < 4; k++) await countLink(w.env, ok);
  await countLink(w.env, { ...ok, found: false, guessed: true, price: null });
  await countLink(w.env, { ...ok, cached: true });
  await countLink(w.env, { ...ok, many: true });
  await countLink(w.env, { ...ok, site: "rare.com" });
  await countLink(w.env, null);
  assert.deepEqual((await linkStats(w.env)).map((r) => ({ ...r })), [{ site: "target.com", tries: 5, named: 4, priced: 4 }]);
  assert.equal(w.sql("SELECT * FROM link_stats").length, 2, "one row per store per day");
  w.run("INSERT INTO link_stats (day, site, tries) VALUES ('2020-01-01', 'old.com', 9)");
  await linkStatsSweep(w.env);
  assert.deepEqual(w.sql("SELECT site FROM link_stats ORDER BY site").map((r) => r.site), ["rare.com", "target.com"]);
});

test("looking up a link counts it", async () => {
  const w = world(), real = globalThis.fetch;
  const ann = w.person("Ann", { circle: w.circle() });
  globalThis.fetch = async () => new Response("<title>Fig candle</title>", { headers: { "content-type": "text/html" } });
  try { await w.api(ann, "POST preview", { url: "https://shop.test/p/fig-candle" }); } finally { globalThis.fetch = real; }
  assert.deepEqual(w.sql("SELECT site, tries FROM link_stats").map((r) => ({ ...r })), [{ site: "shop.test", tries: 1 }]);
});
