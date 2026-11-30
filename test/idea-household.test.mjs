// Gift ideas are seen by the author's household by default (migration 0059 hh_share). Never by the person they're for,
// never by someone looked after in the household, and "Just me" (household: false) keeps one to yourself.
import test from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

function family() {
  const w = world();
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const mike = w.person("Mike", { circle: c });
  const kendall = w.person("Kendall", { circle: c });
  const sam = w.person("Sam", { circle: c });
  const kid = w.person("Ella", { circle: c, managedBy: alexis });
  w.household([alexis, mike, kid]);
  return { w, alexis, mike, kendall, sam, kid };
}
const ideaTitles = (r) => [...(r.suggestions || []), ...(r.myIdeas || [])].map((i) => i.title);

test("Idea household: on by default, Mike sees and can get Alexis's idea for Kendall, Kendall and Sam don't", async () => {
  const { w, alexis, mike, kendall, sam } = family();
  const { id } = await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Pottery class" });
  assert.equal(w.sql("SELECT hh_share FROM private_ideas WHERE id = ?", id)[0].hh_share, 1);

  const m = await w.api(mike, "GET list", { member: kendall.id });
  assert.deepEqual(m.suggestions.map((i) => i.title), ["Pottery class"]);
  assert.equal(m.suggestions[0].household, true);
  assert.equal(m.suggestions[0].author_name, "Alexis");
  assert.deepEqual(ideaTitles(await w.api(sam, "GET list", { member: kendall.id })), []);
  // Mike's Budget lists it with his ideas.
  const t = await w.api(mike, "GET tracker");
  assert.deepEqual(t.people.find((p) => p.id === kendall.id).ideas.map((i) => [i.title, i.mine]), [["Pottery class", false]]);
  // Kendall never sees it, even on her own list.
  const own = await w.call(kendall, "GET list", { member: kendall.id });
  assert.ok(!JSON.stringify(own.body).includes("Pottery"));
  // Mike can get it; he can't edit it.
  await w.api(mike, "POST idea/claim", { ideaId: id, on: true });
  assert.equal(w.sql("SELECT buyer_id FROM idea_claims WHERE idea_id = ?", id)[0].buyer_id, mike.id);
  assert.equal((await w.call(mike, "POST idea/save", { id, title: "Changed" })).status, 404);
});

test("Idea household: Just me keeps it from the household; editing without the flag leaves it alone", async () => {
  const { w, alexis, mike, kendall } = family();
  const { id } = await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Secret necklace", household: false });
  assert.deepEqual(ideaTitles(await w.api(mike, "GET list", { member: kendall.id })), []);
  assert.equal((await w.call(mike, "POST idea/claim", { ideaId: id, on: true })).status, 404);
  const t = await w.api(mike, "GET tracker");
  assert.deepEqual(t.people.find((p) => p.id === kendall.id).ideas, []);
  await w.api(alexis, "POST idea/save", { id, title: "Secret necklace!" });
  assert.equal(w.sql("SELECT hh_share FROM private_ideas WHERE id = ?", id)[0].hh_share, 0);
  await w.api(alexis, "POST idea/save", { id, title: "Necklace", household: true });
  assert.deepEqual(ideaTitles(await w.api(mike, "GET list", { member: kendall.id })), ["Necklace"]);
});

test("Idea household: an idea for a household mate is seen by the rest of the household, never by them", async () => {
  const { w, alexis, mike, kendall } = family();
  const j = w.person("Jo", { circle: w.sql("SELECT group_id FROM group_members WHERE member_id = ?", alexis.id)[0].group_id });
  w.run("UPDATE members SET household_id = (SELECT household_id FROM members WHERE id = ?) WHERE id = ?", alexis.id, j.id);
  await w.api(alexis, "POST idea/save", { subjectId: mike.id, title: "Fishing reel" });
  assert.deepEqual(ideaTitles(await w.api(j, "GET list", { member: mike.id })), ["Fishing reel"]);
  const own = await w.call(mike, "GET list", { member: mike.id });
  assert.ok(!JSON.stringify(own.body).includes("Fishing reel"));
  void kendall;
});

test("Idea household: a private person of Alexis's (not shared with the household) stays private", async () => {
  const { w, alexis, mike } = family();
  const teacher = (await w.api(alexis, "POST managed/add", { name: "Ms. Lee", justMe: true })).id;
  await w.api(alexis, "POST idea/save", { subjectId: teacher, title: "Mug" });
  const t = await w.api(mike, "GET tracker");
  assert.ok(!JSON.stringify(t).includes("Mug"));
  assert.notEqual((await w.call(mike, "GET list", { member: teacher })).status, 200);
});
