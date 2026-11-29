// Last year's budgets in GET tracker (last_budget_cents), for the Set budgets sheet's "Use last year's budgets".
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, xmasCode } from "./harness.mjs";

const xmasOf = async (w, who, subject) =>
  (await w.api(who, "GET tracker")).people.find((p) => p.id === subject.id)?.occasions.find((o) => o.christmas);

test("last year's budget comes back with this year's occasion, yours or your household's", async () => {
  const w = world();
  const crew = w.circle("Crew");
  const alexis = w.person("Alexis", { circle: crew });
  const mike = w.person("Mike", { circle: crew });
  const richie = w.person("Richie", { circle: crew });
  const emily = w.person("Emily", { circle: crew });
  const last = xmasCode() - 10000;
  w.run("INSERT INTO budgets (author_id, subject_id, season, amount_cents) VALUES (?, ?, ?, ?)", alexis.id, richie.id, last, 9000);
  assert.equal((await xmasOf(w, alexis, richie)).last_budget_cents, 9000);
  assert.equal((await xmasOf(w, alexis, emily)).last_budget_cents, null);
  assert.equal((await xmasOf(w, mike, richie)).last_budget_cents, null, "someone else's own budget stays theirs");
  // In a household, the shared one.
  const hh = w.household([alexis, mike]);
  w.run("INSERT INTO household_budgets (household_id, target, season, amount_cents) VALUES (?, ?, ?, ?)", hh, `m:${emily.id}`, last, 5000);
  assert.equal((await xmasOf(w, mike, emily)).last_budget_cents, 5000);
  assert.equal((await xmasOf(w, alexis, emily)).last_budget_cents, 5000);
  // Two years ago doesn't count.
  w.run("INSERT INTO budgets (author_id, subject_id, season, amount_cents) VALUES (?, ?, ?, ?)", mike.id, richie.id, last - 10000, 7000);
  assert.equal((await xmasOf(w, mike, richie)).last_budget_cents, null);
  // And last year's budget never shows up as an occasion of its own.
  const p = (await w.api(alexis, "GET tracker")).people.find((x) => x.id === richie.id);
  assert.ok(p.occasions.every((o) => o.code >= xmasCode() - 10000 + 1));
});
