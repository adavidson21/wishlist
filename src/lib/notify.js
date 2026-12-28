// Notifications (Web Push) and the hourly and nightly schedule (runSchedule).
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { linkStatsSweep } from "./link-stats.js";
import { LIMITS as ABUSE } from "../limits.js";
import { sendPush } from "../push.js";
import { accountsOn, syncAll } from "../accounts.js";
import { guessCategories } from "./ai.js";
import { fail, nicknamesFor, now, pepperPins, today, underLimit } from "./core.js";
import { HOLIDAYS_SQL, forViewer, isLifeKind, occasionsFor } from "./occasions.js";
import { householdOf } from "./households.js";
import { canManage, surpriseModes } from "./looked-after.js";
import { ITEM_VISIBLE, settleReceived, snapshotGifts } from "./members.js";
import { clip, problemPing, recordProblem } from "./owner.js";
import { chatSweep, feedSweep } from "./social.js";
import { peopleList } from "./wishes.js";

// ---------- handlers ----------

// ---------- notifications ----------
// Web Push (src/push.js), turned on per device in Settings. Kinds, each with its own switch (members.notify,
// NULL = all on): new wishes (hourly digest), birthday and Christmas reminders, group gifts (when one starts),
// and a once-a-year reminder about your own list. Everything follows the privacy rules: only people
// you share a circle with, only wishes you can see, never anything about your own gifts.
// Quiet hours: nothing is sent between 9 pm and 8 am New York time. Instant ones (group gifts) wait in
// push_later and go out with the 8 am run; the wish digest just waits for the morning.
export const NOTIFY_KINDS = ["wishes", "birthdays", "groupGifts", "reminders"];
/** @returns {Record<string, boolean>} */
export function notifyPrefs(v) {
  let o = {};
  try { o = JSON.parse(v || "{}") || {}; } catch {}
  return Object.fromEntries(NOTIFY_KINDS.map((k) => [k, o[k] !== false]));
}
// A subscription (alias s) only counts while the device that turned it on is still signed in as that person.
// Signing out, being bumped by the device cap, or being removed ends it, so the next person on that phone never
// gets the last person's notifications.
export const LIVE_SUB = "s.device_token IS NOT NULL AND EXISTS (SELECT 1 FROM devices d WHERE d.token = s.device_token AND d.member_id = s.member_id)";
const QUIET_FROM = 21, QUIET_UNTIL = 8;
// The hour in New York (0-23). PUSH_DEV_HOUR: local testing only (.dev.vars).
function nyHour(env) {
  if (env?.PUSH_DEV_HOUR !== undefined && env.PUSH_DEV_HOUR !== "") return +env.PUSH_DEV_HOUR;
  return +new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date());
}
const isQuiet = (h) => h >= QUIET_FROM || h < QUIET_UNTIL;
// Today as YYYYMMDD for reminders. PUSH_DEV_TODAY: local testing only.
const pushToday = (env) => (env?.PUSH_DEV_TODAY ? +env.PUSH_DEV_TODAY : today());
// Most notifications one scheduled run sends. Every one is an outgoing request and the free plan allows 50 a run.
const RUN_BUDGET = 35;

// Everyone with at least one live device and this kind switched on.
export async function pushRecipients(env, kind) {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT m.id, m.name, m.notify, m.stale_ok_year FROM push_subs s JOIN members m ON m.id = s.member_id WHERE ${LIVE_SUB}`,
  ).all();
  return results.filter((m) => notifyPrefs(m.notify)[kind]);
}
// Sends to every live device of one person now. Gone subscriptions (404/410) are deleted. budget: { left } in
// scheduled runs. Returns how many devices got it.
export async function deliver(env, memberId, payload, budget) {
  const { results } = await env.DB.prepare(`SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s WHERE s.member_id = ? AND ${LIVE_SUB}`).bind(memberId).all();
  let sent = 0;
  for (const sub of results) {
    if (budget) budget.left--;
    const status = await sendPush(env, sub, payload).catch((err) => (console.error("push", err), 0));
    if (status === 404 || status === 410) await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(sub.endpoint).run();
    else if (status >= 200 && status < 300) sent++;
  }
  return sent;
}
// Instant notifications (group gifts): sent now, or held until 8 am during quiet hours. Held ones keep only
// the newest per tag. anyTime: send even during quiet hours (the test button).
export async function pushTo(env, memberId, payload, { anyTime = false } = {}) {
  if (!anyTime && isQuiet(nyHour(env))) {
    await env.DB.prepare(
      `INSERT INTO push_later (member_id, tag, payload, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (member_id, tag) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at`,
    ).bind(memberId, String(payload.tag || "hints"), JSON.stringify(payload), now()).run();
    return 0;
  }
  return deliver(env, memberId, payload);
}
// The morning run: sends what quiet hours held. Anything older than a day is dropped (it's old news).
async function flushLater(env, budget) {
  await env.DB.prepare("DELETE FROM push_later WHERE created_at < ?").bind(new Date(Date.now() - 86_400_000).toISOString()).run();
  const { results } = await env.DB.prepare("SELECT member_id, tag, payload FROM push_later ORDER BY created_at LIMIT 100").all();
  let sent = 0;
  for (const row of results) {
    if (budget.left <= 0) break;
    await env.DB.prepare("DELETE FROM push_later WHERE member_id = ? AND tag = ?").bind(row.member_id, row.tag).run();
    sent += await deliver(env, row.member_id, JSON.parse(row.payload), budget);
  }
  return sent;
}
// A notification goes out once per key, even if a run is retried.
export async function onceOnly(env, key) {
  const res = await env.DB.prepare("INSERT OR IGNORE INTO push_sent (key, sent_at) VALUES (?, ?)").bind(key, now()).run();
  return !!res.meta.changes;
}
const daysBetween = (a, b) => Math.round((Date.UTC(Math.floor(b / 10000), Math.floor(b / 100) % 100 - 1, b % 100) - Date.UTC(Math.floor(a / 10000), Math.floor(a / 100) % 100 - 1, a % 100)) / 86400000);
const weekdayOf = (code) => new Date(Date.UTC(Math.floor(code / 10000), Math.floor(code / 100) % 100 - 1, code % 100)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
// Who `buyerId` already has something for (a wish, an idea, or a gift card), as a Set of '<subjectId>:<season>' from
// `from` on. For someone outside their household, anyone in the household having something counts. One query per
// person reminded, however many people they shop for.
async function giftsBy(env, buyerId, myHh, from) {
  const buyers = "(SELECT ?1 UNION SELECT id FROM members WHERE household_id = ?2)";
  const counts = (c) => `${c}.buyer_id IN ${buyers} AND ${c}.season >= ?3 AND (${c}.buyer_id = ?1 OR s.household_id IS NOT ?2)`;
  const { results } = await env.DB.prepare(
    `SELECT s.id, c.season FROM claims c JOIN items i ON i.id = c.item_id JOIN members s ON s.id = i.owner_id WHERE ${counts("c")}
     UNION SELECT s.id, c.season FROM idea_claims c JOIN private_ideas p ON p.id = c.idea_id JOIN members s ON s.id = p.subject_id WHERE ${counts("c")}
     UNION SELECT s.id, g.season FROM gift_card_gifts g JOIN members s ON s.id = g.member_id WHERE ${counts("g")}`,
  ).bind(buyerId, myHh, from).all();
  return new Set(results.map((r) => `${r.id}:${r.season}`));
}
// People someone shares a circle with (not themself), with birthdays.
// People you're not doing gifts with (migration 0031): a Set of 'm:<id>' and 'h:<householdId>' targets.
export async function skipsFor(env, meId) {
  const { results } = await env.DB.prepare("SELECT target FROM budget_skips WHERE author_id = ?").bind(meId).all();
  return new Set(results.map((r) => r.target));
}
export const isSkipped = (skips, p) => skips.has(`m:${p.id}`) || (!!p.household_id && skips.has(`h:${p.household_id}`));
// "Done shopping" checks you can see (migration 0055): yours, plus those of people in your household who share theirs.
// Never ones about you. A Map of '<subjectId>:<season>' to the ids of who checked it.
export async function doneFor(env, meId, myHh, from) {
  const { results } = await env.DB.prepare(
    `SELECT subject_id, season, author_id FROM shopping_done
      WHERE season >= ?1 AND subject_id != ?2
        AND (author_id = ?2 OR (?3 IS NOT NULL AND author_id IN (SELECT id FROM members WHERE household_id = ?3 AND done_shared = 1 AND id != ?2)))`,
  ).bind(from, meId, myHh).all();
  const out = new Map();
  for (const r of results) { const k = `${r.subject_id}:${r.season}`; out.set(k, [...(out.get(k) || []), r.author_id]); }
  return out;
}

async function circlePeople(env, memberId) {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT m.id, m.name, m.birthday, m.household_id, ${HOLIDAYS_SQL("m.id")} FROM group_members gm JOIN members m ON m.id = gm.member_id
      WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?) AND m.id != ?`,
  ).bind(memberId, memberId).all();
  return results;
}
// How many wishes are new for a viewer across everyone, the same count as the "N new" badges (list_seen). Sent with
// the wish digest so the app icon's badge updates while the app is closed.
async function newWishTotal(env, viewerId) {
  const { results } = await env.DB.prepare(
    `SELECT ls.seen_count AS seen, (SELECT COUNT(*) FROM items i WHERE i.owner_id = ls.owner_id AND i.removed_at IS NULL AND ${ITEM_VISIBLE}) AS n
       FROM list_seen ls WHERE ls.viewer_id = ?`,
  ).bind(viewerId, viewerId).all();
  return results.reduce((t, r) => t + Math.max(0, r.n - r.seen), 0);
}

// Hourly outside quiet hours: "Sam added 2 wishes" for wishes published since the last digest, to everyone who can
// see them. Skips people you look after (you added those wishes yourself). The cursor only moves once everyone has
// been handled, and each person's digest has its own once-only key, so a run that stops early never loses or
// repeats one. Overnight wishes go out in the first morning run.
async function wishDigest(env, budget, hour) {
  const t = now();
  const cur = await env.DB.prepare("SELECT value FROM app_keys WHERE name = 'wishes_cursor'").first();
  const moveCursor = () => env.DB.prepare("INSERT INTO app_keys (name, value) VALUES ('wishes_cursor', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(t).run();
  if (!cur) { await moveCursor(); return 0; } // First run: start counting from now.
  if (isQuiet(hour)) return 0;
  // Most hours nobody adds anything. One look (items_created index, migration 0066) instead of a scan of every wish
  // per person. The cursor stays put, so nothing is lost; the next run just looks over a longer stretch.
  const any = await env.DB.prepare("SELECT 1 FROM items WHERE created_at > ? AND created_at <= ? AND removed_at IS NULL AND draft = 0 AND details_v >= 0 LIMIT 1")
    .bind(cur.value, t).first();
  if (!any) return 0;
  let sent = 0, finished = true;
  for (const r of await pushRecipients(env, "wishes")) {
    if (budget.left <= 0) { finished = false; break; }
    const { results } = await env.DB.prepare(
      `SELECT i.owner_id, m.name, COUNT(*) AS n FROM items i JOIN members m ON m.id = i.owner_id
        WHERE i.created_at > ? AND i.created_at <= ? AND i.removed_at IS NULL AND i.details_v >= 0 AND i.owner_id != ? AND ${ITEM_VISIBLE.replace("?", "?4")}
        GROUP BY i.owner_id, m.name ORDER BY MAX(i.created_at) DESC`,
    ).bind(cur.value, t, r.id, r.id).all();
    const rows = [];
    for (const x of results) if (!(await canManage(env, r.id, x.owner_id))) rows.push(x);
    if (!rows.length) continue;
    if (!(await onceOnly(env, `wishes:${r.id}:${cur.value}`))) continue;
    const nicks = await nicknamesFor(env, r.id);
    const nm = (x) => nicks.get(x.owner_id) || x.name;
    const wishes = (n) => (n === 1 ? "a wish" : `${n} wishes`);
    const badge = await newWishTotal(env, r.id).catch(() => undefined);
    const payload = rows.length === 1
      ? { title: `${nm(rows[0])} added ${wishes(rows[0].n)}`, body: `See what's new on ${nm(rows[0])}'s list.`, url: `/#person/${rows[0].owner_id}`, tag: `wishes:${rows[0].owner_id}`, badge }
      : { title: "New wishes", body: `${peopleList(rows.map((x) => `${nm(x)} added ${rows.length > 3 ? x.n : wishes(x.n)}`))}.`, url: "/#family", tag: "wishes", badge };
    sent += await deliver(env, r.id, payload, budget);
  }
  if (finished) await moveCursor();
  return sent;
}

// Once a day, from the 9 am run on (later runs pick up where a run that ran out of budget stopped):
// - birthdays 14 and 2 days out, to everyone who shares a circle with the birthday person (never to them),
// - Christmas on Dec 1 and Dec 18, and other holidays their circles keep a week out, only if you still need gifts,
// - from Nov 15, "Your list hasn't changed since last year" to the list's owner (once a year, not after Looks good).
async function reminders(env, budget) {
  const d = pushToday(env);
  const done = await env.DB.prepare("SELECT value FROM app_keys WHERE name = 'reminders_done'").first();
  if (done?.value === String(d) && !env.PUSH_DEV_REMIND) return 0;
  let sent = 0;
  for (const r of await pushRecipients(env, "birthdays")) {
    const skips = await skipsFor(env, r.id);
    const people = (await circlePeople(env, r.id)).filter((p) => !isSkipped(skips, p));
    // Done shopping for them this time (you, or someone in your household who shares their checks): no nudge.
    const myHh = await householdOf(env, r.id);
    const doneMarks = await doneFor(env, r.id, myHh, d);
    const isDone = (p, code) => doneMarks.has(`${p.id}:${code}`);
    const nicks = await nicknamesFor(env, r.id);
    const nm = (p) => nicks.get(p.id) || p.name;
    // Only looked up when there's something to remind them about.
    let gifts = null;
    const hasGift = async (p, code) => (gifts ||= await giftsBy(env, r.id, myHh, d)).has(`${p.id}:${code}`);
    for (const p of people) {
      const bday = occasionsFor(p, d).find((o) => o.birthday);
      const n = bday ? daysBetween(d, bday.code) : -1;
      if ((n !== 14 && n !== 2) || isDone(p, bday.code)) continue;
      if (budget.left <= 0) return sent;
      if (!(await onceOnly(env, `bday:${r.id}:${p.id}:${bday.code}:${n}`))) continue;
      const has = await hasGift(p, bday.code);
      sent += await deliver(env, r.id, {
        title: `${nm(p)}'s birthday is ${n === 14 ? "in 2 weeks" : weekdayOf(bday.code)}`,
        body: has ? "You've already got something lined up." : "You haven't picked a gift yet. Peek at their list?",
        url: `/#person/${p.id}`, tag: `bday:${p.id}`,
      }, budget);
    }
    // Holidays (Christmas, and whatever else their circles keep): Christmas 24 and 7 days out, others a week out,
    // naming the people who have that holiday that you still need a gift for.
    const holidays = new Map(); // code -> { name, christmas, people }
    for (const p of people) {
      for (const o of forViewer(occasionsFor(p, d), !!myHh && p.household_id === myHh)) {
        const kinds = o.kinds.filter((k) => k !== "birthday" && !isLifeKind(k));
        // Their own life dates (a graduation, an anniversary): a week out, like a birthday, one person at a time.
        const life = o.kinds.filter(isLifeKind);
        if (life.length && daysBetween(d, o.code) === 7 && !isDone(p, o.code) && budget.left > 0
          && (await onceOnly(env, `life:${r.id}:${p.id}:${o.code}`))) {
          const has = await hasGift(p, o.code);
          sent += await deliver(env, r.id, {
            title: `${nm(p)}'s ${life.map((k) => o.names[k] || "special day").join(" & ").toLowerCase()} is a week away`,
            body: has ? "You've already got something lined up." : "You haven't picked a gift yet. Peek at their list?",
            url: `/#person/${p.id}`, tag: `life:${p.id}`,
          }, budget);
        }
        if (!kinds.length) continue;
        const h = holidays.get(o.code) || { name: kinds.map((k) => o.names[k] || (k === "christmas" ? "Christmas" : "Holiday")).join(" & "), christmas: o.christmas, people: [] };
        h.people.push(p);
        holidays.set(o.code, h);
      }
    }
    for (const [code, h] of holidays) {
      const n = daysBetween(d, code);
      if (!(n === 7 || (h.christmas && n === 24))) continue;
      const need = [];
      for (const p of h.people) if (!isDone(p, code) && !(await hasGift(p, code))) need.push(nm(p));
      if (!need.length) continue;
      if (budget.left <= 0) return sent;
      if (!(await onceOnly(env, h.christmas ? `xmas:${r.id}:${code}:${n}` : `hol:${r.id}:${code}:${n}`))) continue;
      sent += await deliver(env, r.id, {
        title: `${h.christmas ? "Christmas" : h.name} is ${n === 7 ? "a week away" : `in ${n} days`}`,
        body: `Still need a gift for ${peopleList(need.sort())}.`, url: "/#budget", tag: h.christmas ? "xmas" : `hol:${code}`,
      }, budget);
    }
  }
  const month = Math.floor(d / 100) % 100, year = Math.floor(d / 10000);
  if (month === 11 && d % 100 >= 15) {
    for (const r of await pushRecipients(env, "reminders")) {
      if (r.stale_ok_year === year) continue;
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS n, MAX(MAX(created_at, updated_at)) AS latest FROM items WHERE owner_id = ? AND draft = 0 AND removed_at IS NULL AND received_at IS NULL",
      ).bind(r.id).first();
      if (!row?.n || String(row.latest || "") >= `${year}-01-01`) continue;
      if (budget.left <= 0) return sent;
      if (!(await onceOnly(env, `stale:${r.id}:${year}`))) continue;
      sent += await deliver(env, r.id, {
        title: "Your list hasn't changed since last year",
        body: "Everyone's starting to shop. Update a wish or drop a few new hints.", url: "/#mine", tag: "stale",
      }, budget);
    }
  }
  // Lists you keep for someone who isn't on Hints (you added them; helpers aren't nagged too): from Nov 15 when the
  // list is empty or hasn't changed this year, and three weeks before their birthday when it's empty.
  for (const r of await pushRecipients(env, "reminders")) {
    const { results: kept } = await env.DB.prepare(
      `SELECT m.id, m.name, m.birthday,
              (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND i.draft = 0 AND i.removed_at IS NULL AND i.received_at IS NULL AND (i.held_season IS NULL OR i.held_secret = 1)) AS n,
              (SELECT MAX(MAX(i.created_at, i.updated_at)) FROM items i WHERE i.owner_id = m.id AND i.draft = 0 AND i.removed_at IS NULL AND i.received_at IS NULL) AS latest
         FROM members m WHERE m.managed_by = ? AND m.just_me = 0 AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.member_id = m.id)`,
    ).bind(r.id).all();
    if (!kept.length) continue;
    const nicks = await nicknamesFor(env, r.id);
    for (const p of kept) {
      const nm = nicks.get(p.id) || p.name;
      let note = null;
      const bday = occasionsFor(p, d).find((o) => o.birthday);
      if (!p.n && bday && daysBetween(d, bday.code) === 21) {
        note = { key: `keptbday:${r.id}:${p.id}:${bday.code}`, title: `${nm}'s birthday is in 3 weeks`, body: `${nm}'s list is empty. Add a few wishes so everyone knows what to get.` };
      } else if (month === 11 && d % 100 >= 15 && (!p.n || String(p.latest || "") < `${year}-01-01`)) {
        note = { key: `keptstale:${r.id}:${p.id}:${year}`, title: p.n ? `${nm}'s list hasn't changed since last year` : `${nm}'s list is empty`,
          body: p.n ? `Everyone's starting to shop. Update a few of ${nm}'s wishes?` : `Everyone's starting to shop. Add a few wishes for ${nm}?` };
      }
      if (!note) continue;
      if (budget.left <= 0) return sent;
      if (!(await onceOnly(env, note.key))) continue;
      sent += await deliver(env, r.id, { title: note.title, body: note.body, url: `/#person/${p.id}`, tag: `kept:${p.id}` }, budget);
    }
  }
  await env.DB.prepare("INSERT INTO app_keys (name, value) VALUES ('reminders_done', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(String(d)).run();
  return sent;
}

// Someone started a group gift: tell everyone who can see that wish, except the person it's for and the starter.
// Once per wish, and a few a day per person, so starting and leaving over and over can't spam the circle.
export async function groupGiftStarted(env, starter, item) {
  if (!(await underLimit(env, `groupalert:${starter.id}`, ABUSE.groupAlertsPerMemberDay))) return;
  if (!(await onceOnly(env, `group:${item.id}`))) return;
  for (const r of await pushRecipients(env, "groupGifts")) {
    if (r.id === starter.id || r.id === item.owner_id) continue;
    // Never to someone who looks after them: it says who started it (surpriseModes).
    if ((await surpriseModes(env, r.id)).has(item.owner_id)) continue;
    const seen = await env.DB.prepare(`SELECT 1 FROM items i WHERE i.id = ? AND i.removed_at IS NULL AND ${ITEM_VISIBLE}`).bind(item.id, r.id).first();
    if (!seen) continue;
    const nicks = await nicknamesFor(env, r.id);
    const owner = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(item.owner_id).first();
    await pushTo(env, r.id, {
      title: `${nicks.get(starter.id) || starter.name} started a group gift for ${nicks.get(item.owner_id) || owner?.name || "someone"}`,
      body: `${item.title}. Want to chip in?`, url: `/#person/${item.owner_id}`, tag: `group:${item.id}`,
    });
  }
}

// One job of the hourly run. A job that fails never stops the others. It's saved to Settings > Inbox, and the next
// morning's "Hints ran into a problem" notification covers it (problemPing).
async function job(env, name, run) {
  try {
    return await run();
  } catch (err) {
    console.error("schedule", name, err);
    await recordProblem(env, { where: `Hourly run, ${name}`, message: err?.message || String(err), detail: clip(err?.stack, 3000) || null })
      .catch((e) => console.error("schedule", name, "not recorded", e));
    return 0;
  }
}
// When the last run got to the end (app_keys). GET health says so when it was too long ago.
export const RAN_KEY = "schedule_ran";
// The Cron Trigger (src/worker.js, hourly). Every run: drop subscriptions whose device is gone, and sort new wishes
// into categories. At 3 am: cleanups, gift history and the full copy to Accounts. Outside quiet hours: what quiet
// hours held (8 am), the wish digest, and from 9 am the daily reminders. One shared budget.
export async function runSchedule(env) {
  if (!env.DB) return;
  const hour = nyHour(env);
  const budget = { left: RUN_BUDGET };
  await job(env, "old notifications", () => env.DB.prepare(
    "DELETE FROM push_subs WHERE device_token IS NULL OR NOT EXISTS (SELECT 1 FROM devices d WHERE d.token = push_subs.device_token AND d.member_id = push_subs.member_id)",
  ).run());
  if (hour === 3) {
    // Once a night: forget old digest keys (two days) and everything else after 400 days.
    await job(env, "sent reminders cleanup", () => env.DB.prepare("DELETE FROM push_sent WHERE (key LIKE 'wishes:%' AND sent_at < ?) OR sent_at < ?")
      .bind(new Date(Date.now() - 2 * 86_400_000).toISOString(), new Date(Date.now() - 400 * 86_400_000).toISOString()).run());
    // Problems and notes: handled ones after 90 days, problems that stopped happening after 90 days.
    const old = new Date(Date.now() - 90 * 86_400_000).toISOString();
    await job(env, "inbox cleanup", () => env.DB.prepare("DELETE FROM reports WHERE done_at < ?1 OR (kind = 'error' AND last_at < ?1)").bind(old).run());
    await job(env, "link counts cleanup", () => linkStatsSweep(env));
    await job(env, "feed cleanup", () => feedSweep(env));
    await job(env, "chat cleanup", () => chatSweep(env));
    // Once a night is enough for these, and each reads a lot (D1 bills every row looked at):
    // - occasions only pass at midnight, and opening someone's list settles theirs right away (GET list),
    // - deleting a wish or idea snapshots its gifts first, so history never waits on this,
    // - PINs are hashed the new way when set; this only converts old ones,
    // - changes to people, households and circles copy to Accounts as they happen (handle -> syncAround); the
    //   full copy only catches one that failed.
    await job(env, "received wishes", () => settleReceived(env));
    await job(env, "gift history", () => snapshotGifts(env));
    await job(env, "PIN upgrade", () => pepperPins(env));
    await job(env, "Accounts copy", async () => {
      const r = await syncAll(env);
      if (accountsOn(env) && !r?.ok) throw new Error(r?.error || "Accounts didn't answer");
    });
  }
  const sorted = await job(env, "categories", () => guessCategories(env));
  const later = isQuiet(hour) ? 0 : await job(env, "held notifications", () => flushLater(env, budget));
  const wishes = await job(env, "new wishes", () => wishDigest(env, budget, hour));
  // PUSH_DEV_REMIND: local testing only (.dev.vars), runs reminders every time.
  const remind = (hour >= 9 && !isQuiet(hour)) || env.PUSH_DEV_REMIND === "1" ? await job(env, "reminders", () => reminders(env, budget)) : 0;
  const problems = hour >= 9 && !isQuiet(hour) ? await job(env, "problem alert", () => problemPing(env, budget)) : 0;
  await env.DB.prepare("INSERT INTO app_keys (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(RAN_KEY, now()).run();
  console.log(`schedule hour=${hour} later=${later} wishes=${wishes} reminders=${remind} problems=${problems} categories=${sorted} budget_left=${budget.left}`);
}

// Signing in as someone who is looked after isn't allowed until a manager hands their list over.
export async function notManaged(env, member) {
  if (!member.managed_by) return;
  const by = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(member.managed_by).first();
  fail(409, `${member.name}'s list is looked after by ${by?.name || "someone in this circle"}. Ask them to tap "Let ${member.name} sign in" on ${member.name}'s list first.`);
}
