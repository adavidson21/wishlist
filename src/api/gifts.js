// API routes: The Gifts tab: private ideas, purchases and their progress, budgets, done shopping, gift history and the tracker.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { json } from "../gemini.js";
import { LIMITS as ABUSE } from "../limits.js";
import { DETAILS_V, markUnfilled } from "../lib/ai.js";
import {
  ANY, GIFT_CARD_NAMES, GROUP_OTHERS_SQL, LIMITS, PURCHASE_ORDER, PURCHASE_STAGES, anyOf, bdayOf, byName, category, fail,
  newId, nicknamesFor, now, ownPhotoRows, renameRow, text,
  today, tracking, wishPhotoValue,
} from "../lib/core.js";
import { HOLIDAYS_SQL, forViewer, holidayNames, holidaysOf, householdBudgetAt, isXmasCode, kindOfCode, memberOccasions, occasionFromCode, occasionsFor, pickOccasion } from "../lib/occasions.js";
import {
  budgetTarget, givers, householdLabel, householdOf, mateSees, setSplitAmount, setterName, sharedFor,
  sharesBudget, splitEvenly,
} from "../lib/households.js";
import { surpriseIdea, surpriseModes } from "../lib/looked-after.js";
import { IMAGE_SET, auth, body, cents, imageLink, link, priceAuto, sharesGroup, snapshotGifts } from "../lib/members.js";
import { doneFor, isSkipped, skipsFor } from "../lib/notify.js";
import { myThinking } from "../lib/thinking.js";
import { IDEA_SELECT, PRICE_RANGES, RANGE_LOW, alsoForValue, ideaFor, ideaOut, ideaViewer, seesIdea, setIdeaClaim } from "../lib/wishes.js";

export default {

  // Your private ideas, optionally for one person (?subject=id).
  async "GET ideas"(req, env, url) {
    const me = await auth(req, env);
    const subject = url.searchParams.get("subject");
    const { results } = await env.DB.prepare(
      `${IDEA_SELECT} WHERE p.author_id = ?${subject ? " AND p.subject_id = ?" : ""} ORDER BY (c.buyer_id IS NOT NULL), p.updated_at DESC`,
    )
      .bind(today(), me.id, ...(subject ? [subject] : []))
      .all();
    const nicks = await nicknamesFor(env, me.id);
    const modes = await surpriseModes(env, me.id);
    return { ideas: results.map((r) => ideaOut(renameRow(surpriseIdea(r, modes.get(r.subject_id), me.id), nicks), me.id)) };
  },

  async "POST idea/save"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const fields = [
      text(b.title, LIMITS.title, "Idea", true),
      link(b.url),
      cents(b.price),
      text(b.note, LIMITS.notes, "Note"),
      b.shared ? 1 : 0,
    ];
    // household: your household sees it too. Absent = on for a new idea, unchanged on an edit.
    // photo: your own photo (data URL), null to go back to the store's, absent = unchanged.
    const photo = b.photo === undefined ? undefined : wishPhotoValue(b.photo);
    const t = now();
    const image = fields[1] ? imageLink(b.image) : null;
    let id = b.id;
    if (id) {
      const res = await env.DB.prepare(
        `UPDATE private_ideas SET ${IMAGE_SET}, title = ?4, url = ?2, price_cents = ?5, note = ?6, shared = ?7, updated_at = ?3, details_v = ${DETAILS_V}
          WHERE id = ?8 AND author_id = ?9`,
      )
        .bind(image, fields[1], t, fields[0], fields[2], fields[3], fields[4], id, me.id)
        .run();
      if (!res.meta.changes) fail(404, "Idea not found.");
      if ("alsoFor" in b) {
        const subject = (await env.DB.prepare("SELECT subject_id FROM private_ideas WHERE id = ?").bind(id).first()).subject_id;
        await env.DB.prepare("UPDATE private_ideas SET also_for = ? WHERE id = ?").bind(await alsoForValue(env, me.id, subject, b.alsoFor), id).run();
      }
    } else {
      if (!b.subjectId || b.subjectId === me.id || !(await sharesGroup(env, me.id, b.subjectId))) fail(400, "Pick who this idea is for.");
      const { n: ideaCount } = await env.DB.prepare("SELECT COUNT(*) AS n FROM private_ideas WHERE author_id = ?").bind(me.id).first();
      if (ideaCount >= ABUSE.ideasPerMember) fail(409, `You have ${ABUSE.ideasPerMember} gift ideas, the most allowed. Delete a few to add more.`);
      id = newId();
      await env.DB.prepare(
        `INSERT INTO private_ideas (id, author_id, subject_id, title, url, price_cents, note, shared, created_at, updated_at, image_url, image_checked_at, details_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${DETAILS_V})`,
      )
        .bind(id, me.id, b.subjectId, ...fields, t, t, image, image ? t : null)
        .run();
      if (b.alsoFor) await env.DB.prepare("UPDATE private_ideas SET also_for = ? WHERE id = ?").bind(await alsoForValue(env, me.id, b.subjectId, b.alsoFor), id).run();
    }
    await env.DB.prepare("UPDATE private_ideas SET price_auto = ? WHERE id = ?").bind(priceAuto(b, fields), id).run();
    // Size and color: absent = unchanged. Then your own photo, which wins over the store's (also after a new link).
    const extra = [];
    if (b.size !== undefined) extra.push(env.DB.prepare("UPDATE private_ideas SET size = ? WHERE id = ?").bind(text(b.size, LIMITS.size, "Size"), id));
    if (b.color !== undefined) extra.push(env.DB.prepare("UPDATE private_ideas SET color = ? WHERE id = ?").bind(text(b.color, LIMITS.color, "Color"), id));
    await env.DB.batch([...extra, ...ownPhotoRows(env, "idea", id, photo, image, t)]);
    if (b.household !== undefined) await env.DB.prepare("UPDATE private_ideas SET hh_share = ? WHERE id = ?").bind(b.household ? 1 : 0, id).run();
    // category and priceRange: absent = unchanged; anything unknown clears it.
    if (b.category !== undefined) await env.DB.prepare("UPDATE private_ideas SET category = ? WHERE id = ?").bind(category(b.category), id).run();
    if (b.priceRange !== undefined) await env.DB.prepare("UPDATE private_ideas SET price_range = ? WHERE id = ?").bind(PRICE_RANGES.has(b.priceRange) ? b.priceRange : null, id).run();
    await markUnfilled(env, "private_ideas", id, b, fields[1]);
    // "I bought this" on your own idea is the same as marking it purchased.
    // status "home": you have it already (bought in a store), so it skips Ordered and Shipped.
    if (b.bought !== undefined) await setIdeaClaim(env, me, id, !!b.bought, b.paid, b.occasion, b.status);
    return { id };
  },

  // A gift idea's details from its gift sheet (bought or planned): only the fields sent change, so its photo, link
  // and price stay as they are. title, size, color, note. forIds: who it's for, in order; the person it's for now
  // stays the main one if they're still in the list, otherwise the first one is. The rest share it (also_for, one
  // household). Moving it to someone else moves its purchase to their matching occasion (same Christmas, else their
  // soonest). Only the idea's author can change it.
  async "POST idea/details"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const id = String(b.id || "");
    const row = await env.DB.prepare("SELECT id, subject_id FROM private_ideas WHERE id = ? AND author_id = ?").bind(id, me.id).first();
    if (!row) fail(404, "Idea not found.");
    const sets = [], vals = [];
    if ("title" in b) { sets.push("title = ?"); vals.push(text(b.title, LIMITS.title, "Name", true)); }
    if ("size" in b) { sets.push("size = ?"); vals.push(text(b.size, LIMITS.size, "Size")); }
    if ("color" in b) { sets.push("color = ?"); vals.push(text(b.color, LIMITS.color, "Color")); }
    if ("note" in b) { sets.push("note = ?"); vals.push(text(b.note, LIMITS.notes, "Note")); }
    let moveTo = null;
    if ("forIds" in b) {
      const ids = [...new Set((Array.isArray(b.forIds) ? b.forIds : []).map(String))].filter(Boolean);
      if (!ids.length) fail(400, "Pick who it's for.");
      const main = ids.includes(row.subject_id) ? row.subject_id : ids[0];
      if (main !== row.subject_id) {
        if (main === me.id || !(await sharesGroup(env, me.id, main))) fail(400, "Pick who it's for.");
        moveTo = main;
      }
      sets.push("subject_id = ?", "also_for = ?");
      vals.push(main, await alsoForValue(env, me.id, main, ids.filter((x) => x !== main)));
    }
    if (!sets.length) fail(400, "Nothing to change.");
    const rows = [env.DB.prepare(`UPDATE private_ideas SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).bind(...vals, now(), id)];
    if (moveTo) {
      const codes = (await memberOccasions(env, moveTo)).map((o) => o.code);
      const { results: claims } = await env.DB.prepare("SELECT season FROM idea_claims WHERE idea_id = ? AND season >= ?").bind(id, today()).all();
      for (const c of claims) {
        const to = codes.includes(c.season) ? c.season : codes[0];
        if (to != null && to !== c.season) rows.push(env.DB.prepare("UPDATE idea_claims SET season = ? WHERE idea_id = ? AND season = ?").bind(to, id, c.season));
      }
    }
    await env.DB.batch(rows);
    return { ok: true };
  },

  async "POST idea/remove"(req, env) {
    const me = await auth(req, env);
    const { id } = await body(req);
    const idea = await env.DB.prepare("SELECT id FROM private_ideas WHERE id = ? AND author_id = ?").bind(id, me.id).first();
    if (!idea) fail(404, "Idea not found.");
    // Past purchases of it go into gift history first.
    if (await env.DB.prepare("SELECT 1 FROM idea_claims WHERE idea_id = ? AND season < ?").bind(id, today()).first()) await snapshotGifts(env);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM idea_claims WHERE idea_id = ?").bind(id),
      // Its own photo goes too, unless gift history still shows it.
      env.DB.prepare("DELETE FROM idea_photos WHERE idea_id = ?1 AND NOT EXISTS (SELECT 1 FROM gift_history WHERE kind = 'idea' AND ref_id = ?1)").bind(id),
      env.DB.prepare("DELETE FROM private_ideas WHERE id = ?").bind(id),
    ]);
    return { ok: true };
  },

  // Mark (on: true) or unmark an idea or shared suggestion as purchased, with optional price paid.
  // status: "tobuy" for "I'll get this", or "home" when you have it already (a gift card from the store). Absent = ordered.
  async "POST idea/claim"(req, env) {
    const me = await auth(req, env);
    const { ideaId, on, price, occasion, status } = await body(req);
    await setIdeaClaim(env, me, ideaId, !!on, price, occasion, status);
    return { ok: true };
  },

  // How a gift you bought is coming along. Every field is optional and only the ones sent change:
  // status ("tobuy", null / "" = ordered, "shipped", "home" = arrived, "wrapped", "given"), stash (where it's hidden),
  // arrivesOn (YYYY-MM-DD, "" clears) and trackUrl (a tracking link, "" clears). Moving to a step stamps the day
  // it happened (stage_at); moving back drops the later steps' days. Only for your own purchases, or your
  // household's for a shared budget; the person it's for never sees any of it.
  // kind "item" / "idea": id is the item or idea. kind "giftcard": id is the brand, subjectId who it's for.
  // occasion: the purchase's occasion code (YYYYMMDD).
  async "POST purchase/progress"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const set = {};
    if ("status" in b) {
      const status = b.status == null || b.status === "" ? null : String(b.status);
      if (status !== null && !PURCHASE_STAGES.has(status)) fail(400, "Pick how it's going.");
      set.status = status;
    }
    if ("stash" in b) set.stash = text(b.stash, LIMITS.stash, "Where it's hidden");
    if ("arrivesOn" in b) {
      const d = b.arrivesOn == null ? "" : String(b.arrivesOn);
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(400, "Pick the day it should arrive.");
      set.arrives_on = d || null;
    }
    if ("trackUrl" in b) set.track_url = link(b.trackUrl);
    const season = Number(b.occasion);
    if (!Number.isInteger(season) || season < today()) fail(400, "That occasion has passed.");
    const id = String(b.id || "");
    // Someone in your household can move along a gift they bought for a person outside it (shared budget).
    const buyer = b.buyerId ? String(b.buyerId) : me.id;
    if (buyer !== me.id) {
      const subjectSql = b.kind === "item" ? "SELECT owner_id AS s FROM items WHERE id = ?"
        : b.kind === "idea" ? "SELECT subject_id AS s FROM private_ideas WHERE id = ?" : "SELECT ? AS s";
      const subjectId = (await env.DB.prepare(subjectSql).bind(b.kind === "giftcard" ? String(b.subjectId || "") : id).first())?.s;
      const [myHh, them, subject] = await Promise.all([
        householdOf(env, me.id),
        householdOf(env, buyer),
        env.DB.prepare("SELECT id, household_id FROM members WHERE id = ?").bind(String(subjectId || "")).first(),
      ]);
      if (!myHh || them !== myHh || !subject || !sharesBudget(myHh, subject)) fail(404, "Purchase not found.");
    }
    let table, where, keys;
    if (b.kind === "item") { table = "claims"; where = "item_id = ? AND season = ? AND buyer_id = ?"; keys = [id, season, buyer]; }
    else if (b.kind === "idea") { table = "idea_claims"; where = "idea_id = ? AND season = ? AND buyer_id = ?"; keys = [id, season, buyer]; }
    else if (b.kind === "giftcard") { table = "gift_card_gifts"; where = "member_id = ? AND brand = ? AND season = ? AND buyer_id = ?"; keys = [String(b.subjectId || ""), id, season, buyer]; }
    else fail(400, "Pick a purchase.");
    const row = await env.DB.prepare(`SELECT status, stage_at FROM ${table} WHERE ${where}`).bind(...keys).first();
    if (!row) fail(404, "Purchase not found.");
    if (!Object.keys(set).length) fail(400, "Nothing to change.");
    if ("status" in set && set.status !== (row.status || null)) {
      let at = {};
      try { at = JSON.parse(row.stage_at || "{}") || {}; } catch {}
      // Ordered is NULL in the row, so its day is kept as "ordered", and only when it was To buy before that.
      const step = (k) => PURCHASE_ORDER.indexOf(k === "ordered" ? null : k);
      const n = step(set.status);
      for (const k of Object.keys(at)) if (step(k) > n || step(k) < 0) delete at[k];
      if (set.status) at[set.status] = now();
      else if (row.status === "tobuy") at.ordered = now();
      set.stage_at = Object.keys(at).length ? JSON.stringify(at) : null;
    }
    const cols = Object.keys(set);
    await env.DB.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE ${where}`).bind(...cols.map((c) => set[c]), ...keys).run();
    return { ok: true };
  },

  // The same gift, bought for more people: copies one of your own purchases to each person in toIds, for their
  // Christmas when the original is for Christmas, else their next occasion. A wish or idea becomes a private
  // idea of yours for them, already marked bought with the same price, progress and hiding spot. A gift card
  // becomes the same gift card for them. Only ever looks at purchases you made, so it can't tell anyone
  // whether someone else bought something.
  // kind "item" / "idea": id is the item or idea. kind "giftcard": id is the brand, subjectId who it's for.
  async "POST purchase/copy"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const season = Number(b.occasion);
    if (!Number.isInteger(season) || season < today()) fail(400, "That occasion has passed.");
    const id = String(b.id || "");
    let src;
    if (b.kind === "item") {
      src = await env.DB.prepare(
        `SELECT i.owner_id AS subject_id, i.title, i.url, i.price_cents AS list_cents, i.image_url, c.price_cents AS paid_cents, c.chip_in, c.status, c.stash
           FROM claims c JOIN items i ON i.id = c.item_id WHERE c.item_id = ? AND c.season = ? AND c.buyer_id = ?`,
      ).bind(id, season, me.id).first();
    } else if (b.kind === "idea") {
      src = await env.DB.prepare(
        `SELECT p.subject_id, p.title, p.url, p.price_cents AS list_cents, p.image_url, c.price_cents AS paid_cents, c.status, c.stash
           FROM idea_claims c JOIN private_ideas p ON p.id = c.idea_id WHERE c.idea_id = ? AND c.season = ? AND c.buyer_id = ?`,
      ).bind(id, season, me.id).first();
    } else if (b.kind === "giftcard") {
      src = await env.DB.prepare(
        "SELECT member_id AS subject_id, amount_cents AS paid_cents, status, stash FROM gift_card_gifts WHERE member_id = ? AND brand = ? AND season = ? AND buyer_id = ?",
      ).bind(String(b.subjectId || ""), id, season, me.id).first();
    } else fail(400, "Pick a purchase.");
    if (!src) fail(404, "Purchase not found.");
    // A group gift share with no amount yet counts as nothing, the same as on the original.
    if (src.chip_in && src.paid_cents == null) src.paid_cents = 0;
    const to = [...new Set((Array.isArray(b.toIds) ? b.toIds : []).map(String))].filter((x) => x && x !== me.id && x !== src.subject_id);
    if (!to.length) fail(400, "Pick who else you got it for.");
    if (to.length > 12) fail(400, "That's a lot of people at once. Try 12 or fewer.");
    for (const who of to) if (!(await sharesGroup(env, me.id, who))) fail(400, "Pick people from your circles.");
    if (b.kind !== "giftcard") {
      const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM private_ideas WHERE author_id = ?").bind(me.id).first();
      if (n + to.length > ABUSE.ideasPerMember) fail(409, `You have ${n} gift ideas, near the most allowed (${ABUSE.ideasPerMember}). Delete a few to add more.`);
    }
    // Their Christmas for a Christmas gift, otherwise their soonest occasion.
    const occasionFor = async (who) => {
      const codes = (await memberOccasions(env, who)).map((o) => o.code);
      return isXmasCode(season) && codes.includes(season) ? season : codes[0];
    };
    // Your own photo of a wish or idea stays with it, so a copy only keeps a store photo.
    const image = src.image_url && !/^\/api\/photo\?/.test(String(src.image_url)) ? src.image_url : null;
    const t = now();
    const rows = [];
    const copies = [];
    for (const who of to) {
      const s = await occasionFor(who);
      if (b.kind === "giftcard") {
        rows.push(env.DB.prepare(
          `INSERT INTO gift_card_gifts (member_id, brand, season, buyer_id, amount_cents, created_at, status, stash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (member_id, brand, season, buyer_id) DO UPDATE SET amount_cents = excluded.amount_cents`,
        ).bind(who, id, s, me.id, src.paid_cents, t, src.status, src.stash));
        copies.push({ subjectId: who, occasion: s });
      } else {
        const ideaId = newId();
        rows.push(
          env.DB.prepare(
            `INSERT INTO private_ideas (id, author_id, subject_id, title, url, price_cents, note, shared, created_at, updated_at, image_url, image_checked_at, details_v)
             VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ${DETAILS_V})`,
          ).bind(ideaId, me.id, who, src.title, src.url, src.list_cents, t, t, image, image ? t : null),
          env.DB.prepare("INSERT INTO idea_claims (idea_id, season, buyer_id, price_cents, created_at, status, stash) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(ideaId, s, me.id, src.paid_cents, t, src.status, src.stash),
        );
        copies.push({ subjectId: who, occasion: s, id: ideaId });
      }
    }
    await env.DB.batch(rows);
    return { copies };
  },

  // Not doing gifts with someone (or a whole household): { target: "m:<id>" | "h:<householdId>", skip: true|false }.
  // Only changes your own budget page and reminders; nobody else ever sees it.
  async "POST budget/skip"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const target = String(b.target || "");
    const [kind, id] = [target.slice(0, 2), target.slice(2)];
    if (!id || (kind !== "m:" && kind !== "h:")) fail(400, "Pick who to leave out.");
    if (kind === "m:" && (id === me.id || !(await sharesGroup(env, me.id, id)))) fail(404, "Person not found.");
    if (kind === "h:") {
      const row = await env.DB.prepare(
        `SELECT 1 FROM members m JOIN group_members gm ON gm.member_id = m.id
          WHERE m.household_id = ? AND m.id != ? AND gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?) LIMIT 1`,
      ).bind(id, me.id, me.id).first();
      if (!row) fail(404, "Household not found.");
    }
    // both: for everyone in your household who uses the app (the default in the app when you're in one), so you all
    // agree who you're buying for. Otherwise just you, as before.
    const myHh = b.both ? await householdOf(env, me.id) : null;
    const who = myHh ? (await givers(env, me, myHh)).map((x) => x.id) : [me.id];
    await env.DB.batch(who.map((id) => (b.skip
      ? env.DB.prepare("INSERT INTO budget_skips (author_id, target, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(id, target, now())
      : env.DB.prepare("DELETE FROM budget_skips WHERE author_id = ? AND target = ?").bind(id, target))));
    return { ok: true, for: who.length };
  },

  // Done shopping for someone this occasion (or not): { subjectIds: [...], occasion, done: true|false }. Several ids
  // mark a whole household at once. Only for you (and your household if you share your checks), never for them.
  async "POST done"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const ids = [...new Set((Array.isArray(b.subjectIds) ? b.subjectIds : [b.subjectId]).map((x) => String(x || "")))].filter(Boolean);
    if (!ids.length || ids.length > 20) fail(400, "Pick who you're done shopping for.");
    const rows = [];
    for (const id of ids) {
      if (id === me.id || !(await sharesGroup(env, me.id, id))) fail(404, "Person not found.");
      const s = await pickOccasion(env, id, b.occasion, undefined, { viewer: me.id });
      rows.push(b.done
        ? env.DB.prepare("INSERT INTO shopping_done (author_id, subject_id, season, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(me.id, id, s, now())
        : env.DB.prepare("DELETE FROM shopping_done WHERE author_id = ? AND subject_id = ? AND season = ?").bind(me.id, id, s));
    }
    await env.DB.batch(rows);
    return { ok: true };
  },

  // Show your Done checks to your household too (on), or keep them just yours (off). The people they're about never see them.
  async "POST done/share"(req, env) {
    const me = await auth(req, env);
    const { on } = await body(req);
    await env.DB.prepare("UPDATE members SET done_shared = ? WHERE id = ?").bind(on ? 1 : 0, me.id).run();
    return { ok: true };
  },

  // Set (amount) or clear (empty amount) your budget for one person for one occasion
  // (occasion: YYYYMMDD of their Christmas or birthday; absent = the soonest). For someone outside your
  // household this is your household's shared budget (their whole household's at Christmas).
  // Split a household's Christmas budget per person (on), or go back to one total (off).
  // { subjectId: anyone in that household, occasion, on }. On divides the current total evenly in whole dollars,
  // the leftover to the first people by name ($100 across 3: $34, $33, $33). Off keeps the current sum.
  async "POST budget/split"(req, env) {
    const me = await auth(req, env);
    const { subjectId, occasion, on } = await body(req);
    if (!subjectId || !(await sharesGroup(env, me.id, subjectId))) fail(400, "Pick whose budget to split.");
    const s = await pickOccasion(env, subjectId, occasion, undefined, { viewer: me.id });
    const [myHh, subject] = await Promise.all([
      householdOf(env, me.id),
      env.DB.prepare("SELECT id, household_id FROM members WHERE id = ?").bind(String(subjectId)).first(),
    ]);
    if (!householdBudgetAt(s) || !subject?.household_id || !sharesBudget(myHh, subject)) fail(400, "Only a household's Christmas budget can be split.");
    const target = `h:${subject.household_id}`;
    const row = await env.DB.prepare("SELECT amount_cents, split FROM household_budgets WHERE household_id = ? AND target = ? AND season = ?").bind(myHh, target, s).first();
    const stamp = now();
    if (!on) {
      await env.DB.batch([
        env.DB.prepare("UPDATE household_budgets SET split = 0, updated_by = ?, updated_at = ? WHERE household_id = ? AND target = ? AND season = ?").bind(me.id, stamp, myHh, target, s),
        env.DB.prepare("DELETE FROM household_budget_people WHERE household_id = ? AND target = ? AND season = ?").bind(myHh, target, s),
      ]);
      return { ok: true };
    }
    if (row?.split) return { ok: true };
    const { results: ppl } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ? ORDER BY name COLLATE NOCASE, id").bind(subject.household_id).all();
    const total = row?.amount_cents || 0;
    const shares = splitEvenly(total, ppl.length);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at, split) VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT (household_id, target, season) DO UPDATE SET split = 1`,
      ).bind(myHh, target, s, total, me.id, stamp),
      env.DB.prepare("DELETE FROM household_budget_people WHERE household_id = ? AND target = ? AND season = ?").bind(myHh, target, s),
      ...(total ? ppl.map((p, i) => env.DB.prepare(
        "INSERT INTO household_budget_people (household_id, target, season, member_id, amount_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(myHh, target, s, p.id, shares[i], me.id, stamp)) : []),
    ]);
    return { ok: true };
  },

  // was: the amount (cents, or null for none) the app showed when you opened it. When it's sent and someone else in
  // your household changed a shared budget since, nothing is saved and the answer is 409 with detail.conflict
  // { amount_cents, by }, so the app can ask. Older apps don't send it and save as before.
  async "POST budget"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const { subjectId, amount, occasion } = b;
    if (!subjectId || subjectId === me.id || !(await sharesGroup(env, me.id, subjectId))) fail(400, "Pick who this budget is for.");
    const s = await pickOccasion(env, subjectId, occasion, undefined, { viewer: me.id });
    const value = cents(amount);
    const [myHh, subject] = await Promise.all([
      householdOf(env, me.id),
      env.DB.prepare("SELECT id, household_id FROM members WHERE id = ?").bind(String(subjectId)).first(),
    ]);
    const seen = await mateSees(env, me.id, myHh);
    // Shared when someone else in your household can see them, or (at Christmas) anyone in their household.
    let shared = sharedFor(myHh, seen, subject);
    if (!shared && sharesBudget(myHh, subject) && householdBudgetAt(s) && subject.household_id) {
      const { results } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ?").bind(subject.household_id).all();
      shared = results.some((r) => seen.has(r.id));
    }
    if (shared) {
      const target = budgetTarget(subject, s);
      // A split household Christmas: this sets their own amount, and the total follows.
      const split = target.startsWith("h:") && (await env.DB.prepare("SELECT split FROM household_budgets WHERE household_id = ? AND target = ? AND season = ?").bind(myHh, target, s).first())?.split;
      if (split) return setSplitAmount(env, me, myHh, target, s, subject.id, value, b);
      if ("was" in b) {
        const row = await env.DB.prepare("SELECT amount_cents, updated_by FROM household_budgets WHERE household_id = ? AND target = ? AND season = ?")
          .bind(myHh, target, s).first();
        const was = b.was == null ? null : Number(b.was);
        const now_ = row?.amount_cents ?? null;
        if (now_ !== was && row?.updated_by && row.updated_by !== me.id) {
          return json({ error: "Someone changed this budget.", detail: { conflict: { amount_cents: now_, by: await setterName(env, me.id, row.updated_by) || "Someone" } } }, 409);
        }
      }
      if (value === null) {
        await env.DB.prepare("DELETE FROM household_budgets WHERE household_id = ? AND target = ? AND season = ?").bind(myHh, target, s).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (household_id, target, season) DO UPDATE SET amount_cents = excluded.amount_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        ).bind(myHh, target, s, value, me.id, now()).run();
      }
      return { ok: true };
    }
    if (value === null) {
      await env.DB.prepare("DELETE FROM budgets WHERE author_id = ? AND subject_id = ? AND season = ?").bind(me.id, subjectId, s).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO budgets (author_id, subject_id, season, amount_cents) VALUES (?, ?, ?, ?) ON CONFLICT (author_id, subject_id, season) DO UPDATE SET amount_cents = excluded.amount_cents",
      )
        .bind(me.id, subjectId, s, value)
        .run();
    }
    return { ok: true };
  },

  // Your planner: per person, their upcoming occasions (Christmas, and their birthday if they added one), each
  // with your budget and what was bought for it (list items, ideas, gift cards) with what was paid, plus your
  // open ideas. Only ever about other people. For people outside your household the budget and purchases are
  // your household's (see sharesBudget); at Christmas the budget covers their whole household, so their
  // Christmas occasion carries that household's budget and spending (with `household` set).
  // Gifts given for occasions that have passed, newest first: yours, plus your household's for people outside
  // it (the same rule as shared budgets). member: only gifts for them.
  async "GET history"(req, env, url) {
    const me = await auth(req, env);
    const member = url.searchParams.get("member");
    const myHh = await householdOf(env, me.id);
    const team = await givers(env, me, myHh);
    const ids = team.map((x) => x.id);
    const { results } = await env.DB.prepare(
      `SELECT h.*, s.name AS subject_name, s.household_id, s.birthday, ${HOLIDAYS_SQL("s.id")}, b.name AS buyer_name FROM gift_history h
         JOIN members s ON s.id = h.subject_id JOIN members b ON b.id = h.buyer_id
        WHERE h.buyer_id IN (${ids.map(() => "?").join(",")}) ${member ? "AND h.subject_id = ?" : ""}
        ORDER BY h.season DESC, s.name COLLATE NOCASE, h.created_at`,
    ).bind(...ids, ...(member ? [String(member)] : [])).all();
    const nicks = await nicknamesFor(env, me.id);
    // Your household's gifts only for people you share a circle with (not someone only they know).
    const { results: circle } = await env.DB.prepare(
      "SELECT DISTINCT y.member_id AS id FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?",
    ).bind(me.id).all();
    const mine = new Set(circle.map((r) => r.id));
    const histOcc = (r) => {
      const o = occasionFromCode(r.season, bdayOf(r), holidaysOf(r));
      return { occasion: o.kind, ...(["christmas", "birthday", "justbecause"].includes(o.kind) ? {} : { occasionName: o.name }) };
    };
    const gifts = results
      .filter((r) => r.buyer_id === me.id || (sharesBudget(myHh, r) && mine.has(r.subject_id)))
      .map((r) => ({
        // occasion: christmas, birthday, justbecause or a holiday's kind (from the date, their birthday and holidays now).
        // occasionName: a holiday's name ("Mother's Day"), for any other occasion.
        kind: r.kind, id: r.ref_id, season: r.season, ...histOcc(r), subjectId: r.subject_id, subjectName: nicks.get(r.subject_id) || r.subject_name,
        title: r.kind === "card" ? `${GIFT_CARD_NAMES.get(r.title) || r.title} gift card` : r.title,
        url: r.url, image_url: r.image_url, spent_cents: r.spent_cents, qty: r.qty, chipIn: !!r.chip_in,
        by: r.buyer_id === me.id ? null : nicks.get(r.buyer_id) || r.buyer_name,
      }));
    // Gifts from before the app (migration 0057). Someone who isn't in the app counts as outside your household.
    const inTeam = ids.map(() => "?").join(",");
    const pastSql = (table, order) =>
      `SELECT p.*, s.name AS subject_name, s.household_id, b.name AS buyer_name FROM ${table} p
         LEFT JOIN members s ON s.id = p.member_id JOIN members b ON b.id = p.buyer_id
        WHERE p.buyer_id IN (${inTeam}) ${member ? "AND p.member_id = ?" : ""} ORDER BY ${order}`;
    const args = [...ids, ...(member ? [String(member)] : [])];
    const [pastGifts, pastTotals] = await Promise.all([
      env.DB.prepare(pastSql("past_gifts", "p.season DESC, p.pos")).bind(...args).all(),
      env.DB.prepare(pastSql("past_totals", "p.season DESC")).bind(...args).all(),
    ]);
    const seen = (r) => r.buyer_id === me.id || !r.member_id || (sharesBudget(myHh, r) && mine.has(r.member_id));
    const who = (r) => ({
      subjectId: r.member_id || null,
      subjectName: (r.member_id && (nicks.get(r.member_id) || r.subject_name)) || r.person,
      by: r.buyer_id === me.id ? null : nicks.get(r.buyer_id) || r.buyer_name,
    });
    for (const r of pastGifts.results.filter(seen)) {
      gifts.push({ kind: "past", id: r.id, season: r.season, occasion: kindOfCode(r.season, null), ...who(r), title: r.title, spent_cents: r.price_cents, note: r.note || null, qty: 1, chipIn: false });
    }
    gifts.sort((a, b) => b.season - a.season || a.subjectName.localeCompare(b.subjectName, undefined, { sensitivity: "base" }));
    return {
      gifts,
      // Budget and total spent per person per occasion, for imported years.
      totals: pastTotals.results.filter(seen).map((r) => ({
        season: r.season, ...who(r), budget_cents: r.budget_cents, spent_cents: r.spent_cents, note: r.note || null,
      })),
    };
  },

  async "GET tracker"(req, env) {
    const me = await auth(req, env);
    const t = today();
    const myHh = await householdOf(env, me.id);
    const team = await givers(env, me, myHh);
    const skips = await skipsFor(env, me.id);
    const doneMarks = await doneFor(env, me.id, myHh, t);
    const teamIds = team.map((x) => x.id);
    const inTeam = teamIds.map(() => "?").join(",");
    const seen = await mateSees(env, me.id, myHh);
    const [people, budgets, shared, itemBuys, ideaBuys, ideas, cardGifts] = await Promise.all([
      env.DB.prepare(
        // Plus people only you shop for (just_me), who are in no circle.
        `SELECT DISTINCT m.id, m.name, m.photo_at, m.birthday, m.household_id, m.just_me, m.just_me_hh, m.managed_by, ${HOLIDAYS_SQL("m.id")} FROM group_members gm JOIN members m ON m.id = gm.member_id
          WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?1) AND m.id != ?1
          UNION SELECT m.id, m.name, m.photo_at, m.birthday, m.household_id, m.just_me, m.just_me_hh, m.managed_by, ${HOLIDAYS_SQL("m.id")} FROM members m
           WHERE m.just_me = 1 AND (m.managed_by = ?1 OR (m.just_me_hh IS NOT NULL AND m.just_me_hh = ?2))
          ORDER BY 2 COLLATE NOCASE`,
      ).bind(me.id, myHh).all(),
      env.DB.prepare("SELECT subject_id, season, amount_cents FROM budgets WHERE author_id = ? AND season >= ?").bind(me.id, t).all(),
      myHh
        ? env.DB.prepare("SELECT target, season, amount_cents, updated_by, updated_at, split FROM household_budgets WHERE household_id = ? AND season >= ?").bind(myHh, t).all()
        : Promise.resolve({ results: [] }),
      env.DB.prepare(
        `SELECT i.owner_id AS subject_id, i.id, i.title, i.url, i.image_url, i.price_cents AS list_cents, i.price_range, c.price_cents AS paid_cents, c.created_at, c.season, c.status, c.stash, c.arrives_on, c.track_url, c.stage_at, c.qty, c.chip_in, c.buyer_id,
                c.lead, c.total_cents, CASE WHEN c.lead = 1 THEN ${GROUP_OTHERS_SQL} END AS others_cents
           FROM claims c JOIN items i ON i.id = c.item_id WHERE c.buyer_id IN (${inTeam}) AND c.season >= ? ORDER BY c.created_at`,
      ).bind(...teamIds, t).all(),
      env.DB.prepare(
        `SELECT p.subject_id, p.also_for, p.id, p.title, p.url, p.image_url, p.price_cents AS list_cents, p.price_range, p.size, p.color, p.note, c.price_cents AS paid_cents, c.created_at, c.season, c.status, c.stash, c.arrives_on, c.track_url, c.stage_at, c.buyer_id,
                p.author_id, a.name AS author_name
           FROM idea_claims c JOIN private_ideas p ON p.id = c.idea_id JOIN members a ON a.id = p.author_id
          WHERE c.buyer_id IN (${inTeam}) AND c.season >= ? ORDER BY c.created_at`,
      ).bind(...teamIds, t).all(),
      // Your open ideas, plus the ones your household shares with you (checked with seesIdea below).
      env.DB.prepare(`${IDEA_SELECT} WHERE (p.author_id = ? OR (p.hh_share = 1 AND p.author_id IN (${inTeam}))) AND c.buyer_id IS NULL ORDER BY p.updated_at DESC`)
        .bind(t, me.id, ...teamIds).all(),
      env.DB.prepare(
        `SELECT member_id AS subject_id, brand, season, amount_cents, created_at, status, stash, arrives_on, track_url, stage_at, buyer_id FROM gift_card_gifts WHERE buyer_id IN (${inTeam}) AND season >= ? ORDER BY created_at`,
      ).bind(...teamIds, t).all(),
    ]);
    const okIdeas = [];
    const viewer = ideas.results.some((r) => r.author_id !== me.id) ? await ideaViewer(env, me.id) : { id: me.id };
    for (const r of ideas.results) if (seesIdea(viewer, r)) okIdeas.push(r);
    ideas.results = okIdeas;
    const nicks = await nicknamesFor(env, me.id);
    const byId = new Map(people.results.map((p) => [p.id, p]));
    // Everyone in the households you plan Christmas for, including people you don't share a circle with, so the
    // household's spending is the same number for everyone in yours (household budgets plan, rule 2).
    // A household's Christmas is shared when someone else in yours can see anyone in it (same rule as POST budget).
    const candidates = [...new Set(people.results.filter((p) => p.household_id && sharesBudget(myHh, p)).map((p) => p.household_id))];
    const hhAll = new Map();
    if (candidates.length) {
      const { results } = await env.DB.prepare(`SELECT id, household_id FROM members WHERE household_id IN (${ANY})`).bind(anyOf(candidates)).all();
      for (const r of results) hhAll.set(r.household_id, [...(hhAll.get(r.household_id) || []), r.id]);
    }
    const targetHhs = candidates.filter((h) => (hhAll.get(h) || []).some((id) => seen.has(id)));
    const inTarget = (p) => !!p.household_id && targetHhs.includes(p.household_id);
    const isShared = (subjectId) => { const p = byId.get(subjectId); return !!p && (sharedFor(myHh, seen, p) || inTarget(p)); };
    // Your own purchases, plus your household's for people outside it.
    const counts = (r) => r.buyer_id === me.id || isShared(r.subject_id);
    const buyerName = (id) => (id === me.id ? me.name : nicks.get(id) || team.find((x) => x.id === id)?.name || "Someone");
    const purchase = (kind) => (r) => ({
      kind,
      id: r.id,
      subject_id: r.subject_id,
      occasion: r.season,
      title: r.title,
      url: r.url,
      image_url: r.image_url || null,
      list_cents: r.list_cents,
      paid_cents: r.paid_cents,
      // A group gift counts only your share (nothing until you enter it; the buyer: what's left once everyone
      // else's shares are taken off). Several of one wish count each one.
      // No price but a range: count the low end (under $25 has none, so $25) and mark it as an estimate.
      spent_cents: r.paid_cents ?? (r.chip_in ? (r.lead ? Math.max(0, (r.total_cents ?? r.list_cents ?? 0) - (r.others_cents || 0)) : 0)
        : (r.list_cents ?? RANGE_LOW[r.price_range] ?? 0) * (r.qty || 1)),
      ...(r.paid_cents == null && !r.chip_in && r.list_cents == null && RANGE_LOW[r.price_range] ? { estimate: true } : {}),
      qty: r.qty || 1,
      chipIn: !!r.chip_in,
      date: r.created_at,
      status: r.status || null,
      stash: r.stash || null,
      ...tracking(r),
      mine: r.buyer_id === me.id,
      buyerId: r.buyer_id,
      buyerName: buyerName(r.buyer_id),
      from: kind === "item" ? (r.chip_in ? "Group gift" : "Their list") : r.author_id === me.id ? "My idea" : r.author_id === r.buyer_id ? `${buyerName(r.author_id)}'s idea` : `Suggested by ${nicks.get(r.author_id) || r.author_name}`,
      ...(kind === "idea" && r.also_for ? { for_ids: ideaFor(r) } : {}),
      // Your own idea: its name, size, color, note and who it's for can be changed from its gift sheet.
      ...(kind === "idea" ? { size: r.size || null, color: r.color || null, note: r.note || null, editable: r.author_id === me.id } : {}),
    });
    // A gift for several people counts evenly against each of them (shares in cents, not rounded). total_cents
    // keeps what it cost; the app shows it once on the Purchases tab.
    const each = (x) => (x.for_ids?.length > 1 ? x.for_ids.map((id) => ({ ...x, subject_id: id, spent_cents: x.spent_cents / x.for_ids.length, total_cents: x.spent_cents })) : [x]);
    const cardBuy = (r) => ({
      kind: "giftcard",
      id: r.brand,
      brand: r.brand,
      subject_id: r.subject_id,
      occasion: r.season,
      title: `${GIFT_CARD_NAMES.get(r.brand) || "Gift"} gift card`,
      url: null,
      list_cents: null,
      paid_cents: r.amount_cents,
      spent_cents: r.amount_cents ?? 0,
      date: r.created_at,
      status: r.status || null,
      stash: r.stash || null,
      ...tracking(r),
      mine: r.buyer_id === me.id,
      buyerId: r.buyer_id,
      buyerName: buyerName(r.buyer_id),
      from: "Gift card",
    });
    const purchases = [...itemBuys.results.map(purchase("item")), ...ideaBuys.results.map(purchase("idea")), ...cardGifts.results.map(cardBuy)]
      .flatMap(each).filter((x) => counts({ buyer_id: x.buyerId, subject_id: x.subject_id }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    // Last year's budgets (a year before each occasion), as a starting point in the app's Set budgets sheet.
    const lastFrom = t - 10000;
    const [lastOwn, lastShared, lastSplit] = await Promise.all([
      env.DB.prepare("SELECT subject_id, season, amount_cents FROM budgets WHERE author_id = ? AND season >= ? AND season < ?").bind(me.id, lastFrom, t).all(),
      myHh ? env.DB.prepare("SELECT target, season, amount_cents FROM household_budgets WHERE household_id = ? AND season >= ? AND season < ?").bind(myHh, lastFrom, t).all() : { results: [] },
      myHh ? env.DB.prepare("SELECT target, season, member_id, amount_cents FROM household_budget_people WHERE household_id = ? AND season >= ? AND season < ?").bind(myHh, lastFrom, t).all() : { results: [] },
    ]);
    // Your budget for someone a year before occasion `code`: the shared one if there is one, else your own.
    const lastBudget = (p, code) => {
      const c = code - 10000;
      const sh = lastShared.results.find((b) => b.season === c && (b.target === budgetTarget(p, c) || b.target === `m:${p.id}`));
      return sh?.amount_cents ?? lastOwn.results.find((b) => b.season === c && b.subject_id === p.id)?.amount_cents ?? null;
    };
    const lastPer = (hh, id, code) => lastSplit.results.find((b) => b.season === code - 10000 && b.target === `h:${hh}` && b.member_id === id)?.amount_cents ?? null;
    const sharedRow = (target, code) => shared.results.find((b) => b.target === target && b.season === code) || null;
    const sharedBudget = (target, code) => sharedRow(target, code)?.amount_cents ?? null;
    const names = new Map(team.map((x) => [x.id, nicks.get(x.id) || x.name]));
    // Who last set a shared budget and when (null by: you, or not recorded).
    const setBy = (target, code) => {
      const r = sharedRow(target, code);
      return r ? { budget_by: r.updated_by && r.updated_by !== me.id ? names.get(r.updated_by) || "Someone" : null, budget_at: r.updated_at || null } : {};
    };
    // Purchases by your household for people in a household you can't see (amount only, no titles).
    const everyBuy = [...itemBuys.results.map(purchase("item")), ...ideaBuys.results.map(purchase("idea")), ...cardGifts.results.map(cardBuy)].flatMap(each);
    // Per-person amounts for households whose Christmas budget is split (migration 0047).
    const { results: splitRows } = myHh && shared.results.some((b) => b.split)
      ? await env.DB.prepare("SELECT target, season, member_id, amount_cents, updated_by, updated_at FROM household_budget_people WHERE household_id = ? AND season >= ?").bind(myHh, t).all()
      : { results: [] };
    // { split: true, people: { id: { budget_cents, spent_cents, budget_by, budget_at } } } for a split household's
    // Christmas, for the people in it you can see (people with no amount yet have budget_cents null).
    const splitOf = (hh, code) => {
      const row = sharedRow(`h:${hh}`, code);
      if (!row?.split) return {};
      const out = {};
      for (const id of hhAll.get(hh) || []) {
        if (!byId.has(id)) continue;
        const r = splitRows.find((x) => x.target === `h:${hh}` && x.season === code && x.member_id === id);
        out[id] = {
          budget_cents: r ? r.amount_cents : null,
          spent_cents: everyBuy.filter((x) => x.occasion === code && x.subject_id === id).reduce((n, x) => n + x.spent_cents, 0),
          ...(r ? { budget_by: r.updated_by && r.updated_by !== me.id ? names.get(r.updated_by) || "Someone" : null, budget_at: r.updated_at || null } : {}),
          last_budget_cents: lastPer(hh, id, code),
        };
      }
      return { split: true, people: out };
    };
    const unseenBuys = (hh, code) => {
      const visible = new Set(people.results.map((p) => p.id));
      const all = new Set(hhAll.get(hh) || []);
      const rows = everyBuy.filter((x) => x.occasion === code && all.has(x.subject_id) && !visible.has(x.subject_id));
      const byBuyer = {};
      for (const x of rows) byBuyer[x.buyerId] = (byBuyer[x.buyerId] || 0) + x.spent_cents;
      return { count: rows.length, cents: rows.reduce((n, x) => n + x.spent_cents, 0), byBuyer };
    };
    // Everything your household bought anyone in household `hh` for this occasion.
    const hhSpent = (hh, code) => {
      const all = new Set(hhAll.get(hh) || []);
      return everyBuy.filter((x) => x.occasion === code && all.has(x.subject_id)).reduce((n, x) => n + x.spent_cents, 0);
    };
    // Households you plan Christmas for as a whole (people outside yours who are in one), with who's in them.
    const households = {};
    for (const p of people.results) {
      if (!inTarget(p)) continue;
      (households[p.household_id] ||= { id: p.household_id, members: [] }).members.push(p);
    }
    const hhIds = Object.keys(households);
    if (hhIds.length) {
      const { results } = await env.DB.prepare(`SELECT id, name FROM households WHERE id IN (${ANY})`).bind(anyOf(hhIds)).all();
      for (const h of results) households[h.id].name = h.name || null;
    }
    for (const h of Object.values(households)) {
      h.label = householdLabel(h.name, h.members.map((p) => nicks.get(p.id) || p.name));
      h.members = h.members.map((p) => p.id);
      delete h.name;
    }
    return {
      today: t,
      // People and households you're not doing gifts with ('m:<id>' / 'h:<id>'). Only yours.
      skips: [...skips],
      // Whether your Done checks show to your household too.
      doneShared: !!(await env.DB.prepare("SELECT done_shared FROM members WHERE id = ?").bind(me.id).first())?.done_shared,
      // Who shares your budgets for people outside your household (empty when you have no household).
      sharedWith: myHh ? team.filter((x) => x.id !== me.id).map((x) => ({ id: x.id, name: nicks.get(x.id) || x.name })) : [],
      households,
      // Wishes you're thinking about, and who has one now (yours only).
      thinking: await myThinking(env, me.id, t, nicks),
      // Holiday names by kind, for the Gifts picker ("Mother's Day 2027").
      holidays: holidayNames(people.results),
      people: people.results.map((p) => {
        const occasions = forViewer(occasionsFor(p, t), !!myHh && p.household_id === myHh);
        const mine = (rows) => rows.filter((x) => x.subject_id === p.id);
        const shares = sharedFor(myHh, seen, p) || inTarget(p);
        const sharesOwn = sharedFor(myHh, seen, p);
        // A mark or budget filed under an old birthday date (they changed it) still shows until that date passes.
        const sharedCodes = shared.results.filter((b) => b.target === `m:${p.id}`).map((b) => b.season);
        for (const code of new Set([...(sharesOwn ? sharedCodes : mine(budgets.results).map((b) => b.season)), ...mine(purchases).map((x) => x.occasion)])) {
          if (!occasions.some((o) => o.code === code)) occasions.push(occasionFromCode(code, bdayOf(p), holidaysOf(p)));
        }
        // Just-because gifts' days go last, so the first occasion is always a real one (Christmas at least).
        occasions.sort((a, b) => Number(!!a.justBecause) - Number(!!b.justBecause) || a.code - b.code);
        return {
          id: p.id,
          name: nicks.get(p.id) || p.name,
          fullName: p.name,
          photo: p.photo_at || null,
          birthday: bdayOf(p),
          householdId: p.household_id || null,
          // Someone only you shop for (not in any circle).
          justMe: !!p.just_me,
          // Shared with your household, and whether you added them (only they can remove or unshare them).
          ...(p.just_me ? { justMeShared: !!p.just_me_hh, justMeMine: p.managed_by === me.id } : {}),
          shared: shares,
          skipped: isSkipped(skips, p),
          occasions: occasions.map((o) => ({ ...occOut(o), ...doneOut(p.id, o.code), last_budget_cents: lastBudget(p, o.code) })),
          ideas: ideas.results.filter((r) => r.subject_id === p.id).map((r) => ideaOut(renameRow(r, nicks), me.id)),
        };
        // Done shopping: done (you or a household mate who shares checks), doneMine (you did), doneBy (their names).
        function doneOut(id, code) {
          const by = doneMarks.get(`${id}:${code}`) || [];
          if (!by.length) return { done: false };
          return { done: true, doneMine: by.includes(me.id), doneBy: by.filter((x) => x !== me.id).map((x) => names.get(x) || "Someone") };
        }
        function occOut(o) {
            const bought = mine(purchases).filter((x) => x.occasion === o.code);
            const ownSpent = bought.reduce((sum, x) => sum + x.spent_cents, 0);
            if (householdBudgetAt(o.code) && inTarget(p)) {
              // Their household's Christmas: one budget, everything any of you bought for any of them counts, the
              // same number for everyone in your household.
              const target = `h:${p.household_id}`;
              const unseen = unseenBuys(p.household_id, o.code);
              return { ...o, shared: true, budget_cents: sharedBudget(target, o.code), ...setBy(target, o.code), ...splitOf(p.household_id, o.code), spent_cents: hhSpent(p.household_id, o.code), own_spent_cents: ownSpent, household: p.household_id, purchases: bought, ...(unseen.count ? { unseen } : {}) };
            }
            if (!sharesOwn) {
              // Personal. Someone only you can see who still has an older shared budget keeps showing it until you set one.
              const own = mine(budgets.results).find((b) => b.season === o.code)?.amount_cents ?? null;
              const legacy = sharesBudget(myHh, p) ? sharedBudget(budgetTarget(p, o.code), o.code) : null;
              return { ...o, shared: false, budget_cents: own ?? legacy, spent_cents: ownSpent, own_spent_cents: ownSpent, purchases: bought };
            }
            const target = budgetTarget(p, o.code);
            return { ...o, shared: true, budget_cents: sharedBudget(target, o.code), ...setBy(target, o.code), spent_cents: ownSpent, own_spent_cents: ownSpent, purchases: bought };
        }
      }).sort(byName),
    };
  },
};
