// Knowing when something breaks: GET health, and failed hourly jobs landing in Settings > Inbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNTS_OFF, world } from "./harness.mjs";
import { runSchedule } from "../src/wishlist.js";
import worker from "../src/worker.js";

const quietly = async (fn) => {
  const real = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = real; }
};
const problems = (w) => w.sql("SELECT body FROM reports WHERE kind = 'error' ORDER BY body").map((r) => r.body);

test("health: never run, then ok, then late", async () => {
  const w = world();
  assert.deepEqual((await w.call(null, "GET health")).body, { ok: true, schedule: "never" });
  await runSchedule(w.env);
  assert.deepEqual((await w.call(null, "GET health")).body, { ok: true, schedule: "ok" });
  w.run("UPDATE app_keys SET value = ? WHERE name = 'schedule_ran'", new Date(Date.now() - 4 * 3_600_000).toISOString());
  const late = await w.call(null, "GET health");
  assert.equal(late.status, 503);
  assert.deepEqual(late.body, { ok: false, schedule: "late" });
});

test("health fails when the database can't be read", async () => {
  const w = world();
  w.db.exec("DROP TABLE app_keys");
  assert.equal((await quietly(() => w.call(null, "GET health"))).status, 500);
});

test("a nightly job that fails is in the Inbox, and the rest still run", async () => {
  const w = world();
  w.db.exec("DROP TABLE feed");
  w.env.PUSH_DEV_HOUR = "3";
  await quietly(() => runSchedule(w.env));
  const list = problems(w);
  assert.equal(list.length, 1);
  assert.match(list[0], /^Hourly run, feed cleanup: /);
  assert.equal((await w.call(null, "GET health")).body.schedule, "ok");
});

test("Accounts not answering the nightly copy is in the Inbox", { skip: ACCOUNTS_OFF }, async () => {
  const w = world();
  w.accounts.down = true;
  w.env.PUSH_DEV_HOUR = "3";
  await quietly(() => runSchedule(w.env));
  assert.match(problems(w).join("\n"), /^Hourly run, Accounts copy: /);
});

test("a share page that breaks answers politely, and the Inbox entry leaves out the private link", async () => {
  const w = world();
  w.db.exec("DROP TABLE gift_cards");
  const p = w.person("Mom");
  w.run("UPDATE members SET share_token = 'secretlinksecretlink1234' WHERE id = ?", p.id);
  const jobs = [];
  const res = await quietly(() => worker.fetch(new Request("https://hints.test/s/secretlinksecretlink1234"), w.env, { waitUntil: (j) => jobs.push(j) }));
  await Promise.all(jobs);
  assert.equal(res.status, 500);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  const [row] = w.sql("SELECT body, detail FROM reports");
  assert.match(row.body, /^Page: /);
  assert.doesNotMatch(`${row.body}${row.detail}`, /secretlink/);
});

test("lots of wrong PINs across the app reaches whoever runs Hints", async () => {
  const w = world();
  const owner = w.person("Alexis", { circle: w.circle() });
  const { checkPin } = await import("../src/lib/members.js");
  const { LIMITS } = await import("../src/limits.js");
  w.run("INSERT INTO push_subs (endpoint, member_id, device_token, p256dh, auth, created_at) VALUES ('https://push.invalid/1', ?, ?, 'a', 'b', '2026-01-01')", owner.id, owner.token);
  const hour = Math.floor(Date.now() / 3_600_000) * 3600;
  for (const b of [hour, hour + 3600]) w.run("INSERT INTO rate_limits (key, bucket, count) VALUES ('pinmiss:all@3600', ?, ?)", b, LIMITS.pinMissesPerHour - 1);
  const logged = [];
  const real = console.error;
  console.error = (...a) => logged.push(a.map((x) => x?.message || String(x)).join(" "));
  try {
    await assert.rejects(checkPin(w.env, new Request("https://hints.test/"), { id: owner.id, pin_hash: "nope" }, "1234"), /Wrong PIN/);
  } finally { console.error = real; }
  // The made-up phone's keys aren't real, so the send itself fails, which shows it got as far as the owner's phone.
  assert.ok(logged.some((l) => l.startsWith("push ")), logged.join("\n"));
  assert.ok(!logged.some((l) => l.startsWith("pin warn")), logged.join("\n"));
});
