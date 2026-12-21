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
// New occasion kinds (Mother's Day, Valentine's Day, ...) get added to KINDS and to occasionsFor().
import { bdayOf, dateCode, fail, isoOf, today } from "./core.js";

export const KINDS = {
  christmas: { name: "Christmas", month: 12, day: 25, householdBudget: true },
  birthday: { name: "Birthday", householdBudget: false },
};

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
  return { code, date: isoOf(code), kind, kinds: [...kinds].sort(), name, christmas: has("christmas"), birthday: has("birthday") };
}

// An occasion known only by its date: a mark or budget filed under a date that's no longer upcoming for the
// person (they changed their birthday). Christmas dates are Christmas, anything else was a birthday.
export const occasionFromCode = (code) => occasion(code, [isXmasCode(code) ? "christmas" : "birthday"]);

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

export async function memberOccasions(env, memberId) {
  const m = await env.DB.prepare("SELECT birthday FROM members WHERE id = ?").bind(memberId).first();
  return occasionsFor(m);
}
// The occasion to file a mark or budget under: the one asked for if it's one of the person's upcoming
// occasions, else `fallback` (an existing mark's), else the soonest.
export async function pickOccasion(env, subjectId, wanted, fallback) {
  const codes = (await memberOccasions(env, subjectId)).map((o) => o.code);
  const w = Number(wanted);
  if (wanted !== undefined && wanted !== null && wanted !== "") {
    if (!codes.includes(w)) fail(400, "Pick Christmas or their birthday.");
    return w;
  }
  return fallback ?? codes[0];
}
