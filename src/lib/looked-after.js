// People someone looks after (lists set up for people not on Hints): who may manage them, surprise modes, personal links, whose list a write is for.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { isAdmin } from "./circles.js";
import { fail, now, randomString } from "./core.js";
import { householdOf } from "./households.js";
import { sharesGroup } from "./members.js";
import { appOwner } from "./owner.js";

// ---------- people someone looks after ----------
// A managed person (members.managed_by, migration 0023) doesn't use the app: a kid, or a grandparent. Whoever
// added them manages them, and so does anyone in the same household as them, and the admin of any circle
// they're in (so handing admin to someone else hands over the people who haven't joined yet too). Managers edit
// their list and profile. Whoever added them and their household shop for them too, so other people's purchases
// stay hidden from them unless they opt in (surpriseModes); a circle admin outside the household sees marks as usual. Nobody can sign in as them until a manager hands the list over (managed/release) or they
// open their personal invite link (claim).
export async function canManage(env, meId, memberId) {
  if (!memberId || memberId === meId) return false;
  const row = await env.DB.prepare("SELECT managed_by, household_id FROM members WHERE id = ?").bind(String(memberId)).first();
  if (!row?.managed_by) return false;
  if (row.managed_by === meId) return true;
  if (row.household_id && (await householdOf(env, meId)) === row.household_id) return true;
  const { results } = await env.DB.prepare(
    "SELECT a.group_id FROM group_members a JOIN group_members b ON b.group_id = a.group_id WHERE a.member_id = ? AND b.member_id = ?",
  ).bind(String(memberId), meId).all();
  for (const r of results) if ((await isAdmin(env, r.group_id, meId))) return true;
  return false;
}
// Surprises for the people who look after someone (migration 0054). For each person you look after as their manager
// or as someone in their household (not people only you shop for, who never see anything): "hide" (default) means
// you see none of other people's purchases for them; "peek" means you chose "Show what's been bought" and see what's
// taken, never who took it. Your own purchases always show. Map of member id -> "hide" | "peek".
export async function surpriseModes(env, meId) {
  const { results } = await env.DB.prepare(
    `SELECT m.id, EXISTS (SELECT 1 FROM purchase_peeks p WHERE p.viewer_id = ?1 AND p.subject_id = m.id) AS peek FROM members m
      WHERE m.managed_by IS NOT NULL AND m.just_me = 0 AND m.id != ?1
        AND (m.managed_by = ?1 OR (m.household_id IS NOT NULL AND m.household_id = (SELECT household_id FROM members WHERE id = ?1)))`,
  ).bind(meId).all();
  return new Map(results.map((r) => [r.id, r.peek ? "peek" : "hide"]));
}
const SOMEONE = "Someone";
// Claim or idea rows (buyer_id, buyer_name) as a viewer with this surprise mode sees them.
export function surpriseRows(rows, mode, meId) {
  if (!mode) return rows;
  if (mode === "hide") return rows.filter((r) => !r.buyer_id || r.buyer_id === meId);
  return rows.map((r) => (r.buyer_id && r.buyer_id !== meId ? { ...r, buyer_name: SOMEONE } : r));
}
// One idea row joined with its claim: someone else's claim is dropped ("hide") or nameless ("peek").
export function surpriseIdea(r, mode, meId) {
  if (!mode || !r.buyer_id || r.buyer_id === meId) return r;
  return mode === "hide" ? { ...r, buyer_id: null, buyer_name: null, paid_cents: null, claim_season: null } : { ...r, buyer_name: SOMEONE };
}
export async function sha256(textValue) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(textValue)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
// The person a personal link is for, or 404. A personal link is reusable: the first time it hands a list someone
// set up over to them, and after that it signs them in again on a new phone (asking for their PIN if they set
// one). It works until a new link replaces it or it's turned off. claim_expires is only set on links made before
// links became reusable (they still expire).
export async function claimFor(env, token) {
  const tk = String(token || "");
  if (!/^[A-Za-z0-9]{20,64}$/.test(tk)) fail(404, "That link didn't work.");
  const row = await env.DB.prepare(
    "SELECT id, name, managed_by, claim_expires, pin_hash, pin_cleared_at FROM members WHERE claim_hash = ?",
  ).bind(await sha256(tk)).first();
  if (!row || (row.claim_expires && row.claim_expires < now())) fail(404, "That link isn't active anymore. Ask for a new one.");
  return row;
}
export const newLinkToken = () => randomString(24, "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789");
// Whose list or profile a write is for: yours, or (as: id) someone you look after.
export async function ownerFor(env, me, as) {
  if (!as || as === me.id) return me.id;
  if (!(await canManage(env, me.id, as))) fail(403, "You can only change lists you look after.");
  return String(as);
}

// Whoever runs Hints (appOwner) can tidy up a wish on the list of anyone they share a circle with: fix the name,
// photo, link, price and the other details (fix: true on item/save, existing wishes only). Unlike canManage it
// shows nothing more than they already see (no marks), and it can't add, remove, publish, link or re-pick
// Top pick or how many. The person can change it back like any of their own edits.
export async function fixerFor(env, me, as) {
  const who = String(as || "");
  if (!who || who === me.id || (await appOwner(env))?.id !== me.id || !(await sharesGroup(env, me.id, who))) {
    fail(403, "You can only change lists you look after.");
  }
  return who;
}
