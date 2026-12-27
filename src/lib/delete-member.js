// Delete my Hints: deleteMember() removes a person and everything theirs or about them (scripts/check-delete.mjs checks every table is handled).
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { adminOf } from "./circles.js";
import { fail, now } from "./core.js";
import { householdOf, leaveHousehold } from "./households.js";
import { feedForget } from "./social.js";

// Removes a person and everything that is theirs or about them (account/delete).
export async function deleteMember(env, id) {
  // People they look after go to someone else who can manage them: a household mate, else a circle's admin.
  const { results: kids } = await env.DB.prepare("SELECT id, name FROM members WHERE managed_by = ?").bind(id).all();
  const stuck = [];
  for (const k of kids) {
    const myHh = await householdOf(env, id);
    let next = myHh && (await env.DB.prepare("SELECT id FROM members WHERE household_id = ? AND id != ? AND managed_by IS NULL ORDER BY created_at LIMIT 1").bind(myHh, id).first())?.id;
    if (!next) {
      const { results } = await env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(k.id).all();
      for (const r of results) {
        const a = await adminOf(env, r.group_id);
        if (a && a !== id) { next = a; break; }
      }
    }
    if (next) await env.DB.prepare("UPDATE members SET managed_by = ? WHERE id = ?").bind(next, k.id).run();
    else stuck.push(k.name);
  }
  if (stuck.length) fail(409, `Nobody else can look after ${stuck.join(" and ")}. Tap Let them sign in or Remove on their page first.`);
  await leaveHousehold(env, id);
  const { results: circles } = await env.DB.prepare(
    "SELECT gm.group_id, (SELECT COUNT(*) FROM group_members x JOIN members m ON m.id = x.member_id WHERE x.group_id = gm.group_id AND x.member_id != ?1 AND m.managed_by IS NULL) AS others FROM group_members gm WHERE gm.member_id = ?1",
  ).bind(id).all();
  const rows = [];
  // A circle nobody else uses goes too (with anyone in it who was only ever set up, never signed in, left as is).
  for (const c of circles.filter((c) => !c.others)) {
    rows.push(
      env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM chat_reads WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM chat_messages WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("UPDATE feed SET deleted_at = ? WHERE group_id = ?").bind(now(), c.group_id),
      env.DB.prepare("DELETE FROM group_households WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM join_requests WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM group_admins WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM circle_invites WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM group_members WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM circle_occasions WHERE group_id = ?").bind(c.group_id),
      env.DB.prepare("DELETE FROM groups WHERE id = ?").bind(c.group_id),
    );
  }
  const q = (sql) => rows.push(env.DB.prepare(sql).bind(id));
  q("DELETE FROM idea_claims WHERE buyer_id = ?1 OR idea_id IN (SELECT id FROM private_ideas WHERE author_id = ?1 OR subject_id = ?1)");
  q("DELETE FROM idea_photos WHERE idea_id IN (SELECT id FROM private_ideas WHERE author_id = ?1 OR subject_id = ?1)");
  q("DELETE FROM private_ideas WHERE author_id = ?1 OR subject_id = ?1");
  q("DELETE FROM member_holidays WHERE member_id = ?1");
  q("DELETE FROM life_dates WHERE member_id = ?1");
  q("DELETE FROM claims WHERE buyer_id = ?1 OR item_id IN (SELECT id FROM items WHERE owner_id = ?1)");
  q("DELETE FROM wish_thinking WHERE member_id = ?1 OR item_id IN (SELECT id FROM items WHERE owner_id = ?1)");
  q("DELETE FROM claim_log WHERE owner_id = ?1 OR actor_id = ?1");
  q("DELETE FROM item_hidden WHERE item_id IN (SELECT id FROM items WHERE owner_id = ?1)");
  q("DELETE FROM item_photos WHERE item_id IN (SELECT id FROM items WHERE owner_id = ?1)");
  q("DELETE FROM items WHERE owner_id = ?1");
  q("DELETE FROM budgets WHERE author_id = ?1 OR subject_id = ?1");
  q("DELETE FROM nicknames WHERE author_id = ?1 OR subject_id = ?1");
  q("DELETE FROM gift_card_gifts WHERE member_id = ?1 OR buyer_id = ?1");
  q("DELETE FROM gift_cards WHERE member_id = ?1");
  q("DELETE FROM chat_messages WHERE author_id = ?1 OR subject_id = ?1");
  q("DELETE FROM chat_reads WHERE member_id = ?1 OR subject_id = ?1");
  rows.push(...feedForget(env, id));
  q("DELETE FROM push_subs WHERE member_id = ?1");
  q("DELETE FROM push_later WHERE member_id = ?1");
  q("DELETE FROM list_seen WHERE viewer_id = ?1 OR owner_id = ?1");
  q("DELETE FROM purchase_peeks WHERE viewer_id = ?1 OR subject_id = ?1");
  q("DELETE FROM household_budgets WHERE target = 'm:' || ?1");
  q("UPDATE household_budgets SET updated_by = NULL WHERE updated_by = ?1");
  q("DELETE FROM budget_skips WHERE author_id = ?1 OR target = 'm:' || ?1");
  q("DELETE FROM shopping_done WHERE author_id = ?1 OR subject_id = ?1");
  q("DELETE FROM household_requests WHERE member_id = ?1 OR invited_by = ?1");
  q("DELETE FROM household_budget_people WHERE member_id = ?1");
  q("UPDATE household_budget_people SET updated_by = NULL WHERE updated_by = ?1");
  q("DELETE FROM gift_history WHERE buyer_id = ?1 OR subject_id = ?1");
  q("DELETE FROM past_gifts WHERE buyer_id = ?1");
  q("DELETE FROM past_totals WHERE buyer_id = ?1");
  q("UPDATE past_gifts SET member_id = NULL WHERE member_id = ?1");
  q("UPDATE past_totals SET member_id = NULL WHERE member_id = ?1");
  q("DELETE FROM pets WHERE member_id = ?1");
  q("UPDATE reports SET member_id = NULL WHERE member_id = ?1");
  q("UPDATE members SET pin_cleared_by = NULL WHERE pin_cleared_by = ?1");
  q("DELETE FROM join_requests WHERE member_id = ?1");
  q("DELETE FROM group_admins WHERE member_id = ?1");
  q("UPDATE group_admins SET added_by = NULL WHERE added_by = ?1");
  q("DELETE FROM circle_invites WHERE member_id = ?1 OR invited_by = ?1");
  q("DELETE FROM group_members WHERE member_id = ?1");
  q("DELETE FROM devices WHERE member_id = ?1");
  q("DELETE FROM passkeys WHERE member_id = ?1");
  q("DELETE FROM passkey_challenges WHERE member_id = ?1");
  await env.DB.batch(rows);
  // Circles they ran get the next admin (adminOf picks whoever has been in longest); then the person goes.
  for (const c of circles.filter((c) => c.others)) await adminOf(env, c.group_id);
  await env.DB.batch([
    env.DB.prepare("UPDATE groups SET created_by = NULL WHERE created_by = ?").bind(id),
    env.DB.prepare("DELETE FROM members WHERE id = ?").bind(id),
  ]);
}
