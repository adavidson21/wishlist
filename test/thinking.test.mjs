// "Thinking about it" on someone else's wish (POST claim/thinking, src/lib/thinking.js): other shoppers see it, the
// owner never does, and it doesn't take the wish.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

function family() {
  const w = world();
  const c = w.circle();
  const [mom, ann, bob] = ["Mom", "Ann", "Bob"].map((n) => w.person(n, { circle: c }));
  return { w, c, mom, ann, bob, item: w.item(mom, "Mascara") };
}
const seen = async (w, who, owner, item) => (await w.api(who, "GET list", { member: owner.id })).items.find((i) => i.id === item).thinking;
const think = (w, who, itemId, on = true) => w.call(who, "POST claim/thinking", { itemId, on });

test("other shoppers see who's thinking about it, and the owner never does", async () => {
  const { w, mom, ann, bob, item } = family();
  assert.equal((await think(w, ann, item)).status, 200);
  assert.equal((await think(w, ann, item)).status, 200, "twice is fine");
  assert.deepEqual(await seen(w, ann, mom, item), { mine: true, names: [] });
  assert.deepEqual(await seen(w, bob, mom, item), { mine: false, names: ["Ann"] });
  assert.ok(!JSON.stringify(await w.api(mom, "GET list")).includes("thinking"));
  await think(w, ann, item, false);
  assert.equal(await seen(w, bob, mom, item), undefined);
});

test("anyone can still get it, and getting it yourself clears yours", async () => {
  const { w, mom, ann, bob, item } = family();
  await think(w, ann, item);
  await think(w, bob, item);
  await w.api(bob, "POST claim", { itemId: item, on: true });
  assert.deepEqual(await seen(w, ann, mom, item), { mine: true, names: [] }, "Bob's is a mark now");
  assert.equal((await think(w, bob, item)).status, 400, "already getting it");
});

test("not on your own wish, or one you can't see, with the same answer", async () => {
  const { w, mom, item } = family();
  const stranger = w.person("Zed", { circle: w.circle("Other") });
  assert.equal((await think(w, mom, item)).status, 404);
  assert.equal((await think(w, stranger, item)).status, 404);
  assert.equal(w.sql("SELECT 1 FROM wish_thinking").length, 0);
});

test("it stops showing after 60 days, and removing the wish removes it", async () => {
  const { w, mom, ann, bob, item } = family();
  await think(w, ann, item);
  w.run("UPDATE wish_thinking SET created_at = ?", new Date(Date.now() - 61 * 86400000).toISOString());
  assert.equal(await seen(w, bob, mom, item), undefined);
  await think(w, ann, item);
  assert.deepEqual(await seen(w, bob, mom, item), { mine: false, names: ["Ann"] }, "tapping again starts over");
  await w.api(mom, "POST item/remove", { id: item });
  assert.equal(w.sql("SELECT 1 FROM wish_thinking").length, 0);
});

test("with purchases hidden on a list you look after, you only see your own", async () => {
  const { w, c, ann, bob } = family();
  const kid = w.person("Kid", { circle: c, managedBy: ann });
  const toy = w.item(kid, "Toy");
  await think(w, bob, toy);
  assert.equal(await seen(w, ann, kid, toy), undefined);
  await think(w, ann, toy);
  assert.deepEqual(await seen(w, ann, kid, toy), { mine: true, names: [] });
});

test("Gifts lists what you're thinking about, until someone gets it", async () => {
  const { w, c, mom, ann, bob, item } = family();
  const list = async (who) => (await w.api(who, "GET tracker")).thinking.map((i) => i.id);
  await think(w, ann, item);
  const [row] = (await w.api(ann, "GET tracker")).thinking;
  assert.equal(row.subject_id, mom.id);
  assert.deepEqual(row.gift, { quantity: 1 });
  assert.deepEqual(await list(bob), [], "only yours");
  assert.deepEqual(await list(mom), []);
  await w.api(bob, "POST claim", { itemId: item, on: true });
  assert.deepEqual(await list(ann), [], "taken");
  // One that wants several stays while some are left.
  const mugs = w.item(mom, "Mugs");
  w.run("UPDATE items SET quantity = 2 WHERE id = ?", mugs);
  await think(w, ann, mugs);
  await w.api(bob, "POST claim", { itemId: mugs, on: true });
  assert.deepEqual(await list(ann), [mugs]);
  w.run("UPDATE wish_thinking SET created_at = ?", new Date(Date.now() - 61 * 86400000).toISOString());
  assert.deepEqual(await list(ann), [], "after 60 days");
  // A list where purchases are hidden from you isn't here, so a wish leaving can't give one away.
  const kid = w.person("Kid", { circle: c, managedBy: ann });
  const toy = w.item(kid, "Toy");
  await think(w, ann, toy);
  assert.deepEqual(await list(ann), []);
});
