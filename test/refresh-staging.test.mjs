// Copying the live data to staging (scripts/refresh-staging.mjs): all the data comes over, no live sign-in does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { world, d1 } from "./harness.mjs";
import { load, makeSafe, swapSql } from "../scripts/refresh-staging.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const MIGRATIONS = readdirSync(new URL("../migrations/", import.meta.url)).filter((f) => f.endsWith(".sql"));
const PHOTO = `data:image/jpeg;base64,${"Ab9/".repeat(30_000)}`;

// The live app: two people in a circle, one they look after, with every kind of live credential.
function live() {
  const w = world();
  w.db.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)");
  const c = w.circle();
  const me = w.person("Alex", { circle: c });
  const bob = w.person("Bob", { circle: c });
  const kid = w.person("Kid", { circle: c, managedBy: me });
  const wish = w.item(bob, "Bob's \"big\" hat; it's 🎩\nsize M");
  w.run("UPDATE members SET created_at = '2025-01-01T00:00:00.000Z' WHERE id = ?", me.id);
  w.run("UPDATE members SET pin_hash = ?, claim_hash = ?, share_token = ?, add_key_hash = ? WHERE id = ?", sha(`wishlist:${bob.id}:1234`), sha("B".repeat(24)), "bobshare", "k", bob.id);
  w.run("UPDATE members SET claim_hash = ? WHERE id = ?", sha("K".repeat(24)), kid.id);
  w.run("UPDATE members SET pin_hash = ?, claim_hash = ? WHERE id = ?", sha(`wishlist:${me.id}:4321`), sha("M".repeat(24)), me.id);
  w.run("INSERT INTO item_photos (item_id, photo, v, updated_at) VALUES (?, ?, 'v', 't')", wish, PHOTO);
  w.run("INSERT INTO app_keys (name, value) VALUES ('vapid', 'secret')");
  w.run("INSERT INTO rate_limits (key, bucket, count) VALUES ('x', 1, 1)");
  return { w, c, me, bob, kid, wish };
}
// What D1 does with the file: one transaction with foreign keys on.
function run(db, statements) {
  db.exec("PRAGMA foreign_keys = ON; BEGIN");
  for (const s of statements) { assert.ok(Buffer.byteLength(s) < 100_000, "D1 refuses statements over 100 KB"); db.exec(s); }
  db.exec("COMMIT");
  return db;
}
// The copy as staging would have it. SQL round trip, so the live database stays as it was.
function copyOf(w) { return run(new DatabaseSync(":memory:"), swapSql(w.db, null).statements); }
const on = (w, db) => { w.env.DB = d1(db); return w; };

test("every row and photo comes over, and it replaces what staging had", () => {
  const { w, wish } = live();
  const old = live();
  old.w.item(old.bob, "Old staging wish");
  const { statements, writes } = swapSql(w.db, old.w.db);
  const db = run(old.w.db, statements);
  for (const { name } of w.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'")) {
    assert.deepEqual(db.prepare(`SELECT * FROM "${name}"`).all(), w.db.prepare(`SELECT * FROM "${name}"`).all(), name);
  }
  assert.equal(db.prepare("SELECT photo FROM item_photos WHERE item_id = ?").get(wish).photo, PHOTO);
  assert.ok(writes > 10);
  const names = (d) => d.prepare("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(names(db), names(w.db));
});

test("no live sign-in, link or circle code works on the copy, and it can't notify anyone", async () => {
  const { w, me, bob, kid } = live();
  const code = w.sql("SELECT join_code FROM groups")[0].join_code;
  const db = copyOf(w);
  const token = makeSafe(db, null);
  on(w, db);
  for (const p of [me, bob]) assert.equal((await w.call(p, "GET me")).status, 401);
  for (const t of ["B", "K", "M"]) assert.equal((await w.call(null, "POST claim/lookup", { token: t.repeat(24) })).status, 404);
  assert.equal((await w.call(null, "POST lookup", { code })).status, 404);
  const row = (id) => db.prepare("SELECT * FROM members WHERE id = ?").get(id);
  assert.equal(row(bob.id).pin_hash, "staging");
  assert.equal(row(bob.id).share_token, null);
  assert.equal(row(bob.id).add_key_hash, null);
  assert.ok(row(kid.id).claim_hash.startsWith("staging:"));
  for (const t of ["push_subs", "push_later", "passkeys"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
  assert.equal(db.prepare("SELECT 1 FROM rate_limits WHERE key = 'x'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM app_keys WHERE name = 'vapid'").get(), undefined);
  // Still shows who has signed in.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM devices WHERE member_id = ?").get(bob.id).n, 1);
  // Your new link signs you in as yourself, with your usual PIN.
  assert.equal((await w.call(null, "POST invite/claim", { token, pin: "9999" })).status, 403);
  const mine = await w.api(null, "POST invite/claim", { token, pin: "4321" });
  assert.equal(mine.name, "Alex");
});

test("your staging link, PIN and devices survive the next refresh; circle codes stay the same", async () => {
  const { w, me } = live();
  const first = copyOf(w);
  const token = makeSafe(first, null);
  first.prepare("INSERT INTO devices (token, member_id, created_at, last_seen) VALUES ('phone', ?, 'a', 'b')").run(me.id);
  first.prepare("UPDATE members SET pin_hash = ? WHERE id = ?").run(sha(`wishlist:${me.id}:7777`), me.id);
  const next = copyOf(w);
  assert.equal(makeSafe(next, first), null, "no new link");
  assert.equal(next.prepare("SELECT join_code FROM groups").get().join_code, first.prepare("SELECT join_code FROM groups").get().join_code);
  on(w, next);
  assert.equal((await w.call({ id: me.id, token: "phone" }, "GET me")).status, 200);
  assert.equal((await w.api(null, "POST invite/claim", { token, pin: "7777" })).name, "Alex");
});

test("a live PIN staging can't check means picking a new one with the link", async () => {
  const { w, me } = live();
  w.run("UPDATE members SET pin_hash = 'p1:abc' WHERE id = ?", me.id);
  const db = copyOf(w);
  const token = makeSafe(db, null);
  on(w, db);
  assert.equal((await w.call(null, "POST invite/claim", { token })).status, 428);
  assert.equal((await w.api(null, "POST invite/claim", { token, pin: "2468" })).name, "Alex");
});

test("migrations the live database doesn't have yet run on the copy", () => {
  const { w } = live();
  // Live is one migration behind: 0074_link_stats.
  w.db.exec("DROP TABLE link_stats");
  for (const f of MIGRATIONS.filter((x) => !x.startsWith("0074"))) w.run("INSERT INTO d1_migrations (name) VALUES (?)", f);
  const db = load(swapSql(w.db, null).sql, { migrate: true });
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'link_stats'").get());
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM d1_migrations").get().n, MIGRATIONS.length);
});
