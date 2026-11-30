// One person, two accounts. Alexis sets up Mike's list before he's on Hints and hands it to his wife Jo. If Mike
// then signs up on his own as "Mikey" or "Michael Smith", he'd get a second, empty list. Joining asks "Is this you?"
// first: "That's me" nudges Jo to send his own link, "Not me" joins as someone new (and Jo still hears about it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./worker-harness.mjs";

async function setUp(w) {
  const A = await w.start("Alexis", "1111", "Fam");
  const me = await A.api("me");
  const group = me.groups[0].id, code = me.groups[0].code;
  const J = await w.join(code, "Jo", "2222");
  await A.subscribe();
  await J.subscribe();
  const mike = (await A.api("managed/add", { name: "Mike", lastName: "Smith", groupIds: [group], joinHousehold: false })).id;
  await A.api("managed/handoff", { memberId: mike, toId: J.id });
  return { A, J, group, code, mike };
}
const joinAs = (w, body) => w.request("/api/join", { body: { pin: "4444", ...body } });

test("a lookalike name gets asked 'Is this you?' before a second list is made", async () => {
  const w = await world();
  try {
    const { code, mike } = await setUp(w);
    for (const [name, lastName] of [["Mikey"], ["Michael", "Smith"], ["Mike Smith"], ["mike", "Smyth"], ["Mik"]]) {
      const r = await joinAs(w, { code, name, lastName });
      assert.equal(r.status, 409, `${name} ${lastName || ""}`);
      assert.equal(r.data.detail.waiting[0].id, mike);
      assert.equal(r.data.detail.waiting[0].by, "Jo");
      assert.equal(r.data.detail.waiting[0].byId, undefined);
    }
    // Different people are let straight in.
    for (const [name, lastName] of [["Maria"], ["Mike", "Jones"], ["Jo", "Smith"]]) {
      const r = await joinAs(w, { code, name, lastName });
      assert.equal(r.status, 200, `${name} ${lastName || ""}: ${JSON.stringify(r.data)}`);
    }
    const db = await w.db();
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM members WHERE name LIKE 'Mi%'").first()).n, 2, "only Mike and Mike Jones");
  } finally {
    await w.close();
  }
});

test("'That's me' tells whoever set up the list to send the link, once an hour", async () => {
  const w = await world();
  try {
    const { A, J, code, mike } = await setUp(w);
    const r = await w.request("/api/claim/ask", { body: { code, memberId: mike } });
    assert.equal(r.status, 200);
    assert.equal(r.data.by, "Jo");
    await w.request("/api/claim/ask", { body: { code, memberId: mike } });
    await w.settle();
    assert.equal(J.pushes().filter((p) => p.title === "Mike is trying to get into Hints").length, 1);
    assert.equal(A.pushes().filter((p) => p.title === "Mike is trying to get into Hints").length, 1, "the circle's admin too");
    // Not for kids, people who use the app, or a made-up id.
    assert.equal((await w.request("/api/claim/ask", { body: { code, memberId: J.id } })).status, 404);
    // Nothing was created.
    assert.equal((await (await w.db()).prepare("SELECT COUNT(*) AS n FROM members").first()).n, 3);
  } finally {
    await w.close();
  }
});

test("'Not me' joins as someone new and gives the manager a heads up", async () => {
  const w = await world();
  try {
    const { J, code } = await setUp(w);
    const r = await joinAs(w, { code, name: "Mikey", notThem: true });
    assert.equal(r.status, 200);
    await w.settle();
    assert.ok(J.pushes().some((p) => p.title === "Mikey just joined Fam" && p.body.includes("not Mike")));
    // The exact same name still needs a last name, even after "Not me".
    const same = await joinAs(w, { code, name: "Mike", lastName: "Smith", notThem: true });
    assert.equal(same.status, 409);
  } finally {
    await w.close();
  }
});

test("signed in on your own first, joining the circle asks too", async () => {
  const w = await world();
  try {
    const { J, code, group } = await setUp(w);
    const solo = await w.request("/api/start", { body: { name: "Michael", pin: "5555" } });
    assert.equal(solo.status, 200);
    const M = { raw: (path, body) => w.request(`/api/${path}`, { token: solo.data.token, body }) };
    const r = await M.raw("family/join", { code });
    assert.equal(r.status, 409);
    assert.equal(r.data.detail.waiting[0].name, "Mike");
    const ok = await M.raw("family/join", { code, notThem: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.group.id, group);
    await w.settle();
    assert.ok(J.pushes().some((p) => p.title === "Michael just joined Fam"));
  } finally {
    await w.close();
  }
});

test("newer circles still won't hand a list over from the circle link, and tell the manager", async () => {
  const w = await world();
  try {
    const { J, code, mike } = await setUp(w);
    const r = await joinAs(w, { code, memberId: mike });
    assert.equal(r.status, 403);
    assert.match(r.data.error, /^Jo needs to send you your own link/);
    await w.settle();
    assert.ok(J.pushes().some((p) => p.title === "Mike is trying to get into Hints"));
  } finally {
    await w.close();
  }
});
