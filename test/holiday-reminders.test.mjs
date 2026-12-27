// Holiday reminders (src/lib/notify.js reminders): a holiday a circle keeps gets "a week away" when you still need a
// gift for someone who has it, like Christmas. Days pinned with PUSH_DEV_TODAY.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";
import { HOLIDAYS } from "../src/lib/occasions.js";

const minus = (code, n) => {
  const d = new Date(Date.UTC(Math.floor(code / 10000), Math.floor(code / 100) % 100 - 1, code % 100 - n));
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
};

test("a week before Mother's Day, people still shopping hear about it; nothing for a circle without it", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const me = await A.api("me");
    const J = await w.join(me.groups[0].code, "Jo", "2222");
    await J.subscribe();
    await A.api("family/holiday", { groupId: me.groups[0].id, kind: "mothers", on: true });
    const y = new Date().getUTCFullYear() + 1;
    const day = HOLIDAYS.mothers.date(y);
    await w.vars({ PUSH_DEV_REMIND: "1", PUSH_DEV_TODAY: String(minus(day, 7)) });
    await w.cron();
    await w.settle();
    // Alexis hasn't turned Mother's Day on, so nobody hears about it for them.
    assert.equal(J.pushes().filter((x) => /Mother's Day/.test(x.title)).length, 0);
    await A.api("holidays/mine", { kinds: ["mothers"] });
    await w.cron();
    await w.settle();
    const p = J.pushes().find((x) => x.title === "Mother's Day is a week away");
    assert.ok(p, "Jo hears about Mother's Day");
    assert.equal(p.body, "Still need a gift for Alexis.");
    // Turned off: nothing the next time.
    await A.api("family/holiday", { groupId: me.groups[0].id, kind: "mothers", on: false });
    await w.vars({ PUSH_DEV_TODAY: String(minus(HOLIDAYS.mothers.date(y + 1), 7)) });
    await w.cron();
    await w.settle();
    assert.equal(J.pushes().filter((x) => /Mother's Day/.test(x.title)).length, 1);
  } finally { await w.close(); }
});

test("a week before someone's graduation, the people who shop for them hear about it by name", async () => {
  const w = await world();
  try {
    const A = await w.start("Alexis", "1111", "Fam");
    const me = await A.api("me");
    const J = await w.join(me.groups[0].code, "Jo", "2222");
    await J.subscribe();
    const y = new Date().getUTCFullYear() + 1;
    await A.api("dates", { kind: "graduation", month: 6, day: 12, year: y });
    await w.vars({ PUSH_DEV_REMIND: "1", PUSH_DEV_TODAY: String(minus(y * 10000 + 612, 7)) });
    await w.cron();
    await w.settle();
    const p = J.pushes().find((x) => x.title === "Alexis's graduation is a week away");
    assert.ok(p, "Jo hears about it");
    assert.equal(p.body, "You haven't picked a gift yet. Peek at their list?");
  } finally { await w.close(); }
});
