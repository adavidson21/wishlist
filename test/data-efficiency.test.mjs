// Database work the app skips when there's nothing to do (D1 bills every row read and written): rate-limit counts
// only when a store or Gemini is really asked, and the hourly wish digest on a quiet hour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { runSchedule } from "../src/wishlist.js";

const counts = (w) => w.sql("SELECT COUNT(*) AS n FROM rate_limits")[0].n;

test("background lookups with a saved answer don't count against limits (no database write)", async () => {
  const w = world();
  const c = w.circle();
  const ann = w.person("Ann", { circle: c });
  const bea = w.person("Bea", { circle: c });
  const i = w.item(bea, "Scarf", null);
  w.run("UPDATE items SET url = 'https://example.com/scarf', price_est_cents = 3000, image_checked_at = ?, price_checked_at = ? WHERE id = ?",
    new Date().toISOString(), new Date().toISOString(), i);
  const before = counts(w);
  assert.equal((await w.api(ann, "POST estimate", { kind: "item", id: i })).price_est, 3000);
  await w.api(ann, "POST image", { kind: "item", id: i });
  // Nothing of Ann's to refresh: no count either.
  assert.deepEqual(await w.api(ann, "POST refresh", {}), { checked: 0, updated: 0, remaining: 0 });
  assert.equal(counts(w), before);
});

test("the nightly run deletes chat messages and feed posts older than six months and keeps newer ones", async () => {
  // The chat and the activity feed are gone from the app; the privacy page promises what's left goes too.
  const w = world();
  const c = w.circle();
  const ann = w.person("Ann", { circle: c }), bea = w.person("Bea", { circle: c });
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  for (const [id, days] of [["old", 200], ["new", 100]]) {
    w.run("INSERT INTO chat_messages (id, group_id, subject_id, author_id, body, created_at) VALUES (?, ?, ?, ?, 'hi', ?)", id, c, bea.id, ann.id, ago(days));
    w.run("INSERT INTO feed (id, kind, actor_id, created_at, updated_at) VALUES (?, 'post', ?, ?, ?)", id, ann.id, ago(days), ago(days));
  }
  await runSchedule({ ...w.env, PUSH_DEV_HOUR: "3" });
  assert.deepEqual(w.sql("SELECT id FROM chat_messages").map((r) => r.id), ["new"]);
  assert.deepEqual(w.sql("SELECT id FROM feed").map((r) => r.id), ["new"]);
});

test("the wish digest leaves its cursor alone on an hour with no new wishes, and moves it once there are", async () => {
  const w = world();
  const c = w.circle();
  w.person("Ann", { circle: c });
  const bea = w.person("Bea", { circle: c });
  const cursor = () => w.sql("SELECT value FROM app_keys WHERE name = 'wishes_cursor'")[0]?.value;
  const env = { ...w.env, PUSH_DEV_HOUR: "14" };
  await runSchedule(env); // first run starts the cursor
  const start = cursor();
  assert.ok(start);
  await new Promise((r) => setTimeout(r, 5));
  await runSchedule(env);
  assert.equal(cursor(), start, "quiet hour: nothing written");
  const i = w.item(bea, "Mug");
  w.run("UPDATE items SET created_at = ? WHERE id = ?", new Date().toISOString(), i);
  await new Promise((r) => setTimeout(r, 5));
  await runSchedule(env);
  assert.ok(cursor() > start, "new wishes: the digest runs and moves on");
});

test("a wish still getting its name doesn't count as new for circles; once the refresh names it, it does", async () => {
  const w = world();
  const c = w.circle();
  w.person("Ann", { circle: c });
  const bea = w.person("Bea", { circle: c });
  const cursor = () => w.sql("SELECT value FROM app_keys WHERE name = 'wishes_cursor'")[0]?.value;
  const env = { ...w.env, PUSH_DEV_HOUR: "14" };
  await runSchedule(env);
  const start = cursor();
  await new Promise((r) => setTimeout(r, 5));
  const { id } = await w.api(bea, "POST item/save", { title: "Slow thing", url: "https://shop.invalid/slow-thing", publish: true, unfilled: true, nameGuess: true });
  const row = () => w.sql("SELECT details_v, created_at FROM items WHERE id = ?", id)[0];
  assert.equal(row().details_v, -1);
  assert.equal((await w.api(bea, "GET list")).items.find((i) => i.id === id).filling, true);
  await runSchedule(env);
  assert.equal(cursor(), start, "no name yet: nobody is told");
  const saved = row().created_at;
  await new Promise((r) => setTimeout(r, 5));
  await w.api(bea, "POST refresh", {});
  assert.equal(row().details_v, 1);
  assert.ok(row().created_at > saved, "counts as new from now");
  await new Promise((r) => setTimeout(r, 5));
  await runSchedule(env);
  assert.ok(cursor() > start, "now the digest picks it up");
});
