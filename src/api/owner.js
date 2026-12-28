// API routes: Problem reports, notes and the owner dashboard (owner only, desktop page public/admin.html).
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { linkStats } from "../lib/link-stats.js";
import { ipOf, LIMITS as ABUSE, hit } from "../limits.js";
import { syncAround } from "../accounts.js";
import { DETAILS_V } from "../lib/ai.js";
import { adminIds, adminOf } from "../lib/circles.js";
import {
  GROUP_SHARE_SQL, LIMITS, SAME_SLOT, category, circleRoom, clashMsg, fail, lastNameOf, newId, nicknamesFor, now,
  rateLimit, text, today,
} from "../lib/core.js";
import { deleteMember } from "../lib/delete-member.js";
import { dropViaHousehold, householdLabel, joinHousehold, leaveHousehold, nameClash } from "../lib/households.js";
import { surpriseModes, surpriseRows } from "../lib/looked-after.js";
import { auth, body, cents, checkPin, hideStrangers, knownPeople, pinValue, profileOut } from "../lib/members.js";
import { pushTo } from "../lib/notify.js";
import {
  DASH_LISTED, DASH_MINUTES, appOwner, clip, dashKey, dashMarks, dashSeen, dashboardAuth, memberNums, ownerOnly,
  recordProblem, reportContext,
} from "../lib/owner.js";
import { JOIN_DIRECT } from "../lib/social.js";
import { itemOut } from "../lib/wishes.js";

export default {

  // The app reports its own errors here (uncaught errors and failed promises), signed in or not.
  async "POST report"(req, env) {
    await rateLimit(env, `report:ip:${ipOf(req)}`, ABUSE.reportsPerIp);
    if ((await hit(env, "report:all", 86400)) > ABUSE.reportsPerDay) return { ok: true };
    const b = await body(req, 12_000);
    if (!b.message) fail(400, "Nothing to report.");
    const token = req.headers.get("x-wishlist-token");
    const who = token ? await env.DB.prepare("SELECT member_id FROM devices WHERE token = ?").bind(String(token)).first() : null;
    const detail = [b.where && `Where: ${clip(b.where, 300)}`, reportContext(req, b), b.stack && `\n${clip(b.stack, 3000)}`].filter(Boolean).join("\n");
    await recordProblem(env, { where: "App", message: b.message, detail, memberId: who?.member_id || null });
    return { ok: true };
  },
  // Settings > Questions or problems: a note to whoever runs Hints, with a notification to them.
  async "POST note"(req, env) {
    const me = await auth(req, env);
    await rateLimit(env, `note:${me.id}`, ABUSE.notesPerMember, "That's a lot of notes for now. Try again later.");
    const b = await body(req);
    const msg = text(b.body, 2000, "Your note", true);
    const owner = await appOwner(env);
    if (!owner) fail(404, "There's nobody to send it to yet.");
    const id = newId(), t = now();
    await env.DB.prepare(
      "INSERT INTO reports (id, kind, member_id, body, detail, sig, count, created_at, last_at) VALUES (?, 'note', ?, ?, ?, ?, 1, ?, ?)",
    ).bind(id, me.id, msg, reportContext(req, b), `n:${id}`, t, t).run();
    if (owner.id !== me.id) {
      const name = (await nicknamesFor(env, owner.id)).get(me.id) || me.name;
      await pushTo(env, owner.id, { title: `${name} sent you a note`, body: "Tap to read it.", url: "/#settings/inbox", tag: "notes" })
        .catch((err) => console.error("note push", err));
    }
    return { ok: true };
  },
  // Settings > Inbox (owner only): open notes and problems first, newest first.
  async "GET reports"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const { results } = await env.DB.prepare(
      "SELECT r.*, m.name FROM reports r LEFT JOIN members m ON m.id = r.member_id ORDER BY r.done_at IS NOT NULL, r.last_at DESC LIMIT 200",
    ).all();
    const nicks = await nicknamesFor(env, me.id);
    return {
      reports: results.map((r) => ({
        id: r.id, kind: r.kind, body: r.body, detail: r.detail || null, count: r.count, createdAt: r.created_at, lastAt: r.last_at,
        done: !!r.done_at, from: r.member_id ? { id: r.member_id, name: nicks.get(r.member_id) || r.name || "Someone who left" } : null,
      })),
    };
  },
  async "POST reports/done"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const b = await body(req);
    await env.DB.prepare("UPDATE reports SET done_at = ? WHERE id = ?").bind(b.done === false ? null : now(), String(b.id || "")).run();
    return { ok: true };
  },
  async "POST reports/delete"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const b = await body(req);
    await env.DB.prepare("DELETE FROM reports WHERE id = ?").bind(String(b.id || "")).run();
    return { ok: true };
  },

  // Deletion requests by email from people who can't sign in (privacy page): whoever runs Hints finds the person
  // (Settings > Inbox) and deletes them the same way Delete my Hints does. Owner only.
  async "POST owner/find"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const q = String((await body(req)).q || "").trim().slice(0, 60);
    if (q.length < 2) fail(400, "Type at least 2 letters of their name.");
    const { results } = await env.DB.prepare(
      `SELECT m.id, m.name, m.last_name, m.created_at, m.managed_by, m.ai_trusted,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND i.removed_at IS NULL) AS wishes,
         (SELECT GROUP_CONCAT(g.name, ', ') FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id = m.id) AS circles
         FROM members m WHERE (m.name || ' ' || COALESCE(m.last_name, '')) LIKE ? ORDER BY m.name COLLATE NOCASE LIMIT 20`,
    ).bind(`%${q.replace(/[%_]/g, "")}%`).all();
    return { people: results.map((r) => ({ id: r.id, name: r.last_name ? `${r.name} ${r.last_name}` : r.name, since: r.created_at, wishes: r.wishes, circles: r.circles || "", lookedAfter: !!r.managed_by, trusted: !!r.ai_trusted })) };
  },
  // Raise (or lower) someone's AI limits: trusted accounts only count toward the whole-app daily cap, with no
  // per-person or new-account limits (src/limits.js geminiAllowed). { memberId, on }
  async "POST owner/trust"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const { memberId, on } = await body(req);
    const done = await env.DB.prepare("UPDATE members SET ai_trusted = ? WHERE id = ?").bind(on === false ? 0 : 1, String(memberId || "")).run();
    if (!done.meta?.changes) fail(404, "That person isn't on Hints anymore.");
    return { ok: true, trusted: on !== false };
  },
  // A read-only look across everyone's lists for upkeep. Owner only, and unlocked with the owner's PIN for
  // DASH_MINUTES on this one device (the PIN goes through checkPin, so the usual try limits apply).
  // What it never shows, so the owner's own surprises stay safe:
  //   - Purchased marks on the owner's own list (or anything that would hint at them: removed and held wishes).
  //   - Marks on lists the owner couldn't already see in the app (people they share no circle with).
  //   - Who bought what: only "taken" counts, never buyer names. No ideas, suggestions, budgets or chat.
  //   - What's in anyone else's Maybe (drafts are "Only you" on the privacy page): just how many and how old.
  async "POST owner/unlock"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const b = await body(req);
    const member = await env.DB.prepare("SELECT id, name, pin_hash FROM members WHERE id = ?").bind(me.id).first();
    if (!member?.pin_hash) fail(409, "Set a PIN first (Settings > Sign-in), then come back.");
    await checkPin(env, req, member, pinValue(b.pin), b.turnstile);
    const until = new Date(Date.now() + DASH_MINUTES * 60_000).toISOString();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM app_keys WHERE name LIKE 'dash:%' AND value < ?").bind(now()),
      env.DB.prepare("INSERT INTO app_keys (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value")
        .bind(await dashKey(me.token), until),
    ]);
    return { ok: true, until };
  },
  async "POST owner/lock"(req, env) {
    const me = await auth(req, env);
    await env.DB.prepare("DELETE FROM app_keys WHERE name = ?").bind(await dashKey(me.token)).run();
    return { ok: true };
  },
  // Everyone, their circles, wish counts and what might need a look.
  async "GET owner/dashboard"(req, env) {
    const { me, until } = await dashboardAuth(req, env);
    await memberNums(env);
    const t = today();
    const { results: people } = await env.DB.prepare(
      `SELECT m.id, m.num, m.name, m.last_name, m.created_at, m.managed_by, m.is_kid, m.just_me, m.household_id, m.ai_trusted, m.pin_hash IS NOT NULL AS has_pin,
         (SELECT MAX(d.last_seen) FROM devices d WHERE d.member_id = m.id) AS last_seen,
         (SELECT GROUP_CONCAT(g.name, ', ') FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id = m.id) AS circles,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND ${DASH_LISTED}) AS wishes,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND i.draft = 1 AND i.removed_at IS NULL) AS maybes,
         (SELECT MIN(i.created_at) FROM items i WHERE i.owner_id = m.id AND i.draft = 1 AND i.removed_at IS NULL) AS oldest_maybe,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND ${DASH_LISTED} AND i.price_cents IS NULL) AS no_price,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND ${DASH_LISTED} AND i.category IS NULL AND i.category_auto IS NULL) AS no_category,
         (SELECT COUNT(DISTINCT c.item_id) FROM claims c JOIN items i ON i.id = c.item_id WHERE i.owner_id = m.id AND ${DASH_LISTED} AND c.season >= ?1) AS taken,
         (SELECT MAX(i.updated_at) FROM items i WHERE i.owner_id = m.id AND i.removed_at IS NULL) AS last_edit
         FROM members m ORDER BY m.name COLLATE NOCASE, m.last_name COLLATE NOCASE`,
    ).bind(t).all();
    const seen = await dashSeen(env, me.id);
    const managers = new Map(people.map((p) => [p.id, p.name]));
    const { results: circles } = await env.DB.prepare(
      `SELECT g.id, g.name, g.created_at, (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS people FROM groups g ORDER BY g.name COLLATE NOCASE`,
    ).all();
    for (const c of circles) c.admins = await adminIds(env, c.id);
    const [{ results: gm }, { results: gh }, { results: hhs }, open] = await Promise.all([
      env.DB.prepare("SELECT group_id, member_id, direct FROM group_members").all(),
      env.DB.prepare("SELECT group_id, household_id FROM group_households").all(),
      env.DB.prepare("SELECT h.id, h.name, h.created_at, (SELECT printf('%02d-%02d', ld.month, ld.day) FROM life_dates ld WHERE ld.household_id = h.id AND ld.kind = 'anniversary' ORDER BY ld.created_at LIMIT 1) AS anniversary FROM households h").all(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE done_at IS NULL").first(),
    ]);
    const inHh = (hh) => people.filter((p) => p.household_id === hh);
    return {
      until,
      me: me.id,
      openReports: open?.n || 0,
      circles: circles.map((c) => ({
        id: c.id, name: c.name, people: c.people, admin: managers.get(c.admins[0]) || null, admins: c.admins, since: c.created_at,
        // Everyone in it (direct: joined on their own, not only through their household) and the households in it.
        members: gm.filter((r) => r.group_id === c.id).map((r) => ({ id: r.member_id, direct: !!r.direct })),
        households: gh.filter((r) => r.group_id === c.id).map((r) => r.household_id),
      })),
      households: hhs.map((h) => ({
        id: h.id, name: householdLabel(h.name, inHh(h.id).map((p) => p.name)), named: !!h.name, since: h.created_at, anniversary: h.anniversary || null,
        people: inHh(h.id).map((p) => p.id),
        circles: gh.filter((r) => r.household_id === h.id).map((r) => r.group_id),
      })).sort((a, b) => a.name.localeCompare(b.name)),
      people: people.map((p) => ({
        id: p.id,
        num: p.num,
        name: p.last_name ? `${p.name} ${p.last_name}` : p.name,
        householdId: p.household_id || null,
        lookedAfterById: p.managed_by || null,
        justMe: !!p.just_me,
        you: p.id === me.id,
        since: p.created_at,
        lookedAfterBy: p.managed_by ? managers.get(p.managed_by) || "someone" : null,
        kid: !!p.is_kid,
        hasPin: !!p.has_pin,
        trusted: !!p.ai_trusted,
        lastSeen: p.last_seen || null,
        circles: p.circles || "",
        wishes: p.wishes,
        maybes: p.maybes,
        oldestMaybe: p.oldest_maybe || null,
        noPrice: p.no_price,
        noCategory: p.no_category,
        lastEdit: p.last_edit || null,
        // null = not shown (your own list, or someone you can't see in the app).
        taken: dashMarks(p.id, me.id, seen) ? p.taken : null,
      })),
    };
  },
  // One person's list and Maybe wishes. ?member=
  async "GET owner/person"(req, env, url) {
    const { me } = await dashboardAuth(req, env);
    const memberId = String(url.searchParams.get("member") || "");
    const member = await env.DB.prepare("SELECT id, name, last_name FROM members WHERE id = ?").bind(memberId).first();
    if (!member) fail(404, "That person isn't on Hints anymore.");
    const marks = dashMarks(memberId, me.id, await dashSeen(env, me.id));
    const { results } = await env.DB.prepare(
      `SELECT i.* FROM items i WHERE i.owner_id = ?1 AND ((${DASH_LISTED}) OR (i.owner_id = ?2 AND i.draft = 1 AND i.removed_at IS NULL))
        ORDER BY i.draft, (i.priority = 'must') DESC, i.created_at`,
    ).bind(memberId, me.id).all();
    const drafts = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM items WHERE owner_id = ? AND draft = 1 AND removed_at IS NULL")
      .bind(memberId).first();
    let taken = new Map();
    if (marks) {
      const { results: rows } = await env.DB.prepare(
        `SELECT c.item_id, SUM(CASE WHEN c.chip_in THEN 0 ELSE COALESCE(c.qty, 1) END) AS qty, MAX(c.chip_in) AS group_gift
           FROM claims c JOIN items i ON i.id = c.item_id WHERE i.owner_id = ? AND c.season >= ? GROUP BY c.item_id`,
      ).bind(memberId, today()).all();
      taken = new Map(rows.map((r) => [r.item_id, { qty: r.qty || 0, groupGift: !!r.group_gift }]));
    }
    const out = (r) => {
      const i = itemOut(r);
      return {
        id: i.id, title: i.title, url: i.url, price_cents: i.price_cents, priority: i.priority, quantity: i.quantity,
        category: i.category || i.category_auto, brand: i.brand, size: i.size, color: i.color, notes: i.notes,
        image_url: i.image_url, created_at: i.created_at, updated_at: i.updated_at,
        ...(marks ? { taken: taken.get(r.id) || { qty: 0, groupGift: false } } : {}),
      };
    };
    return {
      member: { id: member.id, name: member.last_name ? `${member.name} ${member.last_name}` : member.name, you: member.id === me.id },
      marksShown: marks,
      wishes: results.filter((r) => !r.draft).map(out),
      // Titles only for your own Maybe. Everyone else's: how many, and the oldest one's date.
      maybeCount: drafts?.n || 0,
      oldestMaybe: drafts?.oldest || null,
      maybes: member.id === me.id ? results.filter((r) => r.draft).map((r) => { const o = out(r); delete o.taken; return o; }) : null,
    };
  },
  // Every mark, unmark and blocked try on one person's wishes, newest first (claim_log), with who did it. ?member=
  // Only for lists whose marks the dashboard shows: never your own. Names follow the app's rules for you.
  async "GET owner/marks"(req, env, url) {
    const { me } = await dashboardAuth(req, env);
    const memberId = String(url.searchParams.get("member") || "");
    if (!dashMarks(memberId, me.id, await dashSeen(env, me.id))) return { shown: false, marks: [] };
    const [{ results }, known, modes, nicks] = await Promise.all([
      env.DB.prepare(
        `SELECT l.id, l.item_id, l.title, l.action, l.created_at, l.actor_id AS buyer_id, m.name, m.last_name FROM claim_log l JOIN members m ON m.id = l.actor_id
          WHERE l.owner_id = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 500`,
      ).bind(memberId).all(),
      knownPeople(env, me.id), surpriseModes(env, me.id), nicknamesFor(env, me.id),
    ]);
    const mode = modes.get(memberId) || null;
    const named = results.map((r) => ({ ...r, buyer_name: nicks.get(r.buyer_id) || (r.last_name ? `${r.name} ${r.last_name}` : r.name) }));
    return {
      shown: true,
      marks: surpriseRows(hideStrangers(named, known), mode, me.id).map((r) => ({ itemId: r.item_id, title: r.title, action: r.action, at: r.created_at, by: r.buyer_name })),
    };
  },
  // App-wide numbers for the Metrics tab: who's active, wishes added, gifts bought, what's popular. Same rules as
  // the rest of the dashboard: gifts for the owner (and for anyone they can't see marks for) are left out of every
  // number, so nothing here can hint at the owner's own surprises. Never who bought what: shoppers show only their
  // own totals (how many gifts, how much, for how many people), never which gift or for whom. No ideas (they're
  // private to whoever wrote them), budgets set for the owner or the owner's household are left out, and Maybe
  // wishes only as counts.
  async "GET owner/metrics"(req, env) {
    const { me } = await dashboardAuth(req, env);
    const seen = await dashSeen(env, me.id);
    const t = today();
    const DAY = 86_400_000, WEEKS = 12;
    const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
    const since = ago(WEEKS * 7);
    const q = (sql, ...args) => env.DB.prepare(sql).bind(...args).all().then((r) => r.results);
    const one = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
    const myHh = (await one("SELECT household_id FROM members WHERE id = ?", me.id))?.household_id || "";
    const [people, wishRows, claimRows, cardRows, pastRows, circles, members, counts, soloBudgets, hhBudgets] = await Promise.all([
      q("SELECT id, name, last_name, created_at, managed_by, household_id, is_kid, (SELECT MAX(d.last_seen) FROM devices d WHERE d.member_id = members.id) AS last_seen FROM members"),
      // Removed, received and held wishes are left out: a removed wish someone marked is kept (and an unmarked one
      // deleted), so counting them could hint at the owner's surprises.
      q("SELECT owner_id, created_at, draft, COALESCE(category, category_auto) AS category FROM items WHERE created_at >= ? AND removed_at IS NULL AND received_at IS NULL AND (held_season IS NULL OR held_secret = 1)", since),
      // Gifts for occasions still ahead (older ones are in gift_history, read below).
      q(`SELECT 'item' AS kind, i.id AS ref, i.owner_id AS subject_id, c.buyer_id AS buyer, i.title, i.url, c.created_at, c.chip_in, COALESCE(c.qty, 1) AS qty,
           COALESCE(i.category, i.category_auto) AS category,
           COALESCE(c.price_cents, CASE WHEN c.chip_in = 1 THEN ${GROUP_SHARE_SQL} ELSE COALESCE(i.price_cents, 0) * COALESCE(c.qty, 1) END) AS spent
           FROM claims c JOIN items i ON i.id = c.item_id WHERE c.season >= ?`, t),
      q("SELECT 'card' AS kind, brand AS ref, member_id AS subject_id, buyer_id AS buyer, brand AS title, created_at, COALESCE(amount_cents, 0) AS spent FROM gift_card_gifts WHERE season >= ?", t),
      q("SELECT subject_id, buyer_id AS buyer, season, kind, ref_id AS ref, spent_cents AS spent FROM gift_history WHERE kind <> 'idea'"),
      q("SELECT g.id, g.name FROM groups g ORDER BY g.name COLLATE NOCASE"),
      q("SELECT group_id, member_id FROM group_members"),
      one(`SELECT
          (SELECT COUNT(*) FROM items i WHERE ${DASH_LISTED}) AS listed,
          (SELECT COUNT(*) FROM items WHERE draft = 1 AND removed_at IS NULL) AS maybes,
          (SELECT COUNT(DISTINCT member_id) FROM passkeys) AS passkeys,
          (SELECT COUNT(DISTINCT member_id) FROM push_subs) AS push,
          (SELECT COUNT(*) FROM item_photos) AS photos,
          (SELECT COUNT(DISTINCT author_id) FROM budgets WHERE season >= ?1 AND subject_id <> ?3) AS budget_people,
          (SELECT COUNT(DISTINCT household_id) FROM household_budgets WHERE season >= ?1 AND target <> 'm:' || ?3
             AND target <> 'h:' || COALESCE((SELECT household_id FROM members WHERE id = ?3), '')) AS budget_households,
          (SELECT COUNT(*) FROM shopping_done WHERE season >= ?1 AND subject_id <> ?3) AS done_shopping`, t, ago(30), me.id),
      // Budgets for occasions ahead. Never ones set for the owner or the owner's household (they'd hint at plans).
      q(`SELECT b.author_id, b.subject_id, b.amount_cents FROM budgets b JOIN members s ON s.id = b.subject_id
           WHERE b.season >= ?1 AND b.subject_id <> ?2 AND (?3 = '' OR s.household_id IS NULL OR s.household_id <> ?3)`, t, me.id, myHh),
      q(`SELECT household_id, target, amount_cents FROM household_budgets WHERE season >= ?1 AND target <> 'm:' || ?2 AND target <> 'h:' || ?3
           AND (?3 = '' OR target NOT IN (SELECT 'm:' || id FROM members WHERE household_id = ?3))`, t, me.id, myHh),
    ]);
    const shown = (id) => dashMarks(id, me.id, seen);
    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    // Week buckets, oldest first, each starting on a Monday.
    const monday = new Date(); monday.setUTCHours(0, 0, 0, 0); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const weekStarts = Array.from({ length: WEEKS }, (_, k) => new Date(monday.getTime() - (WEEKS - 1 - k) * 7 * DAY));
    const weekOf = (iso) => { const ms = Date.parse(iso); for (let k = WEEKS - 1; k >= 0; k--) if (ms >= weekStarts[k].getTime()) return k; return -1; };
    const weekly = () => weekStarts.map((d) => ({ week: d.toISOString().slice(0, 10), n: 0 }));

    // Active people (managed people without their own sign-in are left out of these).
    const signedIn = people.filter((p) => !p.managed_by || p.last_seen);
    const activeIn = (d) => signedIn.filter((p) => p.last_seen && p.last_seen >= ago(d)).length;
    const joins = weekly();
    for (const p of people) { const k = weekOf(p.created_at); if (k >= 0) joins[k].n++; }
    const wishes = weekly();
    const wishCats = new Map();
    for (const w of wishRows) {
      const k = weekOf(w.created_at); if (k >= 0) wishes[k].n++;
      if (!w.draft && w.category) wishCats.set(w.category, (wishCats.get(w.category) || 0) + 1);
    }

    // Gifts bought, only for people the owner can see marks for. A group gift is one gift, however many chip in.
    const current = [...claimRows, ...cardRows].filter((r) => shown(r.subject_id));
    const gifts = new Map();
    for (const r of current) {
      const key = `${r.kind}:${r.ref}:${r.subject_id}`;
      const g = gifts.get(key) || { ...r, spent: 0, first: r.created_at };
      g.spent += r.spent || 0;
      if (r.created_at < g.first) g.first = r.created_at;
      gifts.set(key, g);
    }
    const bought = weekly();
    const cats = new Map(), stores = new Map(), forWhom = new Map();
    let spent = 0, groupGifts = 0;
    for (const g of gifts.values()) {
      spent += g.spent;
      if (g.chip_in) groupGifts++;
      const k = weekOf(g.first); if (k >= 0) bought[k].n++;
      if (g.category) cats.set(g.category, (cats.get(g.category) || 0) + 1);
      const host = (() => { try { return new URL(g.url).hostname.replace(/^www\./, ""); } catch { return null; } })();
      if (host) stores.set(host, (stores.get(host) || 0) + 1);
      const f = forWhom.get(g.subject_id) || { id: g.subject_id, name: nameOf.get(g.subject_id) || "Someone", gifts: 0, spent: 0 };
      f.gifts++; f.spent += g.spent; forWhom.set(g.subject_id, f);
    }
    const top = (m, n = 8) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
    // Recent gifts: what and for whom, never who bought it. Ideas show only as "A gift idea" (ideas stay private).
    const recent = [...gifts.values()].sort((a, b) => (a.first < b.first ? 1 : -1)).slice(0, 25).map((g) => ({
      kind: g.kind, title: g.kind === "idea" ? null : g.title, url: g.kind === "item" ? g.url || null : null,
      for: nameOf.get(g.subject_id) || "Someone", forId: g.subject_id, spent: g.spent, at: g.first, groupGift: !!g.chip_in,
    }));
    // Past occasions by year (gift history), same rule.
    const years = new Map();
    const pastSeen = new Set();
    for (const r of pastRows) {
      if (!shown(r.subject_id)) continue;
      const y = String(r.season).slice(0, 4);
      const e = years.get(y) || { year: y, gifts: 0, spent: 0 };
      const key = `${r.season}:${r.kind}:${r.ref}:${r.subject_id}`;
      if (!pastSeen.has(key)) { pastSeen.add(key); e.gifts++; }
      e.spent += r.spent || 0;
      years.set(y, e);
    }
    // Per circle: people, wishes added lately, and gifts bought this season for people you can see.
    const circleOf = new Map(circles.map((c) => [c.id, new Set()]));
    for (const m of members) circleOf.get(m.group_id)?.add(m.member_id);
    const circleRows = circles.map((c) => {
      const ids = circleOf.get(c.id);
      const mine = ids.has(me.id);
      return {
        name: c.name, people: ids.size,
        active30: signedIn.filter((p) => ids.has(p.id) && p.last_seen && p.last_seen >= ago(30)).length,
        wishes30: wishRows.filter((w) => ids.has(w.owner_id) && w.created_at >= ago(30)).length,
        gifts: mine ? [...gifts.values()].filter((g) => ids.has(g.subject_id)).length : null,
      };
    });
    // Shoppers: each signed-in person's own totals, for gifts for people the owner can see. Never which gift or for
    // whom, so a total can't point to a surprise. Group gift shares count as a gift for each person chipping in.
    const hhSize = new Map();
    for (const p of people) if (p.household_id) hhSize.set(p.household_id, (hhSize.get(p.household_id) || 0) + 1);
    const inHousehold = (p) => !!p.household_id && hhSize.get(p.household_id) > 1;
    const shop = new Map(signedIn.map((p) => [p.id, { gifts: new Set(), forIds: new Set(), spent: 0, chipIns: 0, last: null, past: new Set(), pastSpent: 0, budgetFor: new Set(), budget: 0 }]));
    for (const r of current) {
      const s = shop.get(r.buyer); if (!s) continue;
      s.gifts.add(`${r.kind}:${r.ref}:${r.subject_id}`); s.forIds.add(r.subject_id); s.spent += r.spent || 0;
      if (r.chip_in) s.chipIns++;
      if (!s.last || r.created_at > s.last) s.last = r.created_at;
    }
    for (const r of pastRows) {
      const s = shop.get(r.buyer); if (!s || !shown(r.subject_id)) continue;
      s.past.add(`${r.season}:${r.kind}:${r.ref}:${r.subject_id}`); s.pastSpent += r.spent || 0;
    }
    for (const b of soloBudgets) { const s = shop.get(b.author_id); if (s) { s.budgetFor.add(`m:${b.subject_id}`); s.budget += b.amount_cents || 0; } }
    // A household's budgets are shared, so they show on everyone in it.
    for (const p of signedIn) {
      if (!p.household_id) continue;
      const s = shop.get(p.id);
      for (const b of hhBudgets) if (b.household_id === p.household_id) { s.budgetFor.add(b.target); s.budget += b.amount_cents || 0; }
    }
    const circlesOf = new Map();
    for (const m of members) { const n = circles.find((c) => c.id === m.group_id)?.name; if (n) circlesOf.set(m.member_id, [...(circlesOf.get(m.member_id) || []), n]); }
    const shoppers = signedIn.map((p) => {
      const s = shop.get(p.id);
      return {
        id: p.id, name: p.last_name ? `${p.name} ${p.last_name}` : p.name, you: p.id === me.id, kid: !!p.is_kid,
        household: inHousehold(p), circles: (circlesOf.get(p.id) || []).sort().join(", "), since: p.created_at, lastSeen: p.last_seen || null,
        gifts: s.gifts.size, forPeople: s.forIds.size, spent: s.spent, groupGifts: s.chipIns, lastBought: s.last,
        pastGifts: s.past.size, pastSpent: s.pastSpent, budgets: s.budgetFor.size, budgetTotal: s.budget,
      };
    }).sort((a, b) => b.spent - a.spent || b.gifts - a.gifts || b.budgets - a.budgets || a.name.localeCompare(b.name));
    // Groups: who it appeals to. Each row is a set of signed-in people and how many of them shop and use budgets.
    const group = (label, ids) => {
      const rows = shoppers.filter((s) => ids.has(s.id));
      const buying = rows.filter((s) => s.gifts);
      const spentAll = buying.reduce((n, s) => n + s.spent, 0);
      return {
        label, people: rows.length, active30: rows.filter((s) => s.lastSeen && s.lastSeen >= ago(30)).length,
        shopping: buying.length, budgets: rows.filter((s) => s.budgets).length, pastShoppers: rows.filter((s) => s.pastGifts).length,
        gifts: rows.reduce((n, s) => n + s.gifts, 0), spent: spentAll, perShopper: buying.length ? Math.round(spentAll / buying.length) : null,
      };
    };
    const idsWhere = (f) => new Set(signedIn.filter(f).map((p) => p.id));
    const segments = [
      group("Everyone", idsWhere(() => true)),
      group("In a household", idsWhere(inHousehold)),
      group("On their own", idsWhere((p) => !inHousehold(p))),
      group("Kids", idsWhere((p) => p.is_kid)),
      group("Joined in the last 30 days", idsWhere((p) => p.created_at >= ago(30))),
      group("Joined before that", idsWhere((p) => p.created_at < ago(30))),
      group("In 2+ circles", idsWhere((p) => (circlesOf.get(p.id) || []).length > 1)),
    ].filter((g) => g.people);
    const circleSegments = circles.map((c) => group(c.name, new Set([...circleOf.get(c.id)].filter((id) => shop.has(id))))).filter((g) => g.people);
    return {
      season: t,
      shoppers, segments, circleSegments,
      people: { total: people.length, lookedAfter: people.filter((p) => p.managed_by).length, active1: activeIn(1), active7: activeIn(7), active30: activeIn(30), joins },
      wishes: { listed: counts.listed, maybes: counts.maybes, weekly: wishes, categories: top(wishCats) },
      gifts: {
        count: gifts.size, spent, groupGifts, weekly: bought, categories: top(cats), stores: top(stores),
        forWhom: [...forWhom.values()].sort((a, b) => b.gifts - a.gifts).slice(0, 12), recent,
        years: [...years.values()].sort((a, b) => (a.year < b.year ? 1 : -1)),
      },
      features: {
        passkeys: counts.passkeys, push: counts.push, photos: counts.photos,
        budgetPeople: counts.budget_people, budgetHouseholds: counts.budget_households, doneShopping: counts.done_shopping,
      },
      circles: circleRows,
      links: await linkStats(env),
    };
  },
  // Fix a missing or wrong price or category on someone's wish (dashboard, owner only, after the PIN). Only wishes on a
  // list right now, never Maybe. { itemId, price?, category? }: a field left out stays as is; price "" clears it.
  async "POST owner/wish"(req, env) {
    await dashboardAuth(req, env);
    const b = await body(req);
    const item = await env.DB.prepare(`SELECT i.id FROM items i WHERE i.id = ? AND ${DASH_LISTED}`).bind(String(b.itemId || "")).first();
    if (!item) fail(404, "That wish isn't on a list anymore.");
    const rows = [];
    if (b.price !== undefined) rows.push(env.DB.prepare("UPDATE items SET price_cents = ?, price_auto = 0 WHERE id = ?").bind(cents(b.price), item.id));
    if (b.category !== undefined) {
      if (b.category !== null && b.category !== "" && !category(b.category)) fail(400, "Pick a category from the list.");
      rows.push(env.DB.prepare("UPDATE items SET category = ?, details_v = ? WHERE id = ?").bind(category(b.category), DETAILS_V, item.id));
    }
    if (!rows.length) fail(400, "Nothing to change.");
    rows.push(env.DB.prepare("UPDATE items SET updated_at = ? WHERE id = ?").bind(now(), item.id));
    await env.DB.batch(rows);
    const r = await env.DB.prepare("SELECT price_cents, category, category_auto FROM items WHERE id = ?").bind(item.id).first();
    return { ok: true, price_cents: r.price_cents, category: r.category || r.category_auto || null };
  },
  // One person's profile for the dashboard: who they are (ID number, name, birthday), who looks after them, their
  // household and circles, and how they sign in. Kept apart from owner/person (their list), which never names
  // anyone but them. ?member=
  async "GET owner/profile"(req, env, url) {
    await dashboardAuth(req, env);
    await memberNums(env);
    const id = String(url.searchParams.get("member") || "");
    const row = await env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(id).first();
    if (!row) fail(404, "That person isn't on Hints anymore.");
    const who = (r) => r && { id: r.id, num: r.num, name: r.last_name ? `${r.name} ${r.last_name}` : r.name };
    const [keeper, { results: kept }, { results: mates }, hh, { results: circles }, seen, passkeys] = await Promise.all([
      row.managed_by ? env.DB.prepare("SELECT id, num, name, last_name FROM members WHERE id = ?").bind(row.managed_by).first() : null,
      env.DB.prepare("SELECT id, num, name, last_name FROM members WHERE managed_by = ? ORDER BY name COLLATE NOCASE").bind(id).all(),
      env.DB.prepare("SELECT id, num, name, last_name FROM members WHERE household_id = ? AND id != ? ORDER BY name COLLATE NOCASE").bind(row.household_id || "", id).all(),
      row.household_id ? env.DB.prepare("SELECT id, name FROM households WHERE id = ?").bind(row.household_id).first() : null,
      env.DB.prepare(
        `SELECT g.id, g.name, gm.direct, gm.joined_at,
           EXISTS (SELECT 1 FROM group_households gh WHERE gh.group_id = g.id AND gh.household_id = ?2) AS via_household
           FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id = ?1 ORDER BY g.name COLLATE NOCASE`,
      ).bind(id, row.household_id || "").all(),
      env.DB.prepare("SELECT COUNT(*) AS n, MAX(last_seen) AS last FROM devices WHERE member_id = ?").bind(id).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM passkeys WHERE member_id = ?").bind(id).first(),
    ]);
    const admins = new Map();
    for (const c of circles) admins.set(c.id, await adminIds(env, c.id));
    const p = profileOut(row);
    return {
      id: row.id, num: row.num, first: row.name, last: row.last_name || "", name: who(row).name,
      since: row.created_at, onboarded: row.onboarded_at || null, kid: !!row.is_kid, justMe: !!row.just_me,
      lookedAfterBy: who(keeper), looksAfter: kept.map(who),
      household: hh ? { id: hh.id, name: householdLabel(hh.name, [row.name, ...mates.map((m) => m.name)]), people: mates.map(who) } : null,
      circles: circles.map((c) => ({
        id: c.id, name: c.name, since: c.joined_at, viaHousehold: !!c.via_household && !c.direct,
        admin: admins.get(c.id)[0] === id ? "main" : admins.get(c.id).includes(id) ? "co" : null,
      })),
      signIn: { devices: seen?.n || 0, lastSeen: seen?.last || null, pin: !!row.pin_hash, passkeys: passkeys?.n || 0, link: !!row.claim_hash },
      profile: { birthday: p.birthday, bio: p.bio, likes: p.likes, dislikes: p.dislikes, sizes: p.sizes, avoid: p.avoid, owns: p.owns },
    };
  },
  // Organize people, circles and households from the dashboard (owner only, after the PIN), so whoever runs Hints
  // can tidy up after family members add people. Changes go straight through, without the Join / No thanks asks the
  // app uses, and nobody gets a notification except a new keeper (manager). { action, ... }:
  //   rename          { memberId, first, last }       Fix someone's name.
  //   circle          { memberId, groupId, on }       Put someone in a circle on their own, or take them out.
  //   household       { memberId, householdId }       Move someone to a household; null: no household; "new": a new one.
  //   manager         { memberId, toId }              Who looks after someone who doesn't use the app yet.
  //   circleName      { groupId, name }
  //   circleAdmin     { groupId, memberId, on }       on: true co-admin, false not an admin, "main": the main admin.
  //   householdName   { householdId, name }           "" goes back to the name made from its people.
  //   householdCircle { householdId, groupId, on }    The whole household in or out of a circle.
  async "POST owner/manage"(req, env) {
    await dashboardAuth(req, env);
    const b = await body(req);
    const str = (v) => String(v ?? "");
    const person = async (id) => {
      const m = await env.DB.prepare("SELECT id, name, last_name, household_id, managed_by, just_me FROM members WHERE id = ?").bind(str(id)).first();
      if (!m) fail(404, "That person isn't on Hints anymore.");
      return m;
    };
    const circle = async (id) => {
      const g = await env.DB.prepare("SELECT id, name FROM groups WHERE id = ?").bind(str(id)).first();
      if (!g) fail(404, "That circle is gone.");
      return g;
    };
    const household = async (id) => {
      const h = await env.DB.prepare("SELECT id, name FROM households WHERE id = ?").bind(str(id)).first();
      if (!h) fail(404, "That household is gone.");
      return h;
    };
    const touched = new Set();
    const done = async (out = {}) => {
      for (const id of touched) await syncAround(env, id);
      return { ok: true, ...out };
    };
    switch (b.action) {
      case "rename": {
        const m = await person(b.memberId);
        const first = text(b.first, LIMITS.name, "First name", true), last = lastNameOf(b.last);
        // Same rule as everywhere else: two people with the same name can't share a circle unless their households differ.
        const { results } = await env.DB.prepare(
          `SELECT g.name FROM group_members x JOIN groups g ON g.id = x.group_id JOIN group_members gm ON gm.group_id = x.group_id JOIN members m ON m.id = gm.member_id
            WHERE x.member_id = ? AND m.id != ? AND ${SAME_SLOT} LIMIT 1`,
        ).bind(m.id, m.id, first, last, m.household_id || null).all();
        if (results.length) fail(409, clashMsg(first, last, results[0].name));
        await env.DB.prepare("UPDATE members SET name = ?, last_name = ? WHERE id = ?").bind(first, last, m.id).run();
        touched.add(m.id);
        return done();
      }
      case "circle": {
        const m = await person(b.memberId), g = await circle(b.groupId);
        const row = await env.DB.prepare("SELECT direct FROM group_members WHERE group_id = ? AND member_id = ?").bind(g.id, m.id).first();
        if (b.on) {
          if (m.just_me) fail(400, `${m.name} is someone only one person shops for, so they stay out of circles.`);
          if (row?.direct) fail(409, `${m.name} is already in ${g.name}.`);
          if (!row) {
            const clash = await env.DB.prepare(`SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_SLOT}`)
              .bind(g.id, m.name, m.last_name || null, m.household_id || null).first();
            if (clash) fail(409, clashMsg(m.name, m.last_name, g.name));
            const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?").bind(m.id).first();
            if (n >= ABUSE.circlesPerMember) fail(409, `${m.name} is already in ${n} circles, the most allowed.`);
            await circleRoom(env, g.id);
          }
          await env.DB.batch([
            env.DB.prepare(JOIN_DIRECT).bind(g.id, m.id, now()),
            env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
            env.DB.prepare("DELETE FROM circle_invites WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
          ]);
        } else {
          if (!row) return done();
          const viaHousehold = m.household_id && (await env.DB.prepare("SELECT 1 FROM group_households WHERE group_id = ? AND household_id = ?").bind(g.id, m.household_id).first());
          if (viaHousehold) fail(409, `${m.name}'s household is in ${g.name}. Take the whole household out, or move ${m.name} out of the household first.`);
          await env.DB.batch([
            env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
            env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
            env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(g.id, m.id),
          ]);
          await adminOf(env, g.id);
        }
        touched.add(m.id);
        return done();
      }
      case "household": {
        const m = await person(b.memberId);
        if (m.just_me) fail(400, `${m.name} is someone only one person shops for, so they stay out of households.`);
        const to = b.householdId === "new" ? "new" : b.householdId ? (await household(b.householdId)).id : null;
        if (to && to === m.household_id) return done();
        if (to && to !== "new") {
          // Check before taking them out of their old household, so a clash leaves everything as it was.
          const { results } = await env.DB.prepare("SELECT group_id FROM group_households WHERE household_id = ?").bind(to).all();
          const clash = await nameClash(env, results.map((r) => r.group_id), [m.id], to);
          if (clash) fail(409, `Someone named ${m.name} with the same last name is already in ${clash}, which that household is in.`);
        }
        if (m.household_id) {
          // Someone who doesn't use the app can't rejoin a circle themselves, so they keep the ones they're in.
          if (m.managed_by) await env.DB.prepare("UPDATE group_members SET direct = 1 WHERE member_id = ?").bind(m.id).run();
          await leaveHousehold(env, m.id);
        }
        let hh = to;
        if (to === "new") {
          hh = newId();
          await env.DB.prepare("INSERT INTO households (id, name, created_at) VALUES (?, NULL, ?)").bind(hh, now()).run();
        }
        if (hh) await joinHousehold(env, m.id, hh);
        touched.add(m.id);
        return done({ householdId: hh });
      }
      case "manager": {
        const m = await person(b.memberId);
        if (!m.managed_by) fail(400, `${m.name} uses Hints on their own, so nobody looks after their list.`);
        const to = await person(b.toId);
        if (to.id === m.id || to.managed_by) fail(400, "Pick someone who uses the app.");
        if (to.id === m.managed_by) return done();
        if (m.just_me) {
          // Someone only one person shops for stays theirs alone: moving them would show them to someone else.
          fail(400, `${m.name} is someone only one person shops for. Ask them to share ${m.name} in the app instead.`);
        }
        await env.DB.prepare("UPDATE members SET managed_by = ?, claim_hash = NULL, claim_expires = NULL WHERE id = ?").bind(to.id, m.id).run();
        await pushTo(env, to.id, {
          title: `You look after ${m.name}'s list now`,
          body: `Add ${m.name}'s wishes, or send ${m.name} an invite when they're ready.`,
          url: `/#person/${m.id}`, tag: `handoff:${m.id}`,
        }).catch((err) => console.error("manage push", err));
        touched.add(m.id);
        return done();
      }
      case "circleName": {
        const g = await circle(b.groupId);
        await env.DB.prepare("UPDATE groups SET name = ? WHERE id = ?").bind(text(b.name, LIMITS.group, "Circle name", true), g.id).run();
        return done();
      }
      case "circleAdmin": {
        const g = await circle(b.groupId), m = await person(b.memberId);
        const admins = await adminIds(env, g.id);
        if (b.on === false) {
          if (!admins.includes(m.id)) return done();
          const rest = admins.filter((a) => a !== m.id);
          if (!rest.length) fail(409, "A circle needs an admin. Make someone else an admin first.");
          await env.DB.batch([
            env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
            ...(admins[0] === m.id ? [
              env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(rest[0], g.id),
              env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(g.id, rest[0]),
            ] : []),
          ]);
          return done();
        }
        if (m.managed_by) fail(400, "Pick someone who uses the app.");
        if (!(await env.DB.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_id = ?").bind(g.id, m.id).first())) fail(400, `${m.name} isn't in ${g.name}.`);
        if (b.on === "main") {
          const old = admins[0];
          await env.DB.batch([
            env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(m.id, g.id),
            env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(g.id, m.id),
            // The old main admin stays a co-admin.
            ...(old && old !== m.id ? [env.DB.prepare("INSERT INTO group_admins (group_id, member_id, added_by, added_at) VALUES (?, ?, NULL, ?) ON CONFLICT DO NOTHING").bind(g.id, old, now())] : []),
          ]);
        } else if (!admins.includes(m.id)) {
          await env.DB.prepare("INSERT INTO group_admins (group_id, member_id, added_by, added_at) VALUES (?, ?, NULL, ?) ON CONFLICT DO NOTHING").bind(g.id, m.id, now()).run();
        }
        return done();
      }
      case "householdName": {
        const h = await household(b.householdId);
        await env.DB.prepare("UPDATE households SET name = ? WHERE id = ?").bind(text(b.name, LIMITS.household, "Household name"), h.id).run();
        return done();
      }
      case "householdCircle": {
        const h = await household(b.householdId), g = await circle(b.groupId);
        const { results: ppl } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ?").bind(h.id).all();
        const ids = ppl.map((p) => p.id);
        const t = now();
        if (b.on) {
          const { n: already } = await env.DB.prepare(
            "SELECT COUNT(*) AS n FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.household_id = ?",
          ).bind(g.id, h.id).first();
          await circleRoom(env, g.id, ids.length - already);
          const clash = await nameClash(env, [g.id], ids, h.id);
          if (clash) fail(409, `Someone in that household has the same name as someone already in ${clash}. Add a last name first.`);
          await env.DB.batch([
            env.DB.prepare("INSERT INTO group_households (group_id, household_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(g.id, h.id, t),
            ...ids.map((id) => env.DB.prepare("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 0) ON CONFLICT DO NOTHING").bind(g.id, id, t)),
            ...ids.map((id) => env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(g.id, id)),
          ]);
        } else {
          const rows = [env.DB.prepare("DELETE FROM group_households WHERE group_id = ? AND household_id = ?").bind(g.id, h.id)];
          for (const id of ids) rows.push(...(await dropViaHousehold(env, id, g.id)));
          await env.DB.batch(rows);
          await adminOf(env, g.id);
        }
        ids.forEach((id) => touched.add(id));
        return done();
      }
      default:
        fail(400, "Unknown change.");
    }
  },
  async "POST owner/delete"(req, env) {
    const me = await auth(req, env);
    await ownerOnly(env, me);
    const { memberId } = await body(req);
    if (!memberId || memberId === me.id) fail(400, "To delete yourself, use Delete my Hints.");
    if (!(await env.DB.prepare("SELECT 1 FROM members WHERE id = ?").bind(String(memberId)).first())) fail(404, "That person isn't on Hints anymore.");
    await deleteMember(env, String(memberId));
    return { ok: true };
  },
};
