// Counts of how often each store's links could be read (link_stats, migration 0074), for /admin. Never who or which link.
const DAY = 86_400_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// Fewer than this and a store isn't listed: one odd store name could hint at a gift someone is looking for.
const MIN_TRIES = 5;

// p: what previewLink answered. A remembered answer or a page of many things says nothing new about the store.
export async function countLink(env, p) {
  if (!p || p.cached || p.many || !p.site) return;
  const named = p.found && !p.guessed ? 1 : 0;
  await env.DB.prepare(
    `INSERT INTO link_stats (day, site, tries, named, priced) VALUES (?, ?, 1, ?, ?)
      ON CONFLICT (day, site) DO UPDATE SET tries = tries + 1, named = named + excluded.named, priced = priced + excluded.priced`,
  ).bind(dayOf(Date.now()), String(p.site).slice(0, 100), named, named && p.price != null && !p.priceGuess ? 1 : 0).run().catch((e) => console.error("link stats", e));
}
export const linkStats = (env) => env.DB.prepare(
  "SELECT site, SUM(tries) AS tries, SUM(named) AS named, SUM(priced) AS priced FROM link_stats WHERE day >= ? GROUP BY site HAVING SUM(tries) >= ? ORDER BY tries DESC, site LIMIT 15",
).bind(dayOf(Date.now() - 30 * DAY), MIN_TRIES).all().then((r) => r.results);
export const linkStatsSweep = (env) => env.DB.prepare("DELETE FROM link_stats WHERE day < ?").bind(dayOf(Date.now() - 60 * DAY)).run();
