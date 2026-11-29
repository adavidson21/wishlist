// Group gifts have a buyer: the starter, who can hand it off, marks it bought, and checks people off as paid back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, xmasCode } from "./harness.mjs";

const X = xmasCode();

function family() {
  const w = world();
  const c = w.circle("Family");
  const mom = w.person("Mom", { circle: c });
  const alexis = w.person("Alexis", { circle: c });
  const ben = w.person("Ben", { circle: c });
  const cora = w.person("Cora", { circle: c });
  const pan = w.item(mom, "Dutch oven", 12000);
  return { w, mom, alexis, ben, cora, pan };
}
const chip = (w, who, pan, price) => w.api(who, "POST claim", { itemId: pan, on: true, chipIn: true, price, occasion: X });
const groupOf = async (w, who, mom, pan) => (await w.api(who, "GET list", { member: mom.id })).items.find((i) => i.id === pan).gift.group;
const spent = async (w, who, mom) => (await w.api(who, "GET tracker")).people.find((p) => p.id === mom.id)
  .occasions.find((o) => o.code === X).purchases.reduce((n, x) => n + x.spent_cents, 0);

test("the starter is the buyer, and only people in the group see shares and the pay handle", async () => {
  const { w, mom, alexis, ben, cora, pan } = family();
  await w.api(alexis, "POST me/pay", { app: "venmo", handle: "@alexis-d" });
  await chip(w, alexis, pan, "");
  await chip(w, ben, pan, 40);
  const g = await groupOf(w, ben, mom, pan);
  assert.equal(g.buyer.name, "Alexis");
  assert.equal(g.buyer.mine, false);
  assert.equal(g.bought, false);
  assert.deepEqual(g.pay, { app: "venmo", handle: "alexis-d" });
  assert.equal(g.people.find((p) => p.mine).share_cents, 4000);
  // Cora isn't in it: she sees who's buying, but no shares, ids or pay handle.
  const seen = await groupOf(w, cora, mom, pan);
  assert.equal(seen.buyer.name, "Alexis");
  assert.equal(seen.pay, undefined);
  assert.ok(seen.people.every((p) => p.share_cents === undefined && p.id === undefined && p.paid === undefined));
  // Mom never sees any of it.
  assert.ok(!JSON.stringify(await w.api(mom, "GET list", { member: mom.id })).includes("alexis-d"));
});

test("the buyer's budget counts what's left of the price, everyone else only their share", async () => {
  const { w, mom, alexis, ben, pan } = family();
  await chip(w, alexis, pan, "");
  await chip(w, ben, pan, 40);
  assert.equal(await spent(w, alexis, mom), 8000);
  assert.equal(await spent(w, ben, mom), 4000);
  // Marking it bought with what it really cost moves the buyer's share.
  await w.api(alexis, "POST group/bought", { itemId: pan, on: true, total: 100 });
  assert.equal(await spent(w, alexis, mom), 6000);
  assert.equal((await groupOf(w, ben, mom, pan)).bought, true);
});

test("only the buyer can mark it bought, check people off, or hand it off", async () => {
  const { w, mom, alexis, ben, cora, pan } = family();
  await chip(w, alexis, pan, "");
  await chip(w, ben, pan, 40);
  await chip(w, cora, pan, 30);
  for (const [key, b] of [["POST group/bought", { on: true }], ["POST group/paid", { memberId: cora.id, on: true }], ["POST group/buyer", { to: cora.id }]]) {
    assert.equal((await w.call(ben, key, { itemId: pan, ...b })).status, 403, key);
  }
  await w.api(alexis, "POST group/paid", { itemId: pan, memberId: ben.id, on: true });
  const g = await groupOf(w, alexis, mom, pan);
  assert.equal(g.people.find((p) => p.name === "Ben").paid, true);
  assert.equal(g.people.find((p) => p.name === "Cora").paid, false);
});

test("handing it off moves the buyer, but not once it's bought", async () => {
  const { w, mom, alexis, ben, pan } = family();
  await chip(w, alexis, pan, "");
  await chip(w, ben, pan, 40);
  await w.api(alexis, "POST group/buyer", { itemId: pan, to: ben.id });
  assert.equal((await groupOf(w, alexis, mom, pan)).buyer.name, "Ben");
  await w.api(ben, "POST group/bought", { itemId: pan, on: true });
  assert.equal((await w.call(ben, "POST group/buyer", { itemId: pan, to: alexis.id })).status, 400);
  // The buyer can't walk away from a gift they bought while others are still in it.
  assert.equal((await w.call(ben, "POST claim", { itemId: pan, on: false })).status, 400);
});

test("when the buyer leaves before buying, the next person in takes over", async () => {
  const { w, mom, alexis, ben, cora, pan } = family();
  await chip(w, alexis, pan, "");
  await chip(w, ben, pan, 40);
  await chip(w, cora, pan, 30);
  await w.api(alexis, "POST claim", { itemId: pan, on: false });
  const g = await groupOf(w, cora, mom, pan);
  assert.equal(g.buyer.name, "Ben");
  assert.equal(g.people.filter((p) => p.buyer).length, 1);
});

test("a group gift started before buyers existed treats the starter as the buyer", async () => {
  const { w, mom, alexis, ben, pan } = family();
  const t = Date.now();
  w.run("INSERT INTO claims (item_id, season, buyer_id, created_at, chip_in) VALUES (?, ?, ?, ?, 1)", pan, X, alexis.id, new Date(t).toISOString());
  w.run("INSERT INTO claims (item_id, season, buyer_id, created_at, chip_in, price_cents) VALUES (?, ?, ?, ?, 1, 4000)", pan, X, ben.id, new Date(t + 1000).toISOString());
  assert.equal((await groupOf(w, ben, mom, pan)).buyer.name, "Alexis");
  await w.api(alexis, "POST group/bought", { itemId: pan, on: true });
  assert.equal(w.sql("SELECT lead FROM claims WHERE buyer_id = ?", alexis.id)[0].lead, 1);
});

test("pay handles are checked and can be cleared", async () => {
  const { w, alexis } = family();
  assert.equal((await w.call(alexis, "POST me/pay", { app: "zelle", handle: "x" })).status, 400);
  assert.equal((await w.call(alexis, "POST me/pay", { app: "venmo", handle: "a b/c" })).status, 400);
  assert.deepEqual((await w.api(alexis, "POST me/pay", { app: "cashapp", handle: "$Lexi" })).pay, { app: "cashapp", handle: "Lexi" });
  assert.equal((await w.api(alexis, "POST me/pay", { handle: "" })).pay, null);
});
