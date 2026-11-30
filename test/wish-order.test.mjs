// Drag to reorder: the owner's order saves, others get it (pos), it skips wishes that aren't yours,
// and Maybe and back puts a wish at the top again (pos cleared).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));

test("your order saves, the circle sees it, and others can't reorder it", async () => {
  const w = await world();
  worlds.push(w);
  const A = await w.start("Alexis", "1111", "Fam");
  const M = await w.join((await A.api("me")).groups[0].code, "Mike", "2222");
  const ids = [];
  for (const title of ["Mug", "Scarf", "Book"]) {
    const { id } = await A.api("item/save", { title });
    await A.api("item/publish", { id });
    ids.push(id);
  }
  const { id: mikes } = await M.api("item/save", { title: "Drill" });
  const order = [ids[2], ids[0], ids[1]];
  await A.api("item/order", { ids: [...order, mikes] });
  const pos = (list) => Object.fromEntries(list.items.map((i) => [i.id, i.pos]));
  const mine = pos(await A.api("list")), theirs = pos(await M.api(`list?member=${A.id}`));
  assert.deepEqual(order.map((id) => mine[id]), [0, 1, 2]);
  assert.deepEqual(order.map((id) => theirs[id]), [0, 1, 2]);
  assert.equal(pos(await M.api("list"))[mikes], null, "not yours, not touched");

  await A.api("item/unpublish", { id: ids[0] });
  await A.api("item/publish", { id: ids[0] });
  assert.equal(pos(await A.api("list"))[ids[0]], null, "back from Maybe goes to the top");
});
