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

test("switch on: households go through Accounts, and so do people someone looks after", { skip }, async () => {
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

  // Someone Alexis looks after (wave 3c): Accounts makes them first, looked after by her, and Hints uses its id.
  const kid = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: true });
  assert.equal(w.accounts.people.get(kid.id)?.managedBy, alexis.id);
  assert.equal(w.accounts.people.get(kid.id).homeId, hid);

  // Cancelling a join request you don't have is fine (nothing to send).
  assert.equal((await w.call(mike, "POST join/cancel", {})).status, 200);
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

// ---------- wave 3c (contract section 8) ----------
const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const PHOTO2 = "data:image/png;base64,iVBORw0KGgo=";
const READS3C = [...READS, "photo", "lookupCode"];
const count = (w, q, ...a) => w.sql(q, ...a)[0].n;
// Someone already in the circle, added after Alexis (so she still runs Hints).
const later = (w, name, g) => {
  const p = w.person(name, { circle: g.id });
  w.run("UPDATE members SET created_at = '2099-01-01T00:00:00.000Z' WHERE id = ?", p.id);
  return p;
};
const writesNamed = (w, m) => w.accounts.writes.filter((c) => c[0] === m);

test("switch off: the wave 3c routes make no Accounts write calls or reads either", async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  const pat = later(w, "Pat", g);
  assert.equal((await w.api(mike, "POST household/add", { memberId: pat.id })).asked, true);
  await w.api(mike, "POST household/uninvite", { id: w.sql("SELECT id FROM household_requests")[0].id });
  await w.api(alexis, "POST profile", { name: "Alexis", lastName: "D", kid: false, pin: "9999", photo: PHOTO });
  await w.api(alexis, "POST pin/clear", { memberId: mike.id });
  await w.api(alexis, "POST me/link", { on: true });
  await w.api(alexis, "POST family/edit", { groupId: g.id, photo: PHOTO });
  const ella = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: false });
  await w.api(alexis, "POST profile", { as: ella.id, name: "Ella", lastName: "D" });
  await w.api(alexis, "POST managed/invite", { memberId: ella.id });
  await w.api(alexis, "POST managed/uninvite", { memberId: ella.id });
  await w.api(alexis, "POST household/create", { groupId: g.id, memberIds: [ella.id] });
  await w.api(alexis, "POST household/new", { groupId: g.id, people: [{ name: "Gran" }] });
  await w.api(alexis, "POST household/add", { memberId: mike.id });
  await w.api(alexis, "POST household/photo", { photo: PHOTO });
  await w.api(alexis, "POST managed/handoff", { memberId: ella.id, toId: mike.id });
  const kid = await w.api(alexis, "POST managed/add", { name: "Sam", groupIds: [g.id], joinHousehold: false });
  await w.api(alexis, "POST managed/release", { memberId: kid.id });
  const kid2 = await w.api(alexis, "POST managed/add", { name: "Bo", groupIds: [g.id], joinHousehold: false });
  await w.api(alexis, "POST managed/remove", { memberId: kid2.id });
  await w.api(alexis, "POST managed/add", { name: "Teacher", justMe: true });
  const lisa = await w.call(null, "POST join", { code: g.join_code, name: "Lisa", pin: "3333" });
  await w.api({ token: lisa.body.token }, "POST join/cancel", {});
  await w.call(null, "POST lookup", { code: "ZZZZZZ" });
  assert.equal((await w.call(null, "GET accounts/photo", { kind: "circle", id: g.id })).status, 404);
  assert.equal((await w.api(alexis, "POST owner/adopt", { confirm: "preview" })).preview, true);
  assert.equal((await w.call(alexis, "POST owner/unadopt", { confirm: "unadopt" })).status, 409);
  assert.deepEqual(w.accounts.writes, [], "no contract write calls");
  assert.deepEqual(w.accounts.calls.filter((c) => READS3C.includes(c[0])), [], "no world, changesSince, photo or lookupCode reads");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM app_keys WHERE name = 'accounts_owner'"), 0);
});

test("owner/adopt: preview, then pending, photos and whole households go to Accounts", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  // Waiting in Hints: Lisa asks to join Davidsons, Mike is invited to Book club, Mike asks Alexis into a household.
  const lisa = await w.call(null, "POST join", { code: g.join_code, name: "Lisa", pin: "3333" });
  const lisaId = w.sql("SELECT id FROM members WHERE name = 'Lisa'")[0].id;
  assert.equal(lisa.body.pending, true);
  const book = await w.api(alexis, "POST family/start", { groupName: "Book club" });
  // (Whoever runs Hints adds people straight in, so the invite is made as another admin would.)
  w.run("INSERT INTO circle_invites (id, group_id, member_id, invited_by, created_at) VALUES ('inv1', ?, ?, ?, '2026-12-01')", book.group.id, mike.id, alexis.id);
  await w.api(mike, "POST household/add", { memberId: alexis.id });
  // A household (Alexis and someone she looks after) in Davidsons, and photos.
  await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: false });
  const hh = (await w.api(alexis, "POST household/new", { groupId: g.id, people: [{ name: "Gran" }] })).household.id;
  await w.api(alexis, "POST profile", { photo: PHOTO });
  await w.api(alexis, "POST family/edit", { groupId: g.id, photo: PHOTO2 });
  await w.api(alexis, "POST household/photo", { householdId: hh, photo: PHOTO });

  const preview = await w.api(alexis, "POST owner/adopt", { confirm: "preview" });
  assert.deepEqual(preview.pending, { joinRequests: 1, circleInvites: 1, homeAsks: 1 }, JSON.stringify(preview));
  assert.deepEqual(preview.pending, { joinRequests: 1, circleInvites: 1, homeAsks: 1 });
  assert.equal(preview.photos, 3);
  assert.equal(preview.homeAsksNoHousehold, 1, "Mike's ask has no household yet: the checklist says to clear it first");
  assert.equal(preview.fits, true);
  assert.equal(w.accounts.calls.filter((c) => c[0] === "adopt").length, 0, "preview calls nothing");

  await switched(w, alexis);
  const adopt = w.accounts.calls.find((c) => c[0] === "adopt")[1];
  assert.equal(adopt.by, alexis.id);
  assert.deepEqual(adopt.pending.joinRequests.map((r) => [r.circleId, r.personId]), [[g.id, lisaId]]);
  assert.deepEqual(adopt.pending.circleInvites.map((r) => [r.circleId, r.personId, r.from]), [[book.group.id, mike.id, alexis.id]]);
  assert.deepEqual(adopt.pending.homeAsks.map((r) => [r.homeId, r.personId, r.from]), [[null, alexis.id, mike.id]]);
  assert.ok(adopt.pending.joinRequests[0].at);
  assert.deepEqual(adopt.photos.map((p) => `${p.kind}:${p.id}`).sort(), [`circle:${g.id}`, `home:${hh}`, `person:${alexis.id}`].sort());
  assert.equal(adopt.photos.find((p) => p.kind === "circle").data, PHOTO2);
  const last = w.accounts.calls.filter((c) => c[0] === "sync").at(-1)[1];
  assert.deepEqual(last.circles.find((c) => c.id === g.id).homeIds, [hh], "whole households go with the last copy");
  assert.deepEqual(adopt.circles.find((c) => c.id === g.id), { id: g.id, homeIds: [hh], code: g.join_code }, "and with adopt, with the code");
  assert.equal(w.accounts.calls.filter((c) => c[0] === "adopt").length, 1, "one call");
  assert.equal(w.accounts.circles.get(g.id).code, g.join_code, "admins keep their code");
  // Accounts has them: Lisa's request can be answered there, and nothing in Hints moved.
  assert.ok(w.accounts.requests.get(g.id).has(lisaId));
  assert.ok(w.accounts.homes.get(hh).circles.has(g.id));
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_households WHERE group_id = ? AND household_id = ?", g.id, hh), 1, "the pull keeps it");
  assert.equal(w.sql("SELECT photo FROM groups WHERE id = ?", g.id)[0].photo, PHOTO2);
});

test("owner/unadopt: Accounts takes copies again and Hints goes back to its own changes", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  assert.equal((await w.call(mike, "POST owner/unadopt", { confirm: "unadopt" })).status, 404, "owner only");
  assert.equal((await w.call(alexis, "POST owner/unadopt", {})).status, 400);
  const r = await w.api(alexis, "POST owner/unadopt", { confirm: "unadopt" });
  assert.equal(r.ok, true);
  assert.equal(w.accounts.adopted, false);
  assert.equal(w.accounts.circles.get(g.id).owner, "hints");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM app_keys WHERE name = 'accounts_owner'"), 0);
  // Back to the old path: Hints changes first, then copies (sync); no write-through, no pulls.
  const n = w.accounts.calls.length;
  w.run("DELETE FROM app_keys WHERE name = 'accounts_pulled_at'");
  await w.api(alexis, "POST family/edit", { groupId: g.id, name: "Back home" });
  const sent = w.accounts.calls.slice(n).map((c) => c[0]);
  assert.ok(sent.includes("sync"));
  assert.ok(!sent.includes("circleEdit") && !sent.includes("changesSince"), sent.join());
  assert.equal(w.accounts.circles.get(g.id).name, "Back home");
  // And switching again works.
  const again = await w.call(alexis, "POST owner/adopt", { confirm: "adopt" });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(w.accounts.adopted, true);
  assert.equal(w.sql("SELECT value FROM app_keys WHERE name = 'accounts_owner'")[0].value, "adopted");
  await w.api(alexis, "POST family/edit", { groupId: g.id, name: "Davidsons" });
  assert.equal(writesNamed(w, "circleEdit").length, 1);
});

test("owner/adopt: Accounts saying no leaves Hints on its own copies", { skip }, async () => {
  const w = world();
  const { alexis, g } = await family(w);
  w.env.ACCOUNTS_OWNER = "on";
  w.accounts.refuse.adopt = { status: 409, error: "Not now." };
  const r = await w.call(alexis, "POST owner/adopt", { confirm: "adopt" });
  assert.equal(r.status, 409);
  assert.equal(w.accounts.adopted, false);
  // Not switched: changes go the old way, not through Accounts (which would refuse them).
  await w.api(alexis, "POST family/edit", { groupId: g.id, name: "Still Hints" });
  assert.equal(writesNamed(w, "circleEdit").length, 0);
  assert.equal(w.accounts.circles.get(g.id).name, "Still Hints");
});

test("switch on: household/create, admin adds, uninvite and join/cancel go through Accounts", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  const ella = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: false });
  // Alexis (Davidsons' admin) makes a household of Mike (uses the app: asked) and Ella (looked after: straight in).
  const made = await w.api(alexis, "POST household/create", { groupId: g.id, memberIds: [mike.id, ella.id], name: "Mike's" });
  const hh = made.household.id;
  assert.equal(made.asked, 1);
  assert.ok(w.accounts.homes.get(hh), "Accounts' id");
  assert.equal(w.accounts.people.get(ella.id).homeId, hh);
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", ella.id)[0].household_id, hh);
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", mike.id)[0].household_id, null);
  const req = w.sql("SELECT id, household_id FROM household_requests WHERE member_id = ?", mike.id)[0];
  assert.equal(req.household_id, hh);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_households WHERE group_id = ? AND household_id = ?", g.id, hh), 1);

  // Alexis takes the ask back.
  await w.api(alexis, "POST household/uninvite", { id: req.id });
  assert.equal(writesNamed(w, "homeUninvite").length, 1);
  assert.equal(w.accounts.homeAsks.some((a) => a.to === mike.id), false);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM household_requests WHERE member_id = ?", mike.id), 0);

  // An admin adding someone to a household that isn't hers: Accounts says ask (Mike uses the app).
  const add = await w.api(alexis, "POST household/add", { memberId: mike.id, householdId: hh });
  assert.equal(add.asked, true);
  assert.deepEqual(writesNamed(w, "homeAdd").at(-1)[2], { homeId: hh, personId: mike.id });
  assert.equal(w.sql("SELECT household_id FROM household_requests WHERE member_id = ?", mike.id)[0].household_id, hh);
  // Someone she looks after goes straight in (Accounts says added).
  const sam = await w.api(alexis, "POST managed/add", { name: "Sam", groupIds: [g.id], joinHousehold: false });
  assert.deepEqual(await w.api(alexis, "POST household/add", { memberId: sam.id, householdId: hh }), { ok: true });
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", sam.id)[0].household_id, hh);
  assert.equal(w.accounts.people.get(sam.id).homeId, hh);

  // household/new: each person through managedAdd, the household through homeBuild.
  const nw = await w.api(alexis, "POST household/new", { groupId: g.id, name: "Grandparents", people: [{ name: "Gran" }, { name: "Pop" }] });
  assert.ok(w.accounts.homes.get(nw.household.id));
  for (const p of nw.people) {
    assert.equal(w.accounts.people.get(p.id)?.managedBy, alexis.id);
    assert.equal(w.accounts.people.get(p.id).homeId, nw.household.id);
  }

  // join/cancel: Lisa asks to join, then takes it back.
  const lisa = await w.call(null, "POST join", { code: g.join_code, name: "Lisa", pin: "3333" });
  const lisaId = w.sql("SELECT id FROM members WHERE name = 'Lisa'")[0].id;
  assert.ok(w.accounts.requests.get(g.id).has(lisaId));
  await w.api({ token: lisa.body.token }, "POST join/cancel", { groupId: g.id });
  assert.equal(w.accounts.requests.get(g.id).has(lisaId), false);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM join_requests WHERE member_id = ?", lisaId), 0);
});

test("switch on: people's names, PINs, links, photos and people someone looks after go through Accounts", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  await w.api(mike, "POST profile", { name: "Michael", lastName: "Davidson", pin: "4321", photo: PHOTO });
  const a = w.accounts.people.get(mike.id);
  assert.equal(a.name, "Michael");
  assert.equal(a.lastName, "Davidson");
  assert.equal(a.pinSet, true);
  const row = w.sql("SELECT name, photo, photo_at FROM members WHERE id = ?", mike.id)[0];
  assert.equal(row.name, "Michael");
  assert.equal(row.photo, PHOTO, "Hints keeps its own copy");
  assert.equal(row.photo_at, a.photoV, "under Accounts' version");
  assert.equal((await w.accounts.photo("person", mike.id)).data, PHOTO);

  await w.api(alexis, "POST pin/clear", { memberId: mike.id });
  assert.equal(w.accounts.people.get(mike.id).pinClearedBy, alexis.id);
  const link = await w.api(alexis, "POST me/link", { on: true });
  assert.equal(w.accounts.people.get(alexis.id).linkHash, w.sql("SELECT claim_hash FROM members WHERE id = ?", alexis.id)[0].claim_hash);
  assert.ok(link.token);
  await w.api(alexis, "POST family/edit", { groupId: g.id, photo: PHOTO2 });
  assert.equal(w.sql("SELECT photo_at FROM groups WHERE id = ?", g.id)[0].photo_at, w.accounts.circles.get(g.id).photoV);

  // Someone Alexis looks after: made, renamed (kid), linked, handed off, released and taken out, through Accounts.
  const ella = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: false });
  assert.ok(w.accounts.people.get(ella.id), "Hints uses Accounts' id");
  await w.api(alexis, "POST profile", { as: ella.id, name: "Ellie", kid: true });
  assert.equal(w.accounts.people.get(ella.id).name, "Ellie");
  assert.equal(w.accounts.people.get(ella.id).isKid, true);
  await w.api(alexis, "POST managed/invite", { memberId: ella.id });
  assert.ok(w.accounts.people.get(ella.id).linkHash);
  await w.api(alexis, "POST managed/uninvite", { memberId: ella.id });
  assert.equal(w.accounts.people.get(ella.id).linkHash, null);
  await w.api(alexis, "POST managed/handoff", { memberId: ella.id, toId: mike.id });
  assert.equal(w.accounts.people.get(ella.id).managedBy, mike.id);
  await w.api(mike, "POST managed/release", { memberId: ella.id });
  assert.equal(w.accounts.people.get(ella.id).managedBy, null);
  const bo = await w.api(alexis, "POST managed/add", { name: "Bo", groupIds: [g.id], joinHousehold: false });
  await w.api(alexis, "POST managed/remove", { memberId: bo.id });
  assert.equal(w.accounts.people.has(bo.id), false);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?", bo.id), 0);

  // Taking a list over with a personal link: released by whoever looked after them, then their own PIN.
  const kim = await w.api(alexis, "POST managed/add", { name: "Kim", groupIds: [g.id], joinHousehold: false });
  const inv = await w.api(alexis, "POST managed/invite", { memberId: kim.id });
  const claim = await w.call(null, "POST invite/claim", { token: inv.token, pin: "5555" });
  assert.equal(claim.status, 200, JSON.stringify(claim.body));
  assert.equal(w.accounts.people.get(kim.id).managedBy, null);
  assert.equal(w.accounts.people.get(kim.id).pinSet, true);
  assert.equal(writesNamed(w, "managedRelease").at(-1)[1], alexis.id, "the keeper releases it");

  // People only you shop for stay in Hints.
  const n = w.accounts.writes.length;
  const t = await w.api(alexis, "POST managed/add", { name: "Teacher", justMe: true });
  await w.api(alexis, "POST profile", { as: t.id, name: "Ms T", photo: PHOTO });
  assert.equal(w.accounts.writes.length, n);
  assert.equal(w.accounts.people.has(t.id), false);
});

test("switch on: Accounts saying no to a wave 3c change leaves Hints unchanged", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await switched(w, alexis);
  const no = (m) => { w.accounts.refuse[m] = { status: 409, error: `No ${m}.` }; };

  no("personEdit");
  const r1 = await w.call(mike, "POST profile", { name: "Nope", photo: PHOTO });
  assert.equal(r1.status, 409);
  assert.equal(r1.body.error, "No personEdit.");
  assert.deepEqual(w.sql("SELECT name, photo FROM members WHERE id = ?", mike.id)[0], { name: "Mike", photo: null });

  no("personPin");
  const before = w.sql("SELECT pin_hash FROM members WHERE id = ?", mike.id)[0].pin_hash;
  assert.equal((await w.call(mike, "POST profile", { pin: "8888" })).status, 409);
  assert.equal(w.sql("SELECT pin_hash FROM members WHERE id = ?", mike.id)[0].pin_hash, before);

  no("personPinClear");
  assert.equal((await w.call(alexis, "POST pin/clear", { memberId: mike.id })).status, 409);
  assert.equal(w.sql("SELECT pin_hash FROM members WHERE id = ?", mike.id)[0].pin_hash, before);

  no("photoSet");
  assert.equal((await w.call(alexis, "POST family/edit", { groupId: g.id, name: "Renamed", photo: PHOTO })).status, 409);
  assert.deepEqual(w.sql("SELECT name, photo FROM groups WHERE id = ?", g.id)[0], { name: "The Davidsons".slice(4) && "Davidsons", photo: null });

  no("personLink");
  assert.equal((await w.call(alexis, "POST me/link", { on: true })).status, 409);
  assert.equal(w.sql("SELECT claim_hash FROM members WHERE id = ?", alexis.id)[0].claim_hash, null);

  no("managedAdd");
  assert.equal((await w.call(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id] })).status, 409);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM members WHERE name = 'Ella'"), 0);

  const ella = await w.api(alexis, "POST managed/add", { name: "Ella", groupIds: [g.id], joinHousehold: false });
  no("managedRelease");
  assert.equal((await w.call(alexis, "POST managed/release", { memberId: ella.id })).status, 409);
  assert.equal(w.sql("SELECT managed_by FROM members WHERE id = ?", ella.id)[0].managed_by, alexis.id);
  no("managedHandoff");
  assert.equal((await w.call(alexis, "POST managed/handoff", { memberId: ella.id, toId: mike.id })).status, 409);
  assert.equal(w.sql("SELECT managed_by FROM members WHERE id = ?", ella.id)[0].managed_by, alexis.id);
  no("managedRemove");
  assert.equal((await w.call(alexis, "POST managed/remove", { memberId: ella.id })).status, 409);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?", ella.id), 1);

  no("homeBuild");
  assert.equal((await w.call(alexis, "POST household/create", { groupId: g.id, memberIds: [ella.id] })).status, 409);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM households"), 0);

  // household/new: the people Accounts already made are taken out again.
  no("homeBuild");
  const made = w.accounts.people.size;
  assert.equal((await w.call(alexis, "POST household/new", { groupId: g.id, people: [{ name: "Gran" }] })).status, 409);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM members WHERE name = 'Gran'"), 0);
  assert.equal(w.accounts.people.size, made);

  const lisa = await w.call(null, "POST join", { code: g.join_code, name: "Lisa", pin: "3333" });
  no("circleRequestCancel");
  assert.equal((await w.call({ token: lisa.body.token }, "POST join/cancel", {})).status, 409);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM join_requests"), 1);

  w.accounts.down = true;
  assert.equal((await w.call(mike, "POST profile", { name: "Down" })).status, 503);
  assert.equal(w.sql("SELECT name FROM members WHERE id = ?", mike.id)[0].name, "Mike");
});

test("switch on: the pull copies whole households in circles, photos, and runs the household-leave clean-up", { skip }, async () => {
  const w = world();
  const { alexis, mike, g } = await family(w);
  await w.api(alexis, "POST household/add", { memberId: mike.id }); // switch off: Alexis is Mike's admin, straight in
  const hh = w.sql("SELECT household_id FROM members WHERE id = ?", alexis.id)[0].household_id;
  const lisa = later(w, "Lisa", g);
  // Lisa isn't doing gifts with the Davidsons' household.
  w.run("INSERT INTO budget_skips (author_id, target, created_at) VALUES (?, ?, ?)", lisa.id, `h:${hh}`, "2026-01-01");
  await switched(w, alexis);
  const fake = w.accounts;

  await fake.homeCircle(alexis.id, { homeId: hh, circleId: g.id, on: true });
  await fake.photoSet(alexis.id, { kind: "circle", id: g.id, data: PHOTO });
  await fake.photoSet(mike.id, { kind: "person", id: mike.id, data: PHOTO2 });
  await fake.photoSet(alexis.id, { kind: "home", id: hh, data: PHOTO });
  await pullNow(w, alexis);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_households WHERE group_id = ? AND household_id = ?", g.id, hh), 1);
  assert.deepEqual(w.sql("SELECT photo, photo_at FROM groups WHERE id = ?", g.id)[0], { photo: PHOTO, photo_at: fake.circles.get(g.id).photoV });
  assert.equal(w.sql("SELECT photo FROM members WHERE id = ?", mike.id)[0].photo, PHOTO2);
  assert.equal(w.sql("SELECT photo FROM households WHERE id = ?", hh)[0].photo, PHOTO);
  // world() URLs for photos Accounts keeps are served too (contract 8.6).
  const served = await w.call(null, "GET accounts/photo", { kind: "person", id: mike.id, v: fake.people.get(mike.id).photoV });
  assert.equal(served.status, 200);
  const photoCalls = fake.calls.filter((c) => c[0] === "photo").length;
  await pullNow(w, alexis);
  assert.equal(fake.calls.filter((c) => c[0] === "photo").length, photoCalls, "an unchanged photo isn't fetched again");

  await fake.photoSet(alexis.id, { kind: "circle", id: g.id, data: null });
  await fake.homeCircle(alexis.id, { homeId: hh, circleId: g.id, on: false });
  // Mike leaves the household in Kitch.
  await fake.homeLeave(mike.id);
  await pullNow(w, alexis);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_households WHERE group_id = ?", g.id), 0);
  assert.equal(w.sql("SELECT photo FROM groups WHERE id = ?", g.id)[0].photo, null);
  assert.equal(w.sql("SELECT household_id FROM members WHERE id = ?", mike.id)[0].household_id, null);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM budget_skips WHERE author_id = ? AND target = ?", lisa.id, `m:${mike.id}`), 1,
    "the same clean-up as leaving in Hints");
});

test("switch on: a circle made outside Hints that Hints hasn't copied yet can be joined, and Almost in shows", { skip }, async () => {
  const w = world();
  const { alexis, mike } = await family(w);
  await switched(w, alexis);
  const fake = w.accounts;
  const rosa = await fake.signUp({ name: "Rosa", pin: "4444", app: "kitch" });
  const k = await fake.circleStart(rosa.personId, { name: "Supper club" });
  const code = k.circle.code;
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM groups WHERE id = ?", k.circle.id), 0);

  const look = await w.call(null, "POST lookup", { code });
  assert.equal(look.status, 200, JSON.stringify(look.body));
  assert.equal(look.body.group.name, "Supper club");
  const tom = await w.call(null, "POST join", { code, name: "Tom", pin: "1111" });
  assert.equal(tom.status, 200, JSON.stringify(tom.body));
  assert.equal(tom.body.pending, true);
  const me = await w.api({ token: tom.body.token }, "GET me");
  assert.deepEqual(me.pending.map((p) => p.name), ["Supper club"], "Almost in");

  // Signed in: Mike joins with the code too.
  const mj = await w.api(mike, "POST family/join", { code });
  assert.equal(mj.pending, true);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM join_requests WHERE group_id = ?", k.circle.id), 2);

  // Rosa lets Tom in (in Kitch): the pull puts him in and his request goes.
  const tomId = w.sql("SELECT id FROM members WHERE name = 'Tom'")[0].id;
  await fake.circleAnswer(rosa.personId, { circleId: k.circle.id, personId: tomId, letIn: true });
  await pullNow(w, alexis);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND member_id = ?", k.circle.id, tomId), 1);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM join_requests WHERE member_id = ?", tomId), 0);
  // A code nobody has is still "No circle found".
  assert.equal((await w.call(null, "POST lookup", { code: "QQQQQQ" })).status, 404);
});
