// Special days (life dates, public/js/holidays.js openDateSheet): pick the kind and a date, the kind sets the rest.
// Profile lists them, a looked-after profile has them too, and Gifts has a Special days view.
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
    w.today(20270301);
    const fam = w.circle("Fam", { holidays: ["christmas"] });
    w.alexis = w.person("Alexis", { circle: fam });
    w.sam = w.person("Sam", { circle: fam });
    w.rich = w.person("Rich", { circle: fam });
    w.vicky = w.person("Vicky", { circle: fam });
    w.household([w.rich, w.vicky]);
    w.gran = w.person("Gran", { circle: fam, managedBy: w.alexis });
    for (const p of [w.alexis, w.sam, w.rich, w.vicky]) w.item(p, "Mug", 2000);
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
const pickDate = async (sheet, m, d) => {
  await sheet.locator("#dateForm .bd-btn").click();
  await sheet.locator(`#dateForm .bd-m[data-m="${m}"]`).click();
  await sheet.locator(`#dateForm .bd-d[data-d="${d}"]`).click();
};
const rows = (app) => app.w.sql("SELECT kind, name, month, day, year, member_id IS NOT NULL AS mine, household_id IS NOT NULL AS both, audience FROM life_dates ORDER BY created_at");

test("Profile: a graduation is two taps and a date; it's just once and for everyone", async () => {
  const app = await world();
  const page = await open(app, 390, "profile", "sam");
  await page.locator("#pfDateAdd").click();
  const sheet = page.locator("#sheet");
  await sheet.locator('[data-kind="graduation"]').click();
  await sheet.getByText("Just once · Everyone who shops for you can give gifts").waitFor();
  await pickDate(sheet, 5, 15);
  await sheet.locator('#dateForm button[type="submit"]').click();
  await page.getByText("Saved").waitFor();
  assert.deepEqual(rows(app), [{ kind: "graduation", name: null, month: 5, day: 15, year: 2027, mine: 1, both: 0, audience: "all" }]);
  await page.locator("#pfDates").getByText("May 15, 2027").waitFor();
  await page.done();
  // Alexis sees it in Gifts, under Special days.
  const gifts = await open(app, 390, "budget");
  await gifts.locator("#occPick").selectOption("dates");
  await gifts.locator(".brow-who").getByText("Sam").waitFor();
  await gifts.getByText("Graduation, May 15").first().waitFor();
  await gifts.done();
  await app.close();
});

test("Profile: in a household, an anniversary is both of us and just us; Change can share it and remove it", async () => {
  const app = await world();
  const page = await open(app, 390, "profile", "rich");
  await page.locator("#pfDateAdd").click();
  const sheet = page.locator("#sheet");
  await sheet.locator('[data-kind="anniversary"]').click();
  await sheet.getByText("Every year · Both of us · Just your household gives gifts").waitFor();
  await pickDate(sheet, 6, 21);
  await sheet.locator('#dateForm button[type="submit"]').click();
  await page.getByText("Saved").waitFor();
  assert.deepEqual(rows(app), [{ kind: "anniversary", name: null, month: 6, day: 21, year: null, mine: 0, both: 1, audience: "household" }]);
  await page.locator("#pfDates [data-date]").click();
  await sheet.locator("#dateChange").click();
  await sheet.locator('[aria-label="Who gives gifts"] [data-v="all"]').click();
  await sheet.getByText("Everyone who shops for you can give gifts").waitFor();
  await sheet.locator('#dateForm button[type="submit"]').click();
  await page.getByText("Saved").waitFor();
  assert.equal(rows(app)[0].audience, "all");
  await page.locator("#pfDates [data-date]").click();
  await sheet.locator("#dateRemove").click();
  await page.getByText("Removed").waitFor();
  assert.deepEqual(rows(app), []);
  await page.done();
  await app.close();
});

test("Something else needs a name; the sheet fits a phone and a computer", async () => {
  const app = await world();
  for (const width of [390, 1280]) {
    const page = await open(app, width, "profile", "sam");
    await page.locator("#pfDateAdd").click();
    const sheet = page.locator("#sheet");
    await sheet.locator('[data-kind="other"]').click();
    await sheet.locator('#dateForm input[name="name"]').waitFor();
    await pickDate(sheet, 8, 2);
    await sheet.locator('#dateForm button[type="submit"]').click();
    await sheet.locator(".err").getByText(/Name/).waitFor();
    await sheet.locator('#dateForm input[name="name"]').fill(width === 390 ? "Gotcha day" : "Name day");
    await sheet.locator('#dateForm button[type="submit"]').click();
    await page.getByText("Saved").waitFor();
    const box = await sheet.boundingBox().catch(() => null);
    assert.ok(!box || box.width <= width);
    await page.done();
  }
  assert.deepEqual(rows(app).map((r) => r.name), ["Gotcha day", "Name day"]);
  await app.close();
});

test("A keeper adds a retirement for someone they look after", async () => {
  const app = await world();
  const page = await open(app, 390, `person/${app.w.gran.id}`);
  await page.locator("#mgProfile").click();
  const sheet = page.locator("#sheet");
  await sheet.locator('[data-sec="dates"]').click();
  await sheet.locator("#mgDateAdd").click();
  await sheet.locator('[data-kind="retirement"]').click();
  await sheet.getByText("Just once · Everyone who shops for Gran can give gifts").waitFor();
  await pickDate(sheet, 9, 1);
  await sheet.locator('#dateForm button[type="submit"]').click();
  await page.getByText("Saved").waitFor();
  assert.deepEqual(app.w.sql("SELECT member_id, kind, year FROM life_dates"), [{ member_id: app.w.gran.id, kind: "retirement", year: 2027 }]);
  await page.done();
  await app.close();
});
