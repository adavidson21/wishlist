// API routes: Saving your profile.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import {
  LIMITS, SAME_SLOT, clashMsg, coverValue, fail, hashPin, lastNameOf, newId, now, photoValue, text, today,
} from "../lib/core.js";
import { LIFE_DATES_MAX, LIFE_KINDS, PERSONAL_HOLIDAYS, occasionsFor } from "../lib/occasions.js";
import { ownerFor } from "../lib/looked-after.js";
import {
  FAV_COLORS, GIFT_STYLES, GIFT_STYLE_MAX, METALS, SIZE_KEYS, auth, birthdayValue, body, keysIn, keysOut,
  pinValue, tagsIn,
} from "../lib/members.js";

export default {

  // "Which of these do you get gifts for?": the personal holidays (Mother's Day, Father's Day, Valentine's Day) you
  // celebrate. kinds: the full set that's on (others go off). Also marks the question answered. as: someone you look after.
  async "POST holidays/mine"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const who = await ownerFor(env, me, b.as);
    if (!Array.isArray(b.kinds) || b.kinds.some((k) => !PERSONAL_HOLIDAYS.includes(k))) fail(400, "Pick from the holidays listed.");
    const kinds = [...new Set(b.kinds)];
    const t = now();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM member_holidays WHERE member_id = ?").bind(who),
      ...kinds.map((k) => env.DB.prepare("INSERT INTO member_holidays (member_id, kind, created_at) VALUES (?, ?, ?)").bind(who, k, t)),
      env.DB.prepare("UPDATE members SET holidays_asked = 1 WHERE id = ?").bind(who),
    ]);
    return { ok: true, kinds };
  },

  // Life dates (Profile > Dates): a graduation, wedding, anniversary and so on. as: someone you look after.
  // Add: { kind, name? (kind "other"), month, day, year? (set = happens once), both?, audience? }. Left out, both and
  // audience come from the kind (LIFE_KINDS). both: the household's date ("Both of us"; either partner can change it).
  // audience: "all" (everyone who shops for them) or "household" (just their household).
  // Change: the same with id. Remove: { id, remove: true }. -> { ok, id }
  async "POST dates"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const who = await ownerFor(env, me, b.as);
    const hh = (await env.DB.prepare("SELECT household_id FROM members WHERE id = ?").bind(who).first())?.household_id || null;
    // Their own dates and their household's.
    const theirs = "(member_id = ?1 OR (household_id IS NOT NULL AND household_id = ?2))";
    const id = b.id ? String(b.id) : null;
    if (id) {
      const row = await env.DB.prepare(`SELECT id FROM life_dates WHERE id = ?3 AND ${theirs}`).bind(who, hh, id).first();
      if (!row) fail(404, "Date not found.");
      if (b.remove) {
        await env.DB.prepare("DELETE FROM life_dates WHERE id = ?").bind(id).run();
        return { ok: true, id };
      }
    }
    const def = Object.hasOwn(LIFE_KINDS, b.kind) ? LIFE_KINDS[b.kind] : null;
    if (!def) fail(400, "Pick what it is.");
    const name = b.kind === "other" ? text(b.name, LIMITS.holiday, "Name", true) : null;
    const month = Number(b.month), day = Number(b.day);
    const once = b.year !== undefined && b.year !== null && b.year !== "";
    const year = once ? Number(b.year) : null;
    // Every year: any real day (Feb 29 falls on Feb 28 in other years). Once: a real day from today through 5 years.
    const real = (y) => Number.isInteger(month) && Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(y, month, 0)).getUTCDate();
    if (!real(once ? year : 2024)) fail(400, "Pick a real date.");
    if (once) {
      const t = today(), code = year * 10000 + month * 100 + day;
      if (!Number.isInteger(year) || code < t || year > Math.floor(t / 10000) + 5) fail(400, "Pick a date from today on.");
    }
    const both = b.both === undefined ? def.both && !!hh : !!b.both;
    if (both && !hh) fail(400, "Join a household first to share a date.");
    const audience = b.audience === undefined ? (hh ? def.audience : "all") : b.audience;
    if (!["all", "household"].includes(audience)) fail(400, "Pick who gives gifts.");
    if (audience === "household" && !hh) fail(400, "Join a household first to keep a date to your household.");
    const owner = both ? { member: null, household: hh } : { member: who, household: null };
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM life_dates WHERE ${both ? "household_id = ?1" : "member_id = ?1"} AND id <> ?2`).bind(both ? hh : who, id || "").first("n");
    if (n >= LIFE_DATES_MAX) fail(400, `${both ? "A household" : "Each person"} can keep up to ${LIFE_DATES_MAX} dates.`);
    if (id) {
      await env.DB.prepare("UPDATE life_dates SET member_id = ?, household_id = ?, kind = ?, name = ?, month = ?, day = ?, year = ?, audience = ? WHERE id = ?")
        .bind(owner.member, owner.household, b.kind, name, month, day, year, audience, id).run();
      return { ok: true, id };
    }
    const nid = newId();
    await env.DB.prepare("INSERT INTO life_dates (id, member_id, household_id, kind, name, month, day, year, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(nid, owner.member, owner.household, b.kind, name, month, day, year, audience, now()).run();
    return { ok: true, id: nid };
  },

  // Change your name, PIN, photo and/or profile. pin: "1234" sets it, "" removes it, absent leaves it alone.
  // photo: a small JPEG data URL (the app resizes it to a square first), "" removes it, absent leaves it alone.
  // cover: a wide JPEG data URL for the profile card's cover (the app crops it to 3:1), "" removes it, absent leaves it alone.
  // birthday: "MM-DD" or "" to clear (no year; ages are never kept). sizes: { shirt, pants, shoe, ring, plus optional tshirt, sweater, jacket, dress, bra, hat, gloves, socks }. avoid: free text.
  // brands: favorite brand names (free text). giftStyle: up to 5 keys ("surprise" and "list" not together). colors, colorsNo: any color keys (favorites and
  // colors to skip; one color can't be both, favorites win). loves: short free text (old).
  // likes, dislikes: lists of short tags (Loves and Nopes). bio: one short line.
  // as: someone you look after (everything but the PIN). Absent = unchanged.
  async "POST profile"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    // as: someone you look after. Their PIN is never set from here (they don't sign in).
    const who = await ownerFor(env, me, b.as);
    if (who !== me.id && b.pin !== undefined) fail(400, "Only they can set their own PIN.");
    // Name and optional last name. Nobody in their circles and their household slot may end up with the same name.
    if (b.name !== undefined || b.lastName !== undefined) {
      const row = await env.DB.prepare("SELECT name, last_name, household_id FROM members WHERE id = ?").bind(who).first();
      const first = b.name !== undefined ? text(b.name, LIMITS.name, "Name", true) : row.name;
      const last = b.lastName !== undefined ? lastNameOf(b.lastName) : row.last_name;
      const clash = await env.DB.prepare(
        `SELECT g.name FROM group_members gm JOIN members m ON m.id = gm.member_id JOIN groups g ON g.id = gm.group_id
          WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?) AND m.id != ? AND ${SAME_SLOT} LIMIT 1`,
      ).bind(who, who, first, last, row.household_id).first();
      if (clash) fail(409, clashMsg(first, last, clash.name));
      await env.DB.prepare("UPDATE members SET name = ?, last_name = ? WHERE id = ?").bind(first, last, who).run();
    }
    if (b.birthday !== undefined) {
      const before = await env.DB.prepare("SELECT birthday FROM members WHERE id = ?").bind(who).first();
      const birthday = birthdayValue(b.birthday);
      const after = { birthday };
      const oldBday = occasionsFor(before).find((o) => o.birthday && !o.christmas)?.code;
      const next = occasionsFor(after);
      const newCode = (next.find((o) => o.birthday) || next.find((o) => o.christmas)).code;
      const rows = [env.DB.prepare("UPDATE members SET birthday = ? WHERE id = ?").bind(birthday, who)];
      // Budgets and marks family filed for your upcoming birthday follow it to the new date (or to Christmas
      // if you removed it). You never see them; this just keeps their plans together.
      if (oldBday && oldBday !== newCode) {
        rows.push(
          env.DB.prepare("UPDATE OR IGNORE budgets SET season = ? WHERE subject_id = ? AND season = ?").bind(newCode, who, oldBday),
          // Someone who already had a budget for the new date keeps that one.
          env.DB.prepare("DELETE FROM budgets WHERE subject_id = ? AND season = ?").bind(who, oldBday),
          env.DB.prepare("UPDATE OR IGNORE household_budgets SET season = ? WHERE target = ? AND season = ?").bind(newCode, `m:${who}`, oldBday),
          env.DB.prepare("DELETE FROM household_budgets WHERE target = ? AND season = ?").bind(`m:${who}`, oldBday),
          env.DB.prepare("UPDATE OR IGNORE claims SET season = ? WHERE season = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(newCode, oldBday, who),
          env.DB.prepare("UPDATE OR IGNORE idea_claims SET season = ? WHERE season = ? AND idea_id IN (SELECT id FROM private_ideas WHERE subject_id = ?)").bind(newCode, oldBday, who),
          env.DB.prepare("UPDATE OR IGNORE gift_card_gifts SET season = ? WHERE member_id = ? AND season = ?").bind(newCode, who, oldBday),
        );
      }
      await env.DB.batch(rows);
    }
    if (b.sizes !== undefined) {
      const src = b.sizes && typeof b.sizes === "object" ? b.sizes : {};
      const sizes = Object.fromEntries(SIZE_KEYS.map((k) => [k, text(src[k], LIMITS.size, "Size") || ""]).filter(([, v]) => v));
      const value = Object.keys(sizes).length ? JSON.stringify(sizes) : null;
      // Only a real change counts as "updated" (saving the profile without touching sizes doesn't), unless
      // sizesChecked says someone looked and they're still right.
      await env.DB.prepare("UPDATE members SET sizes = ?1, sizes_at = CASE WHEN ?1 IS NULL THEN NULL WHEN ?4 = 1 OR IFNULL(sizes, '') != ?1 THEN ?2 ELSE sizes_at END WHERE id = ?3")
        .bind(value, now(), who, b.sizesChecked ? 1 : 0).run();
    }
    if (b.avoid !== undefined) {
      await env.DB.prepare("UPDATE members SET avoid = ? WHERE id = ?").bind(text(b.avoid, LIMITS.avoid, "Dislikes and allergies"), who).run();
    }
    if (b.brands !== undefined) {
      const seen = new Set(), brands = [];
      for (const v of Array.isArray(b.brands) ? b.brands : []) {
        const name = text(typeof v === "string" ? v.replace(/\s+/g, " ") : "", LIMITS.brand, "Brand name");
        if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); brands.push(name); }
      }
      if (brands.length > LIMITS.brands) fail(400, `That's a lot of brands. Keep it to ${LIMITS.brands}.`);
      await env.DB.prepare("UPDATE members SET brands = ? WHERE id = ?").bind(brands.length ? JSON.stringify(brands) : null, who).run();
    }
    if (b.giftStyle !== undefined) {
      const styles = keysIn(b.giftStyle, GIFT_STYLES, GIFT_STYLE_MAX);
      if (styles?.includes('"surprise"') && styles.includes('"list"')) fail(400, "Pick Surprise me or Stick to my list, not both.");
      await env.DB.prepare("UPDATE members SET gift_style = ? WHERE id = ?").bind(styles, who).run();
    }
    if (b.colors !== undefined || b.colorsNo !== undefined) {
      const row = await env.DB.prepare("SELECT colors, colors_no FROM members WHERE id = ?").bind(who).first();
      const all = FAV_COLORS.length;
      const fav = b.colors !== undefined ? JSON.parse(keysIn(b.colors, FAV_COLORS, all) || "[]") : keysOut(row?.colors, FAV_COLORS, all);
      const no = (b.colorsNo !== undefined ? JSON.parse(keysIn(b.colorsNo, FAV_COLORS, all) || "[]") : keysOut(row?.colors_no, FAV_COLORS, all)).filter((k) => !fav.includes(k));
      await env.DB.prepare("UPDATE members SET colors = ?, colors_no = ? WHERE id = ?")
        .bind(fav.length ? JSON.stringify(fav) : null, no.length ? JSON.stringify(no) : null, who).run();
    }
    if (b.metals !== undefined) {
      const metals = METALS.filter((k) => (Array.isArray(b.metals) ? b.metals.map(String) : []).includes(k));
      await env.DB.prepare("UPDATE members SET metals = ? WHERE id = ?").bind(metals.length ? JSON.stringify(metals) : null, who).run();
    }
    if (b.mixedMetals !== undefined) {
      await env.DB.prepare("UPDATE members SET mixed_metals = ? WHERE id = ?").bind(b.mixedMetals ? 1 : 0, who).run();
    }
    if (b.likes !== undefined || b.dislikes !== undefined) {
      const likes = b.likes !== undefined ? tagsIn(b.likes, "Loves") : undefined;
      const dislikes = b.dislikes !== undefined ? tagsIn(b.dislikes, "Nopes") : undefined;
      const both = new Set([...JSON.parse(likes || "[]"), ...JSON.parse(dislikes || "[]")].map((t) => t.toLowerCase()));
      if (likes && dislikes && both.size < JSON.parse(likes).length + JSON.parse(dislikes).length) fail(400, "Something is in both Loves and Nopes. Pick one.");
      // Saving likes replaces the old free-text loves for good.
      if (likes !== undefined) await env.DB.prepare("UPDATE members SET likes = ?, loves = NULL WHERE id = ?").bind(likes || "[]", who).run();
      if (dislikes !== undefined) await env.DB.prepare("UPDATE members SET dislikes = ? WHERE id = ?").bind(dislikes, who).run();
    }
    if (b.kid !== undefined) {
      await env.DB.prepare("UPDATE members SET is_kid = ? WHERE id = ?").bind(b.kid ? 1 : 0, who).run();
    }
    if (b.owns !== undefined) {
      await env.DB.prepare("UPDATE members SET owns = ? WHERE id = ?").bind(tagsIn(b.owns, "Already has"), who).run();
    }
    if (b.bio !== undefined) {
      await env.DB.prepare("UPDATE members SET bio = ? WHERE id = ?").bind(text(b.bio, LIMITS.bio, "Bio") || null, who).run();
    }
    if (b.loves !== undefined) {
      await env.DB.prepare("UPDATE members SET loves = ? WHERE id = ?").bind(text(b.loves, LIMITS.loves, "Little things you love") || null, who).run();
    }
    if (b.pin !== undefined) {
      const pin = pinValue(b.pin);
      // Everyone keeps a PIN (it's what stops the circle link signing anyone in as you). It can be changed, not removed.
      if (!pin) fail(400, "Your PIN can be changed, but not turned off.");
      await env.DB.prepare("UPDATE members SET pin_hash = ?, pin_cleared_by = NULL, pin_cleared_at = NULL WHERE id = ?")
        .bind(pin ? await hashPin(env, who, pin) : null, who)
        .run();
    }
    if (b.photo !== undefined) {
      const photo = photoValue(b.photo);
      await env.DB.prepare("UPDATE members SET photo = ?, photo_at = ? WHERE id = ?").bind(photo, photo ? now() : null, who).run();
    }
    if (b.cover !== undefined) {
      const cover = coverValue(b.cover);
      await env.DB.prepare("UPDATE members SET cover = ?, cover_at = ? WHERE id = ?").bind(cover, cover ? now() : null, who).run();
    }
    return { ok: true };
  },
};
