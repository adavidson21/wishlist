// Occasions: the one place that knows which occasions exist and how their dates work.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
//
// Purchased marks and budgets belong to an occasion: the holidays their circles keep (Christmas unless a circle
// turned it off; see HOLIDAYS), plus each person's birthday if they added one. An occasion is stored as its date, YYYYMMDD (the `season` columns), and counts through that day in
// New York. So a mark is "active" while its season >= today, and things reset the day after the occasion. A
// Christmas gift bought before someone's November birthday stays marked.
//
// Each occasion sent to the app: { code, date, kind, kinds, name, christmas, birthday }.
// - kind: what it is ("christmas" or "birthday"). A Dec 25 birthday is one occasion with kind "birthday" and
//   kinds ["birthday", "christmas"].
// - name: how to show it ("Christmas", "Birthday", "Birthday & Christmas").
// - christmas / birthday: the same facts as booleans, which the app still reads today.
// - justBecause: true on a just-because gift's date (see KINDS.justbecause).
// A new built-in holiday gets added to HOLIDAYS (and the circle settings list in the app).
import { bdayOf, dateCode, fail, isoOf, today } from "./core.js";

export const KINDS = {
  christmas: { name: "Christmas", month: 12, day: 25, householdBudget: true },
  birthday: { name: "Birthday", householdBudget: false },
  // A gift for no occasion. Filed under the day the buyer means to give it (they pick it, two weeks out by
  // default), so it stays a secret until then and is asked about ("Did you get this?") after, like any occasion.
  // Never has a budget, and never one of a person's upcoming occasions: it only exists through its marks.
  justbecause: { name: "Just because", householdBudget: false },
};
// How far ahead a just-because gift can be planned.
export const JUST_BECAUSE_MAX_DAYS = 366;

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// Feb 29 birthdays fall on Feb 28 in other years.
const birthdayCode = (y, m, d) => dateCode(y, m, m === 2 && d === 29 && !isLeap(y) ? 28 : d);
// The nth Sunday of a month (Mother's Day: 2nd Sunday of May; Father's Day: 3rd Sunday of June, in the US).
const nthSunday = (y, month, n) => {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
  return dateCode(y, month, 1 + ((7 - first) % 7) + (n - 1) * 7);
};
// Hanukkah's first candle (the evening it starts), from hebcal.com. Extend before 2030 (test/occasions.test.mjs
// fails once fewer than two years are left).
export const HANUKKAH = { 2024: 1225, 2025: 1214, 2026: 1204, 2027: 1224, 2028: 1212, 2029: 1201, 2030: 1220, 2031: 1209 };

// ---------- holidays per circle (migration 0071) ----------
// Each circle turns holidays on (circle_occasions). A person's holidays are the ones on in any circle they're in.
// Someone in no circle (people only you shop for) keeps Christmas, as before. Custom days ("custom:<id>") carry
// their own name, month and day. date(y): that holiday's code in year y, or null when it isn't known that year.
export const HOLIDAYS = {
  christmas: { name: "Christmas", date: (y) => dateCode(y, 12, 25) },
  valentines: { name: "Valentine's Day", date: (y) => dateCode(y, 2, 14) },
  mothers: { name: "Mother's Day", date: (y) => nthSunday(y, 5, 2) },
  fathers: { name: "Father's Day", date: (y) => nthSunday(y, 6, 3) },
  hanukkah: { name: "Hanukkah", date: (y) => (HANUKKAH[y] ? y * 10000 + HANUKKAH[y] : null) },
};
// How many days of its own a circle can add.
export const CUSTOM_HOLIDAYS_MAX = 10;
// What a new circle starts with (Alexis's pick). The admin changes it in Manage circle > Holidays.
export const NEW_CIRCLE_HOLIDAYS = ["christmas", "mothers", "fathers"];
const CHRISTMAS_ONLY = [{ kind: "christmas" }];
// Statements that give a new circle its starting holidays.
export const newCircleHolidays = (env, groupId, t) =>
  NEW_CIRCLE_HOLIDAYS.map((k) => env.DB.prepare("INSERT OR IGNORE INTO circle_occasions (group_id, kind, created_at) VALUES (?, ?, ?)").bind(groupId, k, t));
// Holidays each person turns on for themselves (member_holidays, migration 0072), on top of their circle having it.
// Valentine's Day also needs a household: it's only between partners, and only their household sees it (forViewer).
export const PERSONAL_HOLIDAYS = ["mothers", "fathers", "valentines"];
// SQL: a member's circles' holidays as JSON (`holidays`), how many circles they're in (`circle_n`), the personal
// holidays they turned on (`mine`) and their household (`hol_hh`), for holidaysOf(). col: the member id column.
export const HOLIDAYS_SQL = (col) => `(SELECT json_group_array(json_object('kind', co.kind, 'name', co.name, 'month', co.month, 'day', co.day))
    FROM circle_occasions co WHERE co.group_id IN (SELECT group_id FROM group_members WHERE member_id = ${col})) AS holidays,
  (SELECT COUNT(*) FROM group_members WHERE member_id = ${col}) AS circle_n,
  (SELECT json_group_array(mh.kind) FROM member_holidays mh WHERE mh.member_id = ${col}) AS mine,
  (SELECT hm.household_id FROM members hm WHERE hm.id = ${col}) AS hol_hh,
  (SELECT json_group_array(json_object('id', ld.id, 'kind', ld.kind, 'name', ld.name, 'month', ld.month, 'day', ld.day, 'year', ld.year, 'audience', ld.audience, 'both', ld.household_id IS NOT NULL))
    FROM life_dates ld WHERE ld.member_id = ${col} OR ld.household_id = (SELECT hm.household_id FROM members hm WHERE hm.id = ${col})) AS life`;

// ---------- life dates (migration 0073) ----------
// A person's or household's own gift days (life_dates). Each becomes a holiday of theirs with kind "date:<id>",
// or "us:<id>" when only their household gives gifts for it (forViewer hides those from everyone else, like
// Valentine's Day). A date with a year happens once; without one it comes every year.
// defaults: what picking the kind sets up (Alexis: pick the kind and a date, everything else has a default).
export const LIFE_KINDS = {
  anniversary: { name: "Anniversary", once: false, both: true, audience: "household" },
  wedding: { name: "Wedding", once: true, both: true, audience: "all" },
  housewarming: { name: "Housewarming", once: true, both: true, audience: "all" },
  graduation: { name: "Graduation", once: true, both: false, audience: "all" },
  shower: { name: "Baby shower", once: true, both: false, audience: "all" },
  retirement: { name: "Retirement", once: true, both: false, audience: "all" },
  other: { name: "", once: false, both: false, audience: "all" },
};
// How many dates one person, or one household, can keep.
export const LIFE_DATES_MAX = 10;
export const lifeName = (d) => (d.kind === "other" ? d.name : LIFE_KINDS[d.kind]?.name) || d.name || "Special day";
const lifeKind = (d) => `${d.audience === "household" ? "us" : "date"}:${d.id}`;
// Is this a life date's kind? (The app puts them all in one Gifts view, "Special days".)
export const isLifeKind = (k) => /^(date|us):/.test(k);
// Only the person's household may see these kinds.
const householdOnly = (k) => k === "valentines" || k.startsWith("us:");
// A member row's life dates as the app shows them: { id, kind, name, month, day, year, both, audience }.
export const lifeDatesOf = (m) => parse(m?.life).filter((d) => d?.id && LIFE_KINDS[d.kind])
  .map((d) => ({ id: d.id, kind: d.kind, name: lifeName(d), month: d.month, day: d.day, year: d.year || null, both: !!d.both, audience: d.audience }));
const lifeHolidays = (m) => lifeDatesOf(m).map((d) => ({ kind: lifeKind(d), name: d.name, month: d.month, day: d.day, year: d.year }));
const parse = (v) => (typeof v === "string" ? JSON.parse(v || "[]") : v || []);
// The holidays a member row's circles keep, one per kind (before anyone's own choices).
function circleHolidays(m) {
  const seen = new Map();
  for (const h of parse(m.holidays)) if (h?.kind && (HOLIDAYS[h.kind] || /^custom:/.test(h.kind)) && !seen.has(h.kind)) seen.set(h.kind, h);
  return [...seen.values()];
}
// The personal holidays a member can turn on: the ones a circle of theirs has on (Valentine's only with a household).
export function personalOffered(m) {
  if (!m || m.holidays === undefined || !m.circle_n) return [];
  const kinds = new Set(circleHolidays(m).map((h) => h.kind));
  return PERSONAL_HOLIDAYS.filter((k) => kinds.has(k) && (k !== "valentines" || !!m.hol_hh));
}
// The personal holidays a member turned on.
export const personalMine = (m) => parse(m?.mine).filter((k) => PERSONAL_HOLIDAYS.includes(k));
// For the app: { offered, mine, asked }. asked: they answered "Which of these do you get gifts for?" (or have nothing
// to answer).
export const holidayChoices = (m) => {
  const offered = personalOffered(m);
  return { offered, mine: personalMine(m).filter((k) => offered.includes(k)), asked: !offered.length || !!m.holidays_asked };
};
// A member row's holidays: [{ kind, name?, month?, day? }], one per kind. A row without HOLIDAYS_SQL's columns,
// or someone in no circle, has Christmas. A personal holiday counts only if they turned it on.
// Plus their life dates.
export function holidaysOf(m) {
  if (!m || m.holidays === undefined) return CHRISTMAS_ONLY;
  if (!m.circle_n) return [...CHRISTMAS_ONLY, ...lifeHolidays(m)];
  const offered = new Set(personalOffered(m)), mine = new Set(personalMine(m));
  return [...circleHolidays(m).filter((h) => !PERSONAL_HOLIDAYS.includes(h.kind) || (offered.has(h.kind) && mine.has(h.kind))), ...lifeHolidays(m)];
}
// Occasions as a viewer may see them: Valentine's Day and "just us" life dates only within the person's own
// household (sameHousehold).
export const forViewer = (occasions, sameHousehold) => (sameHousehold ? occasions
  : occasions.map((o) => {
    if (!o.kinds.some(householdOnly)) return o;
    const kinds = o.kinds.filter((k) => !householdOnly(k));
    return kinds.length ? occasion(o.code, kinds, o.names) : null;
  }).filter(Boolean));
const holidayName = (h) => HOLIDAYS[h.kind]?.name || h.name || "Holiday";
// A date with a year (a life date that happens once) only falls in that year.
const holidayDate = (h, y) => (HOLIDAYS[h.kind] ? HOLIDAYS[h.kind].date(y) : h.year && h.year !== y ? null : h.month && h.day ? birthdayCode(y, h.month, h.day) : null);
// The next date (today or later) of a holiday.
const nextHoliday = (h, now) => {
  const y = Math.floor(now / 10000);
  for (const yr of [y, y + 1]) { const c = holidayDate(h, yr); if (c && c >= now) return c; }
  return null;
};

// Christmas codes (MMDD 1225) are the only occasions with one budget for a whole household (migration 0029).
export const isXmasCode = (code) => code % 10000 === KINDS.christmas.month * 100 + KINDS.christmas.day;
// One budget for the subject's whole household at this occasion?
export const householdBudgetAt = (code) => isXmasCode(code);

// The full occasion object for a set of kinds on a date. names: kind -> name, for custom days.
function occasion(code, kinds, names = {}) {
  const has = (k) => kinds.includes(k);
  const kind = has("birthday") ? "birthday" : kinds[0];
  const nameOf = (k) => names[k] || KINDS[k]?.name || HOLIDAYS[k]?.name || "Holiday";
  const name = [...(has("birthday") ? ["birthday"] : []), ...kinds.filter((k) => k !== "birthday")].map(nameOf).join(" & ");
  const o = { code, date: isoOf(code), kind, kinds: [...kinds].sort(), name, christmas: has("christmas"), birthday: has("birthday"),
    ...(kind === "justbecause" ? { justBecause: true } : {}) };
  // Kept for forViewer, which rebuilds an occasion without some kinds; not sent to the app.
  Object.defineProperty(o, "names", { value: names, enumerable: false });
  return o;
}

// What a date code was for. Christmas dates are Christmas. Given the person's birthday ({ month, day }, from
// bdayOf()), a date on it is their birthday, a date on one of their holidays (holidays, from holidaysOf()) is
// that holiday, and any other date is just because. Without a birthday (or for gifts from before just-because
// existed, which callers pass as no birthday) anything else was a birthday. A Dec 25 birthday is both.
export function kindsOfCode(code, bday, holidays = CHRISTMAS_ONLY) {
  const md = code % 10000, y = Math.floor(code / 10000);
  const onBday = !!bday && md === bday.month * 100 + bday.day;
  const hol = [...new Set(["christmas", ...holidays.map((h) => h.kind)])]
    .filter((k) => holidayDate(k === "christmas" ? { kind: k } : holidays.find((h) => h.kind === k), y) === code);
  if (hol.length) return onBday ? ["birthday", ...hol] : hol;
  return !bday || onBday ? ["birthday"] : ["justbecause"];
}
const namesOf = (holidays) => Object.fromEntries(holidays.map((h) => [h.kind, holidayName(h)]));
// Every holiday these member rows keep, kind -> name (for the app's labels: "Mother's Day", a custom day's name).
export const holidayNames = (rows) => Object.assign({}, ...rows.map((m) => namesOf(holidaysOf(m))));
export const kindOfCode = (code, bday, holidays) => occasion(code, kindsOfCode(code, bday, holidays)).kind;
// { occasion: kind, occasionName? } for a date: occasionName only for a holiday other than Christmas ("Mother's Day"),
// so the app can label it. prefix renames the keys ("held" -> heldOccasion, heldOccasionName).
const PLAIN = ["christmas", "birthday", "justbecause"];
export function occasionLabel(code, bday, holidays, prefix = "") {
  const o = occasion(code, kindsOfCode(code, bday, holidays), namesOf(holidays || CHRISTMAS_ONLY));
  const k = prefix ? `${prefix}Occasion` : "occasion";
  return { [k]: o.kind, ...(PLAIN.includes(o.kind) ? {} : { [`${k}Name`]: o.name }) };
}
// Is this date one where gifts may still be wrapped (a holiday they keep or their birthday), as opposed to a
// just-because day? Those stay secret until they say they've opened them (settleReceived, openedAsk).
export function isGiftDay(code, bday, holidays) {
  if (kindsOfCode(code, { month: 0, day: 0 }, holidays)[0] !== "justbecause") return true;
  if (!bday) return false;
  const y = Math.floor(code / 10000);
  return birthdayCode(y, bday.month, bday.day) === code;
}
// An occasion known only by its date: a mark filed under a date that isn't one of the person's upcoming occasions
// (a just-because gift, a holiday their circles turned off, or a birthday they've since changed: that one shows as
// just because once bday is known).
export const occasionFromCode = (code, bday = null, holidays = CHRISTMAS_ONLY) => occasion(code, kindsOfCode(code, bday, holidays), namesOf(holidays));

// Upcoming occasions for a member row (birthday, and holidays when the row has HOLIDAYS_SQL's columns), soonest
// first. Things on the same day are one occasion: a Dec 25 birthday is both.
export function occasionsFor(m, now = today()) {
  const holidays = holidaysOf(m);
  const byCode = new Map();
  const add = (code, kind) => { if (code) byCode.set(code, [...(byCode.get(code) || []), kind]); };
  for (const h of holidays) add(nextHoliday(h, now), h.kind);
  const b = bdayOf(m);
  if (b) {
    const y = Math.floor(now / 10000);
    let code = birthdayCode(y, b.month, b.day);
    if (code < now) code = birthdayCode(y + 1, b.month, b.day);
    add(code, "birthday");
  }
  const names = namesOf(holidays);
  return [...byCode].sort((a, b) => a[0] - b[0]).map(([code, kinds]) => occasion(code, kinds, names));
}

// The last occasion (holiday or birthday) up to today for a member row.
export function lastOccasion(m, now = today()) {
  const b = bdayOf(m), y = Math.floor(now / 10000), holidays = holidaysOf(m);
  const codes = [y - 1, y].flatMap((yr) => [...holidays.map((h) => holidayDate(h, yr)), ...(b ? [birthdayCode(yr, b.month, b.day)] : [])]);
  const code = Math.max(0, ...codes.filter((c) => c && c <= now));
  return code ? occasion(code, kindsOfCode(code, b || null, holidays).filter((k) => k !== "justbecause"), namesOf(holidays)) : null;
}

// viewer: who is asking, so Valentine's Day only counts inside the person's household. Leave out for the person's
// own occasions (moving a purchase, background jobs).
export async function memberOccasions(env, memberId, viewer = null) {
  const m = await env.DB.prepare(`SELECT birthday, household_id, ${HOLIDAYS_SQL("members.id")} FROM members WHERE id = ?`).bind(memberId).first();
  const all = occasionsFor(m);
  if (!viewer || viewer === memberId) return all;
  const v = await env.DB.prepare("SELECT household_id FROM members WHERE id = ?").bind(viewer).first();
  return forViewer(all, !!m?.household_id && m.household_id === v?.household_id);
}
// A real day from today through JUST_BECAUSE_MAX_DAYS ahead, as a code.
function justBecauseDay(w, now = today()) {
  const y = Math.floor(w / 10000), m = Math.floor(w / 100) % 100, d = w % 100;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (!Number.isInteger(w) || at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return false;
  const from = Date.UTC(Math.floor(now / 10000), Math.floor(now / 100) % 100 - 1, now % 100);
  const days = (at.getTime() - from) / 86400000;
  return days >= 0 && days <= JUST_BECAUSE_MAX_DAYS;
}
// The occasion to file a mark or budget under: the one asked for if it's one of the person's upcoming
// occasions (as `viewer` sees them), else `fallback` (an existing mark's), else the soonest. justBecause: a mark (not a budget) may also
// name any day in the coming year, for a gift for no occasion.
export async function pickOccasion(env, subjectId, wanted, fallback, { justBecause = false, viewer = null } = {}) {
  const codes = (await memberOccasions(env, subjectId, viewer)).map((o) => o.code);
  const w = Number(wanted);
  if (wanted !== undefined && wanted !== null && wanted !== "") {
    if (codes.includes(w)) return w;
    if (justBecause && justBecauseDay(w)) return w;
    fail(400, justBecause ? "Pick an occasion, or a day in the next year." : "Pick one of their occasions.");
  }
  return fallback ?? codes[0];
}
