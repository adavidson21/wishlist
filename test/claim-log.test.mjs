// The history of marks (claim_log), "I bought this too" (POST claim/also) and the dashboard's Mark history.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { world as workerWorld } from "./worker-harness.mjs";

function family() {
  const w = world();
  const c = w.circle();
  const [mom, ann, bob, cal] = ["Mom", "Ann", "Bob", "Cal"].map((n) => w.person(n, { circle: c }));
  return { w, mom, ann, bob, cal, item: w.item(mom, "Mascara") };
}
const log = (w, item) => w.sql("SELECT actor_id, action FROM claim_log WHERE item_id = ? ORDER BY id", item).map((r) => [r.actor_id, r.action]);
const wishFor = async (w, who, owner, item) => (await w.api(who, "GET list", { member: owner.id })).items.find((i) => i.id === item);

test("marks, unmarks and blocked tries are kept; a price change isn't", async () => {
  const { w, mom, ann, bob, item } = family();
  await w.api(ann, "POST claim", { itemId: item, on: true, price: 20 });
  await w.api(ann, "POST claim", { itemId: item, on: true, price: 25 });
  assert.equal((await w.call(bob, "POST claim", { itemId: item, on: true })).status, 409);
  await w.api(ann, "POST claim", { itemId: item, on: false });
  await w.api(bob, "POST claim", { itemId: item, on: true });
  assert.deepEqual(log(w, item), [[ann.id, "mark"], [bob.id, "blocked"], [ann.id, "unmark"], [bob.id, "mark"]]);
  // Two at once: the one who lost is in the history too.
  const hat = w.item(mom, "Hat");
  await Promise.all([ann, bob].map((p) => w.call(p, "POST claim", { itemId: hat, on: true })));
  assert.deepEqual(log(w, hat).map((r) => r[1]).sort(), ["blocked", "mark"]);
});

test("a group gift logs who joined and left", async () => {
  const { w, ann, bob, item } = family();
  await w.api(ann, "POST claim", { itemId: item, on: true, chipIn: true });
  await w.api(bob, "POST claim", { itemId: item, on: true, chipIn: true });
  await w.api(bob, "POST claim", { itemId: item, on: false });
  assert.deepEqual(log(w, item), [[ann.id, "join"], [bob.id, "join"], [bob.id, "leave"]]);
});

test("I bought this too: both buyers see it, nobody else does, and it can be taken back", async () => {
  const { w, mom, ann, bob, cal, item } = family();
  assert.equal((await w.call(bob, "POST claim/also", { itemId: item, on: true })).status, 409, "nobody has it yet");
  await w.api(ann, "POST claim", { itemId: item, on: true });
  assert.equal((await w.call(ann, "POST claim/also", { itemId: item, on: true })).status, 400, "it's already hers");
  assert.equal((await w.call(mom, "POST claim/also", { itemId: item, on: true })).status, 404, "her own wish");
  await w.api(bob, "POST claim/also", { itemId: item, on: true });
  await w.api(bob, "POST claim/also", { itemId: item, on: true });
  assert.deepEqual(log(w, item), [[ann.id, "mark"], [bob.id, "also"]], "said once");
  assert.deepEqual((await wishFor(w, ann, mom, item)).also, { mine: false, names: ["Bob"] });
  const bobs = await wishFor(w, bob, mom, item);
  assert.deepEqual(bobs.also, { mine: true, names: [] });
  assert.equal(bobs.claim.buyerName, "Ann", "the mark stays Ann's");
  assert.equal((await wishFor(w, cal, mom, item)).also, undefined);
  assert.ok(!JSON.stringify(await w.api(mom, "GET list")).includes("also"));
  await w.api(bob, "POST claim/also", { itemId: item, on: false });
  assert.equal((await wishFor(w, ann, mom, item)).also, undefined);
  assert.equal(log(w, item).at(-1)[1], "returned");
});

test("when the first buyer takes theirs back, the mark passes to the other one", async () => {
  const { w, mom, ann, bob, cal, item } = family();
  await w.api(ann, "POST claim", { itemId: item, on: true });
  await w.api(bob, "POST claim/also", { itemId: item, on: true });
  const r = await w.api(ann, "POST claim", { itemId: item, on: false });
  assert.equal(r.passedOn, true);
  assert.deepEqual(w.sql("SELECT buyer_id FROM claims WHERE item_id = ?", item).map((x) => x.buyer_id), [bob.id]);
  const bobs = await wishFor(w, bob, mom, item);
  assert.equal(bobs.claim.mine, true);
  assert.equal(bobs.also, undefined);
  assert.equal((await w.call(cal, "POST claim", { itemId: item, on: true })).status, 409, "never opened up for a third person");
});

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));
test("the first buyer's phone hears about it, and the dashboard shows the history but never the owner's own", async () => {
  const w = await workerWorld();
  worlds.push(w);
  await w.vars({ PUSH_DEV_HOUR: "12" });
  const A = await w.start("Alexis", "1111", "Fam");
  const code = (await A.api("me")).groups[0].code;
  const M = await w.join(code, "Mike", "2222"), S = await w.join(code, "Sam", "3333");
  const add = async (P, title) => { const { id } = await P.api("item/save", { title }); await P.api("item/publish", { id }); return id; };
  const board = await add(M, "Puzzle board"), secret = await add(A, "Record player");
  await S.api("claim", { itemId: board, on: true });
  await S.subscribe();
  await A.api("claim/also", { itemId: board, on: true });
  await w.settle();
  const [push] = S.pushes();
  assert.equal(push.title, "Alexis bought this too");
  assert.match(push.body, /^Puzzle board for Mike\./);
  assert.equal(M.pushes().length, 0, "never the person it's for");
  await M.api("claim", { itemId: secret, on: true });
  assert.equal((await S.raw(`owner/marks?member=${M.id}`)).status, 404, "owner only");
  assert.equal((await A.raw(`owner/marks?member=${M.id}`)).status, 403, "after the PIN");
  await A.api("owner/unlock", { pin: "1111" });
  const { marks } = await A.api(`owner/marks?member=${M.id}`);
  assert.deepEqual(marks.map((m) => [m.title, m.by, m.action]), [["Puzzle board", "Alexis", "also"], ["Puzzle board", "Sam", "mark"]]);
  assert.deepEqual(await A.api(`owner/marks?member=${A.id}`), { shown: false, marks: [] });
});
