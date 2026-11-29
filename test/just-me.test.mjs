// People only you shop for (migration 0053): a teacher, the bus driver, coworkers. In no circle; your household only if you share them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, xmasCode } from "./harness.mjs";

function setup() {
  const w = world();
  const crew = w.circle("Holiday Crew");
  const alexis = w.person("Alexis", { circle: crew });
  const mike = w.person("Mike", { circle: crew });
  const olivia = w.person("Olivia", { circle: crew });
  w.household([alexis, mike]);
  return { w, crew, alexis, mike, olivia };
}
const trackerIds = async (w, who) => (await w.api(who, "GET tracker")).people.map((p) => p.id);
const circlesIds = async (w, who) => (await w.api(who, "GET me")).groups.flatMap((g) => g.members.map((m) => m.id));

test("someone only you shop for shows in your budget and nowhere else", async () => {
  const { w, alexis, mike, olivia } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Ms. Rivera", justMe: true });
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?", id)[0].n, 0, "in no circle");
  const mine = (await w.api(alexis, "GET tracker")).people.find((p) => p.id === id);
  assert.ok(mine && mine.justMe && mine.justMeMine && !mine.justMeShared);
  assert.ok(!(await circlesIds(w, alexis)).includes(id), "not in the Circles tab");
  for (const other of [mike, olivia]) {
    assert.ok(!(await trackerIds(w, other)).includes(id), `${other.name} doesn't see them`);
    assert.equal((await w.call(other, "GET list", { member: id })).status, 404);
  }
});

test("you can budget, plan ideas and buy for them", async () => {
  const { w, alexis } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Coworkers", justMe: true });
  await w.api(alexis, "POST budget", { subjectId: id, occasion: xmasCode(), amount: 50 });
  await w.api(alexis, "POST idea/save", { subjectId: id, title: "Candles", price: 12 });
  const p = (await w.api(alexis, "GET tracker")).people.find((x) => x.id === id);
  assert.equal(p.occasions.find((o) => o.christmas).budget_cents, 5000);
  assert.equal(p.ideas.length, 1);
});

test("sharing with your household lets them see and budget too, and only you can remove them", async () => {
  const { w, alexis, mike, olivia } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Bus driver", justMe: true, household: true });
  const forMike = (await w.api(mike, "GET tracker")).people.find((x) => x.id === id);
  assert.ok(forMike && forMike.justMeShared && !forMike.justMeMine);
  assert.ok(!(await trackerIds(w, olivia)).includes(id));
  assert.equal((await w.call(mike, "POST justme/remove", { memberId: id })).status, 404);
  await w.api(alexis, "POST justme/share", { memberId: id, on: false });
  assert.ok(!(await trackerIds(w, mike)).includes(id), "unshared");
  await w.api(alexis, "POST justme/remove", { memberId: id });
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM members WHERE id = ?", id)[0].n, 0);
});

test("they can't be invited, handed over or put in a household or circle", async () => {
  const { w, crew, alexis, mike } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Teacher", justMe: true });
  for (const [k, b] of [["POST managed/invite", { memberId: id }], ["POST managed/release", { memberId: id }],
    ["POST managed/handoff", { memberId: id, toId: mike.id }], ["POST household/add", { memberId: id }],
    ["POST family/add", { groupId: crew, memberIds: [id] }]]) {
    assert.ok((await w.call(alexis, k, b)).status >= 400, k);
  }
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?", id)[0].n, 0);
});

test("leaving your household makes them just yours again", async () => {
  const { w, alexis, mike } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Coach", justMe: true, household: true });
  await w.api(alexis, "POST household/remove", { memberId: alexis.id });
  assert.ok(!(await trackerIds(w, mike)).includes(id));
  assert.ok((await trackerIds(w, alexis)).includes(id));
});

test("someone only you shop for can move into a circle", async () => {
  const { w, crew, alexis, mike, olivia } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Grandpa", justMe: true });
  assert.equal((await w.call(mike, "POST justme/circles", { memberId: id, groupIds: [crew] })).status, 404, "only whoever added them");
  assert.equal((await w.call(alexis, "POST justme/circles", { memberId: id, groupIds: [] })).status, 400);
  await w.api(alexis, "POST justme/circles", { memberId: id, groupIds: [crew] });
  assert.ok((await circlesIds(w, olivia)).includes(id), "Olivia sees Grandpa in Holiday Crew now");
  assert.equal((await w.call(olivia, "GET list", { member: id })).status, 200);
  const row = w.sql("SELECT just_me, managed_by FROM members WHERE id = ?", id)[0];
  assert.deepEqual([row.just_me, row.managed_by], [0, alexis.id], "Alexis still looks after him");
});
