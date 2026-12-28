// "Thinking about it" on someone else's wish (wish_thinking, migration 0072): other shoppers see who's considering it.
// It never takes the wish, and never goes to the wish's owner.
import { now } from "./core.js";
import { surpriseModes } from "./looked-after.js";
import { ITEM_VISIBLE, hideStrangers, knownPeople } from "./members.js";
import { giftOut } from "./wishes.js";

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

// Everything you're thinking about, for Gifts > To do, newest first. taken: { name, many } once someone else has it
// (named as on their list), so it says so instead of vanishing; group: who's buying, when it became a group gift you
// can chip in on. Leaves out lists where other people's purchases are hidden from you.
export async function myThinking(env, meId, today, nicks) {
  const [{ results }, modes] = await Promise.all([
    env.DB.prepare(
      `SELECT i.id, i.owner_id AS subject_id, i.title, i.url, i.image_url, i.price_cents, i.price_range, i.quantity,
              c.buyer_id, c.qty, c.chip_in, c.lead, c.season, m.name AS buyer_name
         FROM wish_thinking t JOIN items i ON i.id = t.item_id
         LEFT JOIN claims c ON c.item_id = i.id AND c.season >= ?3 LEFT JOIN members m ON m.id = c.buyer_id
        WHERE t.member_id = ?1 AND t.created_at >= ?2 AND i.removed_at IS NULL AND ${ITEM_VISIBLE.replace("?", "?1")}
        ORDER BY t.created_at DESC, i.id, c.created_at, c.buyer_id`,
    ).bind(meId, since(), today).all(),
    surpriseModes(env, meId),
  ]);
  const rows = results.filter((r) => !modes.has(r.subject_id));
  const marks = rows.filter((r) => r.buyer_id);
  const named = marks.length ? Map.groupBy(hideStrangers(marks, await knownPeople(env, meId)), (r) => r.id) : new Map();
  return [...new Map(rows.map((r) => [r.id, r])).values()].map((r) => {
    const { gift, claim } = giftOut(r, named.get(r.id) || [], meId, nicks);
    return {
      id: r.id, subject_id: r.subject_id, title: r.title, url: r.url, image_url: r.image_url, price_cents: r.price_cents, price_range: r.price_range,
      gift: { quantity: gift.quantity },
      ...(claim ? { taken: { name: claim.buyerName, many: claim.many } } : gift.group && gift.left === 0 ? { group: gift.group.buyer.name } : {}),
    };
  });
}

// The statement that sets or clears yours. Setting it again starts the days over.
export const setThinking = (env, itemId, memberId, on) => (on
  ? env.DB.prepare("INSERT INTO wish_thinking (item_id, member_id, created_at) VALUES (?, ?, ?) ON CONFLICT (item_id, member_id) DO UPDATE SET created_at = excluded.created_at").bind(itemId, memberId, now())
  : env.DB.prepare("DELETE FROM wish_thinking WHERE item_id = ? AND member_id = ?").bind(itemId, memberId));

// For one wish: { thinking: { mine, names } }, or nothing when nobody is.
export const thinkingOut = (rows, meId, nicks) => (rows.length
  ? { thinking: { mine: rows.some((r) => r.buyer_id === meId), names: rows.filter((r) => r.buyer_id !== meId).map((r) => nicks.get(r.buyer_id) || r.buyer_name) } } : {});
