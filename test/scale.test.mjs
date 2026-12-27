// Growth: the screens people open all day keep working, and keep costing the same few queries, however many people,
// circles, wishes and ideas there are. test/harness.mjs fails any query with more than 100 bound values, like D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNTS_OFF, world } from "./harness.mjs";
import { runSchedule } from "../src/wishlist.js";
import { canSeeIdea, ideaViewer } from "../src/lib/wishes.js";
import { sharesGroup } from "../src/lib/members.js";

// Alexis and Mike share a household and `circles` circles of `each` other people, who all have one wish and one idea.
function town(circles, each) {
  const w = world();
  w.today(20261220);
  const cs = Array.from({ length: circles }, (_, i) => w.circle(`Circle ${i}`));
  const alexis = w.person("Alexis", { circles: cs });
  const mike = w.person("Mike", { circles: cs });
  w.household([alexis, mike]);
  const others = [];
  for (const [i, c] of cs.entries()) for (let k = 0; k < each; k++) others.push(w.person(`P${i}x${k}`, { circle: c }));
  for (const [k, p] of others.entries()) {
    w.item(p);
    idea(w, `idea${k}`, k % 2 ? alexis : mike, p, { hh: 1 });
  }
  return { w, cs, alexis, mike, others };
}
function idea(w, id, author, subject, { hh = 0, shared = 0 } = {}) {
  w.run("INSERT INTO private_ideas (id, author_id, subject_id, title, created_at, updated_at, hh_share, shared) VALUES (?, ?, ?, 'Idea', '2026-01-01', '2026-01-01', ?, ?)",
    id, author.id, subject.id, hh, shared);
  return id;
}
function notifiable(w, people) {
  for (const p of people) {
    w.run("INSERT INTO push_subs (endpoint, member_id, device_token, p256dh, auth, created_at) VALUES (?, ?, ?, 'a', 'b', '2026-01-01')", `https://push.invalid/${p.id}`, p.id, p.token);
  }
}
// How many times `fn` goes to the database (a batch is one trip).
async function trips(w, fn) {
  const real = w.env.DB;
  let n = 0;
  const wrap = (s) => ({ ...s, bind: (...a) => wrap(s.bind(...a)), first: (c) => (n++, s.first(c)), all: () => (n++, s.all()), run: () => (n++, s.run()) });
  w.env.DB = { ...real, prepare: (q) => wrap(real.prepare(q)), batch: (l) => (n++, real.batch(l)) };
  try { await fn(); } finally { w.env.DB = real; }
  return n;
}

test("someone who can see 200 people can open every main screen", async () => {
  const { w, alexis, others } = town(5, 40);
  const me = await w.api(alexis, "GET me");
  assert.equal(new Set(me.groups.flatMap((g) => g.members.map((m) => m.id))).size, 202);
  assert.equal((await w.api(alexis, "GET tracker")).people.length, 201);
  assert.equal(Object.keys((await w.api(alexis, "GET peeks")).people).length, 200);
  await w.api(alexis, "GET list", { member: others[0].id });
  await w.api(alexis, "GET looked");
  await w.api(alexis, "GET history");
});

test("copying to Accounts works past 100 people, after a change and at night", { skip: ACCOUNTS_OFF }, async () => {
  const { w, cs, alexis } = town(3, 50);
  await w.api(alexis, "POST family/edit", { groupId: cs[0], name: "The Davidsons" });
  assert.equal(w.accounts.people.size, 152, "everyone in her circles");
  w.accounts.people.clear();
  w.env.PUSH_DEV_HOUR = "3";
  await runSchedule(w.env);
  assert.equal(w.accounts.people.size, 152, "everyone, from the nightly copy");
  assert.deepEqual(w.sql("SELECT body FROM reports"), []);
});

test("main screens cost the same number of queries for 10 people as for 60", async () => {
  const small = town(2, 5), big = town(2, 30);
  for (const [key, args] of [["GET me"], ["GET peeks"], ["GET tracker"], ["GET list", (t) => ({ member: t.others[0].id })]]) {
    const count = (t) => trips(t.w, () => t.w.api(t.alexis, key, args?.(t)));
    assert.equal(await count(big), await count(small), key);
  }
});

test("a list with many shared ideas costs no more queries than one with a few", async () => {
  const count = async (n) => {
    const { w, alexis, mike, others } = town(1, 3);
    for (let k = 0; k < n; k++) idea(w, `more${k}`, mike, others[0], { shared: 1 });
    let ideas;
    const t = await trips(w, async () => { ideas = (await w.api(alexis, "GET list", { member: others[0].id })).suggestions.length; });
    assert.ok(ideas >= n);
    return t;
  };
  assert.equal(await count(40), await count(2));
});

test("holiday reminders ask the database once per person reminded, not once per person they shop for", async () => {
  const count = async (each) => {
    const { w, alexis, mike } = town(1, each);
    notifiable(w, [alexis, mike]);
    w.env.PUSH_DEV_HOUR = "9";
    w.env.PUSH_DEV_TODAY = "20261218"; // a week before Christmas
    // The made-up phones' keys aren't real, so each send logs an error. That's fine: only the queries are counted.
    const real = console.error;
    console.error = () => {};
    try { return await trips(w, () => runSchedule(w.env)); } finally { console.error = real; }
  };
  assert.equal(await count(40), await count(5));
});

// The set version has to answer exactly like the one-pair check, or an idea could reach the person it's for.
test("who sees an idea: circles, households, just-me people, and never the person it's for", async () => {
  const w = world();
  const [a, b] = [w.circle("A"), w.circle("B")];
  const alexis = w.person("Alexis", { circle: a }), mike = w.person("Mike", { circle: a });
  const mom = w.person("Mom", { circle: a }), zed = w.person("Zed", { circle: b });
  const kid = w.person("Kid", { circle: a, managedBy: alexis });
  const hh = w.household([alexis, mike, kid]);
  // Mike is in Zed's circle on his own, without the household.
  w.run("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, '2026-01-01', 1)", b, mike.id);
  const teacher = w.person("Teacher", { managedBy: mike }), driver = w.person("Driver", { managedBy: mike });
  w.run("UPDATE members SET just_me = 1, just_me_hh = ? WHERE id = ?", hh, teacher.id);
  w.run("UPDATE members SET just_me = 1 WHERE id = ?", driver.id);
  const people = [alexis, mike, mom, zed, kid, teacher, driver];
  for (const v of people) {
    const viewer = await ideaViewer(w.env, v.id);
    for (const p of people) assert.equal(viewer.shares.has(p.id), await sharesGroup(w.env, v.id, p.id), `${v.name} and ${p.name}`);
  }
  const sees = (who, author, subject, o) => canSeeIdea(w.env, who.id, { author_id: author.id, subject_id: subject.id, shared: 0, hh_share: 0, buyer_id: null, ...o });
  assert.equal(await sees(alexis, mike, mom, { hh_share: 1 }), true, "household");
  assert.equal(await sees(alexis, mike, teacher, { hh_share: 1 }), true, "a just-me person the household shares");
  assert.equal(await sees(alexis, mike, driver, { hh_share: 1 }), false, "a just-me person only Mike shops for");
  assert.equal(await sees(alexis, mike, zed, { hh_share: 1, shared: 1 }), false, "someone in a circle she isn't in");
  assert.equal(await sees(kid, mike, mom, { hh_share: 1 }), false, "a kid isn't a household planner");
  assert.equal(await sees(mom, mike, alexis, { hh_share: 1 }), false, "outside the household");
  assert.equal(await sees(mom, mike, alexis, { shared: 1 }), true, "shared with everyone");
  assert.equal(await sees(mom, mike, alexis, { buyer_id: mom.id }), true, "she marked it");
  assert.equal(await sees(mom, mike, mom, { shared: 1, hh_share: 1 }), false, "never the person it's for");
  assert.equal(await sees(mom, mom, alexis, {}), true, "your own");
});
