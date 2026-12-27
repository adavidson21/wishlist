// API route: health, for the outside check (.github/workflows/uptime.yml) and the check after each release (deploy.yml).
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { json } from "../gemini.js";
import { RAN_KEY } from "../lib/notify.js";

// The run is hourly, so this many hours without one finishing means it's stuck.
const LATE_HOURS = 3;

export default {
  // Is Hints up, can it read the database, and is the hourly run still finishing? 200 when all is well, 503 when the
  // run is late, 500 when the database can't be read (handle). No sign-in, one row read, nothing about anyone.
  // schedule: "ok", "late", or "never" (it hasn't finished once yet: a new database, or a preview, which has no hourly run).
  async "GET health"(req, env) {
    const row = await env.DB.prepare("SELECT value FROM app_keys WHERE name = ?").bind(RAN_KEY).first();
    const late = !!row && Date.now() - Date.parse(row.value) > LATE_HOURS * 3_600_000;
    const res = json({ ok: !late, schedule: !row ? "never" : late ? "late" : "ok" }, late ? 503 : 200);
    res.headers.set("cache-control", "no-store");
    return res;
  },
};
