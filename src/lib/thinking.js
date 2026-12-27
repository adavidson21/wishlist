// "Thinking about it" on someone else's wish (wish_thinking, migration 0072): other shoppers see who's considering it.
// It never takes the wish, and never goes to the wish's owner.
import { now } from "./core.js";
import { surpriseModes } from "./looked-after.js";
import { ITEM_VISIBLE } from "./members.js";

// How long it shows for. After this it's old news, and the person can tap it again.
export const THINKING_DAYS = 60;
const since = () => new Date(Date.now() - THINKING_DAYS * 86400000).toISOString();

// Who's thinking about wishes on this list: rows { item_id, buyer_id, buyer_name }, so names are hidden the same way
// as marks (hideStrangers, surpriseRows).
export const thinkingRows = async (env, ownerId) => (await env.DB.prepare(
  `SELECT t.item_id, t.member_id AS buyer_id, m.name AS buyer_name
     FROM items i JOIN wish_thinking t ON t.item_id = i.id JOIN members m ON m.id = t.member_id
    WHERE i.owner_id = ? AND t.created_at >= ? ORDER BY t.created_at, t.member_id`,
).bind(ownerId, since()).all()).results;

// Everything you're thinking about that you can still get, for Gifts > To do. Leaves out lists where other people's
// purchases are hidden from you: a wish dropping off here would say someone bought it.
export async function myThinking(env, meId, today) {
  const [{ results }, modes] = await Promise.all([
    env.DB.prepare(
      `SELECT i.id, i.owner_id AS subject_id, i.title, i.url, i.image_url, i.price_cents, i.price_range, i.quantity
         FROM wish_thinking t JOIN items i ON i.id = t.item_id
        WHERE t.member_id = ?1 AND t.created_at >= ?2 AND i.removed_at IS NULL AND ${ITEM_VISIBLE.replace("?", "?1")}
          AND (i.quantity = 0 OR (SELECT COALESCE(SUM(CASE WHEN c.chip_in = 1 THEN 0 ELSE COALESCE(c.qty, 1) END), 0) + COALESCE(MAX(c.chip_in), 0)
            FROM claims c WHERE c.item_id = i.id AND c.season >= ?3) < COALESCE(i.quantity, 1))
        ORDER BY t.created_at DESC`,
    ).bind(meId, since(), today).all(),
    surpriseModes(env, meId),
  ]);
  return results.filter((r) => !modes.has(r.subject_id)).map(({ quantity, ...r }) => ({ ...r, gift: { quantity: quantity ?? 1 } }));
}

// The statement that sets or clears yours. Setting it again starts the days over.
export const setThinking = (env, itemId, memberId, on) => (on
  ? env.DB.prepare("INSERT INTO wish_thinking (item_id, member_id, created_at) VALUES (?, ?, ?) ON CONFLICT (item_id, member_id) DO UPDATE SET created_at = excluded.created_at").bind(itemId, memberId, now())
  : env.DB.prepare("DELETE FROM wish_thinking WHERE item_id = ? AND member_id = ?").bind(itemId, memberId));

// For one wish: { thinking: { mine, names } }, or nothing when nobody is.
export const thinkingOut = (rows, meId, nicks) => (rows.length
  ? { thinking: { mine: rows.some((r) => r.buyer_id === meId), names: rows.filter((r) => r.buyer_id !== meId).map((r) => nicks.get(r.buyer_id) || r.buyer_name) } } : {});
