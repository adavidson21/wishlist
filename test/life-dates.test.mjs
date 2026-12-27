// Life dates (migration 0073, LIFE_KINDS in src/lib/occasions.js): a person's or household's own gift days, like a
// graduation or an anniversary. Picking the kind sets everything else up; they work like a birthday from there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

const codes = (list) => list.map((o) => o.code);
const occOf = async (w, viewer, who) => (await w.api(viewer, "GET me")).groups[0].members.find((m) => m.id === who.id).occasions;
function setup() {
  const w = world();
  w.today(20270301);
  const c = w.circle("Family", { holidays: ["christmas"] });
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c });
  const rich = w.person("Rich", { circle: c });
  const vicky = w.person("Vicky", { circle: c });
  const hh = w.household([rich, vicky]);
  return { w, c, alexis, sam, rich, vicky, hh };
}

test("a graduation happens once: everyone who shops for them sees it, can mark a gift for it, and it drops off after", async () => {
  const { w, alexis, sam } = setup();
  const { id } = await w.api(sam, "POST dates", { kind: "graduation", month: 5, day: 15, year: 2027 });
  const [d] = (await w.api(sam, "GET me")).me.dates;
  assert.deepEqual(d, { id, kind: "graduation", name: "Graduation", month: 5, day: 15, year: 2027, both: false, audience: "all" });
  const occ = await occOf(w, alexis, sam);
  assert.deepEqual(codes(occ), [20270515, 20271225]);
  assert.equal(occ[0].name, "Graduation");
  const item = w.item(sam, "Pen", 40);
  await w.api(alexis, "POST claim", { itemId: item, on: true, occasion: 20270515 });
  await w.api(alexis, "POST budget", { subjectId: sam.id, amount: "50", occasion: 20270515 });
  // After the day: Sam is asked about graduation gifts, and it isn't coming up any more (not next year either).
  w.today(20270516);
  assert.deepEqual((await w.api(sam, "GET list")).askOpened, { code: 20270515, kinds: [`date:${id}`], name: "Graduation" });
  assert.deepEqual(codes(await occOf(w, alexis, sam)), [20271225]);
});

test("an anniversary is both of ours, just us, every year: only the household sees it or can mark for it", async () => {
  const { w, alexis, rich, vicky } = setup();
  const { id } = await w.api(rich, "POST dates", { kind: "anniversary", month: 6, day: 21 });
  for (const p of [rich, vicky]) assert.deepEqual((await w.api(p, "GET me")).me.dates.map((d) => [d.id, d.both, d.audience, d.year]), [[id, true, "household", null]]);
  assert.deepEqual(codes(await occOf(w, vicky, rich)), [20270621, 20271225]);
  assert.deepEqual(codes(await occOf(w, rich, vicky)), [20270621, 20271225], "it's both of theirs");
  assert.deepEqual(codes(await occOf(w, alexis, rich)), [20271225], "the circle doesn't see it");
  const item = w.item(rich, "Watch", 100);
  await assert.rejects(w.api(alexis, "POST budget", { subjectId: rich.id, amount: "50", occasion: 20270621 }), /Pick one of their occasions/);
  await w.api(vicky, "POST budget", { subjectId: rich.id, amount: "50", occasion: 20270621 });
  await w.api(vicky, "POST claim", { itemId: item, on: true, occasion: 20270621 });
  // Shared with everyone: now the circle sees it too.
  await w.api(vicky, "POST dates", { id, kind: "anniversary", month: 6, day: 21, audience: "all" });
  assert.deepEqual(codes(await occOf(w, alexis, rich)), [20270621, 20271225]);
});

test("sensible defaults: no household means it's just yours and for everyone; other dates need a name", async () => {
  const { w, sam } = setup();
  await w.api(sam, "POST dates", { kind: "anniversary", month: 6, day: 21 });
  assert.deepEqual((await w.api(sam, "GET me")).me.dates.map((d) => [d.both, d.audience]), [[false, "all"]]);
  await assert.rejects(w.api(sam, "POST dates", { kind: "anniversary", month: 6, day: 21, both: true }), /household/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "anniversary", month: 6, day: 21, audience: "household" }), /household/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "other", month: 6, day: 21 }), /Name/);
  const { id } = await w.api(sam, "POST dates", { kind: "other", name: "Gotcha day", month: 8, day: 2 });
  assert.equal((await w.api(sam, "GET me")).me.dates.find((d) => d.id === id).name, "Gotcha day");
});

test("only real dates, from today on, of a known kind, up to 10, by the person or whoever looks after them", async () => {
  const { w, c, alexis, sam } = setup();
  const gran = w.person("Gran", { circle: c, managedBy: alexis });
  await assert.rejects(w.api(sam, "POST dates", { kind: "party", month: 5, day: 1 }), /Pick what it is/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "__proto__", month: 5, day: 1 }), /Pick what it is/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "graduation", month: 2, day: 30 }), /real date/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "graduation", month: 2, day: 29, year: 2027 }), /real date/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "graduation", month: 2, day: 1, year: 2027 }), /from today on/);
  await assert.rejects(w.api(sam, "POST dates", { kind: "graduation", month: 2, day: 1, year: 2040 }), /from today on/);
  await w.api(sam, "POST dates", { kind: "other", name: "Leap day", month: 2, day: 29 }); // every year: falls on Feb 28
  for (let i = 1; i < 10; i++) await w.api(sam, "POST dates", { kind: "other", name: `Day ${i}`, month: 4, day: i });
  await assert.rejects(w.api(sam, "POST dates", { kind: "other", name: "One more", month: 4, day: 20 }), /up to 10/);
  // A keeper adds one for someone they look after; nobody else can, or change anyone else's.
  const { id } = await w.api(alexis, "POST dates", { kind: "retirement", month: 9, day: 1, year: 2027, as: gran.id });
  assert.deepEqual(codes(await occOf(w, sam, gran)), [20270901, 20271225]);
  await assert.rejects(w.api(sam, "POST dates", { kind: "retirement", month: 9, day: 1, as: gran.id }));
  await assert.rejects(w.api(sam, "POST dates", { id, remove: true }), /not found/);
  await w.api(alexis, "POST dates", { id, remove: true, as: gran.id });
  assert.deepEqual(codes(await occOf(w, sam, gran)), [20271225]);
});

test("removing a date keeps gifts marked for it, and deleting a household takes its shared dates", async () => {
  const { w, alexis, sam, rich, vicky, hh } = setup();
  const { id } = await w.api(sam, "POST dates", { kind: "graduation", month: 5, day: 15, year: 2027 });
  const item = w.item(sam, "Pen", 40);
  await w.api(alexis, "POST claim", { itemId: item, on: true, occasion: 20270515 });
  await w.api(sam, "POST dates", { id, remove: true });
  assert.equal(w.sql("SELECT season FROM claims WHERE item_id = ?", item)[0].season, 20270515);
  await w.api(rich, "POST dates", { kind: "wedding", month: 10, day: 10, year: 2027 });
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM life_dates WHERE household_id = ?", hh)[0].n, 1);
  await w.api(rich, "POST household/remove", {});
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM life_dates WHERE household_id = ?", hh)[0].n, 1, "Vicky keeps it");
  await w.api(vicky, "POST household/remove", {});
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM life_dates WHERE household_id = ?", hh)[0].n, 0);
});
