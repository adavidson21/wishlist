// "Got it myself" (migration 0067): a wish you bought yourself leaves everyone's list and goes to Received.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";
import { world as plainWorld } from "./harness.mjs";

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));

async function setup() {
  const w = await world();
  worlds.push(w);
  const A = await w.start("Alexis", "1111", "Fam");
  const me = await A.api("me");
  const code = me.groups[0].code;
  const M = await w.join(code, "Mike", "2222");
  const S = await w.join(code, "Sam", "3333");
  return { A, M, S, group: me.groups[0].id };
}

test("got it myself: off the list for everyone, into Received dated today, and back with Put back", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "Rain boots", price: "40", priority: "must", publish: true });
  assert.deepEqual(await A.api("item/gotself", { id }), { ok: true });
  const mine = await A.api("list");
  assert.ok(!mine.items.some((i) => i.id === id), "gone from my wish list");
  const rec = mine.received.find((r) => r.id === id);
  assert.ok(rec.self, "Received says I got it myself");
  assert.match(String(rec.season), /^20\d{6}$/, "dated with today's day code");
  assert.ok(!(await M.api(`list?member=${A.id}`)).items.some((i) => i.id === id), "gone from Mike's view");
  await assert.rejects(A.api("item/gotself", { id }), "only once");
  await A.api("item/unreceive", { id });
  const back = await A.api("list");
  assert.ok(back.items.some((i) => i.id === id), "Put back puts it on the list again");
  assert.ok(!back.received.some((r) => r.id === id));
  assert.ok((await M.api(`list?member=${A.id}`)).items.some((i) => i.id === id && !i.removed), "and the circle sees it again");
});

test("a Maybe wish can be got too; someone else's wish can't", async () => {
  const { A, M } = await setup();
  const { id: maybe } = await A.api("item/save", { title: "Socks" });
  await A.api("item/gotself", { id: maybe });
  assert.ok((await A.api("list")).received.some((r) => r.id === maybe && r.self));
  const { id: hers } = await A.api("item/save", { title: "Lamp", publish: true });
  await assert.rejects(M.api("item/gotself", { id: hers }), "not Mike's to mark");
  assert.ok((await A.api("list")).items.some((i) => i.id === hers));
});

test("whoever already marked it keeps it with a note; Alexis's answer is the same either way", async () => {
  const { A, M, S } = await setup();
  const { id: marked } = await A.api("item/save", { title: "Headphones", price: "80", publish: true });
  const { id: plain } = await A.api("item/save", { title: "Mug", price: "12", publish: true });
  await S.api("claim", { itemId: marked, on: true });
  const a = await A.api("item/gotself", { id: marked });
  const b = await A.api("item/gotself", { id: plain });
  assert.deepEqual(a, b, "no hint that someone had marked it");
  const sam = (await S.api(`list?member=${A.id}`)).items.find((i) => i.id === marked);
  assert.ok(sam?.removed && sam.gotSelf && sam.claim?.mine, "Sam still sees his gift, flagged as got by Alexis");
  assert.ok(!(await M.api(`list?member=${A.id}`)).items.some((i) => i.id === marked), "Mike, who hadn't marked it, doesn't");
  const mine = await A.api("list");
  const strip = (r) => ({ ...r, id: "x", title: "x", price_cents: 0 });
  assert.deepEqual(strip(mine.received.find((r) => r.id === marked)), strip(mine.received.find((r) => r.id === plain)), "Received looks the same for both");
});

test("a list you look after: got it already, shown in their Received", async () => {
  const { A, group } = await setup();
  const kid = (await A.api("managed/add", { name: "Kendall", groupIds: [group], joinHousehold: false })).id;
  const { id } = await A.api("item/save", { title: "Lego", as: kid, publish: true });
  await A.api("item/gotself", { id, as: kid });
  const list = await A.api(`list?member=${kid}`);
  assert.ok(!list.items.some((i) => i.id === id));
  assert.ok(list.received.some((r) => r.id === id && r.self));
});

// Household sharing (migration 0068): off by default, then the household (and only it) sees the last 90 days.

test("what you got yourself: private by default, shown to your household when you turn it on", async () => {
  const w = plainWorld();
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const mike = w.person("Mike", { circle: c });
  const sam = w.person("Sam", { circle: c });
  const kate = w.person("Kate", { circle: c });
  w.household([alexis, mike]);
  const boots = w.item(alexis, "Rain boots");
  const old = w.item(alexis, "Old scarf");
  await w.api(alexis, "POST item/gotself", { id: boots });
  await w.api(alexis, "POST item/gotself", { id: old });
  w.run("UPDATE items SET got_self_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", old);
  assert.equal((await w.api(alexis, "GET list")).gotSelfShared, false, "off by default");
  assert.equal((await w.api(sam, "GET list")).gotSelfShared, null, "no household, no switch");
  assert.equal((await w.api(mike, "GET list", { member: alexis.id })).gotSelf, undefined, "Mike sees nothing yet");
  assert.deepEqual(await w.api(alexis, "POST gotself/share", { on: true }), { ok: true, on: true });
  assert.equal((await w.api(alexis, "GET list")).gotSelfShared, true);
  assert.deepEqual((await w.api(mike, "GET list", { member: alexis.id })).gotSelf.map((r) => r.title), ["Rain boots"], "the last 90 days only");
  assert.equal((await w.api(sam, "GET list", { member: alexis.id })).gotSelf, undefined, "not outside the household");
  assert.equal((await w.api(kate, "GET list", { member: alexis.id })).gotSelf, undefined);
  await w.api(alexis, "POST gotself/share", { on: false });
  assert.equal((await w.api(mike, "GET list", { member: alexis.id })).gotSelf, undefined, "off again");
});
