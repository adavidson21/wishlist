// The owner's dashboard can organize everyone (owner/manage) and shows each person's ID number (#12) and profile
// (owner/profile). Owner only, after the PIN, like the rest of the dashboard.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));

async function setup() {
  const w = await world();
  worlds.push(w);
  const A = await w.start("Alexis", "1111", "Fam"); // first to join: runs Hints
  const fam = (await A.api("me")).groups[0];
  const M = await w.join(fam.code, "Mike", "2222");
  const S = await w.join(fam.code, "Sam", "3333");
  const Z = await w.start("Zoe", "4444", "Elsewhere");
  const other = (await Z.api("me")).groups[0];
  await A.api("owner/unlock", { pin: "1111" });
  const dash = () => A.api("owner/dashboard");
  const manage = (b) => A.api("owner/manage", b);
  return { w, A, M, S, Z, fam: fam.id, other: other.id, dash, manage };
}

test("everyone gets an ID number in the order they joined, never reused", async () => {
  const { w, A, M, S, Z, fam, dash } = await setup();
  const d = await dash();
  const num = (id) => d.people.find((p) => p.id === id).num;
  assert.deepEqual([A, M, S, Z].map((P) => num(P.id)), [1, 2, 3, 4]);
  await A.api("owner/delete", { memberId: Z.id });
  const code = (await A.api("me")).groups.find((g) => g.id === fam).code;
  const N = await w.join(code, "Nina", "5555");
  const after = await dash();
  assert.equal(after.people.find((p) => p.id === N.id).num, 5, "Zoe's #4 isn't handed out again");
  const prof = await A.api(`owner/profile?member=${M.id}`);
  assert.equal(prof.num, 2);
  assert.deepEqual(prof.circles.map((c) => c.name), ["Fam"]);
});

test("only the owner, and only after the PIN", async () => {
  const { A, M, S, fam } = await setup();
  assert.equal((await M.raw("owner/manage", { action: "circle", memberId: S.id, groupId: fam, on: false })).status, 404);
  assert.equal((await M.raw(`owner/profile?member=${S.id}`)).status, 404);
  await A.api("owner/lock", {});
  assert.equal((await A.raw("owner/manage", { action: "circleName", groupId: fam, name: "X" })).status, 403);
});

test("put people in circles and take them out, from any circle", async () => {
  const { A, M, Z, fam, other, manage } = await setup();
  await manage({ action: "circle", memberId: M.id, groupId: other, on: true });
  assert.ok((await Z.api("me")).groups.length === 1);
  const zoeSees = await Z.api(`list?member=${M.id}`).then(() => true, () => false);
  assert.ok(zoeSees, "Zoe now shares a circle with Mike");
  await manage({ action: "circle", memberId: M.id, groupId: other, on: false });
  assert.equal((await Z.raw(`list?member=${M.id}`)).status >= 400, true);
  // Renaming the circle and making Mike its main admin.
  await manage({ action: "circleName", groupId: fam, name: "Davidsons" });
  await manage({ action: "circleAdmin", groupId: fam, memberId: M.id, on: "main" });
  const c = (await A.api("owner/dashboard")).circles.find((x) => x.id === fam);
  assert.equal(c.name, "Davidsons");
  assert.deepEqual(c.admins, [M.id, A.id], "the old admin stays a co-admin");
});

test("households: new, move, out, and a whole household into a circle", async () => {
  const { M, S, Z, other, manage, dash, A } = await setup();
  const { householdId: hh } = await manage({ action: "household", memberId: M.id, householdId: "new" });
  await manage({ action: "household", memberId: S.id, householdId: hh });
  let d = await dash();
  const h = d.households.find((x) => x.id === hh);
  assert.deepEqual(h.people.sort(), [M.id, S.id].sort());
  assert.equal(h.name, "Mike & Sam");
  await manage({ action: "householdName", householdId: hh, name: "The Js" });
  await manage({ action: "householdCircle", householdId: hh, groupId: other, on: true });
  d = await dash();
  const zc = d.circles.find((c) => c.id === other);
  assert.ok(zc.members.some((m) => m.id === S.id && !m.direct), "Sam is in Zoe's circle through the household");
  // Taking just Sam out of the circle isn't possible while the household is in it.
  assert.equal((await A.raw("owner/manage", { action: "circle", memberId: S.id, groupId: other, on: false })).status, 409);
  // Sam leaves the household: drops the circle he was only in through it.
  await manage({ action: "household", memberId: S.id, householdId: null });
  d = await dash();
  assert.ok(!d.circles.find((c) => c.id === other).members.some((m) => m.id === S.id));
  assert.equal(d.people.find((p) => p.id === S.id).householdId, null);
  const prof = await A.api(`owner/profile?member=${M.id}`);
  assert.equal(prof.household.name, "The Js");
  assert.deepEqual(prof.circles.map((c) => [c.name, c.viaHousehold]).sort(), [["Elsewhere", true], ["Fam", false]]);
  void Z;
});

test("rename checks for a same-name clash; hand a looked-after list to someone else", async () => {
  const { A, M, S, fam, manage } = await setup();
  assert.equal((await A.raw("owner/manage", { action: "rename", memberId: S.id, first: "Mike", last: "" })).status, 409);
  await manage({ action: "rename", memberId: S.id, first: "Sammy", last: "Lee" });
  assert.equal((await A.api(`owner/profile?member=${S.id}`)).name, "Sammy Lee");
  const kid = (await M.api("managed/add", { name: "Kendall", groupIds: [fam], joinHousehold: false })).id;
  await manage({ action: "manager", memberId: kid, toId: S.id });
  const prof = await A.api(`owner/profile?member=${kid}`);
  assert.equal(prof.lookedAfterBy.id, S.id);
  assert.equal((await A.raw("owner/manage", { action: "manager", memberId: S.id, toId: M.id })).status, 400, "Sam signs in himself");
});
