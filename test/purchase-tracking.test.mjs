// Following a gift after it's ordered (POST purchase/progress): shipped step, arrives-by day, tracking link,
// the day each step happened, and partial updates that leave the other fields alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, xmasCode } from "./harness.mjs";

const X = xmasCode();
const buyOf = async (w, who, subject) =>
  (await w.api(who, "GET tracker")).people.find((p) => p.id === subject.id).occasions.find((o) => o.code === X).purchases[0];

function setup() {
  const w = world();
  const c = w.circle("Family");
  const alexis = w.person("Alexis", { circle: c });
  const ava = w.person("Ava", { circle: c });
  const boots = w.item(ava, "Hiking boots", 12000);
  w.buy(alexis, boots, X);
  return { w, alexis, ava, boots };
}

test("shipped, arrives-by and tracking link come back on the purchase, with the day each step happened", async () => {
  const { w, alexis, ava, boots } = setup();
  let x = await buyOf(w, alexis, ava);
  assert.equal(x.status, null);
  assert.equal(x.arrivesOn, null);
  assert.equal(x.trackUrl, null);
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "shipped", arrivesOn: "2026-12-10", trackUrl: "rei.com/track/123" });
  x = await buyOf(w, alexis, ava);
  assert.equal(x.status, "shipped");
  assert.equal(x.arrivesOn, "2026-12-10");
  assert.equal(x.trackUrl, "https://rei.com/track/123");
  assert.ok(x.stageAt.shipped);
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "wrapped" });
  x = await buyOf(w, alexis, ava);
  assert.ok(x.stageAt.shipped && x.stageAt.wrapped);
  // Going back drops the later step's day.
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "home" });
  x = await buyOf(w, alexis, ava);
  assert.ok(x.stageAt.home && x.stageAt.shipped);
  assert.equal(x.stageAt.wrapped, undefined);
});

test("only the fields sent change", async () => {
  const { w, alexis, ava, boots } = setup();
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "home", stash: "Hall closet", arrivesOn: "2026-12-10" });
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "wrapped" });
  let x = await buyOf(w, alexis, ava);
  assert.equal(x.stash, "Hall closet");
  assert.equal(x.arrivesOn, "2026-12-10");
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, stash: "", arrivesOn: "" });
  x = await buyOf(w, alexis, ava);
  assert.equal(x.status, "wrapped");
  assert.equal(x.stash, null);
  assert.equal(x.arrivesOn, null);
});

test("bad values are refused", async () => {
  const { w, alexis, boots } = setup();
  await assert.rejects(w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "lost" }), /how it's going/);
  await assert.rejects(w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, arrivesOn: "next week" }), /arrive/);
  await assert.rejects(w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, trackUrl: "javascript:alert(1)" }), /link/);
  await assert.rejects(w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X }), /Nothing to change/);
});

test("the person it's for never sees tracking", async () => {
  const { w, alexis, ava, boots } = setup();
  await w.api(alexis, "POST purchase/progress", { kind: "item", id: boots, occasion: X, status: "shipped", trackUrl: "https://rei.com/t/1" });
  const t = await w.api(ava, "GET tracker");
  assert.ok(!JSON.stringify(t).includes("rei.com/t/1"));
});

test("a gift you already have (a store gift card) starts at Bought, from a planned idea or a new one", async () => {
  const { w, alexis, ava } = setup();
  // Planned: a gift card idea, then bought at the store.
  const { id: card } = await w.api(alexis, "POST idea/save", { subjectId: ava.id, title: "Target gift card", price: "25" });
  await w.api(alexis, "POST idea/claim", { ideaId: card, on: true, price: "25", occasion: X, status: "home" });
  // Logged straight from the checkout.
  await w.api(alexis, "POST idea/save", { subjectId: ava.id, title: "Starbucks gift card", price: "15", bought: true, paid: "15", occasion: X, status: "home" });
  // Ordered online: starts at Ordered as before.
  await w.api(alexis, "POST idea/save", { subjectId: ava.id, title: "Scarf", price: "30", bought: true, paid: "30", occasion: X });
  const buys = (await w.api(alexis, "GET tracker")).people.find((p) => p.id === ava.id).occasions.find((o) => o.code === X).purchases;
  const by = (t) => buys.find((x) => x.title === t);
  assert.equal(by("Target gift card").status, "home");
  assert.ok(by("Target gift card").stageAt.home);
  assert.equal(by("Starbucks gift card").status, "home");
  assert.equal(by("Scarf").status, null);
  // Anything else is treated as ordered.
  const { id: other } = await w.api(alexis, "POST idea/save", { subjectId: ava.id, title: "Mug", price: "10" });
  await w.api(alexis, "POST idea/claim", { ideaId: other, on: true, occasion: X, status: "given" });
  const mug = (await w.api(alexis, "GET tracker")).people.find((p) => p.id === ava.id).occasions.find((o) => o.code === X).purchases.find((x) => x.title === "Mug");
  assert.equal(mug.status, null);
});
