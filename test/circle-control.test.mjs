// Who decides who's in a circle: co-admins, asking before adding people, households asking the admin, Ask to join
// on for new circles, and whoever runs Hints overriding all of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

// Alexis runs Hints (the first person) and Holiday Crew and Fam Squad. Richie & Emily are a household in Holiday
// Crew; Richie is in Fam Squad on his own. Richie also runs Emily's Family, with Linda in it.
function setup() {
  const w = world();
  const crew = w.circle("Holiday Crew");
  const alexis = w.person("Alexis", { circle: crew });
  const richie = w.person("Richie", { circle: crew });
  const emily = w.person("Emily", { circle: crew });
  const olivia = w.person("Olivia", { circle: crew });
  const grandma = w.person("Grandma", { circle: crew, managedBy: alexis });
  w.household([richie, emily]);
  const fam = w.circle("Fam Squad");
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", fam, alexis.id, "2026-01-02T00:00:00.000Z");
  w.run("UPDATE groups SET created_by = ? WHERE id = ?", alexis.id, fam);
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", fam, richie.id, "2026-01-02T00:00:00.000Z");
  const ef = w.circle("Emily's Family");
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", ef, richie.id, "2026-01-03T00:00:00.000Z");
  w.run("UPDATE groups SET created_by = ? WHERE id = ?", richie.id, ef);
  const linda = w.person("Linda", { circle: ef });
  w.env.OWNER_ID = alexis.id;
  return { w, crew, fam, ef, alexis, richie, emily, olivia, grandma, linda };
}
const inCircle = (w, g) => w.sql("SELECT member_id FROM group_members WHERE group_id = ?", g).map((r) => r.member_id);

test("a new circle starts with Ask to join on", async () => {
  const { w, richie } = setup();
  const { group } = await w.api(richie, "POST family/start", { groupName: "Book club" });
  const g = (await w.api(richie, "GET me")).groups.find((x) => x.id === group.id);
  assert.equal(g.askToJoin, true);
});

test("co-admins: Richie makes Emily an admin, she can run it, and the last admin can't step down", async () => {
  const { w, ef, richie, emily } = setup();
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", ef, emily.id, "2026-01-04T00:00:00.000Z");
  assert.equal((await w.call(emily, "POST family/edit", { groupId: ef, name: "The Parkers" })).status, 403);
  await w.api(richie, "POST family/admin", { groupId: ef, memberId: emily.id, on: true });
  const g = (await w.api(emily, "GET me")).groups.find((x) => x.id === ef);
  assert.deepEqual(g.admins, [richie.id, emily.id]);
  await w.api(emily, "POST family/edit", { groupId: ef, name: "The Parkers" });
  // Richie steps down: Emily becomes the main admin.
  await w.api(richie, "POST family/admin", { groupId: ef, memberId: richie.id, on: false });
  assert.equal(w.sql("SELECT created_by FROM groups WHERE id = ?", ef)[0].created_by, emily.id);
  assert.equal((await w.call(richie, "POST family/edit", { groupId: ef, name: "Nope" })).status, 403);
  const last = await w.call(emily, "POST family/admin", { groupId: ef, memberId: emily.id, on: false });
  assert.equal(last.status, 409);
});

test("an admin who doesn't run Hints asks people before adding them, and can't add someone else's Grandma", async () => {
  const { w, ef, alexis, richie, olivia, grandma } = setup();
  const r = await w.api(richie, "POST family/add", { groupId: ef, memberIds: [olivia.id] });
  assert.deepEqual([r.added, r.asked], [0, 1]);
  assert.ok(!inCircle(w, ef).includes(olivia.id), "Olivia isn't in until she says yes");
  const inv = (await w.api(olivia, "GET me")).circleInvites;
  assert.equal(inv.length, 1);
  assert.equal(inv[0].by, "Richie");
  await w.api(olivia, "POST family/answer", { id: inv[0].id, accept: true });
  assert.ok(inCircle(w, ef).includes(olivia.id));
  // No thanks drops it.
  await w.api(richie, "POST family/add", { groupId: ef, memberIds: [alexis.id] });
  const a = (await w.api(alexis, "GET me")).circleInvites[0];
  await w.api(alexis, "POST family/answer", { id: a.id, accept: false });
  assert.ok(!inCircle(w, ef).includes(alexis.id));
  assert.equal((await w.api(alexis, "GET me")).circleInvites.length, 0);
  // Grandma is Alexis's to place.
  const g = await w.call(richie, "POST family/add", { groupId: ef, memberIds: [grandma.id] });
  assert.equal(g.status, 403);
  assert.match(g.body.error, /Only Alexis/);
});

test("whoever runs Hints adds people straight in, Grandma included", async () => {
  const { w, fam, alexis, olivia, grandma } = setup();
  const r = await w.api(alexis, "POST family/add", { groupId: fam, memberIds: [olivia.id, grandma.id] });
  assert.deepEqual([r.added, r.asked], [2, 0]);
  for (const p of [olivia, grandma]) assert.ok(inCircle(w, fam).includes(p.id));
});

test("bringing your household into a circle you don't run asks its admin", async () => {
  const { w, fam, alexis, richie, emily } = setup();
  const r = await w.api(richie, "POST household/circle", { groupId: fam, on: true });
  assert.deepEqual(r.asked, ["Emily"]);
  assert.ok(!inCircle(w, fam).includes(emily.id), "Emily waits");
  const g = (await w.api(alexis, "GET me")).groups.find((x) => x.id === fam);
  assert.deepEqual(g.requests.map((x) => x.name), ["Emily"]);
  await w.api(alexis, "POST family/request", { groupId: fam, memberId: emily.id, allow: true });
  assert.ok(inCircle(w, fam).includes(emily.id));
});

test("in a circle you run, the household switch works right away", async () => {
  const { w, ef, richie, emily } = setup();
  const r = await w.api(richie, "POST household/circle", { groupId: ef, on: true });
  assert.equal(r.asked, undefined);
  assert.ok(inCircle(w, ef).includes(emily.id));
});
