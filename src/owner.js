// Accounts as the owner of circles, households and people (wave 3, accounts repo docs/circles-contract.md).
//
// Switch: ACCOUNTS_OWNER = "on" (wrangler.jsonc var) AND Accounts on (ACCOUNTS_MODE "on" plus the binding,
// src/accounts.js accountsOn). Anything else = off, and nothing in this file runs: Hints changes its own circles
// and copies them to Accounts exactly as before.
//
// With it on:
//   - Write-through (src/wishlist.js `owned`): every circle and household change asks Accounts first and only
//     changes Hints' own tables once Accounts says yes, so all of Hints' SQL keeps working on its own copy.
//   - Pull (here): Accounts keeps a change log. At most once a minute (from a request) and every hour (cron),
//     Hints reads what changed since last time (changesSince) and refreshes those circles, households and people
//     from world() into its own tables.
//   - Only people who joined Hints (world `apps` has 'hints') are ever copied in, so nobody else shows up or can
//     sign in. Someone signed in elsewhere who hasn't joined sees "Join Hints" first (session/adopt, session/join).
//   - Hints stops sending `sync` snapshots (src/accounts.js).
//
// What stays Hints only, never sent and never overwritten by a pull: people someone looks after (managed_by),
// people only you shop for (just_me), pets, nicknames, wish hiding, households of only people someone looks after,
// and everyone's name and PIN once they're in Hints.
import { ownerOn, call } from "./accounts.js";

export { ownerOn };

const SEQ = "accounts_seq";
const PULLED = "accounts_pulled_at";
// Most world() calls one pull makes. Anything past it waits for the next pull.
const WORLD_MAX = 40;
const EVERY_MS = 60_000;

const now = () => new Date().toISOString();
const readKey = async (env, name) => (await env.DB.prepare("SELECT value FROM app_keys WHERE name = ?").bind(name).first())?.value ?? null;
const writeKey = (env, name, value) =>
  env.DB.prepare("INSERT INTO app_keys (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(name, String(value)).run();

// Same rule as householdLabel() in src/wishlist.js and homeLabel() in Accounts.
function autoLabel(names) {
  const first = names.map((p) => String(p || "").trim().split(/\s+/)[0]).filter(Boolean);
  if (!first.length) return "Household";
  if (first.length === 1) return `${first[0]}'s household`;
  if (first.length <= 3) return `${first.slice(0, -1).join(", ")} & ${first.at(-1)}`;
  return `${first.slice(0, 2).join(", ")} & ${first.length - 2} more`;
}

// Has this person joined Hints? world() people carry `apps`.
export const joinedHints = (p) => Array.isArray(p?.apps) && p.apps.includes("hints");

// From a request: pulls if the last pull was over a minute ago. Claiming the minute is one write, so two
// requests at once never both pull.
export async function pullIfDue(env) {
  if (!ownerOn(env)) return null;
  const t = now();
  const r = await env.DB.prepare(
    "INSERT INTO app_keys (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value WHERE app_keys.value < ?",
  ).bind(PULLED, t, new Date(Date.now() - EVERY_MS).toISOString()).run();
  if (!r.meta?.changes) return null;
  return pull(env);
}

// Reads the change log from where it stopped and refreshes whatever it names. Never throws.
// -> { seq, people, more } or null (off, or Accounts unreachable).
export async function pull(env) {
  if (!ownerOn(env)) return null;
  try {
    const from = Number(await readKey(env, SEQ)) || 0;
    const r = await call(env, "changesSince", from);
    if (!r?.ok) return null;
    const changes = Array.isArray(r.changes) ? r.changes : [];
    const want = new Set();
    let last = from, stopped = false;
    for (const c of changes) {
      const add = await targetsOf(env, c);
      const fresh = add.filter((id) => !want.has(id));
      if (want.size && want.size + fresh.length > WORLD_MAX) { stopped = true; break; }
      for (const id of fresh) want.add(id);
      last = Math.max(last, Number(c.seq) || 0);
    }
    if (!stopped) last = Math.max(last, Number(r.seq) || 0);
    await refresh(env, [...want]);
    if (last !== from) await writeKey(env, SEQ, last);
    return { seq: last, people: want.size, more: stopped || !!r.more };
  } catch (err) {
    console.error("accounts pull", err);
    return null;
  }
}

// Whose world() shows what a change touched: who did it, who it was about, and for a circle or household
// someone in Hints who is in it (their world has the whole circle and every household in it).
async function targetsOf(env, c) {
  // Contract field names (camelCase); the table's own names also work.
  const circleId = c.circleId ?? c.circle_id, homeId = c.homeId ?? c.home_id, personId = c.personId ?? c.person_id;
  const ids = new Set([c.actor, personId].filter(Boolean).map(String));
  if (circleId) {
    const row = await env.DB.prepare(
      `SELECT gm.member_id FROM group_members gm JOIN members m ON m.id = gm.member_id
        WHERE gm.group_id = ? AND m.managed_by IS NULL AND m.just_me = 0 ORDER BY gm.joined_at LIMIT 1`,
    ).bind(String(circleId)).first();
    if (row) ids.add(row.member_id);
  }
  if (homeId) {
    const { results } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ? AND managed_by IS NULL AND just_me = 0 LIMIT 5")
      .bind(String(homeId)).all();
    for (const r of results) ids.add(r.id);
  }
  return [...ids];
}

// Copies these people's worlds (their circles, everyone in them, their households) into Hints' tables.
// Exported for session/join (copy someone in right after they join) and the tests.
export async function refresh(env, personIds) {
  if (!ownerOn(env) || !personIds.length) return;
  const circles = new Map(), people = new Map(), homes = new Map(), inCircles = new Map();
  for (const id of personIds) {
    const w = await call(env, "world", id);
    if (!w?.ok || !w.me) continue;
    for (const c of w.circles || []) circles.set(c.id, c);
    for (const p of Object.values(w.people || {})) people.set(p.id, p);
    for (const h of Object.values(w.homes || {})) homes.set(h.id, h);
    inCircles.set(id, new Set((w.circles || []).map((c) => c.id)));
  }
  if (!people.size) return;
  const t = now();
  const ids = [...people.keys()];
  const { results: localRows } = await env.DB.prepare(
    `SELECT id, managed_by, just_me, household_id FROM members WHERE id IN (${ids.map(() => "?").join(",")})`,
  ).bind(...ids).all();
  const local = new Map(localRows.map((r) => [r.id, r]));
  // App people Hints copies: already in Hints and not someone looked after or only-you, or new and joined Hints.
  const appPerson = (id) => {
    const l = local.get(id);
    return l ? !l.managed_by && !l.just_me : joinedHints(people.get(id)) && !people.get(id).managed;
  };

  // 1. Households of the people being copied (before people, who point at them).
  const rows = [];
  const homeIds = new Set(ids.filter(appPerson).map((id) => people.get(id).homeId).filter(Boolean));
  for (const hid of homeIds) {
    const h = homes.get(hid);
    if (!h) continue;
    const names = (h.memberIds || []).map((m) => people.get(m)?.name).filter(Boolean);
    const named = h.name && h.name !== autoLabel(names) ? h.name : null;
    rows.push(env.DB.prepare(
      "INSERT INTO households (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name",
    ).bind(hid, named, t));
  }

  // 2. People. A new one gets a members row (no PIN yet: Hints asks them to pick one). Someone already in Hints
  // only gets their household from Accounts: their name and PIN are changed in Hints.
  for (const id of ids) {
    if (!appPerson(id)) continue;
    const p = people.get(id);
    const hid = p.homeId && homes.has(p.homeId) ? p.homeId : null;
    if (!local.has(id)) {
      rows.push(env.DB.prepare("INSERT INTO members (id, name, last_name, household_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING")
        .bind(id, p.name, p.lastName || null, hid, t));
    } else if ((local.get(id).household_id || null) !== hid) {
      rows.push(env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(hid, id));
    }
  }

  // 3. Circles: the row, who's in it (app people only; people someone looks after stay as Hints has them) and its admins.
  for (const c of circles.values()) {
    const admins = (c.adminIds || []).filter(appPerson);
    const code = c.code ? String(c.code).toUpperCase() : null;
    rows.push(env.DB.prepare(
      `INSERT INTO groups (id, name, join_code, created_at, created_by, link_claims, ask_to_join) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, created_by = COALESCE(excluded.created_by, groups.created_by),
         ask_to_join = CASE WHEN ?7 THEN excluded.ask_to_join ELSE groups.ask_to_join END`,
    ).bind(c.id, c.name, code || `~${c.id}`, t, admins[0] || null, c.askToJoin ? 1 : 0, c.askToJoin === undefined ? 0 : 1));
    // A readable code Accounts shared (an admin's world) that no other circle in Hints uses.
    if (code) rows.push(env.DB.prepare("UPDATE groups SET join_code = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM groups WHERE join_code = ?1 AND id != ?2)").bind(code, c.id));
    const members = (c.members || []).filter((m) => appPerson(m.id));
    for (const m of members) {
      rows.push(env.DB.prepare(
        "INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, ?) ON CONFLICT (group_id, member_id) DO UPDATE SET direct = excluded.direct",
      ).bind(c.id, m.id, t, m.direct ? 1 : 0));
    }
    const keep = JSON.stringify(members.map((m) => m.id));
    rows.push(...dropApp(env, c.id, `member_id NOT IN (SELECT value FROM json_each(?))`, keep));
    rows.push(
      env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id NOT IN (SELECT value FROM json_each(?))").bind(c.id, JSON.stringify(admins.slice(1))),
      ...admins.slice(1).map((a) => env.DB.prepare("INSERT INTO group_admins (group_id, member_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(c.id, a, admins[0], t)),
    );
  }

  // 4. Circles a person whose world was read is no longer in (they left or were taken out).
  for (const [id, keep] of inCircles) {
    if (!appPerson(id)) continue;
    const { results } = await env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(id).all();
    for (const r of results) {
      if (keep.has(r.group_id)) continue;
      rows.push(
        env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(r.group_id, id),
        env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(r.group_id, id),
        env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(r.group_id, id),
      );
    }
  }
  if (rows.length) await env.DB.batch(rows);
}

// Statements that take app people matching `where` out of circle `groupId` (people someone looks after stay).
function dropApp(env, groupId, where, arg) {
  const who = `SELECT gm.member_id FROM group_members gm JOIN members m ON m.id = gm.member_id
                WHERE gm.group_id = ?1 AND m.managed_by IS NULL AND m.just_me = 0 AND gm.${where.replace("?", "?2")}`;
  return [
    env.DB.prepare(`DELETE FROM item_hidden WHERE group_id = ?1 AND item_id IN (SELECT id FROM items WHERE owner_id IN (${who}))`).bind(groupId, arg),
    env.DB.prepare(`DELETE FROM group_admins WHERE group_id = ?1 AND member_id IN (${who})`).bind(groupId, arg),
    env.DB.prepare(`DELETE FROM group_members WHERE group_id = ?1 AND member_id IN (${who})`).bind(groupId, arg),
  ];
}
