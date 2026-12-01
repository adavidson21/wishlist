// "Which one?": details past size and color on a wish (Storage, Scent...), saved as label/value pairs (migration 0062).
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
  return { A, M };
}

test("a wish keeps its color, size and other details, and the circle sees them", async () => {
  const { A, M } = await setup();
  const { id } = await A.api("item/save", { title: "iPhone 16 Pro", color: "Desert Titanium", size: "",
    extras: [{ label: "Storage", value: "256 GB" }, { label: " ", value: "x" }, { label: "Color", value: "Red" }, { label: "storage", value: "1 TB" }], publish: true });
  const item = (await M.api(`list?member=${A.id}`)).items.find((i) => i.id === id);
  assert.equal(item.color, "Desert Titanium");
  assert.deepEqual(item.extras, [{ label: "Storage", value: "256 GB" }]);
});

test("leaving extras out keeps them, an empty list clears them, and there's a cap", async () => {
  const { A } = await setup();
  const { id } = await A.api("item/save", { title: "Candle", extras: [{ label: "Scent", value: "Lavender" }] });
  await A.api("item/save", { id, title: "Candle", priority: "must" });
  let item = (await A.api("list")).items.find((i) => i.id === id);
  assert.deepEqual(item.extras, [{ label: "Scent", value: "Lavender" }]);
  await A.api("item/save", { id, title: "Candle", extras: [] });
  item = (await A.api("list")).items.find((i) => i.id === id);
  assert.deepEqual(item.extras, []);
  const many = Array.from({ length: 7 }, (_, n) => ({ label: `D${n}`, value: "v" }));
  await assert.rejects(A.api("item/save", { id, title: "Candle", extras: many }));
});
