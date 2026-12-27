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
