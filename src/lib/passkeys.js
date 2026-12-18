// Passkeys (docs/FEATURES.md, migration 0049).
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { fail, newToken, now } from "./core.js";

// ---------- passkeys (docs/FEATURES.md, migration 0049) ----------
// Sign in with Face ID or a fingerprint. The passkey lives in iCloud Keychain or Google Password Manager, so a new
// phone has it, which is how a solo person who lost their sign-in link and phone gets back in. Passkey sign-in
// skips the PIN (it's stronger than one). The relying party is whichever Hints domain the page is on.
export const b64u = {
  from: (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  to: (str) => Uint8Array.from(atob(String(str).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
};
export const passkeyLabel = (req) => {
  const ua = req.headers.get("user-agent") || "";
  return /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac"
    : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Computer" : "This device";
};
// The passkey's site (relying party) and the page origin to expect: this Worker's own host. (Local testing:
// `wrangler dev --local-upstream localhost:8787`, or wrangler hands the Worker the production hostname.)
export function rpOf(env, req) {
  const url = new URL(req.url);
  return { id: url.hostname, origin: url.origin };
}
export async function newChallenge(env, challenge, memberId = null) {
  const id = newToken();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM passkey_challenges WHERE expires < ?").bind(now()),
    env.DB.prepare("INSERT INTO passkey_challenges (id, challenge, member_id, expires) VALUES (?, ?, ?, ?)")
      .bind(id, challenge, memberId, new Date(Date.now() + 5 * 60_000).toISOString()),
  ]);
  return id;
}
// Uses up a challenge (one try each). Must belong to memberId (null when signing in).
export async function takeChallenge(env, id, memberId = null) {
  const row = await env.DB.prepare("DELETE FROM passkey_challenges WHERE id = ? RETURNING challenge, member_id, expires").bind(String(id || "")).first();
  if (!row || row.expires < now() || (row.member_id || null) !== memberId) fail(400, "That took too long. Try again.");
  return row.challenge;
}
export async function passkeysOf(env, memberId) {
  const { results } = await env.DB.prepare("SELECT id, label, created_at, last_used FROM passkeys WHERE member_id = ? ORDER BY created_at").bind(memberId).all();
  return results.map((r) => ({ id: r.id, label: r.label, createdAt: r.created_at, lastUsed: r.last_used }));
}
