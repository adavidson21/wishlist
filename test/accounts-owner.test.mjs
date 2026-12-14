// Wave 3 (src/owner.js): Accounts owns circles and households once ACCOUNTS_OWNER is "on". With it off (the default),
// Hints must never call one of the new Accounts write methods. With it on: every circle and household change asks
// Accounts first and changes Hints only on a yes; a pull copies changes made elsewhere; only people who joined Hints
// get in. Runs against the stand-in (test/fake-accounts.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, ACCOUNTS_OFF } from "./harness.mjs";

const skip = ACCOUNTS_OFF ? "runs only with Accounts on" : false;
const cookieOf = (setCookie) => (setCookie || []).find((c) => c.startsWith("ad_session="))?.split(";")[0] || null;
const READS = ["world", "changesSince", "circleCode"];

// Alexis starts Davidsons (Ask to join on), Mike joins with the code and is let in, all with the switch off.
async function family(w) {
  const a = await w.call(null, "POST start", { name: "Alexis", pin: "1234", groupName: "Davidsons" });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const alexis = { name: "Alexis", token: a.body.token, id: w.sql("SELECT id FROM members WHERE name = 'Alexis'")[0].id };
  const g = w.sql("SELECT id, join_code FROM groups")[0];
  const m = await w.call(null, "POST join", { code: g.join_code, name: "Mike", pin: "2222" });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  const mike = { name: "Mike", token: m.body.token, id: w.sql("SELECT id FROM members WHERE name = 'Mike'")[0].id };
  await w.api(alexis, "POST family/request", { groupId: g.id, memberId: mike.id, allow: true });
  return { alexis, mike, g };
}

// The switch, the way wave 3c does it: ACCOUNTS_OWNER on, then the owner calls owner/adopt once.
async function switched(w, who) {
  w.env.ACCOUNTS_OWNER = "on";
  const r = await w.call(who, "POST owner/adopt", { confirm: "adopt" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  w.run("DELETE FROM app_keys WHERE name = 'accounts_pulled_at'");
}
const pullNow = async (w, who) => {
  w.run("DELETE FROM app_keys WHERE name = 'accounts_pulled_at'");
  await w.api(who, "GET me");
};

test("switch off: circle and household changes make no Accounts write calls (and no pulls)", async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await w.api(alexis, "POST family/edit", { groupId: g.id, name: "The Davidsons", askToJoin: false });
  await w.api(alexis, "POST family/code", { groupId: g.id });
  await w.api(alexis, "POST family/admin", { groupId: g.id, memberId: mike.id, on: true });
  await w.api(alexis, "POST family/admin", { groupId: g.id, memberId: mike.id, on: false });
  const other = await w.api(alexis, "POST family/start", { groupName: "Book club" });
  await w.api(alexis, "POST family/add", { groupId: other.group.id, memberIds: [mike.id] });
  await w.api(alexis, "POST household/add", { memberId: mike.id }); // Alexis runs Davidsons: Mike goes straight in
  await w.api(alexis, "POST household/rename", { name: "The D's" });
  await w.api(alexis, "POST household/circle", { groupId: g.id, on: true });
  await w.api(alexis, "POST household/circle", { groupId: g.id, on: false });
  await w.api(mike, "POST household/remove", { memberId: mike.id });
  await w.api(alexis, "POST family/leave", { groupId: other.group.id });
  await w.call(null, "POST session/join", {}, { cookie: "ad_session=x" });
  assert.equal((await w.call(alexis, "POST owner/adopt", { confirm: "adopt" })).status, 409, "the switch helper needs ACCOUNTS_OWNER on");
  assert.deepEqual(w.accounts.writes, [], "no contract write calls");
  assert.deepEqual(w.accounts.calls.filter((c) => READS.includes(c[0])), [], "no world or changesSince reads");
  // Still copying to Accounts the old way.
  if (!ACCOUNTS_OFF) assert.ok(w.accounts.calls.some((c) => c[0] === "sync"));
});

test("switch on without Accounts on (ACCOUNTS_MODE off) is still off", { skip }, async () => {
  const w = world();
  w.env.ACCOUNTS_MODE = "off";
  w.env.ACCOUNTS_OWNER = "on";
  const { alexis } = await family(w);
  await w.api(alexis, "POST family/start", { groupName: "Book club" });
  assert.equal(w.accounts.calls.length, 0);
});

test("owner/adopt: a last full copy (with Ask to join), then adopt, then sync stops", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  assert.equal((await w.call(mike, "POST owner/adopt", { confirm: "adopt" })).status, 404, "owner only");
  await switched(w, alexis);
  assert.equal(w.accounts.adopted, true);
  const last = w.accounts.calls.filter((c) => c[0] === "sync").at(-1);
  assert.equal(last[2].full, true);
  assert.equal(last[1].circles.find((c) => c.id === g.id).askToJoin, true, "Ask to join goes over with the last copy");
  assert.equal(w.accounts.circles.get(g.id).owner, "accounts");
  const before = w.accounts.calls.filter((c) => c[0] === "sync").length;
  await w.api(mike, "POST profile", { sizes: { shirt: "M" } });
  await w.call(alexis, "POST owner/adopt", { confirm: "nope" });
  assert.equal(w.accounts.calls.filter((c) => c[0] === "sync").length, before, "no more sync snapshots");
});

test("switch on: Accounts first, then Hints, with Accounts' ids and codes", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  const n = w.accounts.calls.length;
  const r = await w.api(alexis, "POST family/start", { groupName: "Book club" });
  const sent = w.accounts.calls.slice(n).map((c) => c[0]);
  assert.ok(sent.includes("circleStart"));
  const c = w.accounts.circles.get(r.group.id);
  assert.ok(c, "Hints' circle has Accounts' id");
  assert.equal(r.group.code, c.code, "and Accounts' code");
  assert.equal(w.sql("SELECT join_code FROM groups WHERE id = ?", r.group.id)[0].join_code, c.code);

  await w.api(alexis, "POST family/edit", { groupId: g.id, name: "The Davidsons" });
  assert.equal(w.accounts.circles.get(g.id).name, "The Davidsons");
  assert.equal(w.sql("SELECT name FROM groups WHERE id = ?", g.id)[0].name, "The Davidsons");

  // Adding Mike: Accounts invites him (he uses an app), so Hints asks him too, and his yes goes through Accounts.
  const add = await w.api(alexis, "POST family/add", { groupId: r.group.id, memberIds: [mike.id] });
  assert.deepEqual(add, { added: 0, asked: 1 });
  const inv = w.sql("SELECT id FROM circle_invites WHERE group_id = ? AND member_id = ?", r.group.id, mike.id)[0];
  await w.api(mike, "POST family/answer", { id: inv.id, accept: true });
  assert.ok(w.accounts.circles.get(r.group.id).members.has(mike.id));
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", r.group.id, mike.id)[0].n, 1);

  await w.api(mike, "POST family/leave", { groupId: r.group.id });
  assert.equal(w.accounts.circles.get(r.group.id).members.has(mike.id), false);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", r.group.id, mike.id)[0].n, 0);
});

test("switch on: Accounts saying no (or being down) leaves Hints unchanged", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  w.accounts.refuse.circleEdit = { status: 403, error: "Only the circle's admin can do that." };
  const r = await w.call(alexis, "POST family/edit", { groupId: g.id, name: "Nope" });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, "Only the circle's admin can do that.", "Accounts' words, as is");
  assert.equal(w.sql("SELECT name FROM groups WHERE id = ?", g.id)[0].name, "Davidsons");

  w.accounts.refuse.circleRemove = { status: 409, error: "Not now." };
  assert.equal((await w.call(alexis, "POST family/remove", { groupId: g.id, memberId: mike.id })).status, 409);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", g.id, mike.id)[0].n, 1);

  w.accounts.down = true;
  const down = await w.call(alexis, "POST family/start", { groupName: "Book club" });
  assert.equal(down.status, 503);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM groups")[0].n, 1, "no circle made");
  const hh = await w.call(alexis, "POST household/add", { memberId: mike.id });
  assert.equal(hh.status, 503);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM households")[0].n, 0);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM household_requests")[0].n, 0);
});

test("switch on: households go through Accounts; people someone looks after stay in Hints", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  // Alexis has no household: hers starts (Accounts homeStart), then Mike is asked (homeAsk), even though she's his admin.
  const add = await w.api(alexis, "POST household/add", { memberId: mike.id });
  assert.equal(add.asked, true);
  const hid = w.sql("SELECT household_id FROM members WHERE id = ?", alexis.id)[0].household_id;
  assert.ok(w.accounts.homes.get(hid), "Hints' household has Accounts' id");
  const req = w.sql("SELECT id FROM household_requests WHERE member_id = ?", mike.id)[0];
  await w.api(mike, "POST household/answer", { id: req.id, accept: true });
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", mike.id)[0].household_id, hid);
  assert.equal(w.accounts.people.get(mike.id).homeId, hid);

  await w.api(alexis, "POST household/rename", { name: "The D's" });
  assert.equal(w.accounts.homes.get(hid).name, "The D's");
  await w.api(alexis, "POST household/circle", { groupId: g.id, on: true });
  assert.ok(w.accounts.homes.get(hid).circles.has(g.id));

  // Someone Alexis looks after: Hints only, no Accounts call.
  const n = w.accounts.writes.length;
  const kid = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: true });
  assert.ok(kid);
  assert.equal(w.accounts.writes.length, n);

  // Things the contract has no method for yet answer plainly instead of going out of step.
  assert.equal((await w.call(mike, "POST join/cancel", {})).status, 409);
});

test("switch on: a new person signs up in Accounts first and keeps its id", { skip }, async () => {
  const w = world();
  const { alexis, g } = await family(w);
  await switched(w, alexis);
  const code = w.sql("SELECT join_code FROM groups WHERE id = ?", g.id)[0].join_code;
  const r = await w.call(null, "POST join", { code, name: "Lisa", pin: "3333" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pending, true, "Davidsons asks to join, in Accounts too");
  const id = w.sql("SELECT id FROM members WHERE name = 'Lisa'")[0].id;
  assert.equal(w.accounts.people.get(id)?.name, "Lisa");
  assert.ok(w.accounts.requests.get(g.id).has(id));
  assert.ok(cookieOf(r.setCookie), "signUp's shared session is used");
});

test("switch on: the pull copies changes made outside Hints, and only people who joined Hints", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  const fake = w.accounts;
  // Made elsewhere (say Kitch): a rename, Mike taken out, Ask to join off, and a Kitch-only person let in.
  await fake.circleEdit(alexis.id, { circleId: g.id, name: "Davidson Crew" });
  await fake.circleRemove(alexis.id, { circleId: g.id, personId: mike.id });
  await fake.circleAskToJoin(alexis.id, { circleId: g.id, on: false });
  const kitch = await fake.signUp({ name: "Rosa", pin: "4444", app: "kitch", code: w.sql("SELECT join_code FROM groups WHERE id = ?", g.id)[0].join_code });
  assert.ok(kitch.ok, JSON.stringify(kitch));
  const k = await fake.circleStart(alexis.id, { name: "Cookbook" });

  await pullNow(w, alexis);
  assert.equal(w.sql("SELECT name FROM groups WHERE id = ?", g.id)[0].name, "Davidson Crew");
  assert.equal(w.sql("SELECT ask_to_join FROM groups WHERE id = ?", g.id)[0].ask_to_join, 0);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", g.id, mike.id)[0].n, 0);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM members WHERE id = ?", kitch.personId)[0].n, 0, "Rosa hasn't joined Hints");
  const cook = w.sql("SELECT name, join_code, created_by FROM groups WHERE id = ?", k.circle.id)[0];
  assert.deepEqual(cook, { name: "Cookbook", join_code: k.circle.code, created_by: alexis.id });
  const seq = Number(w.sql("SELECT value FROM app_keys WHERE name = 'accounts_seq'")[0].value);
  assert.equal(seq, fake.changes.length);

  // Rosa joins Hints: the next pull copies her in.
  await fake.joinApp(kitch.personId, "hints");
  await pullNow(w, alexis);
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", g.id, kitch.personId)[0].n, 1);

  // At most once a minute.
  const pulls = fake.calls.filter((c) => c[0] === "changesSince").length;
  await w.api(alexis, "GET me");
  await w.api(alexis, "GET me");
  assert.equal(fake.calls.filter((c) => c[0] === "changesSince").length, pulls);
});

test("switch on: someone signed in elsewhere who hasn't joined Hints sees Join Hints first", { skip }, async () => {
  const w = world();
  const { alexis } = await family(w);
  await switched(w, alexis);
  const rosa = await w.accounts.signUp({ name: "Rosa", pin: "4444", app: "kitch" });
  const cookie = rosa.cookie ? rosa.cookie.split(";")[0] : (await w.accounts.open(rosa.personId, "kitch")).cookie.split(";")[0];
  const r = await w.call(null, "POST session/adopt", {}, { cookie });
  assert.equal(r.status, 403);
  assert.deepEqual(r.body.detail, { joinHints: true, name: "Rosa" });
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM members WHERE id = ?", rosa.personId)[0].n, 0, "nothing stored before joining");

  const joined = await w.call(null, "POST session/join", {}, { cookie });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.name, "Rosa");
  assert.ok(w.accounts.people.get(rosa.personId).apps.has("hints"));
  const me = await w.api({ token: joined.body.token }, "GET me");
  assert.equal(me.me.id, rosa.personId);
  // Next time, straight in.
  assert.equal((await w.call(null, "POST session/adopt", {}, { cookie })).status, 200);
});
