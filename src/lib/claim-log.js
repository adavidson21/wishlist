// The history of marks on wishes (claim_log, migration 0069) and "I bought this too": someone who bought a wish that
// someone else already has marked. Never returned to the wish's owner.
import { nicknamesFor, now, today } from "./core.js";
import { surpriseModes, surpriseRows } from "./looked-after.js";
import { hideStrangers, knownPeople } from "./members.js";
import { onceOnly, pushRecipients, pushTo } from "./notify.js";

// The statement that adds one line. item: { id, owner_id, title }.
export const logClaim = (env, item, actorId, action, season = null) => env.DB.prepare(
  "INSERT INTO claim_log (owner_id, item_id, title, actor_id, action, season, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
).bind(item.owner_id, item.id, item.title, actorId, action, season, now());

// The statement that closes someone's open "I bought this too".
export const closeAlso = (env, item, actorId) => env.DB.prepare(
  "UPDATE claim_log SET open = 0 WHERE owner_id = ? AND item_id = ? AND actor_id = ? AND open = 1",
).bind(item.owner_id, item.id, actorId);

// Who else says they bought wishes on this list, for occasions still ahead: rows { item_id, buyer_id, buyer_name }.
// itemId: just that wish.
export async function openAlso(env, ownerId, itemId = null) {
  const { results } = await env.DB.prepare(
    `SELECT l.item_id, l.actor_id AS buyer_id, l.season, m.name AS buyer_name FROM claim_log l JOIN members m ON m.id = l.actor_id
      WHERE l.owner_id = ?1 AND l.open = 1 AND l.season >= ?2${itemId ? " AND l.item_id = ?3" : ""} ORDER BY l.id`,
  ).bind(ownerId, today(), ...(itemId ? [itemId] : [])).all();
  return results;
}

// Who else bought this wish too, for someone who bought it themselves: { mine, names }. Everyone else gets nothing.
// marks and also: its rows, with names already swapped for this viewer.
export function alsoOut(marks, also, meId, nicks) {
  const mine = also.some((r) => r.buyer_id === meId);
  if (!also.length || !(mine || marks.some((r) => r.buyer_id === meId))) return {};
  return { also: { mine, names: also.filter((r) => r.buyer_id !== meId).map((r) => nicks.get(r.buyer_id) || r.buyer_name) } };
}

// Tell whoever has it marked that someone else bought it too. Once per pair of people per wish.
export async function alsoPush(env, me, item, buyerIds) {
  const on = new Set((await pushRecipients(env, "groupGifts")).map((r) => r.id));
  const owner = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(item.owner_id).first();
  for (const id of buyerIds) {
    if (!on.has(id) || id === item.owner_id || !(await onceOnly(env, `also:${item.id}:${me.id}:${id}`))) continue;
    const [nicks, known, modes] = await Promise.all([nicknamesFor(env, id), knownPeople(env, id), surpriseModes(env, id)]);
    // The same name they'd see on the list: "Someone" if they look after this person, hidden if they share no circle.
    const mode = modes.get(item.owner_id) ? "peek" : null;
    const [row] = hideStrangers(surpriseRows([{ buyer_id: me.id, buyer_name: me.name }], mode, id), known);
    const who = (!mode && known.has(me.id) && nicks.get(me.id)) || row.buyer_name;
    await pushTo(env, id, {
      title: `${who} bought this too`,
      body: `${item.title} for ${nicks.get(item.owner_id) || owner?.name || "someone"}. Check with each other so one of you can return it.`,
      url: `/#person/${item.owner_id}`, tag: `also:${item.id}`,
    });
  }
}
