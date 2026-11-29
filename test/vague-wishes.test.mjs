// Vaguer wishes from Drop a hint: a ballpark price instead of an exact one, how picky you are, and a new wish
// that goes straight on your list (with its Top pick and the circles it's hidden from) in one save.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));

async function setup() {
  const w = await world();
  worlds.push(w);
  const A = await w.start("Alexis", "1111", "Fam");
  const code = (await A.api("me")).groups[0].code;
  const M = await w.join(code, "Mike", "2222");
  return { w, A, M };
}
const theirs = async (M, A, id) => (await M.api(`list?member=${A.id}`)).items.find((i) => i.id === id);

test("an idea keeps its price range and how picky you are, and the circle sees both", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "Cozy socks", category: "clothing", priceRange: "25-50", flex: "similar", publish: true });
  const item = await theirs(M, A, id);
  assert.equal(item.price_range, "25-50");
  assert.equal(item.flex, "similar");
  assert.equal(item.price_cents, null);
  assert.equal(item.draft, false);
});

test("unknown ranges and flex values are dropped, and leaving them out keeps what's there", async () => {
  const { A } = await setup();
  const { id } = await A.api("item/save", { title: "Socks", priceRange: "1000+", flex: "maybe" });
  let item = (await A.api("list")).items.find((i) => i.id === id);
  assert.equal(item.price_range, null);
  assert.equal(item.flex, null);
  await A.api("item/save", { id, title: "Socks", priceRange: "u25", flex: "surprise" });
  // The Top pick toggle saves without these fields.
  await A.api("item/save", { id, title: "Socks", priority: "must" });
  item = (await A.api("list")).items.find((i) => i.id === id);
  assert.equal(item.price_range, "u25");
  assert.equal(item.flex, "surprise");
});

test("publish on a new wish skips Maybe, keeps its Top pick, and new wishes still start in Maybe without it", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "Spa day", category: "experiences", priority: "must", publish: true });
  const item = await theirs(M, A, id);
  assert.equal(item.priority, "must");
  const { id: draftId } = await A.api("item/save", { title: "Secret thing", priority: "must" });
  const draft = (await A.api("list")).items.find((i) => i.id === draftId);
  assert.equal(draft.draft, true);
  assert.equal(draft.priority, null);
  assert.equal(await theirs(M, A, draftId), undefined);
});

test("a new wish published straight away can be hidden from a circle", async () => {
  const { A, M } = await setup();
  const fam = (await A.api("me")).groups[0];
  await A.api("family/start", { groupName: "Book club" });
  const { id } = await A.api("item/save", { title: "Candle", publish: true, hiddenFrom: [fam.id] });
  const mine = (await A.api("list")).items.find((i) => i.id === id);
  assert.deepEqual(mine.hiddenFrom, [fam.id]);
  assert.equal(mine.draft, false);
  // Mike is only in Fam, so he doesn't see it.
  assert.equal(await theirs(M, A, id), undefined);
});

test("a gift idea for someone keeps its category and price range; the person never sees it", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("idea/save", { subjectId: M.id, title: "Spa day", category: "experiences", priceRange: "100+", bought: false });
  const idea = (await A.api(`list?member=${M.id}`)).myIdeas.find((i) => i.id === id);
  assert.equal(idea.category, "experiences");
  assert.equal(idea.price_range, "100+");
  // Leaving them out keeps them; unknown values clear them.
  await A.api("idea/save", { id, title: "Spa day" });
  let again = (await A.api(`list?member=${M.id}`)).myIdeas.find((i) => i.id === id);
  assert.equal(again.price_range, "100+");
  await A.api("idea/save", { id, title: "Spa day", category: "nope", priceRange: "lots" });
  again = (await A.api(`list?member=${M.id}`)).myIdeas.find((i) => i.id === id);
  assert.equal(again.category, null);
  assert.equal(again.price_range, null);
  const theirs = await M.api(`list?member=${M.id}`).catch(() => ({}));
  assert.ok(!JSON.stringify(theirs).includes("Spa day"));
});

test("saving a Maybe wish with publish puts it on the list with its Top pick", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "Pottery class", category: "experiences" });
  assert.equal(await theirs(M, A, id), undefined);
  await A.api("item/save", { id, title: "Pottery class", priority: "must", publish: true });
  const item = await theirs(M, A, id);
  assert.equal(item.draft, false);
  assert.equal(item.priority, "must");
  // publish on a wish that's already published changes nothing else.
  await A.api("item/save", { id, title: "Pottery class", priority: "must", publish: true });
  assert.equal((await theirs(M, A, id)).priority, "must");
});

test("a gift with no price but a range counts the low end toward the budget, marked as an estimate", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "Cozy socks", priceRange: "50-100", publish: true });
  await M.api("claim", { itemId: id, on: true });
  await M.api("idea/save", { subjectId: A.id, title: "Spa day", priceRange: "u25", bought: true });
  await M.api("idea/save", { subjectId: A.id, title: "Mug", price: "12", priceRange: "100+", bought: true });
  const t = await M.api("tracker");
  const buys = t.people.find((p) => p.id === A.id).occasions.flatMap((o) => o.purchases);
  const socks = buys.find((x) => x.title === "Cozy socks");
  assert.equal(socks.spent_cents, 5000);
  assert.equal(socks.estimate, true);
  assert.equal(buys.find((x) => x.title === "Spa day").spent_cents, 2500);
  // A real price always wins, and isn't an estimate.
  const mug = buys.find((x) => x.title === "Mug");
  assert.equal(mug.spent_cents, 1200);
  assert.equal(mug.estimate, undefined);
});
