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
//     (syncAround, in the background), and the whole lot once an hour (syncAll), which also catches anything missed.
//     Wave 3 (src/owner.js): with ACCOUNTS_OWNER on, that flips. Accounts owns them, Hints asks it first and reads
//     changes back, and these copies stop (ownerOn below).
//
// Switch: ACCOUNTS_MODE = "on" (wrangler.jsonc var) plus the ACCOUNTS service binding. Anything else = off, and Hints
// never calls Accounts. Turning it off again needs no data change: device tokens never stopped working.
const SYNC_CHUNK = 400;

export const accountsOn = (env) => !!env.ACCOUNTS && env.ACCOUNTS_MODE === "on";
// Wave 3 (src/owner.js): Accounts owns circles and households. Only with ACCOUNTS_OWNER "on" AND Accounts on.
// Then Hints stops sending sync snapshots: it asks Accounts first (write-through) and reads changes back (pull).
// ownerSwitch is the wrangler.jsonc switch alone. ownerOn also needs the switch to have been made: POST owner/adopt
// marks it in app_keys (accounts_owner = "adopted") once Accounts' adopt() said yes, and POST owner/unadopt takes the
// mark away. Until then (and after a roll back) Hints copies to Accounts the old way. The mark is read at the start of
// each request and cron run (loadOwner).
export const ownerSwitch = (env) => accountsOn(env) && env.ACCOUNTS_OWNER === "on";
const adopted = new WeakMap(); // env.DB -> true once owner/adopt ran (until owner/unadopt)
export const ownerOn = (env) => ownerSwitch(env) && adopted.get(env.DB) === true;
// Reads the mark. Switch off: no read at all.
export async function loadOwner(env) {
  if (!ownerSwitch(env)) return;
  const row = await env.DB.prepare("SELECT value FROM app_keys WHERE name = 'accounts_owner'").first();
  adopted.set(env.DB, row?.value === "adopted");
}
export async function markOwner(env, on) {
  await env.DB.prepare(on
    ? "INSERT INTO app_keys (name, value) VALUES ('accounts_owner', 'adopted') ON CONFLICT (name) DO UPDATE SET value = excluded.value"
    : "DELETE FROM app_keys WHERE name = 'accounts_owner'").run();
  adopted.set(env.DB, !!on);
}

export function readCookie(request, name = "ad_session") {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// Calls Accounts. Never throws: a problem there must never stop anything in Hints. Gives up after 3 seconds.
export async function call(env, method, ...args) {
  if (!accountsOn(env)) return null;
  try {
    const r = await Promise.race([
      env.ACCOUNTS[method](...args),
      new Promise((_, no) => setTimeout(() => no(new Error("Accounts timed out")), 3000)),
    ]);
    if (r && r.ok === false && r.status >= 500) console.error("accounts", method, r.error);
    return r;
  } catch (err) {
    console.error("accounts", method, err?.message || err);
    return null;
  }
}

const sha256 = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)))),
  (b) => b.toString(16).padStart(2, "0")).join("");
const inList = (ids) => ids.map(() => "?").join(",");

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
                        FROM members m WHERE ${SHARED} AND m.id IN (${inList(part)})`).bind(...part),
      env.DB.prepare(`SELECT member_id, group_id FROM group_members WHERE member_id IN (${inList(part)})`).bind(...part),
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
  const { results } = await env.DB.prepare(`SELECT id, name, photo_at, created_at FROM households WHERE id IN (${inList(ids)})`).bind(...ids).all();
  return results.map((h) => ({ id: h.id, name: h.name || null, photoV: h.photo_at || null, createdAt: h.created_at }));
}

// askToJoin: only for the one-time switch (POST owner/adopt), so Accounts keeps each circle's Ask to join and which
// whole households are in it (homeIds, from group_households).
async function circleRows(env, ids, { askToJoin = false } = {}) {
  if (!ids.length) return [];
  const [groups, members, admins, homes] = await env.DB.batch([
    env.DB.prepare(`SELECT id, name, join_code, photo_at, created_by, created_at, ask_to_join FROM groups WHERE id IN (${inList(ids)})`).bind(...ids),
    env.DB.prepare(`SELECT gm.group_id, gm.member_id, gm.direct, gm.joined_at FROM group_members gm JOIN members m ON m.id = gm.member_id
                     WHERE ${SHARED} AND gm.group_id IN (${inList(ids)})`).bind(...ids),
    env.DB.prepare(`SELECT group_id, member_id FROM group_admins WHERE group_id IN (${inList(ids)})`).bind(...ids),
    env.DB.prepare(`SELECT group_id, household_id FROM group_households WHERE group_id IN (${inList(ids)})`).bind(...ids),
  ]);
  return Promise.all(groups.results.map(async (g) => ({
    id: g.id, name: g.name, codeHash: await sha256(String(g.join_code).toUpperCase()), photoV: g.photo_at || null,
    createdBy: g.created_by || null, createdAt: g.created_at,
    ...(askToJoin ? { askToJoin: !!g.ask_to_join, homeIds: homes.results.filter((r) => r.group_id === g.id).map((r) => r.household_id) } : {}),
    members: members.results.filter((r) => r.group_id === g.id).map((r) => ({ personId: r.member_id, direct: r.direct ? 1 : 0, joinedAt: r.joined_at })),
    admins: admins.results.filter((r) => r.group_id === g.id).map((r) => r.member_id),
  })));
}

// After a change by (or for) someone: them, their household, every circle they're in and everyone in those circles.
export async function syncAround(env, memberId) {
  if (!accountsOn(env) || ownerOn(env) || !memberId) return null;
  try {
    const [circles, home] = await env.DB.batch([
      env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(memberId),
      env.DB.prepare("SELECT household_id FROM members WHERE id = ?").bind(memberId),
    ]);
    const circleIds = circles.results.map((r) => r.group_id);
    const homeId = home.results[0]?.household_id || null;
    const peopleIds = new Set([memberId]);
    if (circleIds.length) {
      const { results } = await env.DB.prepare(`SELECT DISTINCT member_id FROM group_members WHERE group_id IN (${inList(circleIds)})`).bind(...circleIds).all();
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
    return null;
  }
}

// Everything, once an hour. Also removes from Accounts anyone or anything Hints no longer has.
// force: the one-time switch (POST owner/adopt) sends a last full copy even with ACCOUNTS_OWNER on.
export async function syncAll(env, { force = false } = {}) {
  if (!accountsOn(env) || (ownerOn(env) && !force)) return null;
  const { results: ids } = await env.DB.prepare(`SELECT m.id FROM members m WHERE ${SHARED}`).all();
  const people = await personRows(env, ids.map((r) => r.id));
  const { results: hh } = await env.DB.prepare("SELECT id FROM households").all();
  const { results: gs } = await env.DB.prepare("SELECT id FROM groups").all();
  const homes = [];
  for (let i = 0; i < hh.length; i += SYNC_CHUNK) homes.push(...(await homeRows(env, hh.slice(i, i + SYNC_CHUNK).map((r) => r.id))));
  const circles = [];
  for (let i = 0; i < gs.length; i += 50) circles.push(...(await circleRows(env, gs.slice(i, i + 50).map((r) => r.id), { askToJoin: force })));
  const r = await call(env, "sync", { people, homes, circles }, { full: true });
  if (r?.ok) console.log(`accounts sync people=${people.length} homes=${homes.length} circles=${circles.length}`);
  return r;
}
