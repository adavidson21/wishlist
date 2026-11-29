// Circle admins adding people from their other circles straight in (POST family/add).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

function setup() {
  const w = world();
  const crew = w.circle("Holiday Crew");
  const alexis = w.person("Alexis", { circle: crew }); // admin of both
  const richie = w.person("Richie", { circle: crew });
  const emily = w.person("Emily", { circle: crew });
  const olivia = w.person("Olivia", { circle: crew });
  const kid = w.person("Kiddo", { circle: crew, managedBy: alexis });
  w.household([richie, emily]);
  const fam = w.circle("Fam Squad");
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", fam, alexis.id, "2026-01-02T00:00:00.000Z");
  w.run("UPDATE groups SET created_by = ? WHERE id = ?", alexis.id, fam);
  return { w, crew, fam, alexis, richie, emily, olivia, kid };
}
const inCircle = (w, g) => w.sql("SELECT member_id FROM group_members WHERE group_id = ? ORDER BY member_id", g).map((r) => r.member_id);

test("the admin adds Richie without his partner, and he stays in the bigger circle", async () => {
  const { w, crew, fam, alexis, richie, emily, olivia, kid } = setup();
  const r = await w.api(alexis, "POST family/add", { groupId: fam, memberIds: [richie.id, olivia.id, kid.id] });
  assert.equal(r.added, 3);
  const now = inCircle(w, fam);
  for (const p of [alexis, richie, olivia, kid]) assert.ok(now.includes(p.id), `${p.name} in Fam Squad`);
  assert.ok(!now.includes(emily.id), "Emily isn't brought along");
  assert.equal(w.sql("SELECT direct FROM group_members WHERE group_id = ? AND member_id = ?", fam, richie.id)[0].direct, 1);
  assert.equal(inCircle(w, crew).length, 5, "Holiday Crew is untouched");
  // Richie sees Fam Squad, Emily doesn't.
  assert.ok((await w.api(richie, "GET me")).groups.some((g) => g.id === fam));
  assert.ok(!(await w.api(emily, "GET me")).groups.some((g) => g.id === fam));
});

test("only the admin can add, and only people from circles they share", async () => {
  const { w, fam, alexis, richie } = setup();
  const r = await w.call(richie, "POST family/add", { groupId: fam, memberIds: [alexis.id] });
  assert.equal(r.status, 404, "Richie isn't in Fam Squad");
  await w.api(alexis, "POST family/add", { groupId: fam, memberIds: [richie.id] });
  const notAdmin = await w.call(richie, "POST family/add", { groupId: fam, memberIds: [alexis.id] });
  assert.equal(notAdmin.status, 403);
  const other = w.circle("Book club");
  const stranger = w.person("Stranger", { circle: other });
  const s = await w.call(alexis, "POST family/add", { groupId: fam, memberIds: [stranger.id] });
  assert.equal(s.status, 404);
  assert.ok(!inCircle(w, fam).includes(stranger.id));
});

test("someone already in, or a name clash, fails without adding anyone", async () => {
  const { w, crew, fam, alexis, richie, olivia } = setup();
  await w.api(alexis, "POST family/add", { groupId: fam, memberIds: [richie.id] });
  const again = await w.call(alexis, "POST family/add", { groupId: fam, memberIds: [olivia.id, richie.id] });
  assert.equal(again.status, 409);
  assert.ok(!inCircle(w, fam).includes(olivia.id), "nothing half-done");
  const olivia2 = w.person("Olivia", { circle: crew });
  await w.api(alexis, "POST family/add", { groupId: fam, memberIds: [olivia.id] });
  const clash = await w.call(alexis, "POST family/add", { groupId: fam, memberIds: [olivia2.id] });
  assert.equal(clash.status, 409);
});

test("nobody picked is a 400", async () => {
  const { w, fam, alexis } = setup();
  assert.equal((await w.call(alexis, "POST family/add", { groupId: fam, memberIds: [] })).status, 400);
  assert.equal((await w.call(alexis, "POST family/add", { groupId: fam, memberIds: [alexis.id] })).status, 400);
});

test("a buyer's name only shows to people who share a circle with them", async () => {
  const { w, crew, alexis, richie, olivia } = setup();
  // Richie is also in a Work circle with Jen, whom Olivia and Alexis don't know.
  const work = w.circle("Work");
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 1)", work, richie.id, "2026-01-02T00:00:00.000Z");
  const jen = w.person("Jen", { circle: work });
  const wish = w.item(richie, "Headphones");
  w.buy(jen, wish);
  const seen = async (who) => (await w.api(who, "GET list", { member: richie.id })).items.find((i) => i.id === wish).claim.buyerName;
  assert.equal(await seen(olivia), "Someone in another circle", "Olivia doesn't know Jen");
  assert.equal(await seen(alexis), "Someone in another circle");
  const pat = w.person("Pat", { circles: [work, crew] });
  assert.equal(await seen(pat), "Jen", "someone in Jen's circle sees her name");
});

test("the admin adds one new person to just one circle, with no household", async () => {
  const { w, crew, fam, alexis, olivia } = setup();
  w.household([alexis, olivia]);
  const { id } = await w.api(alexis, "POST managed/add", { name: "Grandpa", groupIds: [fam], joinHousehold: false });
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", id)[0].household_id, null, "not put in Alexis's household");
  assert.ok(inCircle(w, fam).includes(id), "in Fam Squad");
  assert.ok(!inCircle(w, crew).includes(id), "not in Holiday Crew");
});
