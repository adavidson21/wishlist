// Circle membership helpers, and what's left of the chat and the activity feed.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).

// ---------- old chat messages and feed posts ----------
// Hints had a chat about each person and an activity feed until December 2026. Nothing reads or writes them now.
// What's left is deleted about six months after it was written (runSchedule, nightly), as public/privacy.html
// promises, or right away when its author deletes their account (deleteMember).
const KEEP_DAYS = 183;
const oldCutoff = () => new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();

export const chatSweep = (env) => env.DB.prepare("DELETE FROM chat_messages WHERE created_at < ?").bind(oldCutoff()).run();

// Everything feed that belongs to a person (account deleted).
export const feedForget = (env, id) => [
  env.DB.prepare("DELETE FROM feed_reactions WHERE member_id = ?1 OR feed_id IN (SELECT id FROM feed WHERE actor_id = ?1)").bind(id),
  env.DB.prepare("DELETE FROM feed_comments WHERE author_id = ?1 OR feed_id IN (SELECT id FROM feed WHERE actor_id = ?1)").bind(id),
  env.DB.prepare("DELETE FROM feed WHERE actor_id = ?1").bind(id),
];
export async function feedSweep(env) {
  const cut = oldCutoff();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM feed_reactions WHERE feed_id IN (SELECT id FROM feed WHERE updated_at < ?1 OR deleted_at IS NOT NULL)").bind(cut),
    env.DB.prepare("DELETE FROM feed_comments WHERE created_at < ?1 OR feed_id IN (SELECT id FROM feed WHERE updated_at < ?1 OR deleted_at IS NOT NULL)").bind(cut),
    env.DB.prepare("DELETE FROM feed WHERE updated_at < ?1 OR deleted_at < ?1").bind(cut),
  ]);
}

export async function myGroupIds(env, memberId) {
  const { results } = await env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(memberId).all();
  return results.map((r) => r.group_id);
}

// Joining a circle yourself. If you were already in it through your household, you're now in it on your own too.
export const JOIN_DIRECT =
  "INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1) ON CONFLICT (group_id, member_id) DO UPDATE SET direct = 1";
