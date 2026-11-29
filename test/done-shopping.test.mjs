// "Done shopping" checks (migration 0054): per occasion, private to the shopper, optionally shown to their household,
// never to the person they're about.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, xmasCode } from "./harness.mjs";

function setup() {
  const w = world();
  const crew = w.circle("Holiday Crew");
  const alexis = w.person("Alexis", { circle: crew });
  const mike = w.person("Mike", { circle: crew });
  const olivia = w.person("Olivia", { circle: crew, birthday: "06-01" });
  const nolan = w.person("Nolan", { circle: crew });
  w.household([alexis, mike]);
  return { w, alexis, mike, olivia, nolan };
}
const xmasOf = async (w, who, subject) =>
  (await w.api(who, "GET tracker")).people.find((p) => p.id === subject.id)?.occasions.find((o) => o.christmas);

test("a check is just yours, and only for that occasion", async () => {
  const { w, alexis, mike, olivia, nolan } = setup();
  await w.api(alexis, "POST done", { subjectIds: [olivia.id], occasion: xmasCode(), done: true });
  const o = await xmasOf(w, alexis, olivia);
  assert.equal(o.done, true);
  assert.equal(o.doneMine, true);
  assert.deepEqual(o.doneBy, []);
  const bday = (await w.api(alexis, "GET tracker")).people.find((p) => p.id === olivia.id).occasions.find((x) => x.birthday);
  assert.equal(bday.done, false, "birthday is separate");
  assert.equal((await xmasOf(w, mike, olivia)).done, false, "household doesn't see it unless shared");
  assert.equal((await xmasOf(w, nolan, olivia)).done, false, "others don't");
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM shopping_done WHERE season = ?", xmasCode() + 10000)[0].n, 0, "next year starts fresh");
  await w.api(alexis, "POST done", { subjectIds: [olivia.id], occasion: xmasCode(), done: false });
  assert.equal((await xmasOf(w, alexis, olivia)).done, false);
});

test("sharing shows your checks to your household, never to the person they're about", async () => {
  const { w, alexis, mike, olivia } = setup();
  await w.api(alexis, "POST done/share", { on: true });
  assert.equal((await w.api(alexis, "GET tracker")).doneShared, true);
  await w.api(alexis, "POST done", { subjectIds: [olivia.id, mike.id], occasion: xmasCode(), done: true });
  const forMike = await xmasOf(w, mike, olivia);
  assert.equal(forMike.done, true);
  assert.equal(forMike.doneMine, false);
  assert.deepEqual(forMike.doneBy, ["Alexis"]);
  // Mike is in Alexis's household but the check about him stays hidden from him.
  const tr = await w.api(mike, "GET tracker");
  assert.ok(!tr.people.some((p) => p.id === mike.id));
  assert.equal(tr.people.filter((p) => p.occasions.some((o) => o.done)).length, 1, "only Olivia's check reaches Mike");
  assert.equal((await xmasOf(w, olivia, alexis))?.done ?? false, false, "Olivia never sees checks");
  await w.api(alexis, "POST done/share", { on: false });
  assert.equal((await xmasOf(w, mike, olivia)).done, false, "unshared");
});

test("works for people only you shop for, and not for strangers or yourself", async () => {
  const { w, alexis, mike } = setup();
  const { id } = await w.api(alexis, "POST managed/add", { name: "Ms. Rivera", justMe: true });
  await w.api(alexis, "POST done", { subjectIds: [id], occasion: xmasCode(), done: true });
  assert.equal((await xmasOf(w, alexis, { id })).done, true);
  const w2 = setup();
  const outsider = w2.w.person("Zed", { circle: w2.w.circle("Other") });
  assert.equal((await w.call(mike, "POST done", { subjectIds: [id], occasion: xmasCode(), done: true })).status, 404, "not shared with Mike");
  assert.equal((await w.call(alexis, "POST done", { subjectIds: [alexis.id], done: true })).status, 404);
  assert.equal((await w2.w.call(outsider, "POST done", { subjectIds: [w2.olivia.id], done: true })).status, 404);
});

test("deleting someone removes their checks", async () => {
  const { w, alexis, olivia } = setup();
  await w.api(alexis, "POST done", { subjectIds: [olivia.id], occasion: xmasCode(), done: true });
  w.run("UPDATE members SET pin_hash = NULL WHERE id = ?", olivia.id);
  await w.api(olivia, "POST account/delete", {});
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM shopping_done")[0].n, 0);
});
