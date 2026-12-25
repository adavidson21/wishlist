// API routes: Chat about a person, the activity feed and peeks.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { LIMITS as ABUSE } from "../limits.js";
import { isAdmin } from "../lib/circles.js";
import { LIMITS, fail, newId, nicknamesFor, now, rateLimit, text, today } from "../lib/core.js";
import { surpriseModes } from "../lib/looked-after.js";
import { ITEM_VISIBLE, ITEM_VISIBLE_SECRET, auth, body } from "../lib/members.js";
import { chatPosted } from "../lib/notify.js";
import {
  CHAT_EDIT_MS, CHAT_SELECT, FEED_EMOJI, FEED_KNOWS, FEED_PAGE, FEED_SEES, canSeeChat, chatCutoff,
  chatMessageFor, chatOut, chatTag, feedCards, feedCommented, feedCommentsFor, feedCutoff, feedRowFor,
  markChatRead, myGroupIds,
} from "../lib/social.js";

export default {

  // The thread about `member` in circle `group`. after: only messages newer than this (polling). Marks it read.
  async "GET chat"(req, env, url) {
    const me = await auth(req, env);
    const groupId = url.searchParams.get("group");
    const subjectId = url.searchParams.get("member");
    if (!(await canSeeChat(env, me.id, groupId, subjectId))) fail(404, "Chat not found.");
    const after = url.searchParams.get("after");
    // Polling also picks up edits and deletes since `after`.
    const { results } = await env.DB.prepare(
      after
        ? `${CHAT_SELECT} WHERE c.group_id = ?1 AND c.subject_id = ?2 AND c.created_at > ?3
             AND (c.created_at > ?4 OR c.edited_at > ?4 OR c.deleted_at > ?4) ORDER BY c.created_at LIMIT 200`
        : `${CHAT_SELECT} WHERE c.group_id = ?1 AND c.subject_id = ?2 AND c.created_at > ?3 ORDER BY c.created_at DESC LIMIT 200`,
    ).bind(...(after ? [groupId, subjectId, chatCutoff(), String(after)] : [groupId, subjectId, chatCutoff()])).all();
    const rows = after ? results : results.reverse();
    // A poll with nothing new (most of them): answer straight away, no more reads or writes.
    if (after && !rows.length) return { messages: [], now: now() };
    await markChatRead(env, me.id, groupId, subjectId);
    const nicks = await nicknamesFor(env, me.id);
    return { messages: rows.map((r) => chatOut(r, me.id, nicks)), admin: (await isAdmin(env, groupId, me.id)), now: now() };
  },

  // { group, member, body, itemId?, ideaId? }
  async "POST chat/send"(req, env, url, ctx) {
    const me = await auth(req, env);
    const b = await body(req);
    const groupId = String(b.group || "");
    const subjectId = String(b.member || "");
    if (!(await canSeeChat(env, me.id, groupId, subjectId))) fail(404, "Chat not found.");
    const msg = text(b.body, LIMITS.chat, "Message", true);
    const tag = await chatTag(env, groupId, subjectId, b);
    await rateLimit(env, `chat:m:${me.id}`, ABUSE.chatSendsPerMember);
    const id = newId();
    const t = now();
    await env.DB.prepare(
      "INSERT INTO chat_messages (id, group_id, subject_id, author_id, item_id, idea_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, groupId, subjectId, me.id, tag.item, tag.idea, msg, t).run();
    await markChatRead(env, me.id, groupId, subjectId);
    ctx?.waitUntil(chatPosted(env, me, groupId, subjectId, { id, body: msg }).catch((err) => console.error("chat push", err)));
    // Sweep messages past the keep window now and then.
    if (Math.random() < 0.05) await env.DB.prepare("DELETE FROM chat_messages WHERE created_at < ?").bind(chatCutoff()).run().catch(() => {});
    const r = await env.DB.prepare(`${CHAT_SELECT} WHERE c.id = ?`).bind(id).first();
    return { message: chatOut(r, me.id, await nicknamesFor(env, me.id)) };
  },

  // Fix your own message within 15 minutes. { id, body }
  async "POST chat/edit"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await chatMessageFor(env, me, b.id);
    if (r.author_id !== me.id || r.deleted_at) fail(404, "Message not found.");
    if (Date.now() - Date.parse(r.created_at) >= CHAT_EDIT_MS) fail(400, "Messages can only be edited for 15 minutes.");
    const msg = text(b.body, LIMITS.chat, "Message", true);
    await env.DB.prepare("UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?").bind(msg, now(), r.id).run();
    return { message: chatOut({ ...r, body: msg, edited_at: now() }, me.id, await nicknamesFor(env, me.id)) };
  },

  // Your own message, or any message if you're the circle's admin. Shows as "Message removed". { id }
  async "POST chat/delete"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await chatMessageFor(env, me, b.id);
    if (r.author_id !== me.id && !(await isAdmin(env, r.group_id, me.id))) fail(403, "You can only remove your own messages.");
    await env.DB.prepare("UPDATE chat_messages SET deleted_at = ?, body = '' WHERE id = ? AND deleted_at IS NULL").bind(now(), r.id).run();
    return { ok: true };
  },

  // Newest cards first. before: the `next` cursor from the last page. Cards whose wishes all went out of view are
  // skipped, so a page can come back with fewer than 20 while there's still more.
  async "GET feed"(req, env, url) {
    const me = await auth(req, env);
    const before = url.searchParams.get("before") || "9999";
    const { results } = await env.DB.prepare(
      `SELECT f.* FROM feed f WHERE ${FEED_SEES} AND f.updated_at < ?2 AND f.updated_at > ?3 ORDER BY f.updated_at DESC LIMIT ${FEED_PAGE + 1}`,
    ).bind(me.id, String(before), feedCutoff()).all();
    const page = results.slice(0, FEED_PAGE);
    return { cards: await feedCards(env, me.id, page), next: results.length > FEED_PAGE ? page[page.length - 1].updated_at : null, emoji: FEED_EMOJI };
  },

  // { body, shareId?, groupId? }. groupId: just that circle (one of yours); absent = all your circles.
  // Sharing a card is allowed with no text. Posts can't be shared again.
  async "POST feed/post"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const share = b.shareId ? await feedRowFor(env, me.id, b.shareId) : null;
    if (share?.kind === "post") fail(400, "Posts can't be shared again.");
    const msg = text(b.body, LIMITS.chat, "Post", !share);
    let groupId = null;
    if (b.groupId) {
      if (!(await myGroupIds(env, me.id)).includes(String(b.groupId))) fail(400, "Pick one of your circles.");
      groupId = String(b.groupId);
    }
    await rateLimit(env, `feed:p:${me.id}`, ABUSE.feedPostsPerMember);
    const id = newId(), t = now();
    await env.DB.prepare("INSERT INTO feed (id, actor_id, kind, group_id, body, share_id, created_at, updated_at) VALUES (?, ?, 'post', ?, ?, ?, ?, ?)")
      .bind(id, me.id, groupId, msg || null, share?.id || null, t, t).run();
    const row = await env.DB.prepare("SELECT * FROM feed WHERE id = ?").bind(id).first();
    return { card: (await feedCards(env, me.id, [row]))[0] };
  },

  // Fix your own post. { id, body }
  async "POST feed/edit"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await feedRowFor(env, me.id, b.id);
    if (r.actor_id !== me.id || r.kind !== "post") fail(404, "That post isn't there anymore.");
    const msg = text(b.body, LIMITS.chat, "Post", !r.share_id);
    await env.DB.prepare("UPDATE feed SET body = ?, edited_at = ? WHERE id = ?").bind(msg || null, now(), r.id).run();
    const row = await env.DB.prepare("SELECT * FROM feed WHERE id = ?").bind(r.id).first();
    return { card: (await feedCards(env, me.id, [row]))[0] };
  },

  // Take one of your cards off the feed (a post, or an automatic one you'd rather not show). { id }
  async "POST feed/delete"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await feedRowFor(env, me.id, b.id);
    if (r.actor_id !== me.id) fail(403, "You can only remove your own posts.");
    await env.DB.prepare("UPDATE feed SET deleted_at = ? WHERE id = ?").bind(now(), r.id).run();
    return { ok: true };
  },

  // { id, emoji }: one reaction per person. The same emoji again, or null, takes it back.
  async "POST feed/react"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await feedRowFor(env, me.id, b.id);
    const cur = await env.DB.prepare("SELECT emoji FROM feed_reactions WHERE feed_id = ? AND member_id = ?").bind(r.id, me.id).first();
    const emoji = b.emoji == null || b.emoji === cur?.emoji ? null : String(b.emoji);
    if (emoji && !FEED_EMOJI.includes(emoji)) fail(400, "Pick one of the reactions.");
    if (emoji) {
      await env.DB.prepare(
        "INSERT INTO feed_reactions (feed_id, member_id, emoji, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (feed_id, member_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at",
      ).bind(r.id, me.id, emoji, now()).run();
    } else {
      await env.DB.prepare("DELETE FROM feed_reactions WHERE feed_id = ? AND member_id = ?").bind(r.id, me.id).run();
    }
    return { card: (await feedCards(env, me.id, [r]))[0] || null };
  },

  // Who reacted to a card (people you share a circle with).
  async "GET feed/reactions"(req, env, url) {
    const me = await auth(req, env);
    const r = await feedRowFor(env, me.id, url.searchParams.get("id"));
    const { results } = await env.DB.prepare(
      `SELECT x.member_id, x.emoji, m.name FROM feed_reactions x JOIN members m ON m.id = x.member_id
        WHERE x.feed_id = ?2 AND ${FEED_KNOWS("x.member_id")} ORDER BY x.created_at`,
    ).bind(me.id, r.id).all();
    const nicks = await nicknamesFor(env, me.id);
    return { people: results.map((x) => ({ id: x.member_id, name: x.member_id === me.id ? "You" : nicks.get(x.member_id) || x.name, emoji: x.emoji })) };
  },

  async "GET feed/comments"(req, env, url) {
    const me = await auth(req, env);
    const r = await feedRowFor(env, me.id, url.searchParams.get("id"));
    return { comments: await feedCommentsFor(env, me.id, r) };
  },

  // { id, body }
  async "POST feed/comment"(req, env, url, ctx) {
    const me = await auth(req, env);
    const b = await body(req);
    const r = await feedRowFor(env, me.id, b.id);
    const msg = text(b.body, LIMITS.chat, "Comment", true);
    await rateLimit(env, `feed:c:${me.id}`, ABUSE.feedCommentsPerMember);
    await env.DB.prepare("INSERT INTO feed_comments (id, feed_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(newId(), r.id, me.id, msg, now()).run();
    ctx?.waitUntil(feedCommented(env, me, r, msg).catch((err) => console.error("feed push", err)));
    return { comments: await feedCommentsFor(env, me.id, r) };
  },

  // Your own comment, or any comment on your card. { id }
  async "POST feed/comment/delete"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const c = await env.DB.prepare("SELECT id, feed_id, author_id FROM feed_comments WHERE id = ? AND deleted_at IS NULL").bind(String(b.id || "")).first();
    if (!c) fail(404, "That comment isn't there anymore.");
    const r = await feedRowFor(env, me.id, c.feed_id);
    if (c.author_id !== me.id && r.actor_id !== me.id) fail(403, "You can only remove your own comments.");
    await env.DB.prepare("UPDATE feed_comments SET deleted_at = ?, body = '' WHERE id = ?").bind(now(), c.id).run();
    return { comments: await feedCommentsFor(env, me.id, r) };
  },

  // A member's wish list. Purchased marks are included only when you are not the owner.
  // Circles home: up to 3 open wishes per person you share a circle with (top picks first), and the newest open wishes
  // across everyone ("Fresh wishes"). Open means visible to you and not taken this season. For someone you look after
  // with purchases hidden (surpriseModes "hide"), taken wishes still show, so the preview never gives a purchase away.
  async "GET peeks"(req, env) {
    const me = await auth(req, env);
    const t = today();
    const hide = [...(await surpriseModes(env, me.id))].filter(([, m]) => m === "hide").map(([id]) => id);
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.owner_id, i.title, i.image_url, i.price_cents, i.price_est_cents, i.price_range, i.priority, i.category, i.category_auto, i.created_at
         FROM items i
        WHERE i.owner_id != ? AND i.removed_at IS NULL
          AND (${ITEM_VISIBLE} OR (i.held_secret = 1 AND i.owner_id IN (SELECT value FROM json_each(?)) AND ${ITEM_VISIBLE_SECRET}))
          AND (i.quantity != 1 OR i.owner_id IN (SELECT value FROM json_each(?))
               OR NOT EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.season >= ?))
        ORDER BY i.owner_id, (i.priority = 'must') DESC, i.created_at DESC`,
    ).bind(me.id, me.id, JSON.stringify(hide), me.id, JSON.stringify(hide), t).all();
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
