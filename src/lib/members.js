// 
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { peek, LIMITS as ABUSE, ipOf, hit, scope } from "../limits.js";
import { accountsOn, syncAround, call as accounts } from "../accounts.js";
import { adminIds, adminOf } from "./circles.js";
import {
  GROUP_SHARE_SQL, LIMITS, SAME_NAME, bdayOf, dateCode, fail, hashPin, newId, newToken, nicknamesFor, now, pinMatches,
  rateLimit, text, today, todayParts,
} from "./core.js";
import { householdOf } from "./households.js";
import { pushTo } from "./notify.js";
import { HOLIDAYS_SQL, holidaysOf, isGiftDay, lastOccasion } from "./occasions.js";
import { appOwner } from "./owner.js";
import { passkeyLabel } from "./passkeys.js";

// Checks a PIN. Every try counts (per person and per IP), so 4 digits can't be guessed: 8 tries per 15 minutes
// and 20 a day per person. Counting tries rather than misses means parallel guesses can't sneak past.
// On top of that (docs/DEVELOPERS.md, Abuse limits):
//   - A few wrong PINs for one person: they get "Someone tried to sign in as you" on their signed-in devices.
//   - Lots of wrong PINs across the whole app in an hour (someone trying a few PINs on everyone): "lockdown" for
//     the rest of the hour, 3 tries per person, and whoever runs Hints gets a push.
//   - With Turnstile set up (TURNSTILE_SITE_KEY var + TURNSTILE_SECRET secret), a person with recent misses, or
//     anyone during lockdown, must pass a Turnstile check first. Without it, everything else still applies.
export async function checkPin(env, request, member, pin, turnstileToken) {
  const tooMany = "Too many PIN tries. Wait a while and try again.";
  const lockdown = (await peek(env, "pinmiss:all", 3600)) >= ABUSE.pinMissesPerHour;
  if (turnstileOn(env) && (lockdown || (await peek(env, `pinmiss:m:${member.id}`, 900)) >= ABUSE.pinMissesWarn)) {
    await turnstileCheck(env, request, turnstileToken);
  }
  await rateLimit(env, `pin:m:${member.id}`, lockdown ? [...ABUSE.pinTriesPerMember, ...ABUSE.pinTriesLockdown] : ABUSE.pinTriesPerMember, tooMany);
  await rateLimit(env, `pin:ip:${ipOf(request)}`, ABUSE.pinTriesPerIp, tooMany);
  if (!pin) fail(403, "PIN required.");
  if (!(await pinMatches(env, member, String(pin)))) {
    await pinMissed(env, member);
    fail(403, "Wrong PIN.");
  }
}
async function pinMissed(env, member) {
  const [mine, all] = await Promise.all([hit(env, `pinmiss:m:${member.id}`, 900), hit(env, "pinmiss:all", 3600)]);
  const jobs = [];
  // Once per hour per person, on their own devices (held for quiet hours like any other push).
  if (mine >= ABUSE.pinMissesWarn && (await hit(env, `pinwarn:m:${member.id}`, 3600)) === 1) {
    jobs.push(pushTo(env, member.id, {
      title: "Someone tried to sign in as you",
      body: "A few wrong PINs just now. Your PIN kept them out. Wasn't you? You can change it in Settings.",
      url: "/#settings", tag: "pinwarn",
    }));
  }
  if (all === ABUSE.pinMissesPerHour) {
    const owner = await appOwner(env).catch(() => null);
    if (owner) jobs.push(pushTo(env, owner.id, {
      title: "Lots of wrong PINs on Hints",
      body: `${all} wrong PINs in the last hour. Sign-in is tightened up for the rest of the hour.`,
      url: "/#settings", tag: "pinlockdown",
    }, { anyTime: true }));
  }
  await Promise.all(jobs).catch((err) => console.error("pin warn", err));
}
// Cloudflare Turnstile (free bot check), only when both keys are set.
const turnstileOn = (env) => !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
async function turnstileCheck(env, request, token) {
  const ask = (msg) => fail(403, msg, { turnstile: env.TURNSTILE_SITE_KEY });
  if (!token || typeof token !== "string" || token.length > 2048) ask("Quick check first, then try your PIN again.");
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  form.append("remoteip", request.headers.get("cf-connecting-ip") || "");
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form })
    .then((x) => x.json()).catch(() => null);
  // Turnstile itself being down shouldn't lock everyone out: the try limits still apply.
  if (r === null) return;
  if (!r.success) ask("That check didn't go through. Try again.");
}

// Signing in as someone with no PIN yet (their name on the circle link, or their personal link). Allowed only when
// nobody is signed in as them anywhere, or someone they trust cleared their forgotten PIN; either way they pick a
// PIN now. Otherwise anyone holding the link could become them.
export async function setFirstPin(env, request, member, pinIn) {
  const elsewhere = await env.DB.prepare("SELECT 1 FROM devices WHERE member_id = ? LIMIT 1").bind(member.id).first();
  if (elsewhere && !member.pin_cleared_at) {
    fail(423, `${member.name} is already signed in on another phone or computer. Open Hints there and set a PIN (Hints asks for one), then come back and tap your name.`);
  }
  const pin = pinValue(pinIn);
  if (!pin) fail(428, "Pick a 4-digit PIN so only you can sign in as you.");
  await rateLimit(env, `pin:m:${member.id}`, ABUSE.pinTriesPerMember, "Too many PIN tries. Wait a while and try again.");
  await env.DB.prepare("UPDATE members SET pin_hash = ?, pin_cleared_by = NULL, pin_cleared_at = NULL WHERE id = ? AND pin_hash IS NULL")
    .bind(await hashPin(env, member.id, pin), member.id).run();
}
// Someone asked to join a circle with Ask to join on: tell its admin.
export async function askedToJoin(env, group, name, title) {
  for (const admin of await adminIds(env, group.id)) {
    await pushTo(env, admin, { title: title || `${name} wants to join ${group.name}`, body: "Tap to let them in.", url: "/#family", tag: `join:${group.id}` })
      .catch((err) => console.error("join push", err));
  }
}

// ---------- lookalike names (one person, two accounts) ----------
// Someone set up a list for a person who isn't on Hints yet (members.managed_by). If that person later signs up on
// their own with a slightly different name ("Mikey", "Michael", "Mike Smith"), they'd get a second, empty account.
// Joining a circle checks the new name against the people waiting in it first and asks "Is this you?".
const NICKNAMES = [
  ["michael", "mike", "mikey", "mick"], ["robert", "rob", "bob", "bobby", "robbie"], ["william", "will", "bill", "billy", "liam"],
  ["richard", "rich", "rick", "ricky", "richie", "dick"], ["james", "jim", "jimmy", "jamie"], ["john", "johnny", "jack"],
  ["joseph", "joe", "joey"], ["thomas", "tom", "tommy"], ["david", "dave", "davey"], ["andrew", "andy", "drew"],
  ["anthony", "tony"], ["edward", "ed", "eddie", "ted", "teddy"], ["charles", "charlie", "chuck"], ["daniel", "dan", "danny"],
  ["matthew", "matt"], ["christopher", "chris"], ["nicholas", "nick", "nicky"], ["benjamin", "ben", "benny"],
  ["steven", "stephen", "steve"], ["gregory", "greg"], ["timothy", "tim", "timmy"], ["patrick", "pat"], ["peter", "pete"],
  ["elizabeth", "liz", "lizzie", "beth", "betty", "eliza"], ["katherine", "catherine", "kathryn", "kate", "katie", "kathy", "cathy", "kat"],
  ["margaret", "maggie", "meg", "peggy"], ["jennifer", "jen", "jenny"], ["jessica", "jess", "jessie"], ["rebecca", "becca", "becky"],
  ["samantha", "sam", "sammy"], ["samuel", "sam", "sammy"], ["alexander", "alex", "xander"], ["alexandra", "alex", "lexi", "sandra"],
  ["alexis", "lexi", "alex"], ["victoria", "vicky", "tori"], ["deborah", "debbie", "deb"], ["susan", "sue", "susie"],
  ["patricia", "patty", "trish", "pat"], ["abigail", "abby"], ["olivia", "liv", "livvy"], ["isabella", "bella", "izzy"],
  ["emily", "em", "emmy"], ["nathaniel", "nathan", "nate"], ["zachary", "zach", "zack"], ["joshua", "josh"], ["jacob", "jake"],
];
const NICK_SETS = NICKNAMES.map((s) => new Set(s));
const personKey = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// Two spellings of one name: the same, one starting the other (Chris, Christopher), one typo apart, or a nickname.
function closeName(a, b, nicknames) {
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 3 && l.startsWith(s)) return true;
  if (s.length >= 4 && editDistance(a, b) <= 1) return true;
  return nicknames && NICK_SETS.some((set) => set.has(a) && set.has(b));
}
// Whether a typed name (first, optional last) could be the waiting person's. "Mike Smith" typed all in the first
// name box counts as first "Mike", last "Smith". Last names only rule a match out when both are given and differ.
function lookalike(first, last, theirFirst, theirLast) {
  const words = String(first || "").trim().split(/\s+/);
  const f = personKey(words[0]), l = personKey(last || words.slice(1).join(""));
  const tf = personKey(theirFirst), tl = personKey(theirLast);
  if (!closeName(f, tf, true)) return false;
  return !l || !tl || closeName(l, tl, false);
}
// People waiting for their list (set up by someone else, not a kid, not someone only one person shops for) in
// these circles whose name looks like this one. [{ id, name, lastName, by, byId, groupId }]
export async function waitingLookalikes(env, groupIds, first, last, exceptId = null) {
  const out = [];
  for (const g of groupIds) {
    const { results } = await env.DB.prepare(
      `SELECT m.id, m.name, m.last_name, m.managed_by, b.name AS by_name FROM group_members gm JOIN members m ON m.id = gm.member_id
         LEFT JOIN members b ON b.id = m.managed_by
        WHERE gm.group_id = ? AND m.managed_by IS NOT NULL AND m.is_kid = 0 AND m.just_me = 0 AND m.id != COALESCE(?, '')`,
    ).bind(g, exceptId).all();
    for (const r of results) {
      if (out.some((o) => o.id === r.id) || !lookalike(first, last, r.name, r.last_name)) continue;
      out.push({ id: r.id, name: r.name, lastName: r.last_name || null, by: r.by_name || null, byId: r.managed_by, groupId: g });
    }
  }
  return out;
}
// What the app gets back with a 409 so it can ask "Is this you?" (no ids of who set it up).
export const waitingDetail = (list) => ({ detail: { waiting: list.map((w) => ({ id: w.id, name: w.name, lastName: w.lastName, by: w.by })) } });
// Tell whoever looks after a waiting person (and the circle's admins) that they're trying to get in: they send
// that person their own link. Once an hour per person, so it can't be used to spam them.
export async function askForLink(env, group, member) {
  if ((await hit(env, `claimask:${member.id}`, 3600)) !== 1) return;
  const to = new Set([member.managed_by, ...(await adminIds(env, group.id))].filter(Boolean));
  for (const id of to) {
    await pushTo(env, id, {
      title: `${member.name} is trying to get into Hints`,
      body: id === member.managed_by
        ? `Send them their own link so they get the list you set up: Circles > Manage, then Invite next to ${member.name}.`
        : "Send them their own link: Circles > Manage, then Invite next to their name.",
      url: "/#family", tag: `claimask:${member.id}`,
    }).catch((err) => console.error("claim ask push", err));
  }
}
// Someone whose list was set up for them just took it over (their invite link, or their name on an older circle's
// link): whoever looked after it hears so, since the list isn't theirs to edit anymore.
export async function tellKeeperJoined(env, keeperId, member) {
  if (!keeperId) return;
  const name = (await nicknamesFor(env, keeperId)).get(member.id) || member.name;
  await pushTo(env, keeperId, {
    title: `${name} is on Hints now`,
    body: `${name} signed in, so the list you set up is theirs now, wishes and all.`,
    url: `/#person/${member.id}`, tag: `joined:${member.id}`,
  }).catch((err) => console.error("keeper joined push", err));
}
// Who to tell a waiting person to expect their link from: whoever looks after them, or the circle's admin.
export async function linkSender(env, group, member) {
  const id = member.managed_by || (await adminOf(env, group.id));
  return id ? (await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(id).first())?.name || null : null;
}
// Someone said "No, that's not me" and joined anyway: still give the people who set up the lookalike lists a
// heads up, in case it was them after all (then: send the link, and the extra account can be deleted in Settings).
export async function newLookalikeJoined(env, group, joinerName, list) {
  for (const w of list) {
    if (!w.byId || (await hit(env, `lookalike:${w.id}`, 86400)) !== 1) continue;
    await pushTo(env, w.byId, {
      title: `${joinerName} just joined ${group.name}`,
      body: `They said they're not ${w.name}. If they are, send ${w.name}'s own link (Circles > Manage, Invite) so they don't keep two lists.`,
      url: "/#family", tag: `lookalike:${w.id}`,
    }).catch((err) => console.error("lookalike push", err));
  }
}

// Share buttons in store apps paste text plus a link ("Check out X! https://..."). Keep just the link.
// Must match splitShared() in public/js/add.js.
export function sharedUrl(s) {
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  const m = s.match(/https?:\/\/[^\s<>"']+/i) || s.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']*/i);
  return m ? m[0].replace(/[).,!?;:'"\]]+$/, "") : s;
}

export function link(value) {
  const s = text(value, LIMITS.url, "Link");
  if (!s) return null;
  const found = sharedUrl(s);
  const withScheme = /^https?:\/\//i.test(found) ? found : `https://${found}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw 0;
    return u.toString();
  } catch {
    fail(400, "That link doesn't look right.");
  }
}

// A product image URL: https only (pages are https), otherwise dropped rather than rejected.
export function imageLink(value) {
  if (typeof value !== "string" || !value || value.length > LIMITS.url) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

// SET clause pieces for image columns on save: a fresh image from autofill wins; otherwise keep the
// image while the link is unchanged, and clear it when the link changes so it's looked up again.
export const IMAGE_SET = `image_url = CASE WHEN ?1 IS NOT NULL THEN ?1 WHEN url IS ?2 THEN image_url ELSE NULL END,
  image_checked_at = CASE WHEN ?1 IS NOT NULL THEN ?3 WHEN url IS ?2 THEN image_checked_at ELSE NULL END,
  price_checked_at = CASE WHEN url IS ?2 THEN price_checked_at ELSE NULL END,
  price_est_cents = CASE WHEN url IS ?2 AND title IS ?4 THEN price_est_cents ELSE NULL END`;

// Save: the price syncs with the store only when it came from the link (the app sends priceAuto) and there's
// a link and a price to sync. Typing a price by hand turns syncing off.
// price_auto: 0 typed by hand, 1 synced from the store, 2 synced but only an estimate (converted from another
// currency, or from a search instead of the page). The app shows 2 as "~$X" and asks the owner to check it.
export const priceAuto = (b, fields) => (b.priceAuto && fields[1] && fields[2] != null ? (b.priceAuto === "guess" ? 2 : 1) : 0);

export function cents(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) fail(400, "Price should be a number like 25 or 19.99.");
  return Math.round(n * 100);
}

export function pinValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value);
  if (!/^\d{4}$/.test(s)) fail(400, "PIN must be 4 digits.");
  return s;
}

// The JSON body as an object ({} if it isn't one). Over `max` characters is refused before parsing.
export async function body(request, max = ABUSE.maxBody) {
  if (Number(request.headers.get("content-length") || 0) > max) fail(413, "That's too much to send at once.");
  let raw;
  try {
    raw = await request.text();
  } catch {
    return {};
  }
  if (raw.length > max) fail(413, "That's too much to send at once.");
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// A new device token. Each person keeps at most ABUSE.devicesPerMember; past that the least recently used is
// signed out, so signing in over and over can't pile up rows.
// With Accounts on (src/accounts.js), it also opens a shared session and sets the ad_session cookie, so the person
// is signed in on Kitch and the other apps too. adoptSession: a session the browser already has (session/adopt),
// so none is opened. If Accounts can't be reached, sign-in works exactly as before.
/**
 * @param {any} env
 * @param {string} memberId
 * @param {{ adoptSession?: string }} [opts]
 */
export async function signIn(env, memberId, { adoptSession } = {}) {
  const token = newToken();
  const t = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO devices (token, member_id, created_at, last_seen) VALUES (?, ?, ?, ?)").bind(token, memberId, t, t),
    env.DB.prepare(
      "DELETE FROM devices WHERE member_id = ?1 AND token NOT IN (SELECT token FROM devices WHERE member_id = ?1 ORDER BY last_seen DESC, created_at DESC LIMIT ?2)",
    ).bind(memberId, ABUSE.devicesPerMember),
  ]);
  if (accountsOn(env)) {
    if (adoptSession) await env.DB.prepare("UPDATE devices SET account_session = ? WHERE token = ?").bind(adoptSession, token).run();
    else await openShared(env, memberId, token);
  }
  return token;
}
// Opens a shared Accounts session for this device and queues its cookie on the response (handle()).
export async function openShared(env, memberId, token) {
  await syncAround(env, memberId);
  const req = scope.getStore()?.request;
  const s = await accounts(env, "open", memberId, "hints", req ? passkeyLabel(req) : null);
  if (!s?.ok) return false;
  await env.DB.prepare("UPDATE devices SET account_session = ? WHERE token = ?").bind(s.sessionId, token).run();
  setCookie(s.cookie);
  return true;
}
export function setCookie(cookie) {
  const st = scope.getStore();
  if (st && cookie) (st.cookies ||= []).push(cookie);
}

// Returns the signed-in member or throws 401.
// Records who this request is for (Gemini allowances, src/limits.js).
export function forScope(member) {
  const s = scope.getStore();
  if (s) s.member = { id: member.id, createdAt: member.created_at, trusted: !!member.ai_trusted };
}
export async function auth(request, env) {
  const token = request.headers.get("x-wishlist-token");
  if (!token) fail(401, "Not signed in.");
  const me = await env.DB.prepare(
    "SELECT m.id, m.name, m.last_name, m.pin_hash, m.onboarded_at, m.pin_cleared_by, m.pin_cleared_at, m.created_at, m.ai_trusted, d.last_seen FROM devices d JOIN members m ON m.id = d.member_id WHERE d.token = ?",
  )
    .bind(token)
    .first();
  if (!me) fail(401, "Signed out. Open your invite or sign-in link again.");
  forScope(me);
  // Touch last_seen at most once a day to keep writes low.
  if (me.last_seen < new Date(Date.now() - 86_400_000).toISOString()) {
    await env.DB.prepare("UPDATE devices SET last_seen = ? WHERE token = ?").bind(now(), token).run();
  }
  return {
    id: me.id, name: me.name, lastName: me.last_name || null, hasPin: !!me.pin_hash, onboarded: !!me.onboarded_at, token,
    pinClearedBy: me.pin_cleared_by || null, pinClearedAt: me.pin_cleared_at || null,
  };
}

// Profile details shown to family on your list (migration 0008). Reads with SELECT * so a missing column
// just means an empty profile.
// The four basic sizes, then optional extras (all optional; nobody has to fill any). Keys must match SIZE_ALL in public/js/profile.js.
export const SIZE_KEYS = ["shirt", "pants", "shoe", "ring", "tshirt", "sweater", "jacket", "dress", "bra", "hat", "gloves", "socks"];
// Keys only; labels and colors live in public/js/profile.js. Never rename a key (they're stored).
export const GIFT_STYLES = ["surprise", "experiences", "practical", "homemade", "consumable", "books", "together", "giftcards",
  "list", "sentimental", "funny", "thrifted", "cash"];
export const GIFT_STYLE_MAX = 5;
export const FAV_COLORS = ["red", "pink", "orange", "yellow", "green", "teal", "blue", "navy", "purple", "brown", "black", "white", "gray", "gold", "silver"];
// Jewelry metals (migration 0028). Same rule: keys only, never rename one.
export const METALS = ["gold", "silver", "rosegold", "gunmetal"];
// max: how many can be picked (gift style is up to GIFT_STYLE_MAX; colors are any of them).
export function keysOut(v, allowed, max = 3) {
  try {
    const a = JSON.parse(v || "[]");
    return Array.isArray(a) ? a.filter((k) => allowed.includes(k)).slice(0, max) : [];
  } catch {
    return [];
  }
}
export function keysIn(v, allowed, max = 3) {
  const keys = [...new Set((Array.isArray(v) ? v : []).map(String))].filter((k) => allowed.includes(k));
  if (keys.length > max) fail(400, `Pick up to ${max}.`);
  return keys.length ? JSON.stringify(keys) : null;
}
export function profileOut(row) {
  let sizes = {};
  try { sizes = JSON.parse(row?.sizes || "{}") || {}; } catch {}
  return {
    birthday: row?.birthday || null,
    sizes: Object.fromEntries(SIZE_KEYS.map((k) => [k, typeof sizes[k] === "string" ? sizes[k] : ""])),
    avoid: row?.avoid || "",
    brands: brandsOut(row?.brands),
    giftStyle: keysOut(row?.gift_style, GIFT_STYLES, GIFT_STYLE_MAX),
    colors: keysOut(row?.colors, FAV_COLORS, FAV_COLORS.length),
    // Cover photo's version (migration 0039), or null for the favorite-colors cover. Served by GET photo?c=<member id>.
    cover: row?.cover_at || null,
    // Colors they'd rather not get (migration 0030). Never also a favorite.
    colorsNo: keysOut(row?.colors_no, FAV_COLORS, FAV_COLORS.length).filter((k) => !keysOut(row?.colors, FAV_COLORS, FAV_COLORS.length).includes(k)),
    metals: (() => { try { const a = JSON.parse(row?.metals || "[]"); return Array.isArray(a) ? METALS.filter((k) => a.includes(k)) : []; } catch { return []; } })(),
    mixedMetals: !!row?.mixed_metals,
    loves: row?.loves || "",
    bio: row?.bio || "",
    // Before 0017, loves was one line of text. Until it's saved again, show it as tags.
    likes: row?.likes != null ? tagsOut(row.likes) : tagsOut(JSON.stringify(String(row?.loves || "").split(/[,;\n]+/))),
    dislikes: tagsOut(row?.dislikes),
    // "Already has" (migration 0032): so nobody buys a second of the same thing.
    owns: tagsOut(row?.owns),
    // When their sizes last changed (null: before migration 0032, or never set).
    sizesAt: row?.sizes_at || null,
    // A kid (migration 0033, set by whoever looks after them): Kid chip, Kids filter, size nudges.
    kid: !!row?.is_kid,
  };
}
export function tagsOut(v) {
  try {
    const a = JSON.parse(v || "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, LIMITS.tags) : [];
  } catch {
    return [];
  }
}
// Loves or nopes from the app: trimmed, no repeats (any case), limited. Returns JSON or NULL.
export function tagsIn(v, what) {
  const seen = new Set(), tags = [];
  for (const x of Array.isArray(v) ? v : []) {
    const t = text(typeof x === "string" ? x.replace(/\s+/g, " ") : "", LIMITS.tag, "That one");
    if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); tags.push(t); }
  }
  if (tags.length > LIMITS.tags) fail(400, `That's a lot of ${what.toLowerCase()}. Keep it to ${LIMITS.tags}.`);
  return tags.length ? JSON.stringify(tags) : null;
}
function brandsOut(v) {
  try {
    const a = JSON.parse(v || "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string" && x) : [];
  } catch {
    return [];
  }
}
export async function profileOf(env, memberId) {
  return profileOut(await env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(memberId).first());
}
export function birthdayValue(v) {
  if (v === null || v === "") return null;
  const m = typeof v === "string" && v.match(/^(\d{2})-(\d{2})$/);
  const mo = m && Number(m[1]), d = m && Number(m[2]);
  if (!m || mo < 1 || mo > 12 || d < 1 || d > new Date(2024, mo, 0).getDate()) fail(400, "That birthday doesn't look right.");
  return v;
}

// Everyone you know on Hints: people in any of your circles, your household, and you. Set of member ids.
export async function knownPeople(env, meId) {
  const { results } = await env.DB.prepare(
    `SELECT gm.member_id AS id FROM group_members gm WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?1)
     UNION SELECT m.id FROM members m WHERE m.household_id IS NOT NULL AND m.household_id = (SELECT household_id FROM members WHERE id = ?1)`,
  ).bind(meId).all();
  return new Set([meId, ...results.map((r) => r.id)]);
}
// Purchases are shared across circles (so nobody doubles up), but a buyer's name only shows to people who know them.
// Someone in a circle you're not in shows as STRANGER. rows: claim or idea rows with buyer_id and buyer_name.
const STRANGER = "Someone in another circle";
export const hideStrangers = (rows, known) => rows.map((r) => (r.buyer_id && !known.has(r.buyer_id) ? { ...r, buyer_name: STRANGER } : r));

export async function sharesGroup(env, a, b) {
  if (a === b) return true;
  const row = await env.DB.prepare(
    `SELECT 1 FROM group_members x JOIN group_members y ON x.group_id = y.group_id WHERE x.member_id = ?1 AND y.member_id = ?2
     UNION ALL SELECT 1 FROM members t WHERE t.just_me = 1 AND t.id = ?2
       AND (t.managed_by = ?1 OR (t.just_me_hh IS NOT NULL AND t.just_me_hh = (SELECT household_id FROM members WHERE id = ?1)))
     UNION ALL SELECT 1 FROM members WHERE just_me = 1 AND id = ?1 AND managed_by = ?2 LIMIT 1`,
  )
    .bind(a, b)
    .first();
  return !!row;
}
// Add someone only you shop for (a teacher, the bus driver, "Coworkers"): no circle, no household, nobody else sees them.
// Shared with your household (b.household): your household can budget and buy for them too.
export async function addJustMe(env, me, name, lastName, b) {
  const clash = await env.DB.prepare(
    "SELECT 1 FROM members m WHERE m.just_me = 1 AND m.managed_by = ? AND " + SAME_NAME,
  ).bind(me.id, name, lastName).first();
  if (clash) fail(409, `You already have ${lastName ? `${name} ${lastName}` : name} on your list.`);
  const { n: managedCount } = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE managed_by = ?").bind(me.id).first();
  if (managedCount >= ABUSE.managedPerMember) fail(409, `You look after ${managedCount} people, the most allowed.`);
  await rateLimit(env, `managed:${me.id}`, ABUSE.managedAddsPerMemberDay, "That's a lot of new people today. Try again tomorrow.");
  const id = newId();
  const t = now();
  const hh = b.household ? await householdOf(env, me.id) : null;
  await env.DB.prepare("INSERT INTO members (id, name, last_name, created_at, managed_by, onboarded_at, is_kid, just_me, just_me_hh) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)")
    .bind(id, name, lastName, t, me.id, t, b.kid ? 1 : 0, hh).run();
  return { id };
}
// Someone only you shop for (members.just_me): never invited, handed over, or put in a household or circle.
export async function justMe(env, memberId) {
  return !!(await env.DB.prepare("SELECT 1 FROM members WHERE id = ? AND just_me = 1").bind(String(memberId || "")).first());
}

// SQL condition: item `i` is published (not in the owner's "Maybe" drafts) and visible to the viewer
// (bound once as ?) through at least one shared family that the owner hasn't hidden it from.
export const ITEM_VISIBLE = `i.draft = 0 AND i.held_season IS NULL AND i.received_at IS NULL AND EXISTS (
  SELECT 1 FROM group_members x JOIN group_members y ON y.group_id = x.group_id
   WHERE x.member_id = ? AND y.member_id = i.owner_id
     AND NOT EXISTS (SELECT 1 FROM item_hidden h WHERE h.item_id = i.id AND h.group_id = x.group_id))`;
// The same, but with wishes held in secret (held_secret, below) still showing: for someone whose view hides purchases.
export const ITEM_VISIBLE_SECRET = ITEM_VISIBLE.replace("i.held_season IS NULL", "(i.held_season IS NULL OR i.held_secret = 1)");
// SQL: item `i`, with the viewer's own mark joined as `c`, is one the viewer may look things up for (price guess, photo,
// live price): one they marked, else their own while it's on their list, else one they can see. Bind the viewer twice
// (owner check, then ITEM_VISIBLE). A removed wish is "not found" for its owner whether or not anyone marked it:
// removing keeps a marked wish (soft-removed, for its buyer) and deletes an unmarked one, so answering differently
// would tell the owner it was marked.
export const ITEM_LOOKUP = `(c.item_id IS NOT NULL OR CASE WHEN i.owner_id = ? THEN i.removed_at IS NULL ELSE ${ITEM_VISIBLE} END)`;

// ---------- linked wishes ("Goes with") ----------
// bundle_id: wishes that share one are all or nothing. needs_id: only wanted along with that wish (one way).
// rows: all of an owner's items (id, title, draft, bundle_id, needs_id, removed_at, held_season, received_at).
// shown: ids the viewer can see, or null for the owner (sees everything, nothing is blocked).
// A partner that's held or received is already being given, so it no longer holds anything back.
// Returns blocked (ids to keep from this viewer: a partner they can't see, or a needed wish that was removed)
// and links (id -> [{ id, title, kind }], kind together | needs | pairs, where pairs = only wanted with this one).
export function linkInfo(rows, shown) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const done = (r) => !!(r.held_season || r.received_at);
  const live = (r) => r && !r.removed_at && !done(r);
  const sees = (r) => !shown || shown.has(r.id);
  const blocked = new Set();
  const partners = (r) => (r.bundle_id ? rows.filter((o) => o.id !== r.id && o.bundle_id === r.bundle_id && live(o)) : []);
  if (shown) for (const r of rows) {
    if (!live(r)) continue;
    if (partners(r).some((o) => !sees(o))) blocked.add(r.id);
    if (r.needs_id) {
      const t = byId.get(r.needs_id);
      if (!t || (t.removed_at && !done(t)) || (live(t) && !sees(t))) blocked.add(r.id);
    }
  }
  const ok = (o) => sees(o) && !blocked.has(o.id);
  const out = (o, kind) => ({ id: o.id, title: o.title, kind, ...(shown ? {} : { draft: !!o.draft }) });
  const links = new Map();
  for (const r of rows) {
    if (!live(r)) continue;
    const l = partners(r).filter(ok).map((o) => out(o, "together"));
    if (r.needs_id) {
      const t = byId.get(r.needs_id);
      if (live(t) && ok(t)) l.push(out(t, "needs"));
      else if (!shown && (!t || t.removed_at)) l.push({ id: r.needs_id, title: t?.title || "", kind: "needs", removed: true });
    }
    for (const o of rows) if (o.needs_id === r.id && live(o) && ok(o)) l.push(out(o, "pairs"));
    if (l.length) links.set(r.id, l);
  }
  return { blocked, links };
}
export const LINK_COLS = "id, title, draft, bundle_id, needs_id, removed_at, held_season, received_at";
// Drop a bundle that's down to one wish (it has nothing left to go with).
export const bundleCleanup = (env, bundleId) =>
  env.DB.prepare("UPDATE items SET bundle_id = NULL WHERE bundle_id = ?1 AND (SELECT COUNT(*) FROM items WHERE bundle_id = ?1 AND removed_at IS NULL) < 2").bind(bundleId);

// ---------- received wishes ----------
// Once an occasion passes, a wish marked for it is held (held_season) until its owner answers "Did you get
// this?": received, or settled (back on the list, not asked again for that occasion). Held wishes leave
// everyone's shopping view (ITEM_VISIBLE). "As many as you like" wishes are never held. A wish held for 30 days
// is received. Runs nightly (runSchedule) and when an owner opens their list. ownerId limits it to one person.
// Christmas and birthdays: gifts may not be opened yet, so a held wish stays secret (held_secret) until its owner says
// they've opened them (POST list/opened, members.opened_season). Until then the owner sees it as a normal wish
// (unsecret), and the question (openedAsk) goes to everyone with wishes, so being asked says nothing.
const RECEIVE_AFTER_DAYS = 30;
function codeDaysAgo(n) {
  const t = todayParts();
  const d = new Date(Date.UTC(t.y, t.m - 1, t.d - n));
  return dateCode(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}
// before: hold gifts for occasions before this day (today, or the day after it for someone who says on the day itself
// that they've opened theirs).
export async function settleReceived(env, ownerId = null, before = today()) {
  const who = ownerId ? "AND items.owner_id = ?2" : "";
  const args = ownerId ? [before, ownerId] : [before];
  const past = "SELECT MAX(c.season) FROM claims c WHERE c.item_id = items.id AND c.season < ?1 AND c.season > COALESCE(items.settled_season, 0)";
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE items SET held_season = (${past})
        WHERE held_season IS NULL AND received_at IS NULL AND removed_at IS NULL AND draft = 0 AND quantity != 0 ${who}
          AND (${past}) IS NOT NULL`,
    ).bind(...args),
    env.DB.prepare(
      `UPDATE items SET received_at = ?, received_season = held_season, settled_season = held_season, held_season = NULL, held_secret = 0
        WHERE held_season IS NOT NULL AND held_season < ? ${ownerId ? "AND owner_id = ?" : ""}`,
    ).bind(now(), codeDaysAgo(RECEIVE_AFTER_DAYS), ...(ownerId ? [ownerId] : [])),
  ]);
  // Held for a holiday they keep or their birthday, and they haven't said they've opened those gifts: secret until
  // they do (POST list/opened). Just-because days aren't. Worked out here because holiday dates are computed.
  const { results: open } = await env.DB.prepare(
    `SELECT items.id, items.held_season, m.birthday, ${HOLIDAYS_SQL("m.id")} FROM items JOIN members m ON m.id = items.owner_id
      WHERE items.held_season IS NOT NULL AND items.held_secret = 0 AND items.held_season > m.opened_season ${ownerId ? "AND items.owner_id = ?" : ""}`,
  ).bind(...(ownerId ? [ownerId] : [])).all();
  const secret = open.filter((r) => isGiftDay(r.held_season, bdayOf(r), holidaysOf(r))).map((r) => r.id);
  for (let i = 0; i < secret.length; i += 90) {
    const ids = secret.slice(i, i + 90);
    await env.DB.prepare(`UPDATE items SET held_secret = 1 WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).run();
  }
}
// A wish row as its owner sees it: one held in secret looks like any other.
export const unsecret = (r) => (r.held_secret ? { ...r, held_season: null } : r);
// "Have you opened your gifts?": the last holiday they keep or birthday in the past month (from the day itself), if they
// haven't said yes and had a wish up by then. Never looks at marks. m: { birthday, opened_season } plus HOLIDAYS_SQL's
// columns, rows: all their wishes. -> { code, kinds, name } ("Birthday & Mother's Day").
export function openedAsk(m, rows) {
  const last = lastOccasion(m);
  if (!last || last.code < codeDaysAgo(RECEIVE_AFTER_DAYS) || last.code <= (m.opened_season || 0)) return null;
  const by = `${last.date}T23:59:59`;
  return rows.some((r) => !r.draft && !r.removed_at && r.created_at <= by) ? { code: last.code, kinds: last.kinds, name: last.name } : null;
}

// ---------- gift history ----------
// Purchases for occasions that have passed, copied into gift_history (migration 0035) so they outlive edits and
// deletes. Spent follows the tracker: what you paid, else the listed price (times how many), and a group gift
// share counts only what you entered (the buyer: what's left, GROUP_SHARE_SQL). Runs nightly and right before a wish or idea is deleted.
export async function snapshotGifts(env) {
  const t = today(), at = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, url, image_url, spent_cents, qty, chip_in, created_at)
       SELECT c.buyer_id, i.owner_id, c.season, 'item', i.id, i.title, i.url, i.image_url,
              COALESCE(c.price_cents, CASE WHEN c.chip_in = 1 THEN ${GROUP_SHARE_SQL} ELSE COALESCE(i.price_cents, 0) * COALESCE(c.qty, 1) END), COALESCE(c.qty, 1), c.chip_in, ?
         FROM claims c JOIN items i ON i.id = c.item_id WHERE c.season < ?`,
    ).bind(at, t),
    env.DB.prepare(
      `INSERT OR IGNORE INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, url, image_url, spent_cents, created_at)
       SELECT c.buyer_id, p.subject_id, c.season, 'idea', p.id, p.title, p.url, p.image_url, COALESCE(c.price_cents, p.price_cents, 0), ?
         FROM idea_claims c JOIN private_ideas p ON p.id = c.idea_id WHERE c.season < ?`,
    ).bind(at, t),
    env.DB.prepare(
      `INSERT OR IGNORE INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, spent_cents, created_at)
       SELECT buyer_id, member_id, season, 'card', brand, brand, COALESCE(amount_cents, 0), ? FROM gift_card_gifts WHERE season < ?`,
    ).bind(at, t),
  ]);
}
