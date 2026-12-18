// Chat about a person and the activity feed (Circles tab).
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { fail, newId, nicknamesFor, now } from "./core.js";
import { ITEM_VISIBLE } from "./members.js";
import { LIVE_SUB, notifyPrefs, pushTo } from "./notify.js";

// ---------- chat about a person ----------
// One thread per circle and person. Messages older than this are swept and never returned.
const CHAT_KEEP_DAYS = 183;
export const chatCutoff = () => new Date(Date.now() - CHAT_KEEP_DAYS * 86_400_000).toISOString();
export const CHAT_EDIT_MS = 15 * 60_000;

// The viewer may read and write the chat about subject in group: both are in that circle and the viewer isn't the subject.
export async function canSeeChat(env, viewerId, groupId, subjectId) {
  if (!groupId || !subjectId || viewerId === subjectId) return false;
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id IN (?, ?)")
    .bind(String(groupId), viewerId, String(subjectId)).first();
  return n === 2;
}

// Message rows with what their tag points at. The tag's title is only filled in while it's still
// visible in this circle (a published wish not hidden from it, or a suggestion that's still shared).
export const CHAT_SELECT = `SELECT c.*, a.name AS author_name,
    CASE WHEN i.id IS NOT NULL AND i.removed_at IS NULL AND i.draft = 0 AND i.owner_id = c.subject_id
          AND NOT EXISTS (SELECT 1 FROM item_hidden h WHERE h.item_id = i.id AND h.group_id = c.group_id) THEN i.title END AS item_title,
    CASE WHEN p.id IS NOT NULL AND p.shared = 1 AND p.subject_id = c.subject_id THEN p.title END AS idea_title
  FROM chat_messages c
  JOIN members a ON a.id = c.author_id
  LEFT JOIN items i ON i.id = c.item_id
  LEFT JOIN private_ideas p ON p.id = c.idea_id`;

export function chatOut(r, meId, nicks) {
  const deleted = !!r.deleted_at;
  const tag = r.item_id ? { kind: "item", id: r.item_id, title: r.item_title || null }
    : r.idea_id ? { kind: "idea", id: r.idea_id, title: r.idea_title || null } : null;
  return {
    id: r.id,
    authorId: r.author_id,
    authorName: r.author_id === meId ? "You" : nicks.get(r.author_id) || r.author_name,
    mine: r.author_id === meId,
    body: deleted ? null : r.body,
    tag: deleted ? null : tag,
    at: r.created_at,
    edited: !!r.edited_at,
    deleted,
    canEdit: !deleted && r.author_id === meId && Date.now() - Date.parse(r.created_at) < CHAT_EDIT_MS,
  };
}

// Checks a tag for a new message: a wish of theirs visible in this circle, or a shared suggestion about them.
export async function chatTag(env, groupId, subjectId, b) {
  if (b.itemId) {
    const ok = await env.DB.prepare(
      `SELECT 1 FROM items i WHERE i.id = ? AND i.owner_id = ? AND i.removed_at IS NULL AND i.draft = 0
         AND NOT EXISTS (SELECT 1 FROM item_hidden h WHERE h.item_id = i.id AND h.group_id = ?)`,
    ).bind(String(b.itemId), subjectId, groupId).first();
    if (!ok) fail(400, "That wish isn't on their list anymore.");
    return { item: String(b.itemId), idea: null };
  }
  if (b.ideaId) {
    const ok = await env.DB.prepare(
      `SELECT 1 FROM private_ideas p WHERE p.id = ? AND p.subject_id = ? AND p.shared = 1
         AND EXISTS (SELECT 1 FROM group_members WHERE group_id = ? AND member_id = p.author_id)`,
    ).bind(String(b.ideaId), subjectId, groupId).first();
    if (!ok) fail(400, "Only shared suggestions can be tagged.");
    return { item: null, idea: String(b.ideaId) };
  }
  return { item: null, idea: null };
}

// Unread counts for every thread the viewer can see: Map "groupId:subjectId" -> count. Never the viewer's own thread.
export async function chatUnread(env, meId) {
  const { results } = await env.DB.prepare(
    `SELECT c.group_id, c.subject_id, COUNT(*) AS n
       FROM chat_messages c
       JOIN group_members me ON me.group_id = c.group_id AND me.member_id = ?1
       JOIN group_members s ON s.group_id = c.group_id AND s.member_id = c.subject_id
       LEFT JOIN chat_reads r ON r.member_id = ?1 AND r.group_id = c.group_id AND r.subject_id = c.subject_id
      WHERE c.subject_id != ?1 AND c.author_id != ?1 AND c.deleted_at IS NULL AND c.created_at > ?2
        AND c.created_at > COALESCE(r.last_read_at, '')
      GROUP BY c.group_id, c.subject_id`,
  ).bind(meId, chatCutoff()).all();
  return new Map(results.map((r) => [`${r.group_id}:${r.subject_id}`, r.n]));
}

export async function markChatRead(env, meId, groupId, subjectId) {
  await env.DB.prepare(
    `INSERT INTO chat_reads (member_id, group_id, subject_id, last_read_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (member_id, group_id, subject_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
  ).bind(meId, groupId, subjectId, now()).run();
}

export async function chatMessageFor(env, me, id) {
  const r = await env.DB.prepare(`${CHAT_SELECT} WHERE c.id = ?`).bind(String(id || "")).first();
  if (!r || !(await canSeeChat(env, me.id, r.group_id, r.subject_id))) fail(404, "Message not found.");
  return r;
}

// Messages tagged to each of subject's wishes and suggestions, in circles the viewer shares with them.
export async function chatCounts(env, meId, subjectId) {
  if (meId === subjectId) return {};
  const { results } = await env.DB.prepare(
    `SELECT c.item_id, c.idea_id, COUNT(*) AS n FROM chat_messages c
       JOIN group_members x ON x.group_id = c.group_id AND x.member_id = ?1
       JOIN group_members y ON y.group_id = c.group_id AND y.member_id = ?2
      WHERE c.subject_id = ?2 AND c.deleted_at IS NULL AND c.created_at > ?3 AND (c.item_id IS NOT NULL OR c.idea_id IS NOT NULL)
      GROUP BY c.item_id, c.idea_id`,
  ).bind(meId, subjectId, chatCutoff()).all();
  const out = {};
  for (const r of results) out[r.item_id ? `item:${r.item_id}` : `idea:${r.idea_id}`] = r.n;
  return out;
}

// ---------- activity feed (Circles tab) ----------
// docs/FEATURES.md. Cards: 'wishes' (someone added wishes), 'profile' (they updated their profile) and
// 'post' (something someone shared, optionally with another card). Who may see a card, and which of its wishes,
// is decided when the feed is read, so a wish hidden or removed later drops out of old cards too.
// Never anything about claims, purchases, budgets, ideas or the hidden chat.
const FEED_KEEP_DAYS = 180;
export const FEED_PAGE = 20;
export const FEED_EMOJI = ["❤️", "😂", "😍", "🎁", "🔥"];
const FEED_WISH_JOIN_MS = 2 * 3600_000, FEED_WISH_SPAN_MS = 12 * 3600_000, FEED_PROFILE_JOIN_MS = 6 * 3600_000;
const FEED_WISHES_MAX = 30;
// Profile columns worth a card, and the name the app shows for each.
const FEED_FIELDS = { photo_at: "photo", cover_at: "cover", bio: "bio", likes: "likes", dislikes: "dislikes", sizes: "sizes",
  colors: "colors", brands: "brands", gift_style: "giftStyle", owns: "owns" };
export const feedCutoff = () => new Date(Date.now() - FEED_KEEP_DAYS * 86_400_000).toISOString();
const feedMeta = (r) => { try { return JSON.parse(r.meta || "{}") || {}; } catch { return {}; } };

// Adds to the actor's latest card of this kind when it's recent enough, otherwise starts a new one.
async function feedJoin(env, actorId, kind, joinMs, add) {
  const t = now();
  const last = await env.DB.prepare(
    "SELECT id, meta, created_at FROM feed WHERE actor_id = ? AND kind = ? AND deleted_at IS NULL AND updated_at > ? ORDER BY updated_at DESC LIMIT 1",
  ).bind(actorId, kind, new Date(Date.now() - joinMs).toISOString()).first();
  if (last && (kind !== "wishes" || Date.now() - Date.parse(last.created_at) < FEED_WISH_SPAN_MS)) {
    await env.DB.prepare("UPDATE feed SET meta = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(add(feedMeta(last))), t, last.id).run();
    return last.id;
  }
  const id = newId();
  await env.DB.prepare("INSERT INTO feed (id, actor_id, kind, meta, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, actorId, kind, JSON.stringify(add({})), t, t).run();
  return id;
}
// A wish just went on someone's list (published, or saved straight to it for someone you look after).
export async function feedWish(env, ownerId, itemId) {
  await feedJoin(env, ownerId, "wishes", FEED_WISH_JOIN_MS, (m) => {
    const items = (m.items || []).filter((x) => x !== itemId);
    items.unshift(itemId);
    return { items: items.slice(0, FEED_WISHES_MAX) };
  }).catch((err) => console.error("feed wish", err));
}
const feedProfileCols = Object.keys(FEED_FIELDS).join(", ");
export const feedProfileSnap = (env, id) => env.DB.prepare(`SELECT ${feedProfileCols} FROM members WHERE id = ?`).bind(id).first();
// What changed between two snapshots. Only something new counts: clearing a field (or removing a photo) doesn't.
const feedBlank = (v) => v == null || v === "" || v === "[]" || v === "{}";
export async function feedProfile(env, who, before, after) {
  if (!before || !after) return;
  const fields = Object.entries(FEED_FIELDS).filter(([col]) => !feedBlank(after[col]) && after[col] !== before[col]).map(([, k]) => k);
  if (!fields.length) return;
  await feedJoin(env, who, "profile", FEED_PROFILE_JOIN_MS, (m) => ({ fields: [...new Set([...fields, ...(m.fields || [])])] }))
    .catch((err) => console.error("feed profile", err));
}

// SQL: feed row f is for the viewer (?1): the actor shares a circle with them (the post's circle, if it has one).
export const FEED_SEES = `f.deleted_at IS NULL AND EXISTS (SELECT 1 FROM group_members x JOIN group_members y ON y.group_id = x.group_id
   WHERE x.member_id = ?1 AND y.member_id = f.actor_id AND (f.group_id IS NULL OR x.group_id = f.group_id))`;
// SQL: member column `col` is the viewer (?1) or shares a circle with them.
export const FEED_KNOWS = (col) => `(${col} = ?1 OR EXISTS (SELECT 1 FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?1 AND y.member_id = ${col}))`;

export async function feedRowFor(env, meId, id) {
  const r = await env.DB.prepare(`SELECT f.* FROM feed f WHERE f.id = ?2 AND ${FEED_SEES}`).bind(meId, String(id || "")).first();
  if (!r) fail(404, "That post isn't there anymore.");
  return r;
}

// Turns feed rows into cards for one viewer. Wishes go through ITEM_VISIBLE (yours: just published and not removed).
// A wishes card with nothing left is dropped, and so is a shared card the viewer can no longer see (it shows as gone).
export async function feedCards(env, meId, rows) {
  if (!rows.length) return [];
  const shareIds = [...new Set(rows.filter((r) => r.share_id).map((r) => r.share_id))];
  const shared = new Map();
  for (let i = 0; i < shareIds.length; i += 50) {
    const ids = shareIds.slice(i, i + 50);
    const { results } = await env.DB.prepare(`SELECT f.* FROM feed f WHERE f.id IN (${ids.map(() => "?").join(",")}) AND ${FEED_SEES.replace(/\?1/g, "?" + (ids.length + 1))}`)
      .bind(...ids, meId).all();
    for (const r of results) shared.set(r.id, r);
  }
  const all = [...rows, ...shared.values()];
  const itemIds = [...new Set(all.filter((r) => r.kind === "wishes").flatMap((r) => feedMeta(r).items || []))];
  const items = new Map();
  for (let i = 0; i < itemIds.length; i += 80) {
    const ids = itemIds.slice(i, i + 80);
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.owner_id, i.title, i.image_url, i.price_cents FROM items i WHERE i.id IN (${ids.map(() => "?").join(",")}) AND i.removed_at IS NULL
         AND (i.owner_id = ?${ids.length + 1} AND i.draft = 0 OR ${ITEM_VISIBLE.replace("?", "?" + (ids.length + 1))})`,
    ).bind(...ids, meId).all();
    for (const r of results) items.set(r.id, r);
  }
  const ids = [...new Set(all.map((r) => r.id))];
  const reacts = new Map(), comments = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80), q = part.map(() => "?").join(","), me = `?${part.length + 1}`;
    const { results: rr } = await env.DB.prepare(
      `SELECT r.feed_id, r.member_id, r.emoji FROM feed_reactions r WHERE r.feed_id IN (${q}) AND ${FEED_KNOWS("r.member_id").replace(/\?1/g, me)}`,
    ).bind(...part, meId).all();
    for (const r of rr) (reacts.get(r.feed_id) || reacts.set(r.feed_id, []).get(r.feed_id)).push(r);
    const { results: cr } = await env.DB.prepare(
      `SELECT c.id, c.feed_id, c.author_id, c.body, c.created_at, m.name AS author_name FROM feed_comments c JOIN members m ON m.id = c.author_id
        WHERE c.feed_id IN (${q}) AND c.deleted_at IS NULL AND ${FEED_KNOWS("c.author_id").replace(/\?1/g, me)} ORDER BY c.created_at`,
    ).bind(...part, meId).all();
    for (const c of cr) (comments.get(c.feed_id) || comments.set(c.feed_id, []).get(c.feed_id)).push(c);
  }
  const names = new Map();
  const actorIds = [...new Set(all.map((r) => r.actor_id))];
  if (actorIds.length) {
    const { results } = await env.DB.prepare(`SELECT id, name FROM members WHERE id IN (${actorIds.map(() => "?").join(",")})`).bind(...actorIds).all();
    for (const r of results) names.set(r.id, r.name);
  }
  const groupIds = [...new Set(all.map((r) => r.group_id).filter(Boolean))];
  const groups = new Map();
  if (groupIds.length) {
    const { results } = await env.DB.prepare(`SELECT id, name FROM groups WHERE id IN (${groupIds.map(() => "?").join(",")})`).bind(...groupIds).all();
    for (const r of results) groups.set(r.id, r.name);
  }
  const nicks = await nicknamesFor(env, meId);
  const who = (id, name) => ({ id, name: id === meId ? "You" : nicks.get(id) || name || "Someone" });
  const commentOut = (c, owner) => ({ id: c.id, author: who(c.author_id, c.author_name), body: c.body, at: c.created_at,
    mine: c.author_id === meId, canDelete: c.author_id === meId || owner === meId });
  const card = (r, inner) => {
    const base = { id: r.id, kind: r.kind, actor: who(r.actor_id, names.get(r.actor_id)), at: r.updated_at, created: r.created_at, mine: r.actor_id === meId,
      circle: r.group_id ? { id: r.group_id, name: groups.get(r.group_id) || "" } : null };
    if (r.kind === "wishes") {
      const shown = (feedMeta(r).items || []).map((id) => items.get(id)).filter(Boolean);
      if (!shown.length) return null;
      Object.assign(base, { items: shown.slice(0, 4).map((i) => ({ id: i.id, title: i.title, image_url: i.image_url || null, price_cents: i.price_cents })), count: shown.length, more: Math.max(0, shown.length - 4) });
    } else if (r.kind === "profile") {
      base.fields = feedMeta(r).fields || [];
    } else {
      base.body = r.body || "";
      base.edited = !!r.edited_at;
      if (r.share_id && !inner) base.shared = (shared.has(r.share_id) && card(shared.get(r.share_id), true)) || { gone: true };
    }
    if (inner) return base;
    const rx = reacts.get(r.id) || [];
    const counts = {};
    for (const x of rx) counts[x.emoji] = (counts[x.emoji] || 0) + 1;
    base.reactions = { counts, total: rx.length, mine: rx.find((x) => x.member_id === meId)?.emoji || null };
    const cs = comments.get(r.id) || [];
    base.comments = { count: cs.length, latest: cs.slice(-2).map((c) => commentOut(c, r.actor_id)) };
    return base;
  };
  return rows.map((r) => card(r, false)).filter(Boolean);
}
export async function feedCommentsFor(env, meId, row) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.author_id, c.body, c.created_at, m.name AS author_name FROM feed_comments c JOIN members m ON m.id = c.author_id
      WHERE c.feed_id = ?2 AND c.deleted_at IS NULL AND ${FEED_KNOWS("c.author_id")} ORDER BY c.created_at LIMIT 500`,
  ).bind(meId, row.id).all();
  const nicks = await nicknamesFor(env, meId);
  return results.map((c) => ({ id: c.id, author: { id: c.author_id, name: c.author_id === meId ? "You" : nicks.get(c.author_id) || c.author_name },
    body: c.body, at: c.created_at, mine: c.author_id === meId, canDelete: c.author_id === meId || row.actor_id === meId }));
}
// Someone commented on your card: one notification, replaced by the next (same tag). Never for your own comment.
export async function feedCommented(env, author, row, textBody) {
  if (row.actor_id === author.id) return;
  const r = await env.DB.prepare(`SELECT m.notify FROM members m WHERE m.id = ? AND m.managed_by IS NULL
      AND EXISTS (SELECT 1 FROM push_subs s WHERE s.member_id = m.id AND ${LIVE_SUB})`).bind(row.actor_id).first();
  if (!r || !notifyPrefs(r.notify).feed) return;
  const nicks = await nicknamesFor(env, row.actor_id);
  const what = row.kind === "post" ? "your post" : row.kind === "wishes" ? "your new wishes" : "your profile update";
  await pushTo(env, row.actor_id, {
    title: `${nicks.get(author.id) || author.name} commented on ${what}`,
    body: textBody.length > 140 ? `${textBody.slice(0, 137)}...` : textBody,
    url: "/#family", tag: `feed:${row.id}`,
  });
}
// Everything feed that belongs to a person (account deleted).
export const feedForget = (env, id) => [
  env.DB.prepare("DELETE FROM feed_reactions WHERE member_id = ?1 OR feed_id IN (SELECT id FROM feed WHERE actor_id = ?1)").bind(id),
  env.DB.prepare("DELETE FROM feed_comments WHERE author_id = ?1 OR feed_id IN (SELECT id FROM feed WHERE actor_id = ?1)").bind(id),
  env.DB.prepare("DELETE FROM feed WHERE actor_id = ?1").bind(id),
];
export async function feedSweep(env) {
  const cut = feedCutoff();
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
