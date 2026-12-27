// Holidays per circle (migration 0071, HOLIDAYS in src/lib/occasions.js). A circle keeps a set of holidays; a
// person's are the ones on in any circle they're in. Every circle from before keeps Christmas, so nothing changes
// for them. Pinned to fixed dates (w.today).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";
import { HANUKKAH, HOLIDAYS, holidaysOf, kindOfCode, lastOccasion, occasionFromCode, occasionsFor } from "../src/lib/occasions.js";

const codes = (list) => list.map((o) => o.code);
// A member row as HOLIDAYS_SQL loads it: their circles' holidays, and (mine) every personal one turned on.
const row = (kinds, extra = {}) => ({ circle_n: 1, holidays: JSON.stringify(kinds.map((k) => (typeof k === "string" ? { kind: k } : k))),
  mine: JSON.stringify(["mothers", "fathers", "valentines"]), hol_hh: "h1", ...extra });

test("holiday dates: fixed days, nth Sundays and Hanukkah", () => {
  assert.equal(HOLIDAYS.valentines.date(2027), 20270214);
  assert.equal(HOLIDAYS.mothers.date(2027), 20270509); // 2nd Sunday of May
  assert.equal(HOLIDAYS.mothers.date(2026), 20260510);
  assert.equal(HOLIDAYS.fathers.date(2027), 20270620); // 3rd Sunday of June
  assert.equal(HOLIDAYS.fathers.date(2026), 20260621);
  assert.equal(HOLIDAYS.hanukkah.date(2027), 20271224);
  assert.equal(HOLIDAYS.hanukkah.date(2099), null);
});

test("Hanukkah dates reach at least two years ahead (add more from hebcal.com when this fails)", () => {
  const y = new Date().getUTCFullYear();
  assert.ok(HANUKKAH[y + 2], `Add Hanukkah ${y + 2} to HANUKKAH in src/lib/occasions.js`);
});

test("without holiday columns, or in no circle, a person keeps Christmas", () => {
  assert.deepEqual(holidaysOf({}), [{ kind: "christmas" }]);
  assert.deepEqual(holidaysOf({ holidays: "[]", circle_n: 0 }), [{ kind: "christmas" }]);
  assert.deepEqual(holidaysOf({ holidays: "[]", circle_n: 1 }), []);
});

test("a person's occasions follow their circles' holidays, soonest first, one per kind", () => {
  const r = row(["christmas", "mothers", "valentines", "christmas"], { birthday: "03-05" });
  assert.deepEqual(codes(occasionsFor(r, 20261226)), [20270214, 20270305, 20270509, 20271225]);
  assert.deepEqual(occasionsFor(r, 20261226).map((o) => o.name), ["Valentine's Day", "Birthday", "Mother's Day", "Christmas"]);
  // A circle with Christmas turned off.
  assert.deepEqual(codes(occasionsFor(row(["fathers"]), 20261226)), [20270620]);
});

test("things on the same day are one occasion", () => {
  const o = occasionsFor(row(["christmas", "hanukkah"], { birthday: "12-24" }), 20271201);
  assert.deepEqual(o.map((x) => [x.code, x.name, x.kind]), [[20271224, "Birthday & Hanukkah", "birthday"], [20271225, "Christmas", "christmas"]]);
});

test("a custom day has its own name and date", () => {
  const r = row(["christmas", { kind: "custom:a1", name: "Grandma Day", month: 9, day: 8 }]);
  const o = occasionsFor(r, 20261226);
  assert.deepEqual(o.map((x) => [x.code, x.name, x.kind]), [[20270908, "Grandma Day", "custom:a1"], [20271225, "Christmas", "christmas"]]);
  assert.equal(occasionFromCode(20270908, null, holidaysOf(r)).name, "Grandma Day");
});

test("a date names its holiday once the holidays are known, else stays as before", () => {
  const hol = holidaysOf(row(["christmas", "mothers"]));
  assert.equal(kindOfCode(20270509, { month: 3, day: 5 }, hol), "mothers");
  assert.equal(kindOfCode(20270509, { month: 3, day: 5 }), "justbecause");
  assert.equal(kindOfCode(20270509, null), "birthday");
  assert.equal(kindOfCode(20261225, null, hol), "christmas");
});

test("the last occasion includes holidays", () => {
  const r = row(["christmas", "valentines"], { birthday: "03-05" });
  assert.equal(lastOccasion(r, 20270220).code, 20270214);
  assert.equal(lastOccasion(r, 20270306).code, 20270305);
  assert.equal(lastOccasion({ birthday: "03-05" }, 20270220).code, 20261225);
});

test("existing circles keep Christmas only: the app's occasions don't change", async () => {
  const w = world();
  w.today(20261226);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c, birthday: "03-05" });
  const me = await w.api(alexis, "GET me");
  assert.deepEqual(codes(me.groups[0].members.find((m) => m.id === sam.id).occasions), [20270305, 20271225]);
});

test("a circle's holidays reach everyone in it, and a mark can be filed under one", async () => {
  const w = world();
  w.today(20261226);
  const c = w.circle("Family", { holidays: ["christmas", "mothers"] });
  const other = w.circle("Friends", { holidays: ["valentines"] });
  const alexis = w.person("Alexis", { circle: c });
  const mom = w.person("Mom", { circles: [c, other], celebrates: ["mothers", "valentines"] });
  const dad = w.person("Dad", { circles: [c, other] });
  w.household([mom, dad]);
  const me = await w.api(alexis, "GET me");
  // Valentine's Day is only for Mom's household: Alexis doesn't see it, Dad does.
  assert.deepEqual(codes(me.groups[0].members.find((m) => m.id === mom.id).occasions), [20270509, 20271225]);
  const dads = await w.api(dad, "GET me");
  assert.deepEqual(codes(dads.groups[0].members.find((m) => m.id === mom.id).occasions), [20270214, 20270509, 20271225]);
  await assert.rejects(w.api(alexis, "POST budget", { subjectId: mom.id, amount: "20", occasion: 20270214 }), /Pick one of their occasions/);
  const item = w.item(mom, "Scarf", 30);
  await w.api(alexis, "POST claim", { itemId: item, on: true, occasion: 20270509 });
  const gifts = await w.api(alexis, "GET tracker");
  const p = gifts.people.find((x) => x.id === mom.id);
  assert.ok(p.occasions.some((o) => o.code === 20270509 && o.name === "Mother's Day"));
  await assert.rejects(w.api(alexis, "POST budget", { subjectId: mom.id, amount: "20", occasion: 20270620 }), /Pick one of their occasions/);
  await w.api(alexis, "POST budget", { subjectId: mom.id, amount: "20", occasion: 20270509 });
});

test("a new circle starts with Christmas, Mother's Day and Father's Day", async () => {
  const w = world();
  const c = w.circle();
  const pat = w.person("Pat", { circle: c });
  const { group } = await w.api(pat, "POST family/start", { groupName: "Friends" });
  assert.deepEqual(w.sql("SELECT kind FROM circle_occasions WHERE group_id = ?", group.id).map((r) => r.kind).sort(), ["christmas", "fathers", "mothers"]);
});

test("a circle's admin turns holidays on and off and adds days of the circle's own", async () => {
  const w = world();
  w.today(20261226);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c });
  w.household([alexis, sam]);
  await w.api(alexis, "POST holidays/mine", { kinds: ["valentines"] });
  await w.api(alexis, "POST family/holiday", { groupId: c, kind: "valentines", on: true });
  await w.api(alexis, "POST family/holiday", { groupId: c, kind: "valentines", on: true }); // twice is fine
  await w.api(alexis, "POST family/holiday", { groupId: c, kind: "christmas", on: false });
  const { kind } = await w.api(alexis, "POST family/holiday", { groupId: c, custom: { name: "Grandma Day", month: 9, day: 8 } });
  const me = await w.api(sam, "GET me");
  assert.deepEqual(me.groups[0].holidays.sort((a, b) => a.kind.localeCompare(b.kind)), [{ kind, name: "Grandma Day", month: 9, day: 8 }, { kind: "valentines" }]);
  assert.deepEqual(me.groups[0].members.find((m) => m.id === alexis.id).occasions.map((o) => o.name), ["Valentine's Day", "Grandma Day"]);
  await w.api(alexis, "POST family/holiday", { groupId: c, kind, on: false });
  assert.equal((await w.api(sam, "GET me")).groups[0].holidays.length, 1);
});

test("only an admin changes holidays, only for a real holiday or day", async () => {
  const w = world();
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const sam = w.person("Sam", { circle: c });
  const stranger = w.person("Pat", { circle: w.circle("Other") });
  await assert.rejects(w.api(sam, "POST family/holiday", { groupId: c, kind: "valentines", on: true }), /Only the circle's admin/);
  await assert.rejects(w.api(stranger, "POST family/holiday", { groupId: c, kind: "valentines", on: true }), /Circle not found/);
  await assert.rejects(w.api(alexis, "POST family/holiday", { groupId: c, kind: "arbor", on: true }), /Pick a holiday/);
  await assert.rejects(w.api(alexis, "POST family/holiday", { groupId: c, custom: { name: "X", month: 2, day: 30 } }), /Pick a day/);
  await assert.rejects(w.api(alexis, "POST family/holiday", { groupId: c, custom: { name: "", month: 2, day: 3 } }), /Name/);
  for (let i = 0; i < 10; i++) await w.api(alexis, "POST family/holiday", { groupId: c, custom: { name: `Day ${i}`, month: 3, day: i + 1 } });
  await assert.rejects(w.api(alexis, "POST family/holiday", { groupId: c, custom: { name: "One more", month: 4, day: 1 } }), /10 days of its own/);
});

test("Gifts gets holiday names, and History files a holiday gift under its holiday", async () => {
  const w = world();
  w.today(20270601);
  const c = w.circle("Family", { holidays: ["christmas", "mothers"] });
  const alexis = w.person("Alexis", { circle: c });
  const mom = w.person("Mom", { circle: c, birthday: "03-05", celebrates: ["mothers"] });
  w.run("INSERT INTO circle_occasions (group_id, kind, name, month, day, created_at) VALUES (?, 'custom:g1', 'Grandma Day', 9, 8, '2027-01-01')", c);
  const t = await w.api(alexis, "GET tracker");
  assert.equal(t.holidays.mothers, "Mother's Day");
  assert.equal(t.holidays["custom:g1"], "Grandma Day");
  w.run("INSERT INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, spent_cents, created_at) VALUES (?, ?, 20270509, 'idea', 'x1', 'Scarf', 3000, '2027-05-01')", alexis.id, mom.id);
  w.run("INSERT INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, spent_cents, created_at) VALUES (?, ?, 20270305, 'idea', 'x2', 'Book', 2000, '2027-03-01')", alexis.id, mom.id);
  const { gifts } = await w.api(alexis, "GET history");
  const by = Object.fromEntries(gifts.map((g) => [g.title, [g.occasion, g.occasionName || null]]));
  assert.deepEqual(by, { Scarf: ["mothers", "Mother's Day"], Book: ["birthday", null] });
});

test("each person turns on Mother's, Father's and Valentine's Day for themselves or someone they look after", async () => {
  const w = world();
  w.today(20261226);
  const c = w.circle("Family", { holidays: ["christmas", "mothers", "fathers", "valentines"] });
  const alexis = w.person("Alexis", { circle: c });
  const mom = w.person("Mom", { circle: c });
  const gran = w.person("Gran", { circle: c, managedBy: alexis });
  // Nothing personal is on until they say so; Valentine's isn't offered without a household.
  let me = await w.api(mom, "GET me");
  assert.deepEqual(me.me.holidays, { offered: ["mothers", "fathers"], mine: [], asked: false });
  assert.deepEqual(codes((await w.api(alexis, "GET me")).groups[0].members.find((m) => m.id === mom.id).occasions), [20271225]);
  await w.api(mom, "POST holidays/mine", { kinds: ["mothers", "mothers"] });
  me = await w.api(mom, "GET me");
  assert.deepEqual(me.me.holidays, { offered: ["mothers", "fathers"], mine: ["mothers"], asked: true });
  assert.deepEqual(codes((await w.api(alexis, "GET me")).groups[0].members.find((m) => m.id === mom.id).occasions), [20270509, 20271225]);
  // "Not now" saves nothing and stops asking.
  await w.api(alexis, "POST holidays/mine", { kinds: [] });
  assert.deepEqual((await w.api(alexis, "GET me")).me.holidays, { offered: ["mothers", "fathers"], mine: [], asked: true });
  // A keeper sets them for someone they look after; nobody else can.
  await w.api(alexis, "POST holidays/mine", { kinds: ["mothers"], as: gran.id });
  assert.deepEqual(codes((await w.api(mom, "GET me")).groups[0].members.find((m) => m.id === gran.id).occasions), [20270509, 20271225]);
  await assert.rejects(w.api(mom, "POST holidays/mine", { kinds: ["fathers"], as: alexis.id }));
  await assert.rejects(w.api(mom, "POST holidays/mine", { kinds: ["christmas"] }), /Pick from the holidays listed/);
  await assert.rejects(w.api(mom, "POST holidays/mine", { kinds: "mothers" }), /Pick from the holidays listed/);
  // Turning one off keeps a gift already marked for it.
  const item = w.item(mom, "Scarf", 30);
  await w.api(alexis, "POST claim", { itemId: item, on: true, occasion: 20270509 });
  await w.api(mom, "POST holidays/mine", { kinds: [] });
  assert.equal(w.sql("SELECT season FROM claims WHERE item_id = ?", item)[0].season, 20270509);
});

test("someone's household is their own when a single person's occasions load (not another member's)", async () => {
  const w = world();
  w.today(20261226);
  const c = w.circle("Family", { holidays: ["christmas", "valentines"] });
  const rich = w.person("Rich", { circle: c, celebrates: ["valentines"] });
  const vicky = w.person("Vicky", { circle: c, celebrates: ["valentines"] });
  w.household([rich, vicky]);
  const sam = w.person("Sam", { circle: c, celebrates: ["valentines"] });
  // Sam has no household, so no Valentine's Day, even though the first members in the table do.
  await assert.rejects(w.api(rich, "POST budget", { subjectId: sam.id, amount: "20", occasion: 20270214 }), /Pick one of their occasions/);
  await w.api(vicky, "POST budget", { subjectId: rich.id, amount: "20", occasion: 20270214 });
  assert.equal((await w.api(sam, "GET list")).member.holidays, undefined);
});
