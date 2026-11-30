// Handing off a list you look after tells the new keeper, and their notification opens that person's list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

test("the new keeper gets a notification when a list is handed to them", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const me = await A.api("me");
    const J = await w.join(me.groups[0].code, "Jo", "2222");
    await J.subscribe();
    const kid = (await A.api("managed/add", { name: "Kendall", groupIds: [me.groups[0].id], joinHousehold: false })).id;
    await A.api("managed/handoff", { memberId: kid, toId: J.id });
    await w.settle();
    const p = J.pushes().find((x) => x.title === "You look after Kendall's list now");
    assert.ok(p, "Jo hears about it");
    assert.match(p.body, /^Alexis handed it to you\./);
    assert.equal(p.url, `/#person/${kid}`);
  } finally { await w.close(); }
});
