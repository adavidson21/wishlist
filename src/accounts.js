// Hints on the shared Accounts service (the accounts repo): one sign-in for every app on alexisdavidson.org.
//
// What changes and what doesn't:
//   - Hints keeps every sign-in it has (invite code + name + PIN, personal links, passkeys, handing a list over).
//     Each device still gets its own token (X-Wishlist-Token), exactly as before. That token is the fallback:
//     if Accounts is off, down or slow, Hints works the way it always has.
//   - When someone signs in, Hints also opens a shared session in Accounts and sets the ad_session cookie on
//     .alexisdavidson.org, so Kitch (and later apps) know who they are without another sign-in.
//   - A browser that already has the cookie (signed in on Kitch) gets a Hints device token without signing in
//     again (POST session/adopt). A device signed in before this gets the cookie on its next visit (POST session/link).
//   - Hints is still where people, households and circles are changed. After every change it copies them to Accounts
//     (syncAround, in the background), and the whole lot once a night (syncAll), which also catches anything missed.
//
// Switch: ACCOUNTS_MODE = "on" (wrangler.jsonc var) plus the ACCOUNTS service binding. Anything else = off, and Hints
// never calls Accounts. Turning it off again needs no data change: device tokens never stopped working.
import { callAccounts } from "./lib/accounts-client/client.js";
import { ANY, anyOf } from "./lib/core.js";
import { recordProblem } from "./lib/owner.js";
/** @typedef {import("./lib/accounts-client/accounts").HintsDoor} HintsDoor */

const SYNC_CHUNK = 400;

export const accountsOn = (env) => !!env.ACCOUNTS && env.ACCOUNTS_MODE === "on";

export function readCookie(request, name = "ad_session") {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// Calls Accounts through Hints' door, with the shared client copied from the accounts repo (lib/accounts-client/,
// don't edit the copy). Never throws: a problem there must never stop anything in Hints. Gives up after 3 seconds.
// Method names, arguments and answers are type-checked against the contract (accounts-client/accounts.d.ts).
/**
 * @template {keyof HintsDoor} M
 * @param {any} env @param {M} method @param {Parameters<HintsDoor[M]>} args
 */
export function call(env, method, ...args) {
  if (!accountsOn(env)) return Promise.resolve(null);
  return callAccounts(/** @type {HintsDoor} */ (env.ACCOUNTS), method, ...args);
}

const sha256 = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)))),
  (b) => b.toString(16).padStart(2, "0")).join("");

// People who show up in Accounts: everyone in a circle or a household. "Just me" people (a teacher only Alexis
// shops for) stay in Hints only: no circle sees them, so no other app should either.
const SHARED = "m.just_me = 0";

async function personRows(env, ids) {
  if (!ids.length) return [];
  const out = [];
  for (let i = 0; i < ids.length; i += SYNC_CHUNK) {
    const part = ids.slice(i, i + SYNC_CHUNK);
    const [people, memberships] = await env.DB.batch([
      env.DB.prepare(`SELECT m.id, m.name, m.last_name, m.household_id, m.managed_by, m.is_kid, m.photo_at, m.pin_hash, m.claim_hash, m.claim_expires, m.created_at
                        FROM members m WHERE ${SHARED} AND m.id IN (${ANY})`).bind(anyOf(part)),
      env.DB.prepare(`SELECT member_id, group_id FROM group_members WHERE member_id IN (${ANY})`).bind(anyOf(part)),
    ]);
    for (const m of people.results) {
      out.push({
        id: m.id, name: m.name, lastName: m.last_name || null, homeId: m.household_id || null, managedBy: m.managed_by || null,
        isKid: !!m.is_kid, photoV: m.photo_at || null, pinHash: m.pin_hash || null,
        // Old links that expire (claim_expires) only work in Hints.
        linkHash: m.claim_hash && !m.claim_expires ? m.claim_hash : null,
        createdAt: m.created_at,
        circleIds: memberships.results.filter((r) => r.member_id === m.id).map((r) => r.group_id),
      });
    }
  }
  return out;
}

async function homeRows(env, ids) {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT id, name, photo_at, created_at FROM households WHERE id IN (${ANY})`).bind(anyOf(ids)).all();
  return results.map((h) => ({ id: h.id, name: h.name || null, photoV: h.photo_at || null, createdAt: h.created_at }));
}

async function circleRows(env, ids) {
  if (!ids.length) return [];
  const [groups, members, admins] = await env.DB.batch([
    env.DB.prepare(`SELECT id, name, join_code, photo_at, created_by, created_at FROM groups WHERE id IN (${ANY})`).bind(anyOf(ids)),
    env.DB.prepare(`SELECT gm.group_id, gm.member_id, gm.direct, gm.joined_at FROM group_members gm JOIN members m ON m.id = gm.member_id
                     WHERE ${SHARED} AND gm.group_id IN (${ANY})`).bind(anyOf(ids)),
    env.DB.prepare(`SELECT group_id, member_id FROM group_admins WHERE group_id IN (${ANY})`).bind(anyOf(ids)),
  ]);
  return Promise.all(groups.results.map(async (g) => ({
    id: g.id, name: g.name, codeHash: await sha256(String(g.join_code).toUpperCase()), photoV: g.photo_at || null,
    createdBy: g.created_by || null, createdAt: g.created_at,
    members: members.results.filter((r) => r.group_id === g.id).map((r) => ({ personId: r.member_id, direct: r.direct ? 1 : 0, joinedAt: r.joined_at })),
    admins: admins.results.filter((r) => r.group_id === g.id).map((r) => r.member_id),
  })));
}

// After a change by (or for) someone: them, their household, every circle they're in and everyone in those circles.
export async function syncAround(env, memberId) {
  if (!accountsOn(env) || !memberId) return null;
  try {
    const [circles, home] = await env.DB.batch([
      env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(memberId),
      env.DB.prepare("SELECT household_id FROM members WHERE id = ?").bind(memberId),
    ]);
    const circleIds = circles.results.map((r) => r.group_id);
    const homeId = home.results[0]?.household_id || null;
    const peopleIds = new Set([memberId]);
    if (circleIds.length) {
      const { results } = await env.DB.prepare(`SELECT DISTINCT member_id FROM group_members WHERE group_id IN (${ANY})`).bind(anyOf(circleIds)).all();
      for (const r of results) peopleIds.add(r.member_id);
    }
    if (homeId) {
      const { results } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ?").bind(homeId).all();
      for (const r of results) peopleIds.add(r.id);
    }
    const people = await personRows(env, [...peopleIds]);
    const homes = await homeRows(env, [...new Set(people.map((p) => p.homeId).filter(Boolean))]);
    return call(env, "sync", { people, homes, circles: await circleRows(env, circleIds) });
  } catch (err) {
    console.error("accounts syncAround", err);
    // The nightly full copy catches it up. Settings > Inbox says so, in case it keeps happening.
    await recordProblem(env, { where: "Copy to Accounts", message: err?.message || String(err) }).catch(() => {});
    return null;
  }
}

// Everything, once a night (3 am New York, runSchedule). Also removes from Accounts anyone or anything Hints no longer has.
export async function syncAll(env) {
  if (!accountsOn(env)) return null;
  const { results: ids } = await env.DB.prepare(`SELECT m.id FROM members m WHERE ${SHARED}`).all();
  const people = await personRows(env, ids.map((r) => r.id));
  const { results: hh } = await env.DB.prepare("SELECT id FROM households").all();
  const { results: gs } = await env.DB.prepare("SELECT id FROM groups").all();
  const homes = [];
  for (let i = 0; i < hh.length; i += SYNC_CHUNK) homes.push(...(await homeRows(env, hh.slice(i, i + SYNC_CHUNK).map((r) => r.id))));
  const circles = [];
  for (let i = 0; i < gs.length; i += 50) circles.push(...(await circleRows(env, gs.slice(i, i + 50).map((r) => r.id))));
  const r = await call(env, "sync", { people, homes, circles }, { full: true });
  if (r?.ok) console.log(`accounts sync people=${people.length} homes=${homes.length} circles=${circles.length}`);
  return r;
}
