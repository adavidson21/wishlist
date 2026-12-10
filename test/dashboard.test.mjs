// The owner's dashboard (public/admin.html): owner only, unlocked with their PIN, read-only, and it never spoils
// the owner's own surprises (no marks on their own list) or shows what's in anyone else's Maybe.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";
import { xmasCode } from "./harness.mjs";

const worlds = [];
after(() => Promise.all(worlds.map((w) => w.close())));

async function setup() {
  const w = await world();
  worlds.push(w);
  const A = await w.start("Alexis", "1111", "Fam"); // first to join: runs Hints
  const code = (await A.api("me")).groups[0].code;
  const M = await w.join(code, "Mike", "2222");
  const S = await w.join(code, "Sam", "3333");
  const wish = async (P, title, publish = true) => {
    const { id } = await P.api("item/save", { title, price: 20 });
    if (publish) await P.api("item/publish", { id });
    return id;
  };
  return { w, A, M, S, wish };
}

test("only the owner can open it, and only after their PIN", async () => {
  const { A, M } = await setup();
  assert.equal((await M.raw("owner/unlock", { pin: "2222" })).status, 404);
  assert.equal((await M.raw("owner/dashboard")).status, 404);
  const locked = await A.raw("owner/dashboard");
  assert.equal(locked.status, 403);
  assert.equal(locked.data.locked, true);
  assert.equal((await A.raw("owner/unlock", { pin: "9999" })).status, 403);
  assert.equal((await A.raw("owner/dashboard")).status, 403, "a wrong PIN unlocks nothing");
  await A.api("owner/unlock", { pin: "1111" });
  const d = await A.api("owner/dashboard");
  assert.deepEqual(d.people.map((p) => p.name).sort(), ["Alexis", "Mike", "Sam"]);
  await A.api("owner/lock", {});
  assert.equal((await A.raw("owner/dashboard")).status, 403, "Lock closes it again");
});

test("the owner's own list never shows marks", async () => {
  const { A, M, wish } = await setup();
  const mine = await wish(A, "Record player");
  const gone = await wish(A, "Old headphones");
  await M.api("claim", { itemId: mine, on: true });
  await M.api("claim", { itemId: gone, on: true });
  await A.api("item/remove", { id: gone }); // kept for Mike, since he marked it
  await A.api("owner/unlock", { pin: "1111" });
  const me = (await A.api("owner/dashboard")).people.find((p) => p.you);
  assert.equal(me.taken, null);
  assert.equal(me.wishes, 1, "a removed wish someone marked doesn't count, so the count can't hint at it");
  const list = await A.api(`owner/person?member=${A.id}`);
  assert.equal(list.marksShown, false);
  assert.deepEqual(list.wishes.map((i) => i.title), ["Record player"]);
  assert.ok(!("taken" in list.wishes[0]));
  assert.ok(!JSON.stringify(list).includes("Mike"));
});

test("other lists show taken counts but no buyers, and Maybe only as a count", async () => {
  const { A, M, S, wish } = await setup();
  const blanket = await wish(M, "Blanket");
  await wish(M, "Secret draft idea", false);
  await S.api("claim", { itemId: blanket, on: true });
  await A.api("owner/unlock", { pin: "1111" });
  const mike = (await A.api("owner/dashboard")).people.find((p) => p.name === "Mike");
  assert.equal(mike.taken, 1);
  assert.equal(mike.maybes, 1);
  const list = await A.api(`owner/person?member=${M.id}`);
  assert.equal(list.wishes[0].taken.qty, 1);
  assert.equal(list.maybeCount, 1);
  assert.equal(list.maybes, null);
  const raw = JSON.stringify(list);
  assert.ok(!raw.includes("Secret draft idea"), "Maybe titles stay private");
  assert.ok(!raw.includes("Sam"), "never who bought it");
});

test("no marks for people the owner shares no circle with", async () => {
  const { w, A, wish } = await setup();
  const Z = await w.start("Zoe", "4444", "Elsewhere");
  const code = (await Z.api("me")).groups[0].code;
  const Y = await w.join(code, "Yan", "5555");
  const id = await wish(Z, "Kayak");
  await Y.api("claim", { itemId: id, on: true });
  await A.api("owner/unlock", { pin: "1111" });
  assert.equal((await A.api("owner/dashboard")).people.find((p) => p.name === "Zoe").taken, null);
  const list = await A.api(`owner/person?member=${Z.id}`);
  assert.equal(list.marksShown, false);
  assert.ok(!("taken" in list.wishes[0]));
});

test("metrics leave out the owner's own gifts, buyers, idea titles and Maybe titles", async () => {
  const { A, M, S, wish } = await setup();
  const mine = await wish(A, "Spoiler record player");
  const blanket = await wish(M, "Blanket");
  await wish(S, "Hidden maybe thing", false);
  await M.api("claim", { itemId: mine, on: true });
  await S.api("claim", { itemId: blanket, on: true });
  const { id: idea } = await S.api("idea/save", { subjectId: M.id, title: "Secret idea title" });
  await S.api("idea/claim", { ideaId: idea, on: true });
  assert.equal((await M.raw("owner/metrics")).status, 404, "owner only");
  assert.equal((await A.raw("owner/metrics")).status, 403, "needs the PIN");
  await A.api("owner/unlock", { pin: "1111" });
  const m = await A.api("owner/metrics");
  assert.equal(m.gifts.count, 1, "Mike's blanket only: not the owner's own gift, and ideas stay private");
  assert.equal(m.gifts.forWhom.length, 1);
  assert.equal(m.gifts.forWhom[0].name, "Mike");
  assert.equal(m.wishes.maybes, 1);
  assert.equal(m.people.total, 3);
  const raw = JSON.stringify(m);
  assert.ok(!raw.includes("Spoiler"), "nothing about the owner's own gifts");
  assert.ok(!raw.includes("Secret idea title"), "idea titles stay private");
  assert.ok(!raw.includes("Hidden maybe thing"), "Maybe titles stay private");
  for (const r of m.gifts.recent) assert.ok(!("buyer" in r), "recent gifts never say who bought them");
});

test("shoppers and groups: own totals only, nothing about gifts or budgets for the owner", async () => {
  const { A, M, S, wish } = await setup();
  const mine = await wish(A, "Spoiler record player");
  const blanket = await wish(M, "Blanket");
  await M.api("claim", { itemId: mine, on: true });
  await S.api("claim", { itemId: blanket, on: true });
  await M.api("budget", { subjectId: A.id, amount: "500", occasion: xmasCode() });
  await S.api("budget", { subjectId: M.id, amount: "75", occasion: xmasCode() });
  await A.api("owner/unlock", { pin: "1111" });
  const m = await A.api("owner/metrics");
  const by = Object.fromEntries(m.shoppers.map((s) => [s.name, s]));
  assert.equal(by.Mike.gifts, 0, "Mike's gift for the owner doesn't count");
  assert.equal(by.Mike.spent, 0);
  assert.equal(by.Mike.budgets, 0, "a budget set for the owner doesn't show");
  assert.equal(by.Sam.gifts, 1);
  assert.equal(by.Sam.forPeople, 1);
  assert.equal(by.Sam.spent, 2000);
  assert.equal(by.Sam.budgets, 1);
  assert.equal(by.Sam.budgetTotal, 7500);
  assert.equal(m.shoppers[0].name, "Sam", "biggest spender first");
  const everyone = m.segments.find((g) => g.label === "Everyone");
  assert.equal(everyone.people, 3);
  assert.equal(everyone.shopping, 1);
  assert.equal(everyone.budgets, 1);
  assert.equal(m.circleSegments[0].label, "Fam");
  const raw = JSON.stringify(m);
  assert.ok(!raw.includes("Spoiler"), "nothing about the owner's own gifts");
  assert.ok(!raw.includes("50000"), "no budget set for the owner");
  for (const s of m.shoppers) for (const k of Object.keys(s)) assert.ok(!/title|subject|item/i.test(k), `shopper rows never say which gift or for whom (${k})`);
});

test("cleanup from the dashboard: raise AI limits and delete someone", async () => {
  const { A, M } = await setup();
  await A.api("owner/unlock", { pin: "1111" });
  assert.equal((await A.api("owner/dashboard")).people.find((p) => p.name === "Mike").trusted, false);
  await A.api("owner/trust", { memberId: M.id, on: true });
  assert.equal((await A.api("owner/dashboard")).people.find((p) => p.name === "Mike").trusted, true);
  assert.equal((await M.raw("owner/delete", { memberId: A.id })).status, 404, "owner only");
  await A.api("owner/delete", { memberId: M.id });
  assert.ok(!(await A.api("owner/dashboard")).people.some((p) => p.name === "Mike"));
});

test("the owner can fix price and category on a listed wish, never on Maybe", async () => {
  const { A, M, wish } = await setup();
  const id = await wish(M, "Blanket");
  const draft = await wish(M, "Draft thing", false);
  assert.equal((await A.raw("owner/wish", { itemId: id, price: 30 })).status, 403, "needs the PIN");
  assert.equal((await M.raw("owner/wish", { itemId: id, price: 30 })).status, 404, "owner only");
  await A.api("owner/unlock", { pin: "1111" });
  const r = await A.api("owner/wish", { itemId: id, price: "34.50", category: "home" });
  assert.equal(r.price_cents, 3450);
  assert.equal(r.category, "home");
  const list = await M.api(`list?member=${M.id}`);
  const item = list.items.find((i) => i.id === id);
  assert.equal(item.price_cents, 3450);
  assert.equal(item.category, "home");
  assert.equal((await A.raw("owner/wish", { itemId: draft, price: 5 })).status, 404, "Maybe stays private");
  assert.equal((await A.raw("owner/wish", { itemId: id, category: "spaceships" })).status, 400);
  await A.api("owner/wish", { itemId: id, price: "" });
  assert.equal((await A.api(`owner/person?member=${M.id}`)).wishes[0].price_cents, null);
});
