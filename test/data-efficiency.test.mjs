// Database work the app skips when there's nothing to do (D1 bills every row read and written): rate-limit counts
// only when a store or Gemini is really asked, chat polls with nothing new, and the hourly wish digest on a quiet hour.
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

test("a chat poll with nothing new writes nothing", async () => {
  const w = world();
  const c = w.circle();
  const ann = w.person("Ann", { circle: c });
  const bea = w.person("Bea", { circle: c });
  w.person("Cy", { circle: c });
  const first = await w.api(ann, "GET chat", { member: bea.id, group: c });
  w.run("DELETE FROM chat_reads");
  const poll = await w.api(ann, "GET chat", { member: bea.id, group: c, after: first.now });
  assert.deepEqual(poll.messages, []);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM chat_reads")[0].n, 0);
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
