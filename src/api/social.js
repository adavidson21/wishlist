// API routes: peeks (the newest open wishes of the people you share a circle with).
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { today } from "../lib/core.js";
import { surpriseModes } from "../lib/looked-after.js";
import { ITEM_VISIBLE, ITEM_VISIBLE_SECRET, auth } from "../lib/members.js";

export default {
  async "GET peeks"(req, env) {
    const me = await auth(req, env);
    const t = today();
    const hide = [...(await surpriseModes(env, me.id))].filter(([, m]) => m === "hide").map(([id]) => id);
    // Starts from the people in your circles (items_owner index), so it never reads the rest of the app's wishes.
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.owner_id, i.title, i.image_url, i.price_cents, i.price_est_cents, i.price_range, i.priority, i.category, i.category_auto, i.created_at
         FROM items i
        WHERE i.owner_id IN (SELECT y.member_id FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?)
          AND i.owner_id != ? AND i.removed_at IS NULL
          AND (${ITEM_VISIBLE} OR (i.held_secret = 1 AND i.owner_id IN (SELECT value FROM json_each(?)) AND ${ITEM_VISIBLE_SECRET}))
          AND (i.quantity != 1 OR i.owner_id IN (SELECT value FROM json_each(?))
               OR NOT EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.season >= ?))
        ORDER BY i.owner_id, (i.priority = 'must') DESC, i.created_at DESC`,
    ).bind(me.id, me.id, me.id, JSON.stringify(hide), me.id, JSON.stringify(hide), t).all();
    const out = (r) => ({
      id: r.id, owner: r.owner_id, title: r.title, image_url: r.image_url || null, price_cents: r.price_cents,
      price_est: r.price_est_cents > 0 ? r.price_est_cents : null, price_range: r.price_range || null,
      category: r.category || r.category_auto || null, created_at: r.created_at,
      ...(r.priority === "must" ? { must: true } : {}),
    });
    const people = {};
    for (const r of results) (people[r.owner_id] ||= []).length < 3 && people[r.owner_id].push(out(r));
    const fresh = results.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 12).map(out);
    return { people, fresh };
  },
};
