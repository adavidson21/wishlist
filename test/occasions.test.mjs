// Occasions as they work today, pinned to fixed dates (w.today) so these pass on any day of the year.
// Today every person has Christmas plus their birthday if they added one. Marks and budgets are filed under an
// occasion's date (YYYYMMDD) and count through that day. A household shares one budget only at Christmas.
// The year-round work (more occasions per circle) changes this file on purpose; anything else that breaks it is a
// regression.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { householdBudgetAt, isXmasCode, occasionFromCode, occasionsFor } from "../src/lib/occasions.js";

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

test("a mark can only be filed under one of the person's own occasions", async () => {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const hat = w.item(sam, "Hat");
  await assert.rejects(w.api(alexis, "POST claim", { itemId: hat, on: true, occasion: 20270101 }), /Pick Christmas or their birthday/);
  await w.api(alexis, "POST claim", { itemId: hat, on: true, occasion: 20270305 });
  const list = await w.api(alexis, "GET list", { member: sam.id });
  assert.equal(list.items.find((i) => i.id === hat).claim.occasion, 20270305);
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
