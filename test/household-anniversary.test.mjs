// A household's anniversary (migration 0061): set with the name in Edit household, shown under Key dates.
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

test("the household sets an anniversary and the circle sees it; leaving it out keeps it, '' clears it", async () => {
  const { w, alexis, rich, hh } = setup();
  await w.api(rich, "POST household/rename", { householdId: hh, name: "The Oswalds", anniversary: "06-21" });
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, "06-21");
  await w.api(rich, "POST household/rename", { householdId: hh, name: "Oswalds" });
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, "06-21");
  await w.api(rich, "POST household/rename", { householdId: hh, name: "Oswalds", anniversary: "" });
  assert.equal((await w.api(alexis, "GET me")).households[hh].anniversary, null);
});

test("a made-up date is refused, and only the household can set it", async () => {
  const { w, rich, olivia, hh } = setup();
  await assert.rejects(w.api(rich, "POST household/rename", { householdId: hh, name: "", anniversary: "02-30" }));
  await assert.rejects(w.api(rich, "POST household/rename", { householdId: hh, name: "", anniversary: "June 21" }));
  // Olivia is in their circle but isn't in the household or the circle's admin.
  await assert.rejects(w.api(olivia, "POST household/rename", { householdId: hh, name: "", anniversary: "06-21" }));
});
