// API routes: Notifications settings and seen markers.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { LIMITS as ABUSE } from "../limits.js";
import { vapidKeys, pushEndpointOk } from "../push.js";
import { fail, now, rateLimit, today } from "../lib/core.js";
import { auth, body } from "../lib/members.js";
import { NOTIFY_KINDS, notifyPrefs, pushTo } from "../lib/notify.js";

export default {


  // The app's public key, for pushManager.subscribe({ applicationServerKey }).
  async "GET push/key"(req, env) {
    await auth(req, env);
    return { key: (await vapidKeys(env)).pub };
  },

  // Turn notifications on for this device. subscription: PushSubscription.toJSON(). Tied to this sign-in
  // (device token): signing out or being signed out ends it. The app also calls this on every start to keep it current.
  async "POST push/subscribe"(req, env) {
    const me = await auth(req, env);
    const { subscription: sub } = await body(req);
    const endpoint = String(sub?.endpoint || "");
    const p256dh = String(sub?.keys?.p256dh || ""), key = String(sub?.keys?.auth || "");
    if (!pushEndpointOk(endpoint, env) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(key)) fail(400, "That browser's notifications didn't work.");
    await env.DB.prepare(
      `INSERT INTO push_subs (endpoint, member_id, p256dh, auth, created_at, device_token) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth,
         device_token = excluded.device_token`,
    ).bind(endpoint, me.id, p256dh, key, now(), me.token).run();
    // Keep the newest few devices per person.
    await env.DB.prepare(
      "DELETE FROM push_subs WHERE member_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE member_id = ?1 ORDER BY created_at DESC LIMIT ?2)",
    ).bind(me.id, ABUSE.pushSubsPerMember).run();
    return { ok: true };
  },

  async "POST push/unsubscribe"(req, env) {
    const me = await auth(req, env);
    const { endpoint } = await body(req);
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND member_id = ?").bind(String(endpoint || ""), me.id).run();
    return { ok: true };
  },

  // Which kinds you want: { wishes, birthdays, groupGifts } (absent = unchanged).
  async "POST push/prefs"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const row = await env.DB.prepare("SELECT notify FROM members WHERE id = ?").bind(me.id).first();
    const prefs = notifyPrefs(row?.notify);
    for (const k of [...NOTIFY_KINDS, "chatText"]) if (b[k] !== undefined) prefs[k] = !!b[k];
    await env.DB.prepare("UPDATE members SET notify = ? WHERE id = ?").bind(JSON.stringify(prefs), me.id).run();
    return { notify: prefs };
  },

  // A test notification to every device you turned on.
  async "POST push/test"(req, env) {
    const me = await auth(req, env);
    await rateLimit(env, `pushtest:${me.id}`, ABUSE.pushTestPerMember);
    const sent = await pushTo(env, me.id, { title: "Notifications are on 🎁", body: "You'll hear about new wishes, birthdays and group gifts here.", url: "/#mine", tag: "test" }, { anyTime: true });
    if (!sent) fail(502, "That didn't go through. Turn notifications off and on again on this device.");
    return { sent };
  },

  // The "N new" badges: { ownerId, count } after opening someone's list, or { seen: { ownerId: count } } to copy
  // what a device remembered from before this was on the server (merge: only fills people with no count yet).
  // Only people you share a circle with.
  async "POST seen"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const entries = b.seen && typeof b.seen === "object" ? Object.entries(b.seen).slice(0, 300) : [[b.ownerId, b.count]];
    const onConflict = b.seen && b.merge ? "DO NOTHING" : "DO UPDATE SET seen_count = excluded.seen_count, seen_at = excluded.seen_at";
    const t = now();
    const rows = entries
      .filter(([id, n]) => typeof id === "string" && id && id !== me.id && Number.isInteger(n) && n >= 0 && n < 100000)
      .map(([id, n]) => env.DB.prepare(
        `INSERT INTO list_seen (viewer_id, owner_id, seen_count, seen_at)
         SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?1 AND y.member_id = ?2)
         ON CONFLICT (viewer_id, owner_id) ${onConflict}`,
      ).bind(me.id, id, n, t));
    if (rows.length) await env.DB.batch(rows);
    return { ok: true };
  },

  // "Looks good" on the yearly "Your list hasn't changed since last year" card: hides it on every device and
  // skips that year's reminder notification.
  async "POST stale/ok"(req, env) {
    const me = await auth(req, env);
    await env.DB.prepare("UPDATE members SET stale_ok_year = ? WHERE id = ?").bind(Math.floor(today() / 10000), me.id).run();
    return { ok: true };
  },
};
