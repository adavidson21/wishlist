// "Thinking about it" on someone else's wish (wish_thinking, migration 0072): other shoppers see who's considering it.
// It never takes the wish, and never goes to the wish's owner.
import { now } from "./core.js";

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

// The statement that sets or clears yours. Setting it again starts the days over.
export const setThinking = (env, itemId, memberId, on) => (on
  ? env.DB.prepare("INSERT INTO wish_thinking (item_id, member_id, created_at) VALUES (?, ?, ?) ON CONFLICT (item_id, member_id) DO UPDATE SET created_at = excluded.created_at").bind(itemId, memberId, now())
  : env.DB.prepare("DELETE FROM wish_thinking WHERE item_id = ? AND member_id = ?").bind(itemId, memberId));

// For one wish: { thinking: { mine, names } }, or nothing when nobody is.
export const thinkingOut = (rows, meId, nicks) => (rows.length
  ? { thinking: { mine: rows.some((r) => r.buyer_id === meId), names: rows.filter((r) => r.buyer_id !== meId).map((r) => nicks.get(r.buyer_id) || r.buyer_name) } } : {});
