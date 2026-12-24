// My list (public/js/my-list.js, drawn with lit-html): wish names, notes and search text show as typed in every
// layout, search and the category chips filter the cards, Top pick saves, and Reorder moves a wish, at phone and desktop.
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

const TITLE = '<img src=x onerror="globalThis.pwned=1">Cozy socks';
const NOTE = "<b>Size</b> 9 please";
// 9 wishes: enough for search, sort and the filter chips (8 or more).
const OTHERS = ["Lamp", "Mug", "Scarf", "Book", "Candle", "Gloves", "Puzzle", "Tea"];

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.person("Sam", { circle: crew });
    w.ids = OTHERS.map((t) => w.item(w.alexis, t));
    w.socks = w.item(w.alexis, TITLE);
    w.run("UPDATE items SET notes = ? WHERE id = ?", NOTE, w.socks);
  });
}
async function open(app, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
    localStorage.setItem("wishlist-mine-view", JSON.stringify({ sortV3: "az" }));
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#mine`);
  await page.locator("#mItems .row[data-id]").first().waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#mItems img[src='x'], #mItems .row-notes b").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}
// Picks a layout in the Sort and view sheet.
async function layout(page, name) {
  await page.locator("#mFilter").click();
  await page.locator(`[data-flayout] >> text=${name}`).click();
  await page.locator("#mfDone").click();
  await page.locator(".sheet.open, #sheet.open").waitFor({ state: "detached" }).catch(() => {});
}

for (const width of [390, 1280]) {
  test(`names and notes show as typed in every layout (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    if (width < 600) await layout(page, "List"); // phones open in Gallery
    const card = page.locator(`#mItems .row[data-id="${app.w.socks}"]`);
    await card.locator(".row-title").getByText(TITLE, { exact: true }).waitFor();
    await card.locator(".row-notes").getByText(NOTE, { exact: true }).waitFor();
    assert.equal(await card.getAttribute("aria-label"), `Edit ${TITLE}`);
    await layout(page, "Gallery");
    await page.locator(`#mItems .gcard[data-id="${app.w.socks}"] .gtitle`).getByText(TITLE, { exact: true }).waitFor();
    await layout(page, "Simple");
    await page.locator(`#mItems .crow[data-id="${app.w.socks}"] .crow-title`).getByText(TITLE, { exact: true }).waitFor();
    await page.done();
    await app.close();
  });
}

test("search with markup in it filters the cards and stays as typed", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator("#mStoggle").click();
  await page.locator("#mSearch").fill("<b>lamp");
  await page.locator("#mItems .nomatch").waitFor();
  await page.locator("#mSearch").fill("lamp");
  // (The count hides behind the search box on a phone.)
  await page.locator("#mCount").getByText("1 of 9 wishes").waitFor({ state: "attached" });
  assert.equal(await page.locator("#mItems .row[data-id]").count(), 1);
  await page.locator("#mSearch").fill("");
  await page.locator("#mCount").getByText("9 wishes").waitFor({ state: "attached" });
  assert.equal(await page.locator("#mItems .row[data-id]").count(), 9);
  await page.done();
  await app.close();
});

test("Top pick saves and Reorder moves a wish", async () => {
  const app = await world();
  const page = await open(app, 390);
  const star = page.locator(`#mItems [data-star="${app.w.ids[0]}"]`);
  await star.click();
  await page.locator(`#mItems [data-star="${app.w.ids[0]}"][aria-pressed="true"]`).waitFor();
  const got = () => app.w.sql("SELECT id, priority FROM items WHERE owner_id = ?", app.w.alexis.id);
  for (let k = 0; k < 50 && !(await got()).some((r) => r.priority === "must"); k++) await page.waitForTimeout(100);
  assert.equal((await got()).find((r) => r.id === app.w.ids[0]).priority, "must");

  await page.locator("#mReorder").click();
  const rows = page.locator("#mItems .rorow");
  await rows.first().waitFor();
  const last = await rows.last().getAttribute("data-id");
  await page.locator(`[data-grip="${last}"]`).focus();
  await page.keyboard.press("ArrowUp");
  assert.equal(await rows.nth((await rows.count()) - 2).getAttribute("data-id"), last);
  const order = () => app.w.sql("SELECT id FROM items WHERE owner_id = ? ORDER BY sort_pos", app.w.alexis.id).map((r) => r.id);
  for (let k = 0; k < 50 && (await order()).at(-2) !== last; k++) await page.waitForTimeout(100);
  assert.equal((await order()).at(-2), last, "new order saved");
  await page.locator("#mRoDone").click();
  await page.locator("#mItems .rorow").first().waitFor({ state: "detached" });
  await page.done();
  await app.close();
});

test("A wish's menu shows its name as typed, and Remove asks first", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator(`[data-more="${app.w.socks}"]`).first().click();
  const sheet = page.locator("#sheet");
  await sheet.locator(".wm-head h3").getByText(TITLE, { exact: true }).waitFor();
  await sheet.locator('[data-wm="remove"]').click();
  const ask = page.locator("#ask");
  await ask.locator("#askTitle").waitFor();
  assert.equal(await page.locator("#sheet img[src='x'], #ask img[src='x']").count(), 0, "typed markup became elements");
  await ask.locator('[data-ask="no"]').click();
  await page.done();
  await app.close();
});

test("I got this myself (••• menu): off the list, into Received, and Put back or Undo brings it back", async () => {
  const app = await world();
  const page = await open(app, 390);
  const lamp = app.w.ids[0];
  await page.locator(`[data-more="${lamp}"]`).first().click();
  await page.locator('#sheet [data-wm="got"]').click();
  await page.locator(`#mItems .row[data-id="${lamp}"], #mItems .gcard[data-id="${lamp}"]`).first().waitFor({ state: "detached" });
  const box = page.locator("#receivedBox");
  await box.locator("summary").click();
  const row = box.locator(".rec-row", { hasText: "Lamp" });
  await row.getByText(/^Got it myself · \w{3} \d+, \d{4}$/).waitFor();
  assert.equal(await row.locator("[data-thanked]").count(), 0, "no Thanked check for your own purchase");
  assert.ok(app.w.sql("SELECT got_self_at FROM items WHERE id = ?", lamp)[0].got_self_at, "saved");
  await row.locator("[data-unreceive]").click();
  await page.locator(`#mItems [data-id="${lamp}"]`).first().waitFor();
  assert.equal(app.w.sql("SELECT got_self_at FROM items WHERE id = ?", lamp)[0].got_self_at, null, "put back");
  // And the toast's Undo does the same.
  await page.locator(`[data-more="${lamp}"]`).first().click();
  await page.locator('#sheet [data-wm="got"]').click();
  await page.locator('#toast [data-t="undo"]').click();
  for (let k = 0; k < 50 && app.w.sql("SELECT got_self_at FROM items WHERE id = ?", lamp)[0].got_self_at; k++) await page.waitForTimeout(100);
  assert.equal(app.w.sql("SELECT got_self_at FROM items WHERE id = ?", lamp)[0].got_self_at, null, "undone");
  await page.locator(`#mItems [data-id="${lamp}"]`).first().waitFor();
  await page.done();
  await app.close();
});

test("Show what I got myself to my household: off at first, and Mike sees it on Alexis's page once it's on", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.mike = w.person("Mike", { circle: crew });
    w.household([w.alexis, w.mike]);
    w.ids = [w.item(w.alexis, "Lamp")];
    w.boots = w.item(w.alexis, "Rain <b>boots</b>");
    w.run("UPDATE items SET received_at = ?1, received_season = 20261201, got_self_at = ?1 WHERE id = ?2", new Date().toISOString(), w.boots);
  });
  const page = await open(app, 390);
  const box = page.locator("#receivedBox");
  await box.locator("summary").click();
  const sw = box.locator("#gotSelfShare");
  assert.equal(await sw.getAttribute("aria-checked"), "false");
  await sw.click();
  await box.locator('#gotSelfShare[aria-checked="true"]').waitFor();
  for (let k = 0; k < 50 && !app.w.sql("SELECT got_self_hh FROM members WHERE id = ?", app.w.alexis.id)[0].got_self_hh; k++) await page.waitForTimeout(100);
  assert.equal(app.w.sql("SELECT got_self_hh FROM members WHERE id = ?", app.w.alexis.id)[0].got_self_hh, 1);
  await page.done();
  // Mike, on Alexis's page.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.mike.token);
  const mike = await ctx.newPage();
  const errors = [];
  mike.on("pageerror", (e) => errors.push(e.message));
  await mike.goto(`${app.url}/#person/${app.w.alexis.id}`);
  const sec = mike.locator(".got-self-hh");
  await sec.locator(".label").getByText("Alexis got these themselves").waitFor();
  await sec.getByText("Rain <b>boots</b>", { exact: true }).waitFor();
  assert.equal(await sec.locator("b").count(), 0, "typed markup became elements");
  await ctx.close();
  assert.deepEqual(errors, []);
  await app.close();
});
