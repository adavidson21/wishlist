// People you look after (Settings), "Ask Kendall for wishes", and the notifications the person keeping a list gets:
// when the person opens their invite, and when a list they keep is empty or stale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

test("People you look after lists who you keep, help with, and shop for alone", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const me = await A.api("me");
    const g = me.groups[0];
    const M = await w.join(g.code, "Mike", "2222");
    const jo = (await A.api("managed/add", { name: "Jo", groupIds: [g.id], joinHousehold: false })).id;
    const kid = (await M.api("managed/add", { name: "Kendall", groupIds: [g.id], joinHousehold: false, kid: true })).id;
    await A.api("managed/add", { name: "Mr Lee", justMe: true });
    await A.api("item/save", { as: jo, title: "Slippers" });
    await A.api("managed/invite", { memberId: jo });
    const { people } = await A.api("looked");
    const by = Object.fromEntries(people.map((p) => [p.name, p]));
    assert.deepEqual(Object.keys(by).sort(), ["Jo", "Kendall", "Mr Lee"], "Alexis runs the circle, so she helps with Kendall too");
    assert.equal(by.Jo.wishes, 1);
    assert.ok(by.Jo.updated);
    assert.equal(by.Jo.inviteSent, true);
    assert.equal(by.Jo.mine, true);
    assert.equal(by.Kendall.kid, true);
    assert.equal(by.Kendall.keeper, "Mike");
    assert.equal(by.Kendall.why, "circle");
    assert.equal(by["Mr Lee"].justMe, true);
    // Mike isn't an admin: only the people he added.
    assert.deepEqual((await M.api("looked")).people.map((p) => p.name), ["Kendall"]);
    // Removed people have nothing left to keep.
    await A.api("managed/remove", { memberId: jo });
    assert.ok(!(await A.api("looked")).people.some((p) => p.id === jo));
  } finally { await w.close(); }
});

test("a shopper can ask whoever keeps a list for wishes, once a week", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const g = (await A.api("me")).groups[0];
    const M = await w.join(g.code, "Mike", "2222");
    await A.subscribe();
    const jo = (await A.api("managed/add", { name: "Jo", groupIds: [g.id], joinHousehold: false })).id;
    assert.equal((await M.api("managed/ask", { memberId: jo })).keeper, "Alexis");
    await w.settle();
    const p = A.pushes().find((x) => x.title === "Mike is shopping for Jo");
    assert.ok(p, "the keeper hears about it");
    assert.match(p.body, /Jo's list is empty/);
    assert.equal(p.url, `/#person/${jo}`);
    await M.api("managed/ask", { memberId: jo });
    await w.settle();
    assert.equal(A.pushes().filter((x) => x.title === "Mike is shopping for Jo").length, 1, "only once a week");
    // The keeper (or anyone who can edit it) just adds wishes; people outside the circle get nothing.
    assert.equal((await A.raw("managed/ask", { memberId: jo })).status, 400);
    const O = await w.start("Olivia", "3333", "Other");
    assert.equal((await O.raw("managed/ask", { memberId: jo })).status, 404);
  } finally { await w.close(); }
});

test("the keeper hears when the person opens their invite", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const g = (await A.api("me")).groups[0];
    await A.subscribe();
    const jo = (await A.api("managed/add", { name: "Jo", groupIds: [g.id], joinHousehold: false })).id;
    const { token } = await A.api("managed/invite", { memberId: jo });
    const r = await w.request("/api/invite/claim", { body: { token, pin: "5555" } });
    assert.equal(r.status, 200);
    await w.settle();
    const p = A.pushes().find((x) => x.title === "Jo is on Hints now");
    assert.ok(p);
    assert.equal(p.url, `/#person/${jo}`);
    // Signing in again with the same link isn't news.
    await w.request("/api/invite/claim", { body: { token, pin: "5555" } });
    await w.settle();
    assert.equal(A.pushes().filter((x) => x.title === "Jo is on Hints now").length, 1);
  } finally { await w.close(); }
});

test("the keeper is reminded about empty and stale lists they keep", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const g = (await A.api("me")).groups[0];
    const M = await w.join(g.code, "Mike", "2222");
    await A.subscribe();
    await M.subscribe();
    const y = new Date().getUTCFullYear();
    const jo = (await A.api("managed/add", { name: "Jo", groupIds: [g.id], joinHousehold: false })).id;
    const sam = (await A.api("managed/add", { name: "Sam", groupIds: [g.id], joinHousehold: false })).id;
    await A.api("item/save", { as: sam, title: "Puzzle" });
    await (await w.db()).prepare("UPDATE items SET created_at = ?, updated_at = ? WHERE owner_id = ?").bind(`${y - 1}-03-01T00:00:00Z`, `${y - 1}-03-01T00:00:00Z`, sam).run();
    await w.vars({ PUSH_DEV_REMIND: "1", PUSH_DEV_TODAY: `${y}1116` });
    await w.cron();
    const titles = A.pushes().map((p) => p.title);
    assert.ok(titles.includes("Jo's list is empty"));
    assert.ok(titles.includes("Sam's list hasn't changed since last year"));
    assert.ok(!M.pushes().some((p) => /Jo's list|Sam's list/.test(p.title)), "only the keeper");
    await w.cron();
    assert.equal(A.pushes().filter((p) => p.title === "Jo's list is empty").length, 1, "once a year");
    // Three weeks before their birthday, an empty list gets a nudge.
    await (await w.db()).prepare("UPDATE members SET birthday = '03-22' WHERE id = ?").bind(jo).run();
    await w.vars({ PUSH_DEV_TODAY: `${y + 1}0301` });
    await w.cron();
    assert.ok(A.pushes().some((p) => p.title === "Jo's birthday is in 3 weeks" && /empty/.test(p.body)));
  } finally { await w.close(); }
});
