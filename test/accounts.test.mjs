// Hints on the shared Accounts service (src/accounts.js): one sign-in for every app, with Hints' own device tokens
// kept as the fallback. Runs against the stand-in (test/fake-accounts.js), or the real Accounts Worker with
// ACCOUNTS_REAL=<accounts checkout>.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, ACCOUNTS_OFF } from "./harness.mjs";
import { world as workerWorld } from "./worker-harness.mjs";

const skip = ACCOUNTS_OFF ? "runs only with Accounts on" : false;
const cookieOf = (setCookie) => (setCookie || []).find((c) => c.startsWith("ad_session="))?.split(";")[0] || null;

async function started(w, name = "Alexis", pin = "1234", groupName = "Davidsons") {
  const r = await w.call(null, "POST start", { name, pin, groupName });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { token: r.body.token, cookie: cookieOf(r.setCookie), id: w.sql("SELECT id FROM members WHERE name = ?", name)[0].id };
}

test("starting a circle signs you in to Accounts too, and copies you there", { skip }, async () => {
  const w = world();
  const a = await started(w);
  assert.ok(a.token, "Hints' own device token, as before");
  assert.ok(a.cookie, "plus the shared cookie");
  assert.ok(w.accounts.people.get(a.id), "Accounts has the person");
  const synced = w.accounts.calls.filter((c) => c[0] === "sync").at(-1)[1];
  assert.equal(synced.circles.length, 1);
  assert.equal(synced.circles[0].members[0].personId, a.id);
  assert.equal(w.sql("SELECT account_session FROM devices WHERE token = ?", a.token)[0].account_session !== null, true);
});

test("a browser signed in on another app gets into Hints with no PIN (session/adopt)", { skip }, async () => {
  const w = world();
  const a = await started(w);
  // Kitch's sign-in: Accounts opens a session for Alexis; this browser has only the cookie.
  const kitch = await w.accounts.open(a.id, "kitch");
  const cookie = kitch.cookie.split(";")[0];
  const r = await w.call(null, "POST session/adopt", {}, { cookie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, "Alexis");
  const me = await w.api({ token: r.body.token }, "GET me");
  assert.equal(me.me.id, a.id);
  // No cookie, or a made-up one: nothing.
  assert.equal((await w.call(null, "POST session/adopt", {})).status, 401);
  assert.equal((await w.call(null, "POST session/adopt", {}, { cookie: "ad_session=nope" })).status, 401);
});

test("a device signed in before Accounts gets the cookie on its next visit (session/link)", { skip }, async () => {
  const w = world();
  const g = w.circle();
  const old = w.person("Mike", { circle: g }); // a device token from before, no shared session
  const first = await w.call(old, "POST session/link", {});
  assert.equal(first.body.linked, true);
  const cookie = cookieOf(first.setCookie);
  assert.ok(cookie);
  // Next start with the cookie: nothing new opened.
  const again = await w.call(old, "POST session/link", {}, { cookie });
  assert.equal(again.body.linked, false);
  assert.equal(w.accounts.calls.filter((c) => c[0] === "open").length, 1);
});

test("signing out of Hints signs this browser out of the other apps", { skip }, async () => {
  const w = world();
  const a = await started(w);
  const out = await w.call({ token: a.token }, "POST signout", {}, { cookie: a.cookie });
  assert.equal(out.status, 200);
  assert.match(out.setCookie.join("\n"), /ad_session=;.*Max-Age=0/);
  assert.equal((await w.accounts.session(a.cookie)).session, null);
  assert.equal((await w.call(null, "POST session/adopt", {}, { cookie: a.cookie })).status, 401);
});

test("sign out everywhere else reaches the other apps; this device stays", { skip }, async () => {
  const w = world();
  const a = await started(w);
  const elsewhere = await w.accounts.open(a.id, "kitch");
  await w.api({ token: a.token }, "POST signout/others");
  assert.equal((await w.accounts.session(elsewhere.cookie)).session, null);
  assert.equal((await w.accounts.session(a.cookie)).session.person.id, a.id);
});

test("if Accounts is down, Hints signs people in and works exactly as before", { skip }, async () => {
  const w = world();
  w.accounts.down = true;
  const r = await w.call(null, "POST start", { name: "Alexis", pin: "1234", groupName: "Davidsons" });
  assert.equal(r.status, 200);
  assert.equal(cookieOf(r.setCookie), null, "no shared cookie");
  const me = await w.api({ token: r.body.token }, "GET me");
  assert.equal(me.me.name, "Alexis");
  await w.api({ token: r.body.token }, "POST item/save", { title: "Scarf", draft: false });
  assert.equal((await w.call({ token: r.body.token }, "POST signout")).status, 200);
});

test("with ACCOUNTS_MODE off, Hints never calls Accounts", { skip }, async () => {
  const w = world();
  w.env.ACCOUNTS_MODE = "off";
  const r = await w.call(null, "POST start", { name: "Alexis", pin: "1234" });
  assert.equal(r.status, 200);
  assert.equal(cookieOf(r.setCookie), null);
  assert.equal(w.accounts.calls.length, 0);
  assert.equal((await w.call({ token: r.body.token }, "POST session/link")).body.linked, false);
});

test("leaving a circle and deleting your Hints reach Accounts", { skip }, async () => {
  const w = world();
  const a = await started(w);
  const code = w.sql("SELECT join_code FROM groups")[0].join_code;
  w.run("UPDATE groups SET ask_to_join = 0");
  const lisa = await w.call(null, "POST join", { code, name: "Lisa", pin: "2222" });
  assert.equal(lisa.status, 200, JSON.stringify(lisa.body));
  const lisaId = w.sql("SELECT id FROM members WHERE name = 'Lisa'")[0].id;
  const g = w.sql("SELECT id FROM groups")[0].id;
  // Lisa starts a second circle so she can leave this one.
  await w.api({ token: lisa.body.token }, "POST family/start", { groupName: "Oswalds" });
  await w.api({ token: lisa.body.token }, "POST family/leave", { groupId: g });
  const p = w.accounts.people.get(lisaId);
  assert.equal(p.circleIds.includes(g), false, "Accounts knows she left");
  await w.api({ token: lisa.body.token }, "POST account/delete", { pin: "2222" });
  assert.equal(w.accounts.people.get(lisaId), undefined);
  assert.ok(w.accounts.people.get(a.id));
});

test("the hourly run copies everyone, through a real service binding", { skip }, async () => {
  const w = await workerWorld();
  try {
    const alexis = await w.start("Alexis", "1234", "Davidsons");
    await w.cron();
    const r = await w.request("/api/session/link", { token: alexis.token, body: {} });
    assert.equal(r.status, 200);
    // start opened one already: this browser just didn't send its cookie, so link opens another.
    assert.equal(typeof r.data.linked, "boolean");
    const cookie = cookieOf(r.setCookie);
    if (r.data.linked) {
      const adopted = await w.request("/api/session/adopt", { body: {}, cookie });
      assert.equal(adopted.status, 200, JSON.stringify(adopted.data));
      assert.equal(adopted.data.name, "Alexis");
    }
  } finally {
    await w.close();
  }
});
