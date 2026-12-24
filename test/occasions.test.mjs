// Occasions as they work today, pinned to fixed dates (w.today) so these pass on any day of the year.
// Today every person has Christmas plus their birthday if they added one. Marks and budgets are filed under an
// occasion's date (YYYYMMDD) and count through that day. A household shares one budget only at Christmas.
// The year-round work (more occasions per circle) changes this file on purpose; anything else that breaks it is a
// regression.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { householdBudgetAt, isXmasCode, kindOfCode, occasionFromCode, occasionsFor } from "../src/lib/occasions.js";

const codes = (list) => list.map((o) => o.code);

test("a person has Christmas, plus their birthday if they added one, soonest first", () => {
  assert.deepEqual(occasionsFor({}, 20261201), [{ code: 20261225, date: "2026-12-25", kind: "christmas", kinds: ["christmas"], name: "Christmas", christmas: true, birthday: false }]);
  assert.deepEqual(codes(occasionsFor({ birthday: "03-05" }, 20261201)), [20261225, 20270305]);
  assert.deepEqual(codes(occasionsFor({ birthday: "12-10" }, 20261201)), [20261210, 20261225]);
});

test("an occasion counts through its own day, then moves to next year", () => {
  assert.deepEqual(codes(occasionsFor({ birthday: "03-05" }, 20261225)), [20261225, 20270305]);
  assert.deepEqual(codes(occasionsFor({ birthday: "03-05" }, 20261226)), [20270305, 20271225]);
  assert.deepEqual(codes(occasionsFor({ birthday: "03-05" }, 20270305)), [20270305, 20271225]);
});

test("a Dec 25 birthday is one occasion that's both", () => {
  assert.deepEqual(occasionsFor({ birthday: "12-25" }, 20261201), [{ code: 20261225, date: "2026-12-25", kind: "birthday", kinds: ["birthday", "christmas"], name: "Birthday & Christmas", christmas: true, birthday: true }]);
});

test("a Feb 29 birthday falls on Feb 28 except in leap years", () => {
  assert.deepEqual(codes(occasionsFor({ birthday: "02-29" }, 20270101)).filter((c) => c % 10000 !== 1225), [20270228]);
  assert.deepEqual(codes(occasionsFor({ birthday: "02-29" }, 20271201)).filter((c) => c % 10000 !== 1225), [20280229]);
});

test("a date alone tells Christmas from a birthday, and only Christmas has one budget per household", () => {
  assert.equal(occasionFromCode(20261225).name, "Christmas");
  assert.equal(occasionFromCode(20270305).kind, "birthday");
  assert.equal(occasionFromCode(20270305).name, "Birthday");
  assert.ok(isXmasCode(20271225) && !isXmasCode(20271224));
  assert.ok(householdBudgetAt(20261225) && !householdBudgetAt(20270305));
});

test("the app gets each person's occasions for the pinned day", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const me = await w.api(alexis, "GET me");
  const samRow = me.groups[0].members.find((m) => m.id === sam.id);
  assert.deepEqual(codes(samRow.occasions), [20261225, 20270305]);
  w.today(20261226);
  const after = await w.api(alexis, "GET me");
  assert.deepEqual(codes(after.groups[0].members.find((m) => m.id === sam.id).occasions), [20270305, 20271225]);
});

test("a wish marked for Christmas shows as bought until Christmas, then leaves the list the day after", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const socks = w.item(sam, "Socks");
  w.item(sam, "Hat");
  await w.api(alexis, "POST claim", { itemId: socks, on: true, occasion: 20261225 });
  let list = await w.api(alexis, "GET list", { member: sam.id });
  assert.equal(list.items.find((i) => i.id === socks).claim.occasion, 20261225);
  w.today(20261225);
  list = await w.api(alexis, "GET list", { member: sam.id });
  assert.ok(list.items.find((i) => i.id === socks)?.claim, "still marked on Christmas Day");
  w.today(20261226);
  list = await w.api(alexis, "GET list", { member: sam.id });
  assert.deepEqual(list.items.map((i) => i.title), ["Hat"], "the given gift is off the list");
});

test("a mark is filed under one of the person's occasions, or a day in the next year (just because)", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const hat = w.item(sam, "Hat");
  for (const bad of [20261130, 20271203, 20270230, "soon"]) {
    await assert.rejects(w.api(alexis, "POST claim", { itemId: hat, on: true, occasion: bad }), /Pick an occasion, or a day in the next year/, String(bad));
  }
  await w.api(alexis, "POST claim", { itemId: hat, on: true, occasion: 20270305 });
  let list = await w.api(alexis, "GET list", { member: sam.id });
  assert.equal(list.items.find((i) => i.id === hat).claim.occasion, 20270305);
  await w.api(alexis, "POST claim", { itemId: hat, on: true, occasion: 20270101 });
  list = await w.api(alexis, "GET list", { member: sam.id });
  assert.equal(list.items.find((i) => i.id === hat).claim.occasion, 20270101, "moved to a just-because day");
});

test("a date tells Christmas, a birthday and just because apart once the birthday is known", () => {
  const bday = { month: 3, day: 5 };
  assert.equal(kindOfCode(20270305, bday), "birthday");
  assert.equal(kindOfCode(20270101, bday), "justbecause");
  assert.equal(kindOfCode(20261225, bday), "christmas");
  assert.equal(kindOfCode(20261225, { month: 12, day: 25 }), "birthday", "a Dec 25 birthday");
  assert.equal(kindOfCode(20270101, null), "birthday", "without a birthday, the old meaning");
  assert.deepEqual(occasionFromCode(20270101, bday), { code: 20270101, date: "2027-01-01", kind: "justbecause", kinds: ["justbecause"], name: "Just because", christmas: false, birthday: false, justBecause: true });
});

test("just because: no budget, a secret until its day, then asked about and in History", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const kite = w.item(sam, "Kite");
  await w.api(alexis, "POST claim", { itemId: kite, on: true, occasion: 20261215 });
  await assert.rejects(w.api(alexis, "POST budget", { subjectId: sam.id, amount: "20", occasion: 20261215 }), /Pick Christmas or their birthday/);
  const plan = (await w.api(alexis, "GET tracker")).people.find((p) => p.id === sam.id);
  assert.deepEqual(plan.occasions.map((o) => [o.code, o.kind]), [[20261225, "christmas"], [20270305, "birthday"], [20261215, "justbecause"]], "real occasions first");
  const jb = plan.occasions.at(-1);
  assert.equal(jb.budget_cents, null);
  assert.deepEqual(jb.purchases.map((x) => x.title), ["Kite"]);
  // Sam's own list: nothing held or received yet.
  w.today(20261215);
  let mine = await w.api(sam, "GET list");
  assert.ok(!mine.items.find((i) => i.id === kite).held, "still a secret on the day");
  w.today(20261216);
  mine = await w.api(sam, "GET list");
  const held = mine.items.find((i) => i.id === kite);
  assert.equal(held.held, 20261215);
  assert.equal(held.heldOccasion, "justbecause");
  await w.api(sam, "POST item/got", { id: kite, got: true });
  assert.equal((await w.api(sam, "GET list")).received.find((r) => r.id === kite).occasion, "justbecause");
  // In History (rows as the nightly snapshot writes them), labeled by kind.
  w.run("INSERT INTO gift_history (kind, ref_id, season, subject_id, buyer_id, title, created_at) VALUES ('item', ?, 20261215, ?, ?, 'Kite', '2026-12-01')", kite, sam.id, alexis.id);
  w.run("INSERT INTO gift_history (kind, ref_id, season, subject_id, buyer_id, title, created_at) VALUES ('item', 'y', 20260305, ?, ?, 'Book', '2026-03-01')", sam.id, alexis.id);
  const h = await w.api(alexis, "GET history");
  assert.deepEqual(h.gifts.map((g) => [g.title, g.occasion]), [["Kite", "justbecause"], ["Book", "birthday"]]);
});

test("a household shares one budget at Christmas only, not on a birthday", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const mike = w.person("Mike", { circle: c });
  const ava = w.person("Ava", { circle: c });
  const maria = w.person("Maria", { circle: c, birthday: "03-05" });
  w.household([alexis, mike]);
  w.household([ava, maria]);
  await w.api(alexis, "POST budget", { subjectId: maria.id, amount: "100", occasion: 20261225 });
  await w.api(alexis, "POST budget/split", { subjectId: maria.id, occasion: 20261225, on: true });
  await assert.rejects(w.api(alexis, "POST budget/split", { subjectId: maria.id, occasion: 20270305, on: true }),
    /Only a household's Christmas budget can be split/);
});
