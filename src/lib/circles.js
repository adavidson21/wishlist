// Circles: admins and co-admins, starting solo, join codes and invite link previews (inviteInfo).
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { ipOf, LIMITS as ABUSE } from "../limits.js";
import { LIMITS, fail, hashPin, lastNameOf, newId, newJoinCode, newMemberAllowed, now, rateLimit, text } from "./core.js";
import { newLinkToken, sha256 } from "./looked-after.js";
import { pinValue, signIn } from "./members.js";

// Each circle has one admin (groups.created_by): renames it, sets its photo, manages its households and can
// hand admin to someone else. If the admin is no longer in the circle (left, or dropped with a household),
// it passes to whoever has been in it longest. Returns the admin's member id, or null for an empty circle.
export async function adminOf(env, groupId) {
  const row = await env.DB.prepare(
    `SELECT g.created_by AS admin, EXISTS (SELECT 1 FROM group_members WHERE group_id = g.id AND member_id = g.created_by) AS inIt
       FROM groups g WHERE g.id = ?`,
  ).bind(groupId).first();
  if (!row) return null;
  if (row.admin && row.inIt) return row.admin;
  // Never someone who doesn't use the app (a managed person).
  const next = await env.DB.prepare(
    `SELECT gm.member_id FROM group_members gm JOIN members m ON m.id = gm.member_id
      WHERE gm.group_id = ? AND m.managed_by IS NULL ORDER BY gm.direct DESC, gm.joined_at, gm.member_id LIMIT 1`,
  ).bind(groupId).first();
  const id = next?.member_id || null;
  if (id) await env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(id, groupId).run();
  return id;
}
// Co-admins (migration 0054): besides the main admin (adminOf), anyone in group_admins who's still in the circle.
export async function isAdmin(env, groupId, meId) {
  if (!meId || !groupId) return false;
  if ((await adminOf(env, groupId)) === meId) return true;
  return !!(await env.DB.prepare(
    "SELECT 1 FROM group_admins a JOIN group_members gm ON gm.group_id = a.group_id AND gm.member_id = a.member_id WHERE a.group_id = ? AND a.member_id = ?",
  ).bind(groupId, meId).first());
}
// Everyone who runs a circle, main admin first.
export async function adminIds(env, groupId) {
  const main = await adminOf(env, groupId);
  const { results } = await env.DB.prepare(
    "SELECT a.member_id FROM group_admins a JOIN group_members gm ON gm.group_id = a.group_id AND gm.member_id = a.member_id WHERE a.group_id = ? ORDER BY a.added_at",
  ).bind(groupId).all();
  return [...new Set([main, ...results.map((r) => r.member_id)].filter(Boolean))];
}

// adminOf + adminIds for many circles at once: two statements however many circles (GET me). Map of circle id to
// { main, ids }. A circle whose main admin left goes through adminOf, which picks and saves the next one.
export async function adminsFor(env, groupIds) {
  const out = new Map();
  if (!groupIds.length) return out;
  const marks = groupIds.map(() => "?").join(",");
  const [{ results: mains }, { results: co }] = await Promise.all([
    env.DB.prepare(
      `SELECT g.id, g.created_by AS admin, EXISTS (SELECT 1 FROM group_members WHERE group_id = g.id AND member_id = g.created_by) AS inIt
         FROM groups g WHERE g.id IN (${marks})`,
    ).bind(...groupIds).all(),
    env.DB.prepare(
      `SELECT a.group_id, a.member_id FROM group_admins a JOIN group_members gm ON gm.group_id = a.group_id AND gm.member_id = a.member_id
        WHERE a.group_id IN (${marks}) ORDER BY a.added_at`,
    ).bind(...groupIds).all(),
  ]);
  for (const g of mains) {
    const main = g.admin && g.inIt ? g.admin : await adminOf(env, g.id);
    const ids = [main, ...co.filter((r) => r.group_id === g.id).map((r) => r.member_id)];
    out.set(g.id, { main, ids: [...new Set(ids.filter(Boolean))] });
  }
  return out;
}

// Signs out (on every device) someone who's in no circle and waiting on no request: there's nothing to show them.
// Just you, no circle (POST start without a circle name). Your personal sign-in link is made right away (link
// + PIN is how you get back in on a new phone until you're in a circle).
export async function startSolo(req, env, b) {
  const name = text(b.name, LIMITS.name, "Your first name", true);
  const lastName = lastNameOf(b.lastName);
  const pin = pinValue(b.pin);
  if (!pin) fail(428, "Pick a 4-digit PIN. You'll use it to sign in on a new phone.");
  await rateLimit(env, `start:ip:${ipOf(req)}`, ABUSE.startPerIp, "Too many new lists from here today. Try again tomorrow.");
  await newMemberAllowed(env, req);
  const id = newId();
  const link = newLinkToken();
  await env.DB.prepare("INSERT INTO members (id, name, last_name, pin_hash, claim_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, name, lastName, await hashPin(env, id, pin), await sha256(link), now()).run();
  return { token: await signIn(env, id), link };
}

export async function newUniqueJoinCode(env) {
  for (let i = 0; i < 5; i++) {
    const c = newJoinCode();
    if (!(await env.DB.prepare("SELECT 1 FROM groups WHERE join_code = ?").bind(c).first())) return c;
  }
  fail(500, "Couldn't make an invite code. Try again.");
}

export async function groupByCode(env, code) {
  const c = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!c) fail(400, "Enter your invite code.");
  const group = await env.DB.prepare("SELECT id, name, join_code, ask_to_join, link_claims FROM groups WHERE join_code = ?").bind(c).first();
  if (!group) fail(404, "No circle found with that code. Check it and try again.");
  return group;
}

// For invite links (/join/CODE?from=memberId): the family's name and, if `from` is someone in that
// family, their name. Null when the code doesn't match a family. Used by the lookup API and by
// src/worker.js for the link preview (Open Graph tags).
export async function inviteInfo(env, code, fromId) {
  const c = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!c || !env.DB) return null;
  const group = await env.DB.prepare("SELECT id, name FROM groups WHERE join_code = ?").bind(c).first();
  if (!group) return null;
  let inviter = null;
  if (fromId) {
    const row = await env.DB.prepare(
      "SELECT m.name FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.id = ?",
    )
      .bind(group.id, String(fromId))
      .first();
    inviter = row?.name || null;
  }
  return { group, inviter };
}
