// Surprises for parents. Alexis and Mike look after their kid Ella's list (Ella doesn't use the app). They shop for
// her too, so other people's purchases for Ella are hidden from them by default: no marks, no group gift, no gift
// card count, no bought suggestion. Their own purchases still show. "Show what's been bought" (managed/peek) shows
// what's taken, but never who bought it. Sam, who isn't in their household, sees Ella's list as usual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, SHOP } from "./worker-harness.mjs";

async function setUp(w) {
  const A = await w.start("Alexis", "1111", "Fam");
  const me = await A.api("me");
  const group = me.groups[0].id, code = me.groups[0].code;
  const M = await w.join(code, "Mike", "2222");
  const S = await w.join(code, "Sam", "3333");
  const ella = (await A.api("managed/add", { name: "Ella", groupIds: [group], joinHousehold: false, kid: true })).id;
  const db = await w.db();
  await db.prepare("INSERT INTO households (id, name, created_at) VALUES ('hhdavidsonxxxxxx', NULL, ?)").bind(new Date().toISOString()).run();
  await db.prepare("UPDATE members SET household_id = 'hhdavidsonxxxxxx' WHERE id IN (?, ?, ?)").bind(A.id, M.id, ella).run();
  const wish = async (title, price = 20) => (await A.api("item/save", { as: ella, title, url: `${SHOP}${title.toLowerCase()}`, price })).id;
  const ids = { bike: await wish("Bike", 150), doll: await wish("Doll"), lego: await wish("Lego", 80), book: await wish("Book") };
  for (const p of [A, M]) await p.subscribe();
  await S.api("claim", { itemId: ids.bike, on: true, price: 140 });
  await S.api("claim", { itemId: ids.lego, on: true, chipIn: true, price: 30 });
  await A.api("claim", { itemId: ids.doll, on: true });
  const sugg = (await S.api("idea/save", { subjectId: ella, title: "Paint set", shared: true })).id;
  await S.api("idea/claim", { ideaId: sugg, on: true });
  await A.api("giftcards/save", { as: ella, brands: ["starbucks"] });
  await S.api("giftcard/give", { memberId: ella, brand: "starbucks", on: true, amount: 20 });
  await w.settle();
  return { A, M, S, ella, ids, sugg };
}

const item = (list, id) => list.items.find((i) => i.id === id);

test("parents don't see what others bought for their kid, unless they choose to, and never who", async () => {
  const w = await world();
  try {
    const { A, M, S, ella, ids, sugg } = await setUp(w);

    for (const p of [A, M]) {
      const list = await p.api(`list?member=${ella}`);
      assert.ok(list.canManage, `${p.name} looks after Ella`);
      assert.deepEqual(list.surprise, { show: false }, "hidden by default");
      assert.equal(item(list, ids.bike).claim, null, `${p.name} doesn't see Sam's bike`);
      assert.equal(item(list, ids.bike).gift.taken, 0);
      assert.equal(item(list, ids.lego).gift.group, null, "no group gift");
      assert.equal(list.suggestions.find((x) => x.id === sugg).claim, null, "suggestion looks open");
      assert.equal(list.giftCards[0].others, 0, "no gift card count");
      assert.ok(!JSON.stringify(list.items).includes("Sam"), "Sam's name is nowhere on the wishes");
    }
    // Alexis's own purchase still shows for her. Mike doesn't see it either (he could be the surprise's target too).
    assert.ok(item(await A.api(`list?member=${ella}`), ids.doll).claim.mine);
    assert.equal(item(await M.api(`list?member=${ella}`), ids.doll).claim, null);
    // Nobody in Ella's household got the group gift notification.
    assert.equal(w.pushes.filter((p) => p.to === "Alexis" || p.to === "Mike").filter((p) => /group gift/i.test(p.payload?.title || "")).length, 0);

    // Alexis opts in: she sees what's taken, never by whom. Mike's view doesn't change.
    assert.deepEqual(await A.api("managed/peek", { memberId: ella, show: true }), { ok: true, show: true });
    const peek = await A.api(`list?member=${ella}`);
    assert.deepEqual(peek.surprise, { show: true });
    assert.ok(item(peek, ids.bike).claim, "she sees the bike is taken");
    assert.equal(item(peek, ids.bike).claim.buyerName, "Someone");
    assert.equal(item(peek, ids.lego).gift.group.startedBy, "Someone");
    assert.equal(peek.suggestions.find((x) => x.id === sugg).claim.buyerName, "Someone");
    assert.equal(peek.giftCards[0].others, 1, JSON.stringify(peek.giftCards));
    assert.ok(!JSON.stringify(peek.items).includes("Sam"));
    assert.ok(!JSON.stringify(peek.suggestions.map((x) => x.claim)).includes("Sam"));
    assert.equal(item(await M.api(`list?member=${ella}`), ids.bike).claim, null, "Mike still has it hidden");
    // And back off.
    await A.api("managed/peek", { memberId: ella, show: false });
    assert.equal(item(await A.api(`list?member=${ella}`), ids.bike).claim, null);

    // Sam sees Ella's list as usual, names and all, and can't use the switch.
    const sam = await S.api(`list?member=${ella}`);
    assert.equal(sam.surprise, undefined);
    assert.equal(item(sam, ids.doll).claim.buyerName, "Alexis");
    assert.ok(item(sam, ids.bike).claim.mine);
    assert.equal((await S.raw("managed/peek", { memberId: ella, show: true })).status, 404);
  } finally {
    await w.close();
  }
});
