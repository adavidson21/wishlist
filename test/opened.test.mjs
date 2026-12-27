// "Have you opened your gifts?" (migration 0070): after Christmas or a birthday, nothing says what was bought until the
// person (or whoever looks after them) says the gifts are open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sharePage } from "../src/lib/share.js";
import { world } from "./harness.mjs";

const XMAS = 20261225;
// Alexis with 4 wishes, Ella (a kid Alexis looks after) with 2. spoiled: Sam bought some of them for Christmas.
async function setup(spoiled, { birthday = null } = {}) {
  const w = world();
  w.today(20261201);
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c, birthday });
  const sam = w.person("Sam", { circle: c });
  const ella = w.person("Ella", { circle: c, managedBy: alexis });
  w.household([alexis, ella]);
  const ids = Object.fromEntries(["Socks", "Hat", "Lamp", "Mug"].map((t) => [t, w.item(alexis, t)]));
  ids.Doll = w.item(ella, "Doll");
  ids.Kite = w.item(ella, "Kite");
  await w.api(alexis, "POST item/link", { id: ids.Mug, kind: "together", with: ids.Lamp });
  w.run("UPDATE members SET share_token = 'abcdefghijklmnopqrstuvwx' WHERE id = ?", alexis.id);
  if (spoiled) for (const t of ["Socks", "Hat", "Lamp", "Doll"]) await w.api(sam, "POST claim", { itemId: ids[t], on: true, occasion: XMAS });
  return { w, alexis, sam, ella, ids };
}
const titles = (r) => r.items.map((i) => i.title).sort();

// Everything Alexis can look at, then change, before saying the gifts are open.
async function view({ w, alexis, ella, ids }) {
  const out = [];
  const look = async () => {
    for (const [k, b] of [["GET list"], ["GET list", { member: ella.id }], ["GET me"], ["GET peeks"], ["GET looked"]]) out.push([k, await w.call(alexis, k, b)]);
    out.push(["share page", await (await sharePage(w.env, "abcdefghijklmnopqrstuvwx", "https://hints.test")).text()]);
  };
  await look();
  for (const [k, b] of [
    ["POST item/got", { all: true, got: true }], ["POST item/got", { id: ids.Socks, got: true }],
    ["POST item/unpublish", { id: ids.Socks }], ["POST item/publish", { id: ids.Socks }],
    ["POST item/gotself", { id: ids.Hat }], ["POST item/gotself", { id: ids.Doll, as: ella.id }],
  ]) out.push([`${k} ${JSON.stringify(Object.keys(b))}`, (({ status, body }) => ({ status, ok: body.ok, error: body.error }))(await w.call(alexis, k, b))]);
  await look();
  return JSON.parse(JSON.stringify(out).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME"));
}

test("the day after Christmas, the person and whoever looks after them see the same thing whether or not anything was bought", async () => {
  const worlds = [await setup(false), await setup(true)];
  const views = [];
  for (const x of worlds) { x.w.today(20261226); await x.w.api(x.sam, "GET list", { member: x.alexis.id }); views.push(await view(x)); }
  for (const [i, [what, plain]] of views[0].entries()) assert.deepEqual(views[1][i][1], plain, `${what} (${i}) gives it away`);
  assert.deepEqual(views[1][0][1].body.askOpened, { code: XMAS, kinds: ["christmas"], name: "Christmas" }, "and everyone is asked");
  assert.ok(views[1][1][1].body.askOpened, "for the list you look after too");
});

test("shoppers still see it as taken care of", async () => {
  const { w, alexis, sam } = await setup(true);
  w.today(20261226);
  await w.api(alexis, "GET list");
  assert.deepEqual(titles(await w.api(sam, "GET list", { member: alexis.id })), ["Mug"]);
  assert.equal((await w.api(sam, "GET list", { member: alexis.id })).askOpened, undefined, "only asked of the person");
});

test("yes shows what was held; Got them all then works, and it isn't asked again", async () => {
  const { w, alexis, ella } = await setup(true);
  w.today(20261226);
  await w.api(alexis, "GET list");
  assert.deepEqual(await w.api(alexis, "POST list/opened", { code: XMAS }), { ok: true });
  let mine = await w.api(alexis, "GET list");
  assert.equal(mine.askOpened, null);
  assert.deepEqual(mine.items.filter((i) => i.held).map((i) => i.title).sort(), ["Hat", "Lamp", "Socks"]);
  await w.api(alexis, "POST item/got", { all: true, got: true });
  mine = await w.api(alexis, "GET list");
  assert.deepEqual([titles(mine), mine.received.length], [["Mug"], 3]);
  // Ella's is her own answer.
  let hers = await w.api(alexis, "GET list", { member: ella.id });
  assert.deepEqual([titles(hers), hers.held], [["Doll", "Kite"], []]);
  await w.api(alexis, "POST list/opened", { code: XMAS, as: ella.id });
  hers = await w.api(alexis, "GET list", { member: ella.id });
  assert.deepEqual([titles(hers), hers.held.map((i) => i.title)], [["Kite"], ["Doll"]]);
});

test("wishes already held before this shipped go back to being a secret", async () => {
  const { w, alexis, ids } = await setup(true);
  w.run("UPDATE items SET held_season = ? WHERE id = ?", XMAS, ids.Socks);
  w.today(20261226);
  assert.equal((await w.api(alexis, "GET list")).items.find((i) => i.id === ids.Socks).held, null);
});

test("a birthday asks too, each occasion on its own", async () => {
  const { w, alexis, sam, ids } = await setup(false, { birthday: "12-20" });
  await w.api(sam, "POST claim", { itemId: ids.Socks, on: true, occasion: 20261220 });
  await w.api(sam, "POST claim", { itemId: ids.Hat, on: true, occasion: XMAS });
  w.today(20261221);
  let mine = await w.api(alexis, "GET list");
  assert.deepEqual(mine.askOpened, { code: 20261220, kinds: ["birthday"], name: "Birthday" });
  assert.ok(!mine.items.some((i) => i.held));
  await w.api(alexis, "POST list/opened", { code: 20261220 });
  mine = await w.api(alexis, "GET list");
  assert.deepEqual([mine.askOpened, mine.items.filter((i) => i.held).map((i) => i.title)], [null, ["Socks"]]);
  w.today(20261226);
  mine = await w.api(alexis, "GET list");
  assert.deepEqual([mine.askOpened.code, mine.items.filter((i) => i.held).map((i) => i.title)], [XMAS, ["Socks"]], "Christmas stays a secret");
});

test("never answered: received after 30 days, and the question stops", async () => {
  const { w, alexis } = await setup(true);
  w.today(20270124);
  assert.ok((await w.api(alexis, "GET list")).askOpened);
  w.today(20270125);
  const mine = await w.api(alexis, "GET list");
  assert.deepEqual([mine.askOpened, mine.received.length, titles(mine)], [null, 3, ["Mug"]]);
});

test("not asked before the day, without wishes, or about a day still to come", async () => {
  const { w, alexis, sam } = await setup(true);
  w.today(20261224);
  assert.equal((await w.api(alexis, "GET list")).askOpened, null, "the day before");
  assert.equal((await w.call(alexis, "POST list/opened", { code: XMAS })).status, 400);
  w.today(20261226);
  assert.equal((await w.api(sam, "GET list")).askOpened, null, "nothing on Sam's list");
});

test("on Christmas Day: asked the same either way, and a yes lets them tidy their list right away", async () => {
  const seen = [];
  for (const spoiled of [false, true]) {
    const x = await setup(spoiled);
    x.w.today(XMAS);
    seen.push(await view(x));
  }
  for (const [i, [what, plain]] of seen[0].entries()) assert.deepEqual(seen[1][i][1], plain, `${what} (${i}) gives it away`);
  const { w, alexis, sam, ids } = await setup(true);
  const pat = w.person("Pat", { circle: w.sql("SELECT id FROM groups")[0].id });
  w.today(XMAS);
  assert.deepEqual((await w.api(alexis, "GET list")).askOpened, { code: XMAS, kinds: ["christmas"], name: "Christmas" });
  await w.api(alexis, "POST list/opened", { code: XMAS });
  const held = async () => (await w.api(alexis, "GET list")).items.filter((i) => i.held).map((i) => i.title).sort();
  assert.deepEqual(await held(), ["Hat", "Lamp", "Socks"]);
  assert.deepEqual(titles(await w.api(pat, "GET list", { member: alexis.id })), ["Mug"], "still taken care of for shoppers");
  // Someone buying one more that day isn't given away.
  await w.api(sam, "POST claim", { itemId: ids.Mug, on: true, occasion: XMAS });
  assert.deepEqual(await held(), ["Hat", "Lamp", "Socks"]);
});

test("every holiday a circle keeps asks too, custom days included; a just-because day doesn't", async () => {
  const w = world();
  w.today(20270401);
  const c = w.circle("Family", { holidays: ["christmas", "mothers"] });
  w.run("INSERT INTO circle_occasions (group_id, kind, name, month, day, created_at) VALUES (?, 'custom:g1', 'Grandma Day', 5, 20, '2027-01-01')", c);
  const mom = w.person("Mom", { circle: c, birthday: "03-05", celebrates: ["mothers"] });
  const sam = w.person("Sam", { circle: c });
  w.item(mom, "Mug");
  const scarf = w.item(mom, "Scarf"), pen = w.item(mom, "Pen"), lamp = w.item(mom, "Lamp");
  await w.api(sam, "POST claim", { itemId: scarf, on: true, occasion: 20270509 }); // Mother's Day
  await w.api(sam, "POST claim", { itemId: pen, on: true, occasion: 20270415 }); // just because
  await w.api(sam, "POST claim", { itemId: lamp, on: true, occasion: 20270520 }); // Grandma Day
  w.today(20270416);
  let mine = await w.api(mom, "GET list");
  assert.equal(mine.askOpened, null, "a just-because day isn't asked about");
  assert.deepEqual(mine.items.filter((i) => i.held).map((i) => i.title), ["Pen"], "and its gift is asked about right away");
  w.today(20270510);
  mine = await w.api(mom, "GET list");
  assert.deepEqual(mine.askOpened, { code: 20270509, kinds: ["mothers"], name: "Mother's Day" });
  assert.ok(!mine.items.some((i) => i.title === "Scarf" && i.held), "the Mother's Day gift stays a secret");
  // Sam's view: Mug is the only wish still open (Scarf stays taken care of).
  const theirs = await w.api(sam, "GET list", { member: mom.id });
  assert.ok(theirs.items.some((i) => i.title === "Mug"));
  await w.api(mom, "POST list/opened", { code: 20270509 });
  mine = await w.api(mom, "GET list");
  const scarfRow = mine.items.find((i) => i.title === "Scarf");
  assert.deepEqual([scarfRow.held, scarfRow.heldOccasion, scarfRow.heldOccasionName], [20270509, "mothers", "Mother's Day"]);
  w.today(20270521);
  mine = await w.api(mom, "GET list");
  assert.deepEqual(mine.askOpened, { code: 20270520, kinds: ["custom:g1"], name: "Grandma Day" });
  assert.ok(!mine.items.some((i) => i.title === "Lamp" && i.held), "a custom day's gift stays a secret too");
});
