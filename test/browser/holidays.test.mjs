// Holidays per circle in Manage circle (public/js/settings.js holidaysPart): switches, and days of the circle's own.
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

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
  });
}
async function open(app, width, hash) {
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#${hash}`);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  page.done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); };
  return page;
}

test("Manage circle: turn holidays on and off, add and remove a day of your own", async () => {
  const app = await world();
  const page = await open(app, 390, "settings");
  const g = app.w.sql("SELECT group_id FROM group_members WHERE member_id = ?", app.w.alexis.id)[0].group_id;
  const kinds = () => app.w.sql("SELECT kind FROM circle_occasions WHERE group_id = ? ORDER BY kind", g).map((r) => r.kind);
  await page.locator(`[data-pc-manage="${g}"]`).click();
  const sheet = page.locator("#sheet");
  await sheet.locator("#cmHolidays").waitFor();
  assert.equal(await sheet.locator("#hol-christmas").getAttribute("aria-checked"), "true");
  assert.equal(await sheet.locator("#hol-mothers").getAttribute("aria-checked"), "false");
  await sheet.locator("#hol-mothers").click();
  await page.getByText("Mother's Day is on").waitFor();
  assert.deepEqual(kinds(), ["christmas", "mothers"]);
  // Add a day: name and a day from the month/day picker.
  await page.locator(`[data-pc-manage="${g}"]`).click();
  await sheet.locator("#hol-mothers[aria-checked='true']").waitFor();
  await sheet.locator('#holidayForm input[name="name"]').fill("Grandma Day");
  await sheet.locator("#holidayForm .bd-btn").click();
  await sheet.locator('#holidayForm .bd-m[data-m="9"]').click();
  await sheet.locator('#holidayForm .bd-d[data-d="8"]').click();
  await sheet.locator('#holidayForm button[type="submit"]').click();
  await page.getByText("Grandma Day added").waitFor();
  assert.equal(app.w.sql("SELECT name, month, day FROM circle_occasions WHERE kind LIKE 'custom:%'").map((r) => `${r.name} ${r.month}/${r.day}`)[0], "Grandma Day 9/8");
  await page.locator(`[data-pc-manage="${g}"]`).click();
  await sheet.locator("[data-custom]").getByText("September 8").waitFor();
  await sheet.locator("[data-hol-remove]").click();
  await page.getByText("Day removed").waitFor();
  assert.deepEqual(kinds(), ["christmas", "mothers"]);
  await page.done();
  await app.close();
});

test("Gifts: a circle's holiday is its own view in the picker, with what you got for it", async () => {
  const app = await serve((w) => {
    w.today(20270401);
    const fam = w.circle("Fam", { holidays: ["christmas", "mothers"] });
    w.alexis = w.person("Alexis", { circle: fam });
    w.mom = w.person("Mom", { circle: fam, celebrates: ["mothers"] });
    const scarf = w.item(w.mom, "Scarf", 30);
    w.buy(w.alexis, scarf, 20270509);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#budget`);
  const pick = page.locator("#occPick");
  await pick.waitFor();
  assert.deepEqual(await pick.locator("option").allTextContents(), ["Christmas 2027", "Mother's Day 2027", "Birthdays"]);
  await pick.selectOption("mothers");
  await page.locator(".brow-who").getByText("Mom").waitFor();
  await page.locator(".brow").getByText("Scarf").first().waitFor();
  // Christmas doesn't count the Mother's Day gift.
  await pick.selectOption("christmas");
  await page.locator(".brow-who").getByText("Mom").waitFor();
  assert.equal(await page.locator(".brow").getByText("Scarf").count(), 0);
  // On Mom's own page it reads for Mother's Day, not for a birthday.
  await page.goto(`${app.url}/#person/${app.w.mom.id}`);
  await page.locator(".mine-line").getByText("You're getting this for Mother's Day").waitFor();
  await ctx.close();
  await app.close();
  assert.deepEqual(errors, [], "errors on the page");
});

test("Settings > Circles: an admin gets Manage beside Invite, on phone and computer, and it opens the holidays", async () => {
  const app = await world();
  for (const width of [390, 1280]) {
    const page = await open(app, width, "settings/circles");
    // The circle's name keeps room beside the buttons (on a phone they take their own line).
    assert.ok((await page.locator(".fam .who").first().boundingBox()).width > 200, `name squeezed at ${width}`);
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    await page.locator("#cmHolidays").getByText("Mother's Day").waitFor();
    await page.done();
  }
  await app.close();
});
