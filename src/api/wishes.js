// API routes: Lists and wishes: viewing a list, saving and removing wishes, marking (claim), group gifts, gift cards, link and photo lookups, nicknames, share links, quick add.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { callGemini } from "../gemini.js";
import { LIMITS as ABUSE } from "../limits.js";
import {
  DETAILS_V, FIND_PROMPT, FIND_SCHEMA, IDENTIFY_PROMPT, IDENTIFY_SCHEMA, NAME_PROMPT, NAME_SCHEMA,
  RECOMMEND_PROMPT, RECOMMEND_SCHEMA, REFRESH_BATCH, bestLink, estimatePrice, groundedUrls, guessCategorySoon,
  markUnfilled, nameKey, quickAdd, refreshRow, tooClose,
} from "../lib/ai.js";
import {
  CATEGORIES, GIFT_CARD_NAMES, HttpError, LIMITS, PAY_APPS, PHOTO_RE, bdayOf, category, dollars, dropWishPhoto, fail,
  newId, newToken, nicknamesFor, now, rateLimit, renameRow, text, today, underLimit, wishPhotoRows,
  wishPhotoValue,
} from "../lib/core.js";
import { alsoOut, alsoPush, closeAlso, logClaim, openAlso } from "../lib/claim-log.js";
import { kindOfCode, lastOccasion, pickOccasion } from "../lib/occasions.js";
import { canManage, fixerFor, ownerFor, sha256, surpriseIdea, surpriseModes, surpriseRows } from "../lib/looked-after.js";
import {
  IMAGE_SET, ITEM_LOOKUP, ITEM_VISIBLE, ITEM_VISIBLE_SECRET, LINK_COLS, auth, body, bundleCleanup, cents, hideStrangers, imageLink,
  knownPeople, link, linkInfo, openedAsk, priceAuto, profileOf, settleReceived, sharesGroup, snapshotGifts, unsecret,
} from "../lib/members.js";
import { groupGiftStarted } from "../lib/notify.js";
import { cachePreview, cachedPreview, decode, isImage, livePrice, lookupLink, previewLink, savedLivePrice } from "../lib/products.js";
import { shareToken } from "../lib/share.js";
import { chatCounts, feedWish, myGroupIds } from "../lib/social.js";
import {
  IDEA_SELECT, canSeeIdea, fixGroupBuyer, giftCardsFor, giftOut, groupGiftPush, ideaOut, itemOut, myGroup,
  quantityValue, receivedOut, sizeColorRows,
} from "../lib/wishes.js";
import accountRoutes from "./account.js";

// "Got it myself" shown to your household: the last 90 days, and only if you turned it on (migration 0068).
const GOT_SELF_SHOWN_DAYS = 90;
async function gotSelfShared(env, id) {
  const r = await env.DB.prepare("SELECT household_id, got_self_hh FROM members WHERE id = ?").bind(id).first();
  return r?.household_id ? !!r.got_self_hh : null;
}
const householdSeesGotSelf = async (env, viewer, owner) => viewer !== owner && !!(await env.DB.prepare(
  "SELECT 1 FROM members o JOIN members v ON v.household_id = o.household_id WHERE o.id = ? AND v.id = ? AND o.household_id IS NOT NULL AND o.got_self_hh = 1",
).bind(owner, viewer).first());

export default {

  async "GET list"(req, env, url) {
    const me = await auth(req, env);
    const memberId = url.searchParams.get("member") || me.id;
    if (!(await sharesGroup(env, me.id, memberId))) fail(404, "List not found.");
    const member = await env.DB.prepare("SELECT id, name, last_name, photo_at AS photo, birthday, opened_season FROM members WHERE id = ?").bind(memberId).first();
    if (!member) fail(404, "List not found.");
    member.lastName = member.last_name || null;
    const bday = bdayOf(member);
    const openedRow = { birthday: member.birthday, opened_season: member.opened_season };
    delete member.last_name;
    delete member.birthday;
    delete member.opened_season;
    const own = memberId === me.id;
    const manage = !own && (await canManage(env, me.id, memberId));
    const nicks = own ? new Map() : await nicknamesFor(env, me.id);
    member.fullName = member.name;
    member.name = nicks.get(member.id) || member.name;
    member.profile = await profileOf(env, member.id);

    if (own) {
      await settleReceived(env, me.id);
      const { results: rows } = await env.DB.prepare(
        "SELECT * FROM items WHERE owner_id = ? AND removed_at IS NULL ORDER BY draft, (priority = 'must') DESC, created_at",
      )
        .bind(me.id)
        .all();
      const all = rows.map(unsecret);
      const results = all.filter((r) => !r.received_at);
      const ownLinks = linkInfo(all, null).links;
      const { results: hidden } = await env.DB.prepare(
        "SELECT h.item_id, h.group_id FROM item_hidden h JOIN items i ON i.id = h.item_id WHERE i.owner_id = ?",
      )
        .bind(me.id)
        .all();
      const { results: cards } = await env.DB.prepare("SELECT brand FROM gift_cards WHERE member_id = ? ORDER BY created_at, brand")
        .bind(me.id)
        .all();
      return {
        member,
        own,
        items: results.map((r) => ({
          ...itemOut(r),
          ...(r.held_season ? { heldOccasion: kindOfCode(r.held_season, bday) } : {}),
          hiddenFrom: hidden.filter((h) => h.item_id === r.id).map((h) => h.group_id),
          goesWith: ownLinks.get(r.id) || [],
        })),
        // Just the brands. Who is giving one never comes back to the owner.
        giftCards: cards.filter((c) => GIFT_CARD_NAMES.has(c.brand)).map((c) => ({ brand: c.brand })),
        received: receivedOut(all, bday),
        // Whether your household sees what you got yourself (null: you're not in a household).
        gotSelfShared: await gotSelfShared(env, me.id),
        // Asked of everyone with wishes, marked or not. What was held only shows after a yes.
        askOpened: openedAsk(openedRow, all),
      };
    }

    const t = today();
    const surprise = (await surpriseModes(env, me.id)).get(memberId) || null;
    // Hold anything from an occasion that just passed before anyone shops from it.
    await settleReceived(env, memberId);
    // With purchases hidden, a wish held in secret stays on the list too: it going missing would say it was bought.
    const VISIBLE = surprise === "hide" ? ITEM_VISIBLE_SECRET : ITEM_VISIBLE;
    // A removed wish only stays while someone still has it marked; a hidden one only for its buyers.
    // With purchases hidden (surpriseModes), a removed wish only stays while you have it marked.
    const { results } = await env.DB.prepare(
      `SELECT i.* FROM items i
        WHERE i.owner_id = ?
          AND (i.removed_at IS NULL OR EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.season >= ?${surprise === "hide" ? " AND c.buyer_id = ?" : ""}))
          AND (${VISIBLE} OR EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.season >= ? AND c.buyer_id = ?))
        ORDER BY (i.priority = 'must') DESC, i.created_at, i.id`,
    )
      .bind(memberId, t, ...(surprise === "hide" ? [me.id] : []), me.id, t, me.id)
      .all();
    // Linked wishes: one whose partner this viewer can't see (a draft, hidden from their circles) stays out,
    // unless they already marked it.
    const { results: linkRows } = await env.DB.prepare(`SELECT ${LINK_COLS}, held_secret, ${VISIBLE} AS vis FROM items i WHERE i.owner_id = ?`)
      .bind(me.id, memberId)
      .all();
    const link = linkInfo(surprise === "hide" ? linkRows.map(unsecret) : linkRows, new Set(linkRows.filter((r) => r.vis).map((r) => r.id)));
    const { results: allMarks } = await env.DB.prepare(
      `SELECT c.item_id, c.season, c.buyer_id, c.qty, c.chip_in, c.price_cents, c.lead, c.bought_at, c.total_cents, c.paid_at, m.name AS buyer_name, m.pay_app, m.pay_handle
         FROM claims c JOIN items i ON i.id = c.item_id JOIN members m ON m.id = c.buyer_id
        WHERE i.owner_id = ? AND c.season >= ? ORDER BY c.created_at, c.buyer_id`,
    ).bind(memberId, t).all();
    const marks = surpriseRows(allMarks, surprise, me.id);
    // Anyone who bought a wish someone else has marked. Only the people who bought it get to see that.
    const also = await openAlso(env, memberId);
    // Suggestions shared by others (with everyone, or with your household), plus your own ideas for this person.
    const { results: ideas } = await env.DB.prepare(
      `${IDEA_SELECT}
        WHERE p.subject_id = ? AND (p.author_id = ? OR p.shared = 1 OR p.hh_share = 1 OR c.buyer_id = ?)
        ORDER BY (c.buyer_id IS NOT NULL), p.created_at`,
    )
      .bind(today(), memberId, me.id, me.id)
      .all();
    const visible = [];
    const known = await knownPeople(env, me.id);
    for (const r of hideStrangers(ideas, known)) if (await canSeeIdea(env, me.id, r)) visible.push(ideaOut(renameRow(surpriseIdea(r, surprise, me.id), nicks), me.id));
    return {
      member,
      own,
      canManage: manage,
      // Someone you look after as their manager or household: whether you chose to see what's been bought.
      ...(surprise ? { surprise: { show: surprise === "peek" } } : {}),
      // Someone you look after: their share link, if it's on.
      shareToken: manage ? (await env.DB.prepare("SELECT share_token FROM members WHERE id = ?").bind(memberId).first())?.share_token || null : undefined,
      // Someone you look after: their received wishes, and held ones waiting on "Did you get this?".
      ...(manage ? await (async () => {
        const { results: theirs } = await env.DB.prepare("SELECT * FROM items WHERE owner_id = ? AND removed_at IS NULL").bind(memberId).all();
        const mine = theirs.map(unsecret);
        return { askOpened: openedAsk(openedRow, theirs), received: receivedOut(mine, bday), held: mine.filter((r) => r.held_season).map((r) => ({ id: r.id, title: r.title, held: r.held_season, heldOccasion: kindOfCode(r.held_season, bday) })) };
      })() : {}),
      giftCards: (await giftCardsFor(env, memberId, me.id)).map((c) => (surprise === "hide" ? { ...c, others: 0 } : c)),
      // Their household, if they chose to share it: what they got themselves lately.
      ...(await householdSeesGotSelf(env, me.id, memberId) ? { gotSelf: (await env.DB.prepare(
        `SELECT id, title, url, image_url, price_cents, got_self_at FROM items
          WHERE owner_id = ? AND got_self_at IS NOT NULL AND removed_at IS NULL AND got_self_at >= ? ORDER BY got_self_at DESC LIMIT 20`,
      ).bind(memberId, new Date(Date.now() - GOT_SELF_SHOWN_DAYS * 86400000).toISOString()).all()).results
        .map((r) => ({ id: r.id, title: r.title, url: r.url, image_url: r.image_url, price_cents: r.price_cents, at: r.got_self_at })) } : {}),
      items: results
        .filter((r) => !link.blocked.has(r.id) || marks.some((c) => c.item_id === r.id && c.buyer_id === me.id))
        .map((r) => ({
          ...itemOut(unsecret(r)),
          // Got it themselves: gone from the list like a removed wish, for whoever had it marked.
          removed: !!(r.removed_at || r.got_self_at),
          ...(r.got_self_at ? { gotSelf: true } : {}),
          ...giftOut(r, hideStrangers(marks.filter((c) => c.item_id === r.id), known), me.id, surprise ? new Map() : nicks, !surprise),
          ...alsoOut(marks.filter((c) => c.item_id === r.id), hideStrangers(surpriseRows(also.filter((c) => c.item_id === r.id), surprise && "peek", me.id), known), me.id, surprise ? new Map() : nicks),
          goesWith: link.links.get(r.id) || [],
        })),
      suggestions: visible.filter((i) => !i.mine),
      myIdeas: visible.filter((i) => i.mine),
      // Messages tagged to each wish or suggestion, across the circles you share with them ("item:<id>" -> count).
      // Only here, on someone else's list: the owner's own list never gets this.
      chatCounts: await chatCounts(env, me.id, memberId),
    };
  },

  // Add (no id) or edit (id) one of your own items. size and color: free text, absent = unchanged. New items start in "Maybe" (draft) until published.
  // "Must have" only applies to published items, so it is dropped on drafts.
  // as: someone you look after (their wishes skip Maybe and go straight on their list).
  async "POST item/save"(req, env, url, ctx) {
    const me = await auth(req, env);
    const b = await body(req);
    // fix: whoever runs Hints tidying up someone's existing wish (fixerFor). Someone they look after uses the usual path.
    const fixing = b.fix === true && !!b.id && !!b.as && !(await canManage(env, me.id, b.as));
    const owner = fixing ? await fixerFor(env, me, b.as) : await ownerFor(env, me, b.as);
    const forOther = owner !== me.id;
    const existing = b.id
      ? await env.DB.prepare("SELECT draft, priority FROM items WHERE id = ? AND owner_id = ? AND removed_at IS NULL").bind(b.id, owner).first()
      : null;
    if (b.id && !existing) fail(404, "Item not found.");
    // Top pick and how many stay the person's call.
    if (fixing) { b.priority = existing.priority; delete b.quantity; }
    // publish: a new wish of your own goes straight on your list (with its Top pick) instead of starting in Maybe.
    // On an existing Maybe wish, publish: true puts it on your list as it's saved (keeping its Top pick).
    const publishing = !forOther && b.publish === true && (!existing || !!existing.draft);
    const isDraft = existing ? !!existing.draft && !publishing : !forOther && !publishing;
    const fields = [
      text(b.title, LIMITS.title, "Title", true),
      link(b.url),
      cents(b.price),
      text(b.notes, LIMITS.notes, "Notes"),
      !isDraft && b.priority === "must" ? "must" : null,
    ];
    const t = now();
    const image = fields[1] ? imageLink(b.image) : null;
    // photo: your own picture for it (absent = leave as is, null or "" = remove).
    const photo = b.photo === undefined ? undefined : wishPhotoValue(b.photo);
    // hiddenFrom: family ids to hide this item from (absent = leave as is). Only your own families count.
    const hideRows = (id) => async () => {
      if (!Array.isArray(b.hiddenFrom) || forOther) return [];
      const mine = new Set(await myGroupIds(env, me.id));
      const ids = [...new Set(b.hiddenFrom.map(String))].filter((g) => mine.has(g));
      return [
        env.DB.prepare("DELETE FROM item_hidden WHERE item_id = ?").bind(id),
        ...ids.map((g) => env.DB.prepare("INSERT INTO item_hidden (item_id, group_id) VALUES (?, ?)").bind(id, g)),
      ];
    };
    if (b.id) {
      const res = await env.DB.prepare(
        `UPDATE items SET ${IMAGE_SET}, title = ?4, url = ?2, price_cents = ?5, notes = ?6, priority = ?7, updated_at = ?3,
            category_auto = CASE WHEN title IS ?4 THEN category_auto ELSE NULL END
          WHERE id = ?8 AND owner_id = ?9 AND removed_at IS NULL`,
      )
        .bind(image, fields[1], t, fields[0], fields[2], fields[3], fields[4], b.id, owner)
        .run();
      if (!res.meta.changes) fail(404, "Item not found.");
      const rows = await hideRows(b.id)();
      rows.push(...sizeColorRows(env, b.id, b));
      // category absent (e.g. the Top pick toggle) leaves it as is.
      // A full save from the wish form also counts as reviewed, so the details refresh leaves it alone.
      if (b.category !== undefined) rows.push(env.DB.prepare("UPDATE items SET category = ?, details_v = ? WHERE id = ?").bind(category(b.category), DETAILS_V, b.id));
      rows.push(env.DB.prepare("UPDATE items SET price_auto = ? WHERE id = ?").bind(priceAuto(b, fields), b.id));
      if (b.quantity !== undefined) rows.push(env.DB.prepare("UPDATE items SET quantity = ? WHERE id = ?").bind(quantityValue(b.quantity), b.id));
      rows.push(...wishPhotoRows(env, b.id, photo, image, t));
      // Published as it's saved: sorts as a new wish, like item/publish.
      if (publishing && existing.draft) rows.push(env.DB.prepare("UPDATE items SET draft = 0, created_at = ?, updated_at = ? WHERE id = ?").bind(t, t, b.id));
      await env.DB.batch(rows);
      if (publishing && existing.draft) await feedWish(env, owner, b.id);
      await markUnfilled(env, "items", b.id, b, fields[1]);
      guessCategorySoon(env, ctx, b.id);
      return { id: b.id };
    }
    const { n: itemCount } = await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE owner_id = ? AND removed_at IS NULL").bind(owner).first();
    if (itemCount >= ABUSE.itemsPerMember) fail(409, `That list is full (${ABUSE.itemsPerMember} wishes). Remove a few to add more.`);
    const id = newId();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO items (id, owner_id, title, url, price_cents, notes, priority, created_at, updated_at, image_url, image_checked_at, category, draft, details_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${DETAILS_V})`,
      ).bind(id, owner, ...fields, t, t, image, image ? t : null, category(b.category), isDraft ? 1 : 0),
      env.DB.prepare("UPDATE items SET price_auto = ? WHERE id = ?").bind(priceAuto(b, fields), id),
      env.DB.prepare("UPDATE items SET quantity = ? WHERE id = ?").bind(b.quantity === undefined ? 1 : quantityValue(b.quantity), id),
      ...(await hideRows(id)()),
      ...sizeColorRows(env, id, b),
      ...(photo ? wishPhotoRows(env, id, photo, image, t) : []),
    ]);
    await markUnfilled(env, "items", id, b, fields[1]);
    if (!isDraft) await feedWish(env, owner, id);
    guessCategorySoon(env, ctx, id);
    return { id };
  },

  // Link one of your wishes to another ("Goes with"). kind: "together" (all or nothing: joins with's bundle,
  // or starts one), "needs" (only wanted along with `with`, one way), or null to unlink.
  // as: someone you look after.
  async "POST item/link"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const mine = (id) => env.DB.prepare("SELECT id, bundle_id, needs_id FROM items WHERE id = ? AND owner_id = ? AND removed_at IS NULL").bind(String(id || ""), owner).first();
    const item = await mine(b.id);
    if (!item) fail(404, "Item not found.");
    const kind = b.kind === "together" || b.kind === "needs" ? b.kind : null;
    const other = kind ? await mine(b.with) : null;
    if (kind && (!other || other.id === item.id)) fail(400, "Pick another wish on the list.");
    if (kind === "needs" && other.needs_id === item.id) fail(400, "That one is already only wanted with this. Pick Both or neither instead.");
    const rows = [];
    if (kind === "together") {
      const bundle = other.bundle_id || newId();
      rows.push(
        env.DB.prepare("UPDATE items SET bundle_id = ?, needs_id = NULL WHERE id = ?").bind(bundle, item.id),
        env.DB.prepare("UPDATE items SET bundle_id = ? WHERE id = ?").bind(bundle, other.id),
      );
      // Two wishes can't be both "only with each other" and together; together wins.
      if (other.needs_id === item.id) rows.push(env.DB.prepare("UPDATE items SET needs_id = NULL WHERE id = ?").bind(other.id));
    } else {
      rows.push(env.DB.prepare("UPDATE items SET bundle_id = NULL, needs_id = ? WHERE id = ?").bind(kind ? other.id : null, item.id));
    }
    if (item.bundle_id) rows.push(bundleCleanup(env, item.bundle_id));
    await env.DB.batch(rows);
    return { ok: true };
  },

  // Publish one of your "Maybe" items to your wish list. Undo with item/unpublish.
  // created_at is reset so it sorts as a new wish on the list.
  async "POST item/publish"(req, env) {
    const me = await auth(req, env);
    const { id } = await body(req);
    const t = now();
    const res = await env.DB.prepare(
      "UPDATE items SET draft = 0, sort_pos = NULL, created_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND removed_at IS NULL AND draft = 1",
    )
      .bind(t, t, id, me.id)
      .run();
    if (!res.meta.changes) fail(404, "Item not found or already on your list.");
    await feedWish(env, me.id, String(id));
    return { ok: true };
  },

  // Drag to reorder: your wish list's order, top to bottom. ids not yours are skipped. Doesn't count as an edit
  // (updated_at stays), so nobody sees "updated". as: someone you look after.
  async "POST item/order"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 500) : [];
    if (!ids.length) fail(400, "Nothing to order.");
    await env.DB.batch(ids.map((id, k) => env.DB.prepare("UPDATE items SET sort_pos = ? WHERE id = ? AND owner_id = ?").bind(k, id, owner)));
    return { ok: true };
  },

  // Move one of your published wishes back to "Maybe" (drafts only you can see) instead of removing it.
  // Top pick is dropped (it only applies to published wishes). Anyone who already marked it keeps seeing it,
  // the same as a wish hidden from their circle. Held and received wishes stay where they are. One held in secret
  // (held_secret) goes like any other, so the answer never says it was marked.
  async "POST item/unpublish"(req, env) {
    const me = await auth(req, env);
    const { id } = await body(req);
    const res = await env.DB.prepare(
      `UPDATE items SET draft = 1, priority = NULL, sort_pos = NULL, updated_at = ?, held_season = NULL, held_secret = 0
        WHERE id = ? AND owner_id = ? AND removed_at IS NULL AND draft = 0 AND (held_season IS NULL OR held_secret = 1) AND received_at IS NULL`,
    )
      .bind(now(), String(id || ""), me.id)
      .run();
    if (!res.meta.changes) fail(404, "Item not found or already in Maybe.");
    return { ok: true };
  },

  // Remove one of your items. If someone already bought it, keep it for them (flagged "removed").
  // "Did you get this?" for held wishes. got: true = received, false = still want it (back on the list).
  // all: true answers every held wish at once. as: someone you look after.
  async "POST item/got"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const where = `owner_id = ? AND held_season IS NOT NULL AND held_secret = 0${b.all ? "" : " AND id = ?"}`;
    const args = b.all ? [owner] : [owner, String(b.id || "")];
    const res = await env.DB.prepare(
      b.got
        ? `UPDATE items SET received_at = ?, received_season = held_season, settled_season = held_season, held_season = NULL WHERE ${where}`
        : `UPDATE items SET settled_season = held_season, held_season = NULL WHERE ${where}`,
    ).bind(...(b.got ? [now()] : []), ...args).run();
    if (!b.all && !res.meta.changes) fail(404, "Item not found.");
    return { ok: true, count: res.meta.changes };
  },

  // "Yes, I've opened my gifts" for a Christmas or birthday up to today (code, from askOpened). Now held wishes show
  // up under "Did you get this?". Answers the same whether or not anything was marked. as: someone you look after.
  async "POST list/opened"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const code = Number(b.code);
    const row = await env.DB.prepare("SELECT birthday FROM members WHERE id = ?").bind(owner).first();
    if (!Number.isInteger(code) || code < 20200101 || code > lastOccasion(row).code) fail(400, "That day hasn't come yet.");
    await env.DB.batch([
      env.DB.prepare("UPDATE members SET opened_season = MAX(opened_season, ?) WHERE id = ?").bind(code, owner),
      env.DB.prepare("UPDATE items SET held_secret = 0 WHERE owner_id = ? AND held_secret = 1 AND held_season <= ?").bind(owner, code),
    ]);
    await settleReceived(env, owner, code + 1);
    return { ok: true };
  },

  // "Got it myself": you bought one of your own wishes (or a Maybe). It leaves everyone's list and goes to Received,
  // dated the day you got it. Anyone who already marked it still sees it, with a note (like a removed wish), so they
  // can change plans. Answers the same whether or not anyone marked it. Held wishes use "Did you get this?" instead.
  async "POST item/gotself"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const at = now();
    const res = await env.DB.prepare(
      `UPDATE items SET received_at = ?, received_season = ?, got_self_at = ?, priority = NULL, sort_pos = NULL, updated_at = ?, held_season = NULL, held_secret = 0
        WHERE id = ? AND owner_id = ? AND removed_at IS NULL AND (held_season IS NULL OR held_secret = 1) AND received_at IS NULL`,
    ).bind(at, today(), at, at, String(b.id || ""), owner).run();
    if (!res.meta.changes) fail(404, "Item not found.");
    return { ok: true };
  },

  // Show (on: true) or hide what you got yourself from your household. Off by default.
  async "POST gotself/share"(req, env) {
    const me = await auth(req, env);
    const { on } = await body(req);
    await env.DB.prepare("UPDATE members SET got_self_hh = ? WHERE id = ?").bind(on ? 1 : 0, me.id).run();
    return { ok: true, on: !!on };
  },

  // The Thanked check on a received wish.
  async "POST item/thanked"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const res = await env.DB.prepare("UPDATE items SET thanked_at = ? WHERE id = ? AND owner_id = ? AND received_at IS NOT NULL")
      .bind(b.on ? now() : null, String(b.id || ""), owner).run();
    if (!res.meta.changes) fail(404, "Item not found.");
    return { ok: true };
  },

  // Put a received wish back on the list (it isn't asked about again for that occasion).
  async "POST item/unreceive"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const res = await env.DB.prepare("UPDATE items SET received_at = NULL, received_season = NULL, thanked_at = NULL, got_self_at = NULL WHERE id = ? AND owner_id = ? AND received_at IS NOT NULL")
      .bind(String(b.id || ""), owner).run();
    if (!res.meta.changes) fail(404, "Item not found.");
    return { ok: true };
  },

  async "POST item/remove"(req, env) {
    const me = await auth(req, env);
    const { id, as } = await body(req);
    const owner = await ownerFor(env, me, as);
    const item = await env.DB.prepare("SELECT id FROM items WHERE id = ? AND owner_id = ? AND removed_at IS NULL")
      .bind(id, owner)
      .first();
    if (!item) fail(404, "Item not found.");
    // Any mark, past or upcoming, keeps the wish (removed) so gift history and buyers' views survive.
    // Leaves its bundle (the rest stay together). Wishes only wanted with this one stay hidden from others
    // until the owner unlinks them (their own card says "Only with a removed wish").
    const { bundle_id: bundle } = await env.DB.prepare("SELECT bundle_id FROM items WHERE id = ?").bind(id).first();
    if (bundle) await env.DB.batch([env.DB.prepare("UPDATE items SET bundle_id = NULL WHERE id = ?").bind(id), bundleCleanup(env, bundle)]);
    const claimed = await env.DB.prepare("SELECT 1 FROM claims WHERE item_id = ?").bind(id).first();
    if (claimed) await snapshotGifts(env);
    if (claimed) {
      await env.DB.prepare("UPDATE items SET removed_at = ? WHERE id = ?").bind(now(), id).run();
    } else {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM claims WHERE item_id = ?").bind(id),
        env.DB.prepare("DELETE FROM item_hidden WHERE item_id = ?").bind(id),
        dropWishPhoto(env, id),
        env.DB.prepare("DELETE FROM items WHERE id = ?").bind(id),
      ]);
    }
    return { ok: true };
  },

  // Mark (on: true) or unmark someone else's item as purchased. Only the buyer can unmark their own mark.
  // A wish can have several buyers, up to items.quantity (0 = no limit), plus one group gift.
  // price: what you paid, or your share of a group gift (optional). qty: how many you're getting (default 1).
  // chipIn: true starts the group gift (needs one left) or joins it (same occasion as the group).
  // occasion: which of the owner's occasions it's for (YYYYMMDD; absent = keep it, or the soonest).
  // Returns started: true when this started a new group gift.
  async "POST claim"(req, env, url, ctx) {
    const b0 = await body(req);
    // An app still open from before the invite endpoint moved to invite/claim (it has no itemId).
    if (b0.token && !b0.itemId) return accountRoutes["POST invite/claim"](new Request(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(b0) }), env);
    const me = await auth(req, env);
    const { itemId, on, price, occasion, qty, chipIn } = b0;
    const paid = cents(price);
    const item = await env.DB.prepare(`SELECT i.id, i.owner_id, i.title, i.removed_at, i.quantity, ${ITEM_VISIBLE} AS visible FROM items i WHERE i.id = ?`)
      .bind(me.id, itemId)
      .first();
    // A removed wish of yours is "not found" either way (see ITEM_LOOKUP): it only still exists if someone marked it.
    if (!item || (item.owner_id === me.id && item.removed_at)) fail(404, "Item not found.");
    if (item.owner_id === me.id) fail(400, "You can't mark your own items.");
    const t = today();
    const { results: rows } = await env.DB.prepare("SELECT buyer_id, season, qty, chip_in, lead, bought_at FROM claims WHERE item_id = ? AND season >= ? ORDER BY created_at, buyer_id")
      .bind(itemId, t).all();
    const existing = rows.find((r) => r.buyer_id === me.id);
    // Hidden from all your shared families: only someone who already bought it can still change their mark.
    if (!item.visible && !existing) fail(404, "Item not found.");
    if (on) {
      const others = rows.filter((r) => r.buyer_id !== me.id);
      const groupOthers = others.filter((r) => r.chip_in);
      const usedByOthers = others.filter((r) => !r.chip_in).reduce((n, r) => n + (r.qty || 1), 0) + (groupOthers.length ? 1 : 0);
      const quantity = item.quantity ?? 1;
      const wantChip = chipIn === undefined ? !!existing?.chip_in : !!chipIn;
      let n = 1;
      if (!wantChip) {
        n = qty === undefined || qty === null || qty === "" ? (existing && !existing.chip_in ? existing.qty || 1 : 1) : Number(qty);
        if (!Number.isInteger(n) || n < 1 || n > 99) fail(400, "How many should be a number from 1 to 99.");
      }
      const need = wantChip ? (groupOthers.length ? 0 : 1) : n;
      if (quantity !== 0 && usedByOthers + need > quantity) {
        const left = Math.max(0, quantity - usedByOthers);
        await logClaim(env, item, me.id, "blocked", others[0]?.season ?? null).run();
        fail(409, left ? `Only ${left} left to get.` : "Someone already marked this as purchased.");
      }
      if (!existing && item.removed_at) fail(400, "This item was removed from the list.");
      // Everyone in a group gift goes with the occasion it was started for.
      const s = wantChip && groupOthers.length ? groupOthers[0].season : await pickOccasion(env, item.owner_id, occasion, existing?.season, { justBecause: true });
      // The check above can be stale by now: someone else may have tapped "I'll get this" in the meantime. So the
      // write itself re-checks what others hold (one statement, so nothing can slip in between) and changes
      // nothing if there's no room left.
      const room = `(?1 = 0 OR (SELECT COALESCE(SUM(CASE WHEN chip_in = 1 THEN 0 ELSE COALESCE(qty, 1) END), 0)
        + COALESCE(MAX(chip_in), 0) FROM claims WHERE item_id = ?2 AND season >= ?3 AND buyer_id <> ?4) + ?5 <= ?1)`;
      const roomArgs = [quantity, itemId, t, me.id, need];
      // The buyer can't switch to getting it on their own once they've bought it for the group.
      if (existing?.chip_in && existing.lead && existing.bought_at && !wantChip && groupOthers.length) fail(400, "You bought this for the group. Mark it not bought first.");
      const wrote = existing
        ? await env.DB.prepare(`UPDATE claims SET price_cents = ?6, season = ?7, qty = ?8, chip_in = ?9 WHERE item_id = ?2 AND season = ?10 AND buyer_id = ?4 AND ${room}`)
          .bind(...roomArgs, paid, s, n, wantChip ? 1 : 0, existing.season).run()
        : await env.DB.prepare(`INSERT INTO claims (item_id, season, buyer_id, price_cents, created_at, qty, chip_in) SELECT ?2, ?6, ?4, ?7, ?8, ?9, ?10 WHERE ${room}`)
          .bind(...roomArgs, s, paid, now(), n, wantChip ? 1 : 0).run();
      if (!wrote.meta?.changes) await logClaim(env, item, me.id, "blocked", s).run();
      if (!wrote.meta?.changes) fail(409, quantity === 1 ? "Someone already marked this as purchased." : "Someone just got some of these. Check how many are left.");
      // The history (claim_log): a new mark, or switching between your own and the group gift. Not price changes.
      if (!existing || !!existing.chip_in !== wantChip) await env.DB.batch([logClaim(env, item, me.id, wantChip ? "join" : "mark", s), closeAlso(env, item, me.id)]);
      await fixGroupBuyer(env, itemId);
      const started = wantChip && !groupOthers.length && !existing?.chip_in;
      if (started) ctx?.waitUntil(groupGiftStarted(env, me, item).catch((err) => console.error("group push", err)));
      return { ok: true, started };
    } else if (existing) {
      // The buyer of a group gift that's already bought hands it off (or marks it not bought) before leaving.
      if (existing.chip_in && existing.lead && existing.bought_at && rows.some((r) => r.chip_in && r.buyer_id !== me.id)) {
        fail(400, "You bought this for the group. Mark it not bought first, or hand it to someone else.");
      }
      // Someone who said they bought it too gets the mark, so it doesn't open up for a third person.
      const next = existing.chip_in ? null : (await openAlso(env, item.owner_id, itemId)).find((r) => !rows.some((c) => c.buyer_id === r.buyer_id));
      await env.DB.batch([
        env.DB.prepare("DELETE FROM claims WHERE item_id = ? AND season = ? AND buyer_id = ?").bind(itemId, existing.season, me.id),
        logClaim(env, item, me.id, existing.chip_in ? "leave" : "unmark", existing.season),
        ...(next ? [
          env.DB.prepare("INSERT OR IGNORE INTO claims (item_id, season, buyer_id, created_at) VALUES (?, ?, ?, ?)").bind(itemId, existing.season, next.buyer_id, now()),
          closeAlso(env, item, next.buyer_id),
          logClaim(env, item, next.buyer_id, "mark", existing.season),
        ] : []),
      ]);
      await fixGroupBuyer(env, itemId);
      if (next) return { ok: true, passedOn: true };
      // An item the owner already removed disappears once nobody has bought it.
      if (item.removed_at && rows.length === 1 && !(await env.DB.prepare("SELECT 1 FROM claims WHERE item_id = ?").bind(itemId).first())) {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM claims WHERE item_id = ?").bind(itemId),
          env.DB.prepare("DELETE FROM item_hidden WHERE item_id = ?").bind(itemId),
          dropWishPhoto(env, itemId),
          env.DB.prepare("DELETE FROM items WHERE id = ?").bind(itemId),
        ]);
      }
    }
    return { ok: true };
  },

  // You bought a wish someone else already has marked (on: true), or you don't have the extra one anymore (on: false).
  // It stays theirs. Whoever has it hears about it, and you both see it on the list, so one of you can return it.
  async "POST claim/also"(req, env, url, ctx) {
    const me = await auth(req, env);
    const { itemId, on } = await body(req);
    const item = await env.DB.prepare(`SELECT i.id, i.owner_id, i.title, i.quantity, ${ITEM_VISIBLE} AS visible FROM items i WHERE i.id = ?`)
      .bind(me.id, String(itemId || "")).first();
    // One answer for your own wishes, marked or not, removed or not.
    if (!item || item.owner_id === me.id) fail(404, "Item not found.");
    if (!on) {
      const closed = await closeAlso(env, item, me.id).run();
      if (closed.meta?.changes) await logClaim(env, item, me.id, "returned").run();
      return { ok: true };
    }
    if (!item.visible) fail(404, "Item not found.");
    const { results: rows } = await env.DB.prepare("SELECT buyer_id, season, qty, chip_in FROM claims WHERE item_id = ? AND season >= ? ORDER BY created_at, buyer_id")
      .bind(item.id, today()).all();
    if (rows.some((r) => r.buyer_id === me.id)) fail(400, "You already have this one marked.");
    const taken = rows.filter((r) => !r.chip_in).reduce((n, r) => n + (r.qty || 1), 0) + (rows.some((r) => r.chip_in) ? 1 : 0);
    if (!rows.length || item.quantity === 0 || taken < (item.quantity ?? 1)) fail(409, "Nobody has this one yet. Tap I'll get this to mark it.");
    const added = await env.DB.prepare(
      "INSERT OR IGNORE INTO claim_log (owner_id, item_id, title, actor_id, action, season, open, created_at) VALUES (?, ?, ?, ?, 'also', ?, 1, ?)",
    ).bind(item.owner_id, item.id, item.title, me.id, rows[0].season, now()).run();
    if (added.meta?.changes) ctx?.waitUntil(alsoPush(env, me, item, rows.map((r) => r.buyer_id)).catch((err) => console.error("also push", err)));
    return { ok: true };
  },

  // Group gifts: the buyer hands it to someone else in the group (to: their member id). Only before it's bought.
  async "POST group/buyer"(req, env, url, ctx) {
    const me = await auth(req, env);
    const b = await body(req);
    const { item, group, mine } = await myGroup(env, me, b.itemId);
    if (!mine.lead) fail(403, "Only the person buying it can hand it off.");
    if (mine.bought_at) fail(400, "It's already bought. Mark it not bought first.");
    const to = group.find((r) => r.buyer_id === String(b.to || "") && r.buyer_id !== me.id);
    if (!to) fail(400, "Pick someone in the group gift.");
    await env.DB.batch([
      env.DB.prepare("UPDATE claims SET lead = 0, paid_at = NULL WHERE item_id = ? AND season = ? AND buyer_id = ?").bind(item.id, mine.season, me.id),
      env.DB.prepare("UPDATE claims SET lead = 1, paid_at = NULL WHERE item_id = ? AND season = ? AND buyer_id = ?").bind(item.id, mine.season, to.buyer_id),
    ]);
    ctx?.waitUntil(groupGiftPush(env, item, [to.buyer_id], (who, id, nicks) => ({
      title: `You're buying the group gift for ${who}`,
      body: `${nicks.get(me.id) || me.name} handed ${item.title} to you. Everyone else will pay you back.`,
    })).catch((err) => console.error("group push", err)));
    return { ok: true };
  },

  // Group gifts: the buyer marks it bought (on: true, total: what it cost, optional) or not bought. The first
  // time, everyone else in the group hears about it so they can pay the buyer back.
  async "POST group/bought"(req, env, url, ctx) {
    const me = await auth(req, env);
    const b = await body(req);
    const { item, group, mine } = await myGroup(env, me, b.itemId);
    if (!mine.lead) fail(403, "Only the person buying it can mark it bought.");
    const total = b.on ? cents(b.total) : null;
    await env.DB.prepare("UPDATE claims SET bought_at = ?, total_cents = ? WHERE item_id = ? AND season = ? AND buyer_id = ?")
      .bind(b.on ? mine.bought_at || now() : null, total, item.id, mine.season, me.id).run();
    if (b.on && !mine.bought_at) {
      const others = group.filter((r) => r.buyer_id !== me.id && !r.paid_at);
      ctx?.waitUntil(groupGiftPush(env, item, others.map((r) => r.buyer_id), (who, id, nicks) => {
        const share = others.find((o) => o.buyer_id === id)?.price_cents, buyer = nicks.get(me.id) || me.name;
        return {
          title: `${buyer} bought the group gift for ${who}`,
          body: `${item.title}. ${share ? `Pay ${buyer} back ${dollars(share)} when you can.` : `Settle up with ${buyer} when you can.`}`,
        };
      }).catch((err) => console.error("group push", err)));
    }
    return { ok: true };
  },

  // Group gifts: the buyer checks someone off as paid back (on: true) or not (memberId: who).
  async "POST group/paid"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const { item, group, mine } = await myGroup(env, me, b.itemId);
    if (!mine.lead) fail(403, "Only the person buying it can check people off.");
    const who = group.find((r) => r.buyer_id === String(b.memberId || "") && r.buyer_id !== me.id);
    if (!who) fail(400, "Pick someone in the group gift.");
    await env.DB.prepare("UPDATE claims SET paid_at = ? WHERE item_id = ? AND season = ? AND buyer_id = ?")
      .bind(b.on ? now() : null, item.id, mine.season, who.buyer_id).run();
    return { ok: true };
  },

  // Where people pay you back for group gifts you buy: app (venmo, paypal, cashapp) and handle. Empty clears it.
  async "POST me/pay"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const handle = String(b.handle || "").trim().replace(/^[@$]+/, "");
    if (!handle) {
      await env.DB.prepare("UPDATE members SET pay_app = NULL, pay_handle = NULL WHERE id = ?").bind(me.id).run();
      return { ok: true, pay: null };
    }
    const app = String(b.app || "");
    if (!PAY_APPS.has(app)) fail(400, "Pick Venmo, PayPal or Cash App.");
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(handle)) fail(400, "That username should be letters, numbers, dashes or dots.");
    await env.DB.prepare("UPDATE members SET pay_app = ?, pay_handle = ? WHERE id = ?").bind(app, handle, me.id).run();
    return { ok: true, pay: { app, handle } };
  },

  // Replace your gift card brands with this set (keys from public/giftcards.js). No other details.
  // Removing a brand someone is already giving keeps their gift (they see it flagged "removed").
  async "POST giftcards/save"(req, env) {
    const me = await auth(req, env);
    const { brands, as } = await body(req);
    const owner = await ownerFor(env, me, as);
    if (!Array.isArray(brands)) fail(400, "Pick some gift cards.");
    const keys = [...new Set(brands.map(String))].filter((k) => GIFT_CARD_NAMES.has(k));
    if (keys.length > LIMITS.giftCards) fail(400, "That's more gift cards than we can show.");
    const t = now();
    const marks = keys.map(() => "?").join(", ");
    await env.DB.batch([
      keys.length
        ? env.DB.prepare(`DELETE FROM gift_cards WHERE member_id = ? AND brand NOT IN (${marks})`).bind(owner, ...keys)
        : env.DB.prepare("DELETE FROM gift_cards WHERE member_id = ?").bind(owner),
      // Keeps the original date for brands already there, so the order on the list stays put.
      ...keys.map((k) => env.DB.prepare("INSERT OR IGNORE INTO gift_cards (member_id, brand, created_at) VALUES (?, ?, ?)").bind(owner, k, t)),
    ]);
    return { ok: true, brands: keys };
  },

  // Give (on: true) or stop giving a gift card to someone, for one of their occasions (occasion: YYYYMMDD
  // of their Christmas or birthday; absent = the soonest). amount: optional, what you're putting on it.
  // Marking again with a new amount updates it. Never limited: everyone can give the same brand.
  // Stopping with no occasion takes back all your upcoming gifts of that brand for them.
  async "POST giftcard/give"(req, env) {
    const me = await auth(req, env);
    const { memberId, brand, on, amount, occasion } = await body(req);
    const key = String(brand || "");
    if (!GIFT_CARD_NAMES.has(key)) fail(404, "Gift card not found.");
    if (!memberId || memberId === me.id) fail(400, "You can't give yourself a gift card.");
    if (!(await sharesGroup(env, me.id, memberId))) fail(404, "List not found.");
    const mineAt = (s) =>
      env.DB.prepare("SELECT 1 FROM gift_card_gifts WHERE member_id = ? AND brand = ? AND season = ? AND buyer_id = ?").bind(memberId, key, s, me.id).first();
    if (on) {
      const paid = cents(amount);
      const s = await pickOccasion(env, memberId, occasion);
      if (await mineAt(s)) {
        await env.DB.prepare("UPDATE gift_card_gifts SET amount_cents = ? WHERE member_id = ? AND brand = ? AND season = ? AND buyer_id = ?")
          .bind(paid, memberId, key, s, me.id)
          .run();
      } else {
        const listed = await env.DB.prepare("SELECT 1 FROM gift_cards WHERE member_id = ? AND brand = ?").bind(memberId, key).first();
        if (!listed) fail(400, "This gift card was removed from the list.");
        await env.DB.prepare(
          "INSERT INTO gift_card_gifts (member_id, brand, season, buyer_id, amount_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
          .bind(memberId, key, s, me.id, paid, now())
          .run();
      }
    } else if (occasion !== undefined && occasion !== null && occasion !== "") {
      await env.DB.prepare("DELETE FROM gift_card_gifts WHERE member_id = ? AND brand = ? AND season = ? AND buyer_id = ?")
        .bind(memberId, key, Number(occasion), me.id)
        .run();
    } else {
      await env.DB.prepare("DELETE FROM gift_card_gifts WHERE member_id = ? AND brand = ? AND buyer_id = ? AND season >= ?")
        .bind(memberId, key, me.id, today())
        .run();
    }
    return { ok: true };
  },

  // Details refresh (see refreshRow): a few of your own wishes and ideas per call. The app calls this after
  // signing in until remaining is 0, then redraws.
  async "POST refresh"(req, env) {
    const me = await auth(req, env);
    const pick = (table, owner) => env.DB.prepare(
      `SELECT id, url FROM ${table} WHERE ${owner} = ? AND url IS NOT NULL AND url != '' AND details_v < ?${table === "items" ? " AND removed_at IS NULL" : ""} ORDER BY created_at DESC LIMIT ?`,
    ).bind(me.id, DETAILS_V, REFRESH_BATCH).all();
    const items = (await pick("items", "owner_id")).results.map((r) => ["items", r]);
    const ideas = items.length < REFRESH_BATCH ? (await pick("private_ideas", "author_id")).results.map((r) => ["private_ideas", r]) : [];
    const batch = [...items, ...ideas].slice(0, REFRESH_BATCH);
    // Nothing to refresh (the usual case, every time the app opens): no count, no more reads.
    if (!batch.length) return { checked: 0, updated: 0, remaining: 0 };
    // Over the limit: report nothing left, so the app stops asking until next time.
    if (!(await underLimit(env, `refresh:${me.id}`, ABUSE.refreshPerMember))) return { checked: 0, updated: 0, remaining: 0 };
    const done = await Promise.all(batch.map(([table, row]) => refreshRow(env, table, row)));
    const count = (table, owner) => env.DB.prepare(
      `SELECT COUNT(*) AS n FROM ${table} WHERE ${owner} = ? AND url IS NOT NULL AND url != '' AND details_v < ?${table === "items" ? " AND removed_at IS NULL" : ""}`,
    ).bind(me.id, DETAILS_V).first("n");
    const remaining = (await count("items", "owner_id")) + (await count("private_ideas", "author_id"));
    return { checked: batch.length, updated: done.filter(Boolean).length, remaining };
  },

  // Price guess for a wish or idea with no price. Anyone who can see it may ask; guessed once and shared.
  async "POST estimate"(req, env) {
    const me = await auth(req, env);
    const { kind, id } = await body(req);
    let row;
    if (kind === "item") {
      row = await env.DB.prepare(
        `SELECT i.id, i.title, i.url, i.brand, i.size, i.color, i.price_cents, i.price_est_cents FROM items i
           LEFT JOIN claims c ON c.item_id = i.id AND c.buyer_id = ?
          WHERE i.id = ? AND ${ITEM_LOOKUP}`,
      ).bind(me.id, id, me.id, me.id).first();
    } else if (kind === "idea") {
      const idea = await env.DB.prepare(`${IDEA_SELECT} WHERE p.id = ?`).bind(today(), id).first();
      if (idea && (await canSeeIdea(env, me.id, idea))) row = idea;
    }
    if (!row) fail(404, "Not found.");
    if (row.price_cents != null) return { price_est: null };
    if (row.price_est_cents != null) return { price_est: row.price_est_cents > 0 ? row.price_est_cents : null };
    // Counted only when Gemini is really asked: a saved guess costs nothing (each count is a database write).
    if (!(await underLimit(env, `estimate:${me.id}`, ABUSE.estimatePerMember))) return { price_est: null };
    const est = await estimatePrice(env, row).catch(() => undefined);
    if (est === undefined) return { price_est: null };
    const table = kind === "item" ? "items" : "private_ideas";
    await env.DB.prepare(`UPDATE ${table} SET price_est_cents = ? WHERE id = ? AND title IS ? AND url IS ? AND price_est_cents IS NULL`)
      .bind(est ?? -1, row.id, row.title, row.url).run();
    console.log(`estimate ${kind} -> ${est != null ? `$${est / 100}` : "none"}`);
    return { price_est: est };
  },

  // Product photo for an item or idea saved before photos existed (or whose link changed). Anyone who
  // can see it may ask; the lookup runs once per link, and the result is shared with everyone.
  async "POST image"(req, env) {
    const me = await auth(req, env);
    const { kind, id } = await body(req);
    let row;
    if (kind === "item") {
      row = await env.DB.prepare(
        `SELECT i.id, i.url, i.image_url, i.image_checked_at, i.price_cents, i.price_checked_at FROM items i
           LEFT JOIN claims c ON c.item_id = i.id AND c.buyer_id = ?
          WHERE i.id = ? AND ${ITEM_LOOKUP}`,
      ).bind(me.id, id, me.id, me.id).first();
    } else if (kind === "idea") {
      const idea = await env.DB.prepare(`${IDEA_SELECT} WHERE p.id = ?`).bind(today(), id).first();
      if (idea && (await canSeeIdea(env, me.id, idea))) row = idea;
    }
    if (!row) fail(404, "Not found.");
    const needImage = !row.image_checked_at;
    const needPrice = row.price_cents == null && !row.price_checked_at;
    if (!row.url || (!needImage && !needPrice)) return { image: row.image_url || null, price_cents: row.price_cents ?? null };
    // Counted only when the store page is really read (each count is a database write).
    if (!(await underLimit(env, `image:${me.id}`, ABUSE.imagePerMember))) return { image: null, price_cents: null };
    const preview = await previewLink(env, row.url).catch(() => ({}));
    const image = needImage ? preview.image || null : row.image_url || null;
    const price = needPrice && preview.price ? Math.round(preview.price * 100) : row.price_cents ?? null;
    const table = kind === "item" ? "items" : "private_ideas";
    // Only fills a price that is still empty, so an owner's own price always wins.
    await env.DB.prepare(
      `UPDATE ${table} SET image_url = ?1, image_checked_at = ?2, price_checked_at = ?2,
         price_auto = CASE WHEN price_cents IS NULL AND ?3 IS NOT NULL THEN ?6 ELSE price_auto END,
         price_cents = CASE WHEN price_cents IS NULL THEN ?3 ELSE price_cents END
        WHERE id = ?4 AND url IS ?5`,
    ).bind(image, now(), price, row.id, row.url, needPrice && preview.priceGuess ? 2 : 1).run();
    return { image, price_cents: price };
  },

  // Live prices for wishes and ideas on a list you're looking at. keys: ["item:<id>", "idea:<id>"], up to 12.
  // Only things you can see; Gemini lookups (blocked stores) run a few at a time.
  async "POST prices"(req, env) {
    const me = await auth(req, env);
    const { keys } = await body(req);
    const want = [...new Set((Array.isArray(keys) ? keys : []).map(String))].slice(0, 12);
    const rows = [];
    for (const key of want) {
      const [kind, id] = key.split(":");
      let row = null;
      if (kind === "item") {
        row = await env.DB.prepare(
          `SELECT i.id, i.url, i.price_cents, i.price_auto FROM items i LEFT JOIN claims c ON c.item_id = i.id AND c.buyer_id = ?
            WHERE i.id = ? AND ${ITEM_LOOKUP}`,
        ).bind(me.id, id, me.id, me.id).first();
      } else if (kind === "idea") {
        const idea = await env.DB.prepare(`${IDEA_SELECT} WHERE p.id = ?`).bind(today(), id).first();
        if (idea && (await canSeeIdea(env, me.id, idea))) row = idea;
      }
      if (row?.url) rows.push([key, row.url, row]);
    }
    // Counted only when some store really has to be read: prices saved in the last few hours cost nothing (each
    // count is a database write). Over the limit, just the saved ones.
    const saved = await Promise.all(rows.map(([, u]) => savedLivePrice(u)));
    if (saved.some((p) => !p) && !(await underLimit(env, `prices:${me.id}`, ABUSE.pricesPerMember))) {
      for (let k = rows.length - 1; k >= 0; k--) if (!saved[k]) rows.splice(k, 1);
    }
    const prices = {};
    for (let i = 0; i < rows.length; i += 4) {
      await Promise.all(rows.slice(i, i + 4).map(async ([key, u, row]) => {
        const p = await livePrice(env, u).catch(() => null);
        if (p && (p.price != null || p.inStock !== null)) prices[key] = { price: p.price, inStock: p.inStock, site: p.site, guess: !!p.guess, was: p.was ?? null, checkedAt: p.checkedAt };
        // A price that came from the link follows the store. Hand-typed prices are never touched.
        const cur = p?.price != null ? Math.round(p.price * 100) : null;
        // A jump of more than half either way is more likely a misread than a real change: say "check the price"
        // instead of "Now $X", and don't save it.
        const odd = cur != null && row.price_cents > 0 && (cur > row.price_cents * 1.5 || cur < row.price_cents * 0.5);
        if (odd) prices[key].odd = true;
        // Only exact prices sync; an exact one also clears a saved estimate (price_auto 2 -> 1).
        if (cur != null && !odd && !p.guess && row.price_auto && (cur !== row.price_cents || row.price_auto === 2)) {
          const table = key.startsWith("item:") ? "items" : "private_ideas";
          await env.DB.prepare(`UPDATE ${table} SET price_cents = ?, price_auto = 1 WHERE id = ? AND url IS ? AND price_auto IN (1, 2)`)
            .bind(cur, row.id, u).run().catch(() => {});
          prices[key].synced = cur;
        }
      }));
    }
    return { prices };
  },

  // Autofill: read a product link and return its name and price (nothing is saved).
  async "POST preview"(req, env) {
    const me = await auth(req, env);
    const { url, hint } = await body(req);
    await rateLimit(env, `preview:${me.id}`, ABUSE.previewPerMember, "That's a lot of links for now. Type the details in, or try again in a bit.");
    return previewLink(env, url, { ai: true, hint: typeof hint === "string" ? hint.slice(0, 150) : "" });
  },

  // The ✨ button: Gemini rewrites a messy wish name into a short, clear one. Nothing is saved.
  async "POST name"(req, env) {
    const me = await auth(req, env);
    if (!env.GEMINI_API_KEY) fail(500, "AI names aren't set up (missing GEMINI_API_KEY).");
    const b = await body(req);
    const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
    const title = str(b.title, LIMITS.title), url = str(b.url, LIMITS.url), brand = str(b.brand, LIMITS.brand);
    if (!title && !url) fail(400, "Type a name or paste a link first.");
    const avoid = (Array.isArray(b.avoid) ? b.avoid : []).map((x) => str(x, LIMITS.title)).filter(Boolean).slice(-5);
    await rateLimit(env, `name:${me.id}`, ABUSE.namePerMember, "That's a lot of new names for now. Try again in a bit, or type it in.");
    const r = await callGemini(env, NAME_PROMPT, [{ text: JSON.stringify({ name: title, link: url, brand, avoid }) }], NAME_SCHEMA, 15000);
    if (r.error) return r.error;
    const out = decode(String(r.data?.title || "")).replace(/\s+/g, " ").trim().slice(0, LIMITS.title);
    if (!out) fail(502, "Couldn't come up with a name. Try again.");
    return { title: out };
  },

  // Photo to suggestions: Gemini guesses what the item is and finds a store page for each. Nothing is stored.
  async "POST identify"(req, env) {
    const me = await auth(req, env);
    if (!env.GEMINI_API_KEY) fail(500, "Photo search isn't set up (missing GEMINI_API_KEY).");
    const { image } = await body(req, ABUSE.maxPhotoBody);
    await rateLimit(env, `identify:${me.id}`, ABUSE.identifyPerMember, "That's a lot of photo searches for now. Try again later, or type it in.");
    const match = typeof image === "string" && image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) fail(400, "That photo didn't come through. Try again.");
    if (match[2].length > 4_000_000) fail(400, "That photo is too large. Try a smaller one.");
    const photo = [{ inline_data: { mime_type: match[1], data: match[2] } }];
    // Search grounding finds real store pages. If the model or key can't do it (including a search quota or a
    // daily limit), fall back to a plain guess, which still names the item and links a store search.
    // The only time it doesn't fall back is a per-minute limit it already waited out: a second call would hit it too.
    let result = await callGemini(env, IDENTIFY_PROMPT, photo, IDENTIFY_SCHEMA, 40000, undefined, [{ google_search: {} }]);
    const q = result.quota;
    const perMinute = result.status === 429 && q && !q.daily && !q.notInPlan && !q.search;
    if (result.error && !perMinute) result = await callGemini(env, IDENTIFY_PROMPT, photo, IDENTIFY_SCHEMA, 25000);
    if (result.error) return result.error;
    const grounded = await groundedUrls(result.grounding);
    const clean = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const dollars = (v) => (typeof v === "number" && v > 0 && v < 100_000 ? Math.round(v) : null);
    const picked = (result.data?.suggestions || []).filter((x) => clean(x?.title, 1)).slice(0, 4);
    const suggestions = await Promise.all(picked.map(async (x) => {
      const search = clean(x.search, 150) || clean(x.title, 150);
      const where = await bestLink({ ...x, search }, grounded);
      return {
        title: clean(x.title, LIMITS.title),
        detail: clean(x.detail, 160),
        search,
        price_low: dollars(x.price_low),
        price_high: dollars(x.price_high),
        ...where,
      };
    }));
    return { suggestions };
  },

  // "Ideas for you" on My list: Gemini suggests new wishes from what's already on your list (product names,
  // brands and categories only), each with a store link like photo search. Nothing is saved; tapping one in the
  // app saves it to Maybe. avoid: names already shown, so "More ideas" brings new ones. Off in Settings = 403.
  async "POST recommend"(req, env) {
    const me = await auth(req, env);
    const pref = await env.DB.prepare("SELECT ideas_off FROM members WHERE id = ?").bind(me.id).first();
    if (pref?.ideas_off) fail(403, "Ideas for you is turned off. Turn it on in Settings.");
    if (!env.GEMINI_API_KEY) fail(500, "Ideas aren't set up (missing GEMINI_API_KEY).");
    const b = await body(req);
    const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
    const { results } = await env.DB.prepare(
      "SELECT title, brand, category FROM items WHERE owner_id = ? AND removed_at IS NULL ORDER BY created_at DESC LIMIT 40",
    ).bind(me.id).all();
    if (results.length < 2) fail(400, "Add a couple of wishes first, then we can suggest more.");
    const wishes = results.map((r) => ({ name: str(r.title, 120), brand: str(r.brand, LIMITS.brand), category: str(r.category, 30) }))
      .map((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => v)));
    const avoid = (Array.isArray(b.avoid) ? b.avoid : []).map((x) => str(x, 120)).filter(Boolean).slice(-24);
    await rateLimit(env, `recommend:${me.id}`, ABUSE.recommendPerMember, "That's a lot of ideas for now. Try again in a bit.");
    const input = [{ text: JSON.stringify({ wishes, avoid }) }];
    // Same fallback as photo search: no Google Search (quota or model) still gives ideas with a store search link.
    let result = await callGemini(env, RECOMMEND_PROMPT, input, RECOMMEND_SCHEMA, 40000, undefined, [{ google_search: {} }]);
    const q = result.quota;
    const perMinute = result.status === 429 && q && !q.daily && !q.notInPlan && !q.search;
    if (result.error && !perMinute) result = await callGemini(env, RECOMMEND_PROMPT, input, RECOMMEND_SCHEMA, 25000);
    if (result.error) return result.error;
    const grounded = await groundedUrls(result.grounding);
    const clean = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const dollars = (v) => (typeof v === "number" && v > 0 && v < 100_000 ? Math.round(v) : null);
    // Never suggest what's already on the list or was already shown.
    const taken = new Set([...results.map((r) => nameKey(r.title)), ...avoid.map(nameKey)]);
    const seen = [...results.map((r) => r.title), ...avoid];
    const picked = [];
    for (const x of result.data?.suggestions || []) {
      if (!clean(x?.title, 1) || taken.has(nameKey(x.title))) continue;
      // Another version of a wish, something already shown, or one of the other ideas again: skip it.
      if ([...seen, ...picked.map((p) => p.title)].some((t) => tooClose(t, x.title))) continue;
      picked.push(x);
      if (picked.length === 4) break;
    }
    const suggestions = await Promise.all(picked.map(async (x) => {
      const search = clean(x.search, 150) || clean(x.title, 150);
      const where = await bestLink({ ...x, search }, grounded);
      // No photo from the product page: the one Gemini saw in search, if it's really an image.
      if (!where.image) {
        const img = imageLink(clean(x.image, 2000));
        if (img && (await isImage(img))) where.image = img;
      }
      return {
        title: clean(x.title, LIMITS.title),
        detail: clean(x.detail, 90),
        category: CATEGORIES.has(x.category) ? x.category : "other",
        search,
        price_low: dollars(x.price_low),
        price_high: dollars(x.price_high),
        ...where,
      };
    }));
    return { suggestions };
  },

  // A real product photo for an "Ideas for you" suggestion that came back without one (the app asks for each, after
  // showing the ideas). { title, url, link }. A product link: look that page up. A store search: find the product
  // at a store we link to, which also upgrades the search link to its product page. Only the idea's name (written
  // by Gemini, never anything from the person) is sent. Cached a day per name.
  async "POST recommend/photo"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim().slice(0, LIMITS.title) : "";
    if (!title) fail(400, "Which idea?");
    const none = { image: null };
    if (!env.GEMINI_API_KEY) return none;
    const product = b.link === "product" && typeof b.url === "string" && /^https?:/i.test(b.url) ? link(b.url) : null;
    const key = `idea-photo:${nameKey(title)}:${product || ""}`;
    const hit = await cachedPreview(key);
    if (hit) return hit;
    if (!(await underLimit(env, `image:${me.id}`, ABUSE.imagePerMember))) return none;
    let out = none;
    if (product) {
      const found = await lookupLink(env, product, [title]).catch(() => null);
      if (found?.image) out = { image: found.image };
    } else {
      const r = await callGemini(env, FIND_PROMPT, [{ text: title }], FIND_SCHEMA, 25000, undefined, [{ google_search: {} }]);
      const d = r.data;
      if (d?.found) {
        const where = await bestLink({ links: Array.isArray(d.links) ? d.links : [], brand_domain: d.brand_domain || "", search: title, title }, await groundedUrls(r.grounding));
        let image = where.link === "product" ? where.image : null;
        if (!image) {
          const img = imageLink(typeof d.image === "string" ? d.image.trim() : "");
          if (img && (await isImage(img))) image = img;
        }
        out = where.link === "product" ? { image, url: where.url, store: where.store, link: "product", price: where.price ?? null } : { image };
      }
    }
    await cachePreview(key, out);
    return out;
  },

  // Turns "Ideas for you" on My list on or off (Settings). { on }
  async "POST ideas/pref"(req, env) {
    const me = await auth(req, env);
    const { on } = await body(req);
    await env.DB.prepare("UPDATE members SET ideas_off = ? WHERE id = ?").bind(on === false ? 1 : 0, me.id).run();
    return { ok: true, ideasOff: on === false };
  },

  // Your own name for someone (only you see it). An empty nickname goes back to their real name.
  async "POST nickname"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    if (!b.subjectId || b.subjectId === me.id || !(await sharesGroup(env, me.id, b.subjectId))) fail(400, "Pick who to rename.");
    const nickname = text(b.nickname, LIMITS.nickname, "Nickname");
    if (nickname === null) {
      await env.DB.prepare("DELETE FROM nicknames WHERE author_id = ? AND subject_id = ?").bind(me.id, b.subjectId).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO nicknames (author_id, subject_id, nickname, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (author_id, subject_id) DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at",
      )
        .bind(me.id, b.subjectId, nickname, now())
        .run();
    }
    return { ok: true };
  },

  // A profile photo. No sign-in needed (an <img> can't send the token); ids are random and photos aren't private.
  // The app adds the photo's version (?v=photo_at), so a changed photo is a new URL and this one can be cached for good.
  // ?m= a person, ?g= a circle, ?h= a household, ?p= a pet, ?c= a person's profile cover.
  async "GET photo"(req, env, url) {
    const q = url.searchParams;
    if (q.has("i") || q.has("d")) {
      // A wish's (i) or gift idea's (d) own photo (ids are random, like the others here).
      const row = q.has("i") ? await env.DB.prepare("SELECT photo FROM item_photos WHERE item_id = ?").bind(q.get("i") || "").first()
        : await env.DB.prepare("SELECT photo FROM idea_photos WHERE idea_id = ?").bind(q.get("d") || "").first();
      const m = row?.photo && PHOTO_RE.exec(row.photo);
      if (!m) return new Response("Not found", { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)),
        { headers: { "content-type": `image/${m[1]}`, "cache-control": "public, max-age=31536000, immutable" } });
    }
    const [table, id, col] = q.has("g") ? ["groups", q.get("g"), "photo"] : q.has("h") ? ["households", q.get("h"), "photo"] : q.has("p") ? ["pets", q.get("p"), "photo"]
      : q.has("c") ? ["members", q.get("c"), "cover"] : ["members", q.get("m"), "photo"];
    const row = await env.DB.prepare(`SELECT ${col} AS photo FROM ${table} WHERE id = ?`).bind(id || "").first();
    const m = row?.photo && PHOTO_RE.exec(row.photo);
    if (!m) return new Response("Not found", { status: 404 });
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    return new Response(bytes, { headers: { "content-type": `image/${m[1]}`, "cache-control": "public, max-age=31536000, immutable" } });
  },

  // Make a new share link (on: true; the old one stops working) or turn it off. as: someone you look after.
  async "POST share/link"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const owner = await ownerFor(env, me, b.as);
    const token = b.on ? shareToken() : null;
    await env.DB.prepare("UPDATE members SET share_token = ? WHERE id = ?").bind(token, owner).run();
    return { token };
  },

  // The add key for the "Add to Hints" iPhone Shortcut (on: true makes a new one, the old one stops working;
  // false turns it off). Shown once; only its hash is kept.
  async "POST addkey"(req, env) {
    const me = await auth(req, env);
    const { on } = await body(req);
    if (on) await rateLimit(env, `addkey:m:${me.id}`, ABUSE.addKeysPerMemberDay, "That's a lot of new keys today. Try again tomorrow.");
    const key = on ? `hk_${newToken()}` : null;
    await env.DB.prepare("UPDATE members SET add_key_hash = ? WHERE id = ?").bind(key ? await sha256(key) : null, me.id).run();
    return { key };
  },

  // The iPhone Share button, through the "Add to Hints" Shortcut (iPhones don't let web apps into the Share menu;
  // Android uses share_target in the manifest instead). No device sign-in: the x-hints-key header (or "key" in the
  // body) is the person's add key. Body: { text } with the shared link, alone or inside text ("Check out X!
  // https://..."), or { url }. The link is filled in like the Fill button and saved to Maybe, so nobody sees it
  // until it's published. Answers with one plain sentence that the Shortcut shows as a notification.
  async "POST quickadd"(req, env) {
    const say = (msg, status = 200) => new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    try {
      return say(await quickAdd(req, env));
    } catch (err) {
      if (err instanceof HttpError) return say(err.message, err.status);
      console.error("quickadd", err);
      return say("Something went wrong. Try again.", 500);
    }
  },
};
