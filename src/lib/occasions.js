// Occasions: the one place that knows which occasions exist and how their dates work.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
//
// Purchased marks and budgets belong to an occasion: Christmas for everyone, plus each person's birthday if they
// added one. An occasion is stored as its date, YYYYMMDD (the `season` columns), and counts through that day in
// New York. So a mark is "active" while its season >= today, and things reset the day after the occasion. A
// Christmas gift bought before someone's November birthday stays marked.
//
// Each occasion sent to the app: { code, date, kind, kinds, name, christmas, birthday }.
// - kind: what it is ("christmas" or "birthday"). A Dec 25 birthday is one occasion with kind "birthday" and
//   kinds ["birthday", "christmas"].
// - name: how to show it ("Christmas", "Birthday", "Birthday & Christmas").
// - christmas / birthday: the same facts as booleans, which the app still reads today.
// - justBecause: true on a just-because gift's date (see KINDS.justbecause).
// New occasion kinds (Mother's Day, Valentine's Day, ...) get added to KINDS and to occasionsFor().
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
// The next date (today or later) of a fixed yearly day.
const nextYearly = (now, month, day) => {
  const y = Math.floor(now / 10000);
  return dateCode(y, month, day) >= now ? dateCode(y, month, day) : dateCode(y + 1, month, day);
};

// Christmas codes (MMDD 1225) are the only occasions with one budget for a whole household (migration 0029).
export const isXmasCode = (code) => code % 10000 === KINDS.christmas.month * 100 + KINDS.christmas.day;
// One budget for the subject's whole household at this occasion?
export const householdBudgetAt = (code) => isXmasCode(code);

// The full occasion object for a set of kinds on a date.
function occasion(code, kinds) {
  const has = (k) => kinds.includes(k);
  const kind = has("birthday") ? "birthday" : kinds[0];
  const name = has("birthday") && has("christmas") ? "Birthday & Christmas" : KINDS[kind].name;
  return { code, date: isoOf(code), kind, kinds: [...kinds].sort(), name, christmas: has("christmas"), birthday: has("birthday"),
    ...(kind === "justbecause" ? { justBecause: true } : {}) };
}

// What a date code was for. Christmas dates are Christmas. Given the person's birthday ({ month, day }, from
// bdayOf()), a date on it is their birthday and any other date is just because. Without it (or for gifts from before
// just-because existed, which callers pass as no birthday) anything else was a birthday. A Dec 25 birthday is both.
export function kindsOfCode(code, bday) {
  const md = code % 10000;
  const onBday = !!bday && md === bday.month * 100 + bday.day;
  if (isXmasCode(code)) return onBday ? ["birthday", "christmas"] : ["christmas"];
  return !bday || onBday ? ["birthday"] : ["justbecause"];
}
export const kindOfCode = (code, bday) => occasion(code, kindsOfCode(code, bday)).kind;
// An occasion known only by its date: a mark filed under a date that isn't one of the person's upcoming occasions
// (a just-because gift, or a birthday they've since changed: that one shows as just because once bday is known).
export const occasionFromCode = (code, bday = null) => occasion(code, kindsOfCode(code, bday));

// Upcoming occasions for a member row (birthday), soonest first. A Dec 25 birthday is one occasion that's both.
export function occasionsFor(m, now = today()) {
  const byCode = new Map([[nextYearly(now, KINDS.christmas.month, KINDS.christmas.day), ["christmas"]]]);
  const b = bdayOf(m);
  if (b) {
    const y = Math.floor(now / 10000);
    let code = birthdayCode(y, b.month, b.day);
    if (code < now) code = birthdayCode(y + 1, b.month, b.day);
    byCode.set(code, [...(byCode.get(code) || []), "birthday"]);
  }
  return [...byCode].sort((a, b) => a[0] - b[0]).map(([code, kinds]) => occasion(code, kinds));
}

// The last Christmas or birthday that has passed (before today) for a member row.
export function lastOccasion(m, now = today()) {
  const b = bdayOf(m), y = Math.floor(now / 10000);
  const codes = [y - 1, y].flatMap((yr) => [dateCode(yr, KINDS.christmas.month, KINDS.christmas.day), ...(b ? [birthdayCode(yr, b.month, b.day)] : [])]);
  const code = Math.max(0, ...codes.filter((c) => c < now));
  return code ? occasion(code, isXmasCode(code) ? kindsOfCode(code, b) : ["birthday"]) : null;
}

export async function memberOccasions(env, memberId) {
  const m = await env.DB.prepare("SELECT birthday FROM members WHERE id = ?").bind(memberId).first();
  return occasionsFor(m);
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
// occasions, else `fallback` (an existing mark's), else the soonest. justBecause: a mark (not a budget) may also
// name any day in the coming year, for a gift for no occasion.
export async function pickOccasion(env, subjectId, wanted, fallback, { justBecause = false } = {}) {
  const codes = (await memberOccasions(env, subjectId)).map((o) => o.code);
  const w = Number(wanted);
  if (wanted !== undefined && wanted !== null && wanted !== "") {
    if (codes.includes(w)) return w;
    if (justBecause && justBecauseDay(w)) return w;
    fail(400, justBecause ? "Pick an occasion, or a day in the next year." : "Pick Christmas or their birthday.");
  }
  return fallback ?? codes[0];
}
