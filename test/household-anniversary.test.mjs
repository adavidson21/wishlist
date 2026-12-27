// A household's anniversary: set with the name in Edit household, shown under Key dates. Since migration 0073 it's a
// life date that only the household gives gifts for, so only the household sees it until they share it with everyone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

function setup() {
  const w = world();
  const c = w.circle("Family");
  const alexis = w.person("Alexis", { circle: c });
  const rich = w.person("Rich", { circle: c });
  const vicky = w.person("Vicky", { circle: c });
  const olivia = w.person("Olivia", { circle: c });
  const hh = w.household([rich, vicky], "The Oswalds");
  return { w, alexis, rich, vicky, olivia, hh };
}

test("the household sets an anniversary; leaving it out keeps it, '' clears it; the circle sees it once shared", async () => {
  const { w, alexis, rich, vicky, hh } = setup();
  await w.api(rich, "POST household/rename", { householdId: hh, name: "The Oswalds", anniversary: "06-21" });
  assert.equal((await w.api(vicky, "GET me")).households[hh].anniversary, "06-21");
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, null, "just us by default");
  const [d] = (await w.api(vicky, "GET me")).me.dates;
  assert.deepEqual({ kind: d.kind, both: d.both, audience: d.audience, year: d.year }, { kind: "anniversary", both: true, audience: "household", year: null });
  await w.api(vicky, "POST dates", { id: d.id, kind: "anniversary", month: 6, day: 21, audience: "all" });
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, "06-21");
  await w.api(rich, "POST household/rename", { householdId: hh, name: "Oswalds" });
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, "06-21");
  await w.api(rich, "POST household/rename", { householdId: hh, name: "Oswalds", anniversary: "" });
  assert.equal((await w.api(rich, "GET me")).households[hh].anniversary, null);
  assert.deepEqual(w.sql("SELECT id FROM life_dates"), []);
});

test("a made-up date is refused, and only the household can set it", async () => {
  const { w, rich, olivia, hh } = setup();
  await assert.rejects(w.api(rich, "POST household/rename", { householdId: hh, name: "", anniversary: "02-30" }));
  await assert.rejects(w.api(rich, "POST household/rename", { householdId: hh, name: "", anniversary: "June 21" }));
  // Olivia is in their circle but isn't in the household or the circle's admin.
  await assert.rejects(w.api(olivia, "POST household/rename", { householdId: hh, name: "", anniversary: "06-21" }));
});
