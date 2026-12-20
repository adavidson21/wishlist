// Shared basics: wish and cover photos, occasions (Christmas and birthdays), ids and tokens, PIN hashing, abuse limits. Imports nothing from other lib files, so its constants are ready before any of them load.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
// Sets globalThis.GIFT_CARDS. Shared with the app, so both sides use the same brand list.
import "../../public/giftcards.js";
import { hit, ipOf, LIMITS as ABUSE } from "../limits.js";

export const BASE = "/api/";
export const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/;
const MAX_PHOTO = 120_000; // characters of data URL; the app sends about 10 to 20 KB
// A photo from the app (data URL), or null to remove it.
export function photoValue(v) {
  const photo = v ? String(v) : null;
  if (photo && (photo.length > MAX_PHOTO || !PHOTO_RE.test(photo))) fail(400, "That photo didn't work. Try another one.");
  return photo;
}
// Your own photo for a wish (up to 800px on its long side), or null to remove it.
const MAX_WISH_PHOTO = 300_000;
export function wishPhotoValue(v) {
  const photo = v ? String(v) : null;
  if (photo && (photo.length > MAX_WISH_PHOTO || !PHOTO_RE.test(photo))) fail(400, "That photo didn't work. Try another one.");
  return photo;
}
// A wish's own photo goes with it, unless a buyer's gift history still shows it.
export const dropWishPhoto = (env, id) => env.DB.prepare(
  "DELETE FROM item_photos WHERE item_id = ?1 AND NOT EXISTS (SELECT 1 FROM gift_history WHERE kind = 'item' AND ref_id = ?1)",
).bind(id);
// What image_url says while a wish uses its own photo (GET photo?i=). Starts with this, so the app can tell.
export const WISH_PHOTO_URL = "/api/photo?i=";
// Statements for item/save and idea/save: photo is undefined (leave it), null (remove: back to the store's photo,
// looked up again), or a data URL. Then, while a wish or idea has its own photo, image_url always points at it, so a
// new link never replaces it.
const OWN_PHOTO = {
  item: { photos: "item_photos", key: "item_id", table: "items", url: WISH_PHOTO_URL },
  idea: { photos: "idea_photos", key: "idea_id", table: "private_ideas", url: "/api/photo?d=" },
};
export const IDEA_PHOTO_URL = OWN_PHOTO.idea.url;
export function ownPhotoRows(env, kind, id, photo, storeImage, t) {
  const { photos, key, table, url } = OWN_PHOTO[kind];
  const rows = [];
  if (photo === null) {
    rows.push(
      env.DB.prepare(`DELETE FROM ${photos} WHERE ${key} = ?`).bind(id),
      env.DB.prepare(`UPDATE ${table} SET image_url = ?1, image_checked_at = CASE WHEN ?1 IS NOT NULL THEN ?2 ELSE NULL END WHERE id = ?3 AND image_url LIKE '${url}%'`)
        .bind(storeImage, t, id),
    );
  } else if (photo) {
    rows.push(env.DB.prepare(
      `INSERT INTO ${photos} (${key}, photo, v, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(${key}) DO UPDATE SET photo = ?2, v = ?3, updated_at = ?4`,
    ).bind(id, photo, Date.now().toString(36), t));
  }
  rows.push(env.DB.prepare(
    `UPDATE ${table} SET image_url = (SELECT '${url}' || p.${key} || '&v=' || p.v FROM ${photos} p WHERE p.${key} = ${table}.id),
       image_checked_at = COALESCE(image_checked_at, ?2) WHERE id = ?1 AND EXISTS (SELECT 1 FROM ${photos} p WHERE p.${key} = ${table}.id)`,
  ).bind(id, t));
  return rows;
}
export const wishPhotoRows = (env, id, photo, storeImage, t) => ownPhotoRows(env, "item", id, photo, storeImage, t);
// A profile cover (wider, so a bit bigger than a photo), or null to remove it.
const MAX_COVER = 250_000;
export function coverValue(v) {
  const cover = v ? String(v) : null;
  if (cover && (cover.length > MAX_COVER || !PHOTO_RE.test(cover))) fail(400, "That cover photo didn't work. Try another one.");
  return cover;
}
export const LIMITS = { chat: 500, tag: 40, tags: 30, bio: 100, stash: 80, color: 40, household: 40, loves: 200, nickname: 40, name: 40, lastName: 40, size: 30, avoid: 300, brand: 40, brands: 20, giftCards: 60, group: 60, petName: 40, petNotes: 200, petFavorites: 120, title: 200, url: 2000, notes: 1000, extraLabel: 24 };
// Wish categories. Must match CATS in public/js/core.js. NULL means "guess from the title" (done in the app).
export const CATEGORIES = new Set(["beauty", "tech", "clothing", "shoes", "accessories", "home", "kitchen", "books", "toys", "outdoors", "treats", "experiences", "other"]);
export const category = (v) => (typeof v === "string" && CATEGORIES.has(v) ? v : null);
// Progress stages for a gift you bought (NULL = ordered / on the way). Must match STAGES in public/js/budget.js.
// How far along a purchase is, in order. NULL in the database is "ordered"; "home" means it arrived.
export const PURCHASE_ORDER = [null, "shipped", "home", "wrapped", "given"];
export const PURCHASE_STAGES = new Set(PURCHASE_ORDER.filter(Boolean));
// A purchase's follow-along details for the app: when it should arrive, its tracking link, and the day each step happened.
export function tracking(r) {
  let stageAt = null;
  try { stageAt = r.stage_at ? JSON.parse(r.stage_at) : null; } catch {}
  return { arrivesOn: r.arrives_on || null, trackUrl: r.track_url || null, stageAt };
}
// Where people pay back the buyer of a group gift (members.pay_app). Handles are letters, numbers, - _ . only.
export const dollars = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
export const PAY_APPS = new Set(["venmo", "paypal", "cashapp"]);
// A group gift's buyer counts their own share: what they entered, else what's left of the total (or the wish's
// price) once everyone else's shares are taken off. Everyone else counts only what they entered.
// SQL over claims c and items i, for gift_history (the budget does the same in purchase()).
export const GROUP_OTHERS_SQL = `(SELECT COALESCE(SUM(c2.price_cents), 0) FROM claims c2 WHERE c2.item_id = c.item_id AND c2.season = c.season
  AND c2.chip_in = 1 AND c2.buyer_id <> c.buyer_id)`;
export const GROUP_SHARE_SQL = `CASE WHEN c.lead = 1 THEN MAX(0, COALESCE(c.total_cents, i.price_cents, 0) - ${GROUP_OTHERS_SQL}) ELSE 0 END`;
// Gift card brands: key -> name.
export const GIFT_CARD_NAMES = new Map(globalThis.GIFT_CARDS.map((g) => [g.key, g.name]));

// ---------- helpers ----------

export const now = () => new Date().toISOString();

// ---------- occasions ----------
// Purchased marks and budgets belong to an occasion: Christmas for everyone, plus each person's birthday
// if they added one. An occasion is stored as its date, YYYYMMDD (the `season` columns), and counts
// through that day in New York. So a mark is "active" while its season >= today, and things reset the
// day after the occasion. A Christmas gift bought before someone's November birthday stays marked.
// Tests can pin "today" (setTestToday(YYYYMMDD)) to check date-based behavior on any day of the year. Nothing in
// the app calls it, so production always uses the real day in New York.
let pinnedToday = null;
export function setTestToday(code) { pinnedToday = code ? Number(code) : null; }
export function todayParts() {
  if (pinnedToday) return { y: Math.floor(pinnedToday / 10000), m: Math.floor(pinnedToday / 100) % 100, d: pinnedToday % 100 };
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day };
}
export const dateCode = (y, m, d) => y * 10000 + m * 100 + d;
export const today = () => { const t = todayParts(); return dateCode(t.y, t.m, t.d); };
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// Feb 29 birthdays fall on Feb 28 in other years.
const birthdayCode = (y, m, d) => dateCode(y, m, m === 2 && d === 29 && !isLeap(y) ? 28 : d);
export const isoOf = (code) => `${Math.floor(code / 10000)}-${String(Math.floor(code / 100) % 100).padStart(2, "0")}-${String(code % 100).padStart(2, "0")}`;

// A member row's birthday (members.birthday "MM-DD", no year: Hints never shows ages) as numbers, or null.
export function bdayOf(m) {
  const x = typeof m?.birthday === "string" && m.birthday.match(/^(\d{2})-(\d{2})$/);
  return x ? { month: +x[1], day: +x[2] } : null;
}
// Upcoming occasions for a member row (birthday), soonest first.
// Each: { code, date, christmas, birthday }. A Dec 25 birthday is one occasion that's both.
export function occasionsFor(m, now = today()) {
  const y = Math.floor(now / 10000);
  const xmas = dateCode(y, 12, 25) >= now ? dateCode(y, 12, 25) : dateCode(y + 1, 12, 25);
  const list = [{ code: xmas, christmas: true, birthday: false }];
  const b = bdayOf(m);
  if (b) {
    let code = birthdayCode(y, b.month, b.day);
    if (code < now) code = birthdayCode(y + 1, b.month, b.day);
    const same = list.find((o) => o.code === code);
    if (same) same.birthday = true;
    else list.push({ code, christmas: false, birthday: true });
  }
  return list.sort((a, b) => a.code - b.code).map((o) => ({ ...o, date: isoOf(o.code) }));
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

// SQL: join the active (soonest not yet passed) claim. Bind today once.
export const ACTIVE_CLAIM = (table, key, outer) =>
  `c.season = (SELECT MIN(c2.season) FROM ${table} c2 WHERE c2.${key} = ${outer} AND c2.season >= ?)`;

export function randomString(len, alphabet) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
export const newId = () => randomString(16, "abcdefghijklmnopqrstuvwxyz0123456789");
export const newToken = () => randomString(40, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789");
// No 0/O, 1/I/L so the code is easy to read out over the phone.
export const newJoinCode = () => randomString(6, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");

// PINs. The base hash is SHA-256 of the member id and PIN. With only 10,000 PINs that alone is no protection if
// the database or a backup ever leaked, so once PIN_PEPPER is set (a Worker secret, never in D1 or backups) the
// stored hash is "p1:" + HMAC-SHA256(PIN_PEPPER, base hash). Wrapping the base hash (not the PIN) means old
// hashes are upgraded without anyone's PIN: the nightly run does it (pepperPins), and checkPin accepts both.
// Never change or remove PIN_PEPPER once set: every wrapped PIN would stop matching.
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
async function basePinHash(memberId, pin) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wishlist:${memberId}:${pin}`)));
}
async function pepperHash(env, base) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.PIN_PEPPER), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `p1:${hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(base)))}`;
}
export async function hashPin(env, memberId, pin) {
  const base = await basePinHash(memberId, pin);
  return env.PIN_PEPPER ? pepperHash(env, base) : base;
}
// Same length strings compared without stopping at the first difference.
function sameHash(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function pinMatches(env, member, pin) {
  const base = await basePinHash(member.id, pin);
  const stored = member.pin_hash || "";
  if (!stored.startsWith("p1:")) return sameHash(base, stored);
  if (!env.PIN_PEPPER) fail(503, "PIN sign-in isn't working right now. Try again later.");
  return sameHash(await pepperHash(env, base), stored);
}
// Hourly: wraps PIN hashes made before PIN_PEPPER was set (a few hundred per run).
export async function pepperPins(env) {
  if (!env.PIN_PEPPER) return;
  const { results } = await env.DB.prepare("SELECT id, pin_hash FROM members WHERE pin_hash IS NOT NULL AND pin_hash NOT LIKE 'p1:%' LIMIT 300").all();
  if (!results.length) return;
  await env.DB.batch(await Promise.all(results.map(async (r) =>
    env.DB.prepare("UPDATE members SET pin_hash = ? WHERE id = ? AND pin_hash = ?").bind(await pepperHash(env, r.pin_hash), r.id, r.pin_hash))));
  console.log(`peppered ${results.length} PIN hashes`);
}

// Your nicknames for other people: Map of member id -> nickname.
export async function nicknamesFor(env, meId) {
  const { results } = await env.DB.prepare("SELECT subject_id, nickname FROM nicknames WHERE author_id = ?").bind(meId).all();
  return new Map(results.map((r) => [r.subject_id, r.nickname]));
}
// Swaps the author and buyer names on an idea or claim row for the viewer's nicknames.
export const renameRow = (r, nicks) => ({
  ...r,
  author_name: nicks.get(r.author_id) || r.author_name,
  buyer_name: nicks.get(r.buyer_id) || r.buyer_name,
});
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra; // more fields for the JSON answer (e.g. { turnstile: siteKey })
  }
}
export const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};

// ---------- abuse limits (numbers in src/limits.js) ----------
// Counts one hit for `key` against each [max, windowSec]; 429 once any is over.
export async function rateLimit(env, key, windows, message = "You're doing that a lot. Wait a bit and try again.") {
  for (const [max, win] of Array.isArray(windows[0]) ? windows : [windows]) {
    if ((await hit(env, key, win)) > max) fail(429, message);
  }
}
// Same, but answers true/false instead of failing (for background calls that should quietly do nothing).
export async function underLimit(env, key, windows) {
  for (const [max, win] of Array.isArray(windows[0]) ? windows : [windows]) {
    if ((await hit(env, key, win)) > max) return false;
  }
  return true;
}
// A brand new person: per-IP and whole-app daily caps, so nobody can fill the database with fake people.
export async function newMemberAllowed(env, request) {
  await rateLimit(env, `newmember:ip:${ipOf(request)}`, ABUSE.newMemberPerIp, "Too many new people from here today. Try again tomorrow.");
  if ((await hit(env, "newmember:all", 86400)) > ABUSE.newMembersPerDay) fail(429, "Hints isn't taking new people right now. Try again tomorrow.");
}
// Room for `adding` more people in a circle.
export async function circleRoom(env, groupId, adding = 1) {
  if (adding <= 0) return;
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?").bind(groupId).first();
  if (n + adding > ABUSE.membersPerCircle) fail(409, `That circle is full (${ABUSE.membersPerCircle} people).`);
}
// Room for one more circle for this person.
export async function circleSlot(env, memberId) {
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?").bind(memberId).first();
  if (n >= ABUSE.circlesPerMember) fail(409, `You're in ${n} circles, the most allowed. Leave one first.`);
}

export function text(value, max, field, required = false) {
  const s = typeof value === "string" ? value.trim() : "";
  if (required && !s) fail(400, `${field} is required.`);
  if (s.length > max) fail(400, `${field} is too long (max ${max} characters).`);
  return s || null;
}

// Two people are the same name when first and last names both match (case-insensitive). The last name is optional
// (NULL matches an empty one). Use with `m` as the members alias and bind (first, last).
export const SAME_NAME = "m.name = ? COLLATE NOCASE AND COALESCE(m.last_name, '') = COALESCE(?, '') COLLATE NOCASE";
// A real clash: same name AND same household (or both in none). Two Freddys are fine when one is in a household
// and the other isn't, or they're in different households; the app tells them apart by household. Bind
// (first, last, householdId).
export const SAME_SLOT = `${SAME_NAME} AND COALESCE(m.household_id, '') = COALESCE(?, '')`;
export const lastNameOf = (v) => text(v, LIMITS.lastName, "Last name");
export const clashMsg = (first, last, where) => last
  ? `${first} ${last} is already in ${where}.`
  : `Someone named ${first} is already in ${where}. Add a last name to tell them apart.`;
