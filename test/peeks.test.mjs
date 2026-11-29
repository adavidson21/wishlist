// Circles home wish previews (GET peeks): up to 3 open wishes per person, top picks first, and the newest wishes
// across everyone. Taken wishes drop out, except for a kid whose purchases are hidden from you (that would give the
// surprise away). Hidden wishes and drafts never show, and neither do your own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, SHOP } from "./worker-harness.mjs";

test("previews show open wishes, skip taken ones, and never give a kid's surprise away", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const me = await A.api("me");
    const group = me.groups[0].id, code = me.groups[0].code;
    const S = await w.join(code, "Sam", "3333");
    const save = async (p, title, extra = {}) => (await p.api("item/save", { title, url: `${SHOP}${title.toLowerCase()}`, price: 20, ...extra })).id;
    const s = {};
    for (const t of ["Socks", "Scarf", "Hat", "Gloves"]) s[t] = await save(S, t);
    await S.api("item/save", { id: s.Gloves, title: "Gloves", url: `${SHOP}gloves`, price: 20, priority: "must" });
    for (const id of Object.values(s)) await S.api("item/publish", { id }).catch(() => {});
    const mine = await save(A, "Lamp");
    await A.api("item/publish", { id: mine }).catch(() => {});
    await A.api("claim", { itemId: s.Hat, on: true });

    // A kid Alexis looks after: Sam's purchase for Ella stays hidden from her, so the bike still shows.
    const ella = (await A.api("managed/add", { name: "Ella", groupIds: [group], joinHousehold: false, kid: true })).id;
    const bike = (await A.api("item/save", { as: ella, title: "Bike", url: `${SHOP}bike`, price: 150 })).id;
    await A.api("item/publish", { id: bike }).catch(() => {});
    await S.api("claim", { itemId: bike, on: true });
    await w.settle();

    const p = await A.api("peeks");
    const sams = p.people[S.id].map((x) => x.title);
    assert.equal(sams.length, 3, "three at most");
    assert.equal(sams[0], "Gloves", "top picks first");
    assert.ok(!sams.includes("Hat"), "a taken wish drops out");
    assert.ok(!p.people[A.id], "never your own");
    assert.deepEqual(p.people[ella].map((x) => x.title), ["Bike"], "a kid's taken wish still shows to the parent");
    assert.ok(p.fresh.length >= 4 && p.fresh.every((x) => x.owner !== A.id && x.title !== "Hat"));

    // Sam sees Ella's bike as taken (no surprise mode for him), so it's not in his previews.
    const sp = await S.api("peeks");
    assert.ok(!sp.people[ella], "Sam: the bike he bought is taken");
    assert.deepEqual(sp.people[A.id].map((x) => x.title), ["Lamp"]);
  } finally {
    await w.close();
  }
});
