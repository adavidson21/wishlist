// Problems and notes for whoever runs Hints, and helpers for the owner dashboard.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { fail, newId, now, today } from "./core.js";
import { sha256, surpriseModes } from "./looked-after.js";
import { auth } from "./members.js";
import { deliver, onceOnly } from "./notify.js";

// ---------- problems and notes for whoever runs Hints ----------
// The owner is OWNER_ID (wrangler.jsonc vars) when it's set, otherwise the first person who ever joined (whoever
// set Hints up). Only they get notes, the problem list (Settings > Inbox) and the morning "problems" notification.
// Once OWNER_ID is set it's the only answer: if that person is gone (or the id is mistyped) there's no owner,
// rather than the next oldest person quietly getting owner tools.
export async function appOwner(env) {
  if (env.OWNER_ID) {
    return (await env.DB.prepare("SELECT id, name FROM members WHERE id = ?").bind(String(env.OWNER_ID)).first()) || null;
  }
  return env.DB.prepare("SELECT id, name FROM members WHERE managed_by IS NULL ORDER BY created_at, id LIMIT 1").first();
}
export async function ownerOnly(env, me) {
  if ((await appOwner(env))?.id !== me.id) fail(404, "Not found.");
}
// ---------- Dashboard (owner only): helpers for the owner/* dashboard routes ----------
export const DASH_MINUTES = 30;
// SQL: wish `i` is on its owner's list right now (published, not removed, received or held after an occasion).
// One held in secret (held_secret) counts as on it, so the numbers never hint that it was bought.
export const DASH_LISTED = "i.draft = 0 AND i.removed_at IS NULL AND i.received_at IS NULL AND (i.held_season IS NULL OR i.held_secret = 1)";
// The unlock is kept per device (app_keys "dash:" + hash of its token), so a PIN typed on one computer opens nothing else.
export const dashKey = async (token) => `dash:${(await sha256(`dash:${token}`)).slice(0, 40)}`;
export async function dashboardAuth(req, env) {
  const me = await auth(req, env);
  await ownerOnly(env, me);
  const row = await env.DB.prepare("SELECT value FROM app_keys WHERE name = ?").bind(await dashKey(me.token)).first();
  if (!row || row.value < now()) fail(403, "Enter your PIN to open the dashboard.", { locked: true });
  return { me, until: row.value };
}
// ID numbers (#12, migration 0065) for anyone who doesn't have one yet, in the order they joined. The counter in
// app_keys only goes up, so a deleted person's number is never given to someone else.
export async function memberNums(env) {
  const { results } = await env.DB.prepare("SELECT id FROM members WHERE num IS NULL ORDER BY created_at, rowid").all();
  if (!results.length) return;
  const row = await env.DB.prepare("SELECT value FROM app_keys WHERE name = 'member_num'").first();
  const base = Math.max(Number(row?.value) || 0, (await env.DB.prepare("SELECT COALESCE(MAX(num), 0) AS n FROM members").first()).n);
  await env.DB.batch([
    ...results.map((r, k) => env.DB.prepare("UPDATE members SET num = ? WHERE id = ? AND num IS NULL").bind(base + k + 1, r.id)),
    env.DB.prepare("INSERT INTO app_keys (name, value) VALUES ('member_num', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(String(base + results.length)),
  ]);
}
// People the owner shares a circle with: the only lists where the app already shows them marks. Not someone they
// look after with purchases hidden (surpriseModes "hide").
export async function dashSeen(env, meId) {
  const [{ results }, modes] = await Promise.all([
    env.DB.prepare("SELECT DISTINCT y.member_id FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?").bind(meId).all(),
    surpriseModes(env, meId),
  ]);
  return new Set(results.map((r) => r.member_id).filter((id) => modes.get(id) !== "hide"));
}
// Whether the dashboard shows "taken" for this person's list: never your own, and only for people you can see.
export const dashMarks = (memberId, meId, seen) => memberId !== meId && seen.has(memberId);
export const clip = (v, n) => String(v ?? "").slice(0, n);
// Saves a problem the app or the API ran into. The same message from the same place is one row with a count,
// and a repeat reopens it if it was marked done. Never form contents: just the message, where, and the browser.
export async function recordProblem(env, { where, message, detail = null, memberId = null }) {
  const msg = clip(message, 300).trim() || "Unknown problem";
  const sig = `e:${(await sha256(`${where}|${msg}`)).slice(0, 32)}`;
  const t = now();
  await env.DB.prepare(
    `INSERT INTO reports (id, kind, member_id, body, detail, sig, count, created_at, last_at) VALUES (?, 'error', ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT (sig) DO UPDATE SET count = reports.count + 1, last_at = excluded.last_at, detail = excluded.detail,
       member_id = COALESCE(excluded.member_id, reports.member_id), done_at = NULL`,
  ).bind(newId(), memberId, `${where}: ${msg}`, detail ? clip(detail, 4000) : null, sig, t, t).run();
}
// Browser and app version lines for a report (no IP address).
export const reportContext = (req, b) => [
  b.page && `Page: ${clip(b.page, 200)}`,
  b.version && `App version: ${clip(b.version, 80)}`,
  `Browser: ${clip(req.headers.get("user-agent"), 300)}`,
].filter(Boolean).join("\n");
// Morning run: one notification to the owner when problems came up in the last day (once a day).
export async function problemPing(env, budget) {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE kind = 'error' AND done_at IS NULL AND last_at > ?").bind(since).first();
  if (!row?.n || budget.left <= 0) return 0;
  const owner = await appOwner(env);
  if (!owner || !(await onceOnly(env, `problems:${today()}`))) return 0;
  return deliver(env, owner.id, {
    title: `Hints ran into ${row.n === 1 ? "a problem" : `${row.n} problems`}`,
    body: "Tap to see what happened.", url: "/#settings/inbox", tag: "problems",
  }, budget);
}
