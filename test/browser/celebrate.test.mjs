// Holidays each person celebrates (public/js/holidays.js): the one-time My list card, Profile's switches, and the
// Holidays section on a profile you look after. Mother's, Father's and Valentine's Day start off for everyone.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";

let browser;
before(async () => {
  try { browser = await chromium.launch(); }
  catch { browser = await chromium.launch({ channel: "chrome" }); }
});
after(() => browser?.close());

async function world(holidays = ["christmas", "mothers", "fathers"], today = 20270301) {
  return serve((w) => {
    w.today(today);
    const fam = w.circle("Fam", { holidays });
    w.alexis = w.person("Alexis", { circle: fam });
    w.mom = w.person("Mom", { circle: fam });
    w.gran = w.person("Gran", { circle: fam, managedBy: w.alexis });
    w.item(w.alexis, "Scarf", 3000);
    w.item(w.mom, "Mug", 2000);
  });
}
async function open(app, width, hash, who = "alexis") {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w[who].token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#${hash}`);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  page.done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); };
  return page;
}
const mine = (app, who) => app.w.sql("SELECT kind FROM member_holidays WHERE member_id = ? ORDER BY kind", who.id).map((r) => r.kind);
const asked = (app, who) => app.w.sql("SELECT holidays_asked FROM members WHERE id = ?", who.id)[0].holidays_asked;

test("My list asks once: everything starts off, Done saves what's on, and the card goes away", async () => {
  const app = await world();
  for (const width of [390, 1280]) {
    const page = await open(app, width, "mine");
    const card = page.locator("#celebrateCard");
    if (width === 390) {
      await card.getByText("Do you celebrate any of these?").waitFor();
      assert.equal(await card.locator("#cel-mothers").getAttribute("aria-checked"), "false");
      assert.equal(await card.locator("#cel-fathers").getAttribute("aria-checked"), "false");
      assert.equal(await card.locator("#cel-valentines").count(), 0, "no Valentine's without a household");
      assert.ok((await card.boundingBox()).width <= 390);
      await card.locator("#cel-fathers").click();
      await card.locator("#celYes").click();
      await page.getByText("Saved. Change it anytime in Profile.").waitFor();
      await card.waitFor({ state: "detached" });
      assert.deepEqual(mine(app, app.w.alexis), ["fathers"]);
    } else {
      await page.locator("#mItems").waitFor();
      assert.equal(await card.count(), 0, "asked once");
    }
    await page.done();
  }
  await app.close();
});

test("Not now saves nothing and never asks again; Profile keeps the switches", async () => {
  const app = await world();
  let page = await open(app, 390, "mine", "mom");
  await page.locator("#celNo").click();
  await page.getByText("It's in Profile if you change your mind").waitFor();
  assert.deepEqual(mine(app, app.w.mom), []);
  assert.equal(asked(app, app.w.mom), 1);
  await page.done();
  page = await open(app, 390, "profile", "mom");
  const card = page.locator("#pfHolidays");
  await card.getByText("Holidays you celebrate").waitFor();
  await card.getByText("Christmas is on for everyone in your circles.").waitFor();
  await card.locator("#pfh-mothers").click();
  await page.getByText("Mother's Day is on").waitFor();
  assert.deepEqual(mine(app, app.w.mom), ["mothers"]);
  await card.locator("#pfh-mothers").click();
  await page.getByText("Mother's Day is off").waitFor();
  assert.deepEqual(mine(app, app.w.mom), []);
  await page.done();
  await app.close();
});

test("A circle with only shared holidays never asks, and Profile has no Holidays card", async () => {
  const app = await world(["christmas"]);
  let page = await open(app, 390, "mine");
  await page.locator("#mItems").waitFor();
  assert.equal(await page.locator("#celebrateCard").count(), 0);
  await page.done();
  page = await open(app, 390, "profile");
  await page.locator(".pf-name").waitFor();
  assert.equal(await page.locator("#pfHolidays").count(), 0);
  await page.done();
  await app.close();
});

test("A keeper turns on Mother's Day from the profile of someone they look after", async () => {
  const app = await world();
  const page = await open(app, 390, `person/${app.w.gran.id}`);
  await page.locator("#mgProfile").click();
  const sheet = page.locator("#sheet");
  await sheet.locator('[data-sec="holidays"]').click();
  await sheet.getByText("Holidays Gran celebrates").waitFor();
  await sheet.locator("#mgh-mothers").click();
  await page.getByText("Mother's Day is on").waitFor();
  assert.deepEqual(mine(app, app.w.gran), ["mothers"]);
  await sheet.locator("#mghDone").click();
  await page.done();
  await app.close();
});

test("One card at a time: the opened question comes first, then the holidays question", async () => {
  const app = await world(undefined, 20261227);
  const page = await open(app, 390, "mine");
  await page.locator("#openedCard").waitFor();
  assert.equal(await page.locator("#celebrateCard").count(), 0);
  await page.locator("#openedNo").click();
  await page.goto(`${app.url}/#mine`);
  await page.reload();
  await page.locator("#celebrateCard").waitFor();
  await page.done();
  await app.close();
});
