// "Have you opened your Christmas gifts?" on My list: nothing about what was bought until Yes, and Not yet puts it off.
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

for (const [width, day, next] of [[390, 20261225, 20261226], [1280, 20261226, 20261229]]) {
  test(`gifts stay a secret until they're opened (${width}px, ${day})`, async () => {
    const app = await serve((w) => {
      const c = w.circle("Crew");
      w.alexis = w.person("Alexis", { circle: c });
      const sam = w.person("Sam", { circle: c });
      const [socks, lamp] = ["Cozy socks", "Reading lamp", "Tea sampler"].map((t) => w.item(w.alexis, t));
      w.buy(sam, socks, 20261225);
      w.buy(sam, lamp, 20261225);
      w.today(day);
    });
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    ctx.setDefaultTimeout(10000);
    await ctx.addInitScript((token) => {
      localStorage.setItem("wishlist-token", token);
      for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
    }, app.w.alexis.token);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = (n) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${n}-${width}.png` });
    await page.goto(`${app.url}/#mine`);
    await page.getByText("Have you opened your Christmas gifts?").waitFor();
    assert.equal(await page.locator("#mItems [data-id]:visible").count(), 3, "every wish still on the list");
    assert.equal(await page.locator("#heldCard").count(), 0);
    await shot("1-ask");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await page.locator("#openedNo").click();
    await page.locator("#openedCard").waitFor({ state: "detached" });
    await page.reload();
    await page.locator("#mItems [data-id]").first().waitFor();
    assert.equal(await page.locator("#openedCard").count(), 0, "Not yet is remembered");
    app.w.today(next);
    await page.reload();
    await page.locator("#openedYes").click();
    await page.getByText("Did you get these?").waitFor();
    assert.equal(await page.locator("#heldCard .held-row").count(), 2);
    assert.equal(await page.locator("#openedCard").count(), 0);
    await shot("2-after-yes");
    await ctx.close();
    await app.close();
    assert.deepEqual(errors, []);
  });
}

test("after Mother's Day: asked about Mother's Day gifts, and a yes shows them under Mother's Day", async () => {
  const app = await serve((w) => {
    w.today(20270401);
    const c = w.circle("Crew", { holidays: ["christmas", "mothers"] });
    w.alexis = w.person("Alexis", { circle: c, celebrates: ["mothers"] });
    const sam = w.person("Sam", { circle: c });
    const [scarf] = ["Silk scarf", "Tea sampler"].map((t) => w.item(w.alexis, t));
    w.buy(sam, scarf, 20270509);
    w.today(20270510);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  ctx.setDefaultTimeout(10000);
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#mine`);
  await page.getByText("Have you opened your Mother's Day gifts?").waitFor();
  assert.equal(await page.locator("#heldCard").count(), 0, "nothing says what was bought");
  await page.locator("#openedYes").click();
  await page.locator("#heldCard").getByText("Silk scarf").waitFor();
  await page.locator("#heldCard").getByText("Mother's Day 2027").first().waitFor();
  await ctx.close();
  await app.close();
  assert.deepEqual(errors, [], "errors on the page");
});
