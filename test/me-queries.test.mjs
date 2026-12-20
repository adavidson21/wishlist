// GET me is the app's main load. Its database work must not grow with how many circles you're in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

async function statementsFor(circleCount) {
  const w = world();
  w.person("Owner"); // whoever runs Hints gets one more statement (the Inbox count), so it's someone else
  const circles = Array.from({ length: circleCount }, (_, i) => w.circle(`Circle ${i}`));
  const me = w.person("Me", { circles });
  for (const c of circles) for (let i = 0; i < 3; i++) w.person(`P${i}`, { circle: c });
  const prepare = w.env.DB.prepare.bind(w.env.DB);
  let n = 0;
  w.env.DB.prepare = (sql) => { n++; return prepare(sql); };
  const r = await w.api(me, "GET me");
  assert.equal(r.groups.length, circleCount);
  return n;
}

test("GET me runs the same number of statements for 1 circle or 6", async () => {
  assert.equal(await statementsFor(6), await statementsFor(1));
});

test("GET me shows each circle's admins, and picks a new main admin when the old one left", async () => {
  const w = world();
  const a = w.circle("A"), b = w.circle("B");
  const ana = w.person("Ana", { circles: [a, b] });
  const ben = w.person("Ben", { circles: [a, b] });
  const cal = w.person("Cal", { circle: b });
  w.run("INSERT INTO group_admins (group_id, member_id, added_at) VALUES (?, ?, ?)", a, ben.id, "2026-01-01");
  // Ana made B, then left it.
  w.run("DELETE FROM group_members WHERE group_id = ? AND member_id = ?", b, ana.id);
  const me = await w.api(cal, "GET me");
  assert.deepEqual(me.groups.find((g) => g.id === b).admins, [ben.id]);
  const mine = await w.api(ben, "GET me");
  assert.deepEqual(mine.groups.find((g) => g.id === a).admins, [ana.id, ben.id]);
  assert.equal(mine.groups.find((g) => g.id === b).createdBy, ben.id);
});
