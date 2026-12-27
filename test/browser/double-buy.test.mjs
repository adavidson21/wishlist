// Safeguards against two people buying the same wish (public/js/person.js): taking a mark back asks whether you
// already bought it, and someone who bought a taken wish can say so, at phone and desktop.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";
import { dashKey } from "../../src/lib/owner.js";

let browser;
before(async () => {
  try { browser = await chromium.launch(); }
  catch { browser = await chromium.launch({ channel: "chrome" }); }
});
after(() => browser?.close());

async function open(app, who, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, who.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#person/${app.w.mom.id}`);
  await page.locator("#view article.wish").first().waitFor();
  page.done = async () => {
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);
const buyers = (app) => app.w.sql("SELECT m.name FROM claims c JOIN members m ON m.id = c.buyer_id WHERE item_id = ?", app.w.board).map((r) => r.name);

for (const width of [390, 1280]) {
  test(`two buyers find out about each other, and taking a mark back asks first (${width}px)`, async () => {
    const app = await serve((w) => {
      const crew = w.circle("Crew");
      for (const n of ["Mom", "Ann", "Bob"]) w[n.toLowerCase()] = w.person(n, { circle: crew });
      w.board = w.item(w.mom, "Rotating puzzle board", 6000);
      w.item(w.mom, "Mascara", 2900);
      w.buy(w.ann, w.board);
    });
    const card = (page) => page.locator(`article.wish[data-key="item:${app.w.board}"]`);
    // Bob bought it too. Saying no changes nothing.
    const bob = await open(app, app.w.bob, width);
    await shot(bob, `${width}-1-taken`);
    const boughtToo = async () => { await card(bob).locator(".row-title").click(); await bob.locator("#sheetBody [data-also-got]").click(); };
    await boughtToo();
    await shot(bob, `${width}-2-ask`);
    await bob.locator("#askBody").getByText("Ann already has it marked").waitFor();
    await bob.locator('[data-ask="no"]').click();
    assert.equal(app.w.sql("SELECT 1 FROM claim_log WHERE action = 'also'").length, 0);
    await bob.locator("#sheet .sheet-close").click();
    await boughtToo();
    await bob.locator('[data-ask="yes"]').click();
    await card(bob).getByText("You bought this too. Check with Ann").waitFor();
    await shot(bob, `${width}-3-second-buyer`);
    // The details sheet says it as well.
    await card(bob).locator(".row-title").click();
    await bob.locator("#sheetBody .also-line").waitFor();
    await bob.done();

    // Ann sees it. Keeping it marked is the easy answer; taking it back passes it to Bob.
    const ann = await open(app, app.w.ann, width);
    await card(ann).getByText("Bob bought this too").waitFor();
    await shot(ann, `${width}-4-first-buyer`);
    const takeBack = async () => {
      if (!(await ann.locator("#unbuy").isVisible())) await card(ann).locator("[data-mark]").click();
      await ann.locator("#unbuy").click();
      await ann.locator("#askTitle").getByText("Did you already buy it?").waitFor();
    };
    await takeBack();
    await shot(ann, `${width}-5-take-back`);
    await ann.locator("#askBody").getByRole("button", { name: "Keep it marked" }).click();
    assert.deepEqual(buyers(app), ["Ann"]);
    await takeBack();
    await ann.locator("#askBody").getByRole("button", { name: "Take it back" }).click();
    await card(ann).getByText("Bob is getting this").waitFor();
    assert.deepEqual(buyers(app), ["Bob"]);
    await ann.done();
    await app.close();
  });
}

test("the dashboard's Mark history lists who marked and took back each wish", async () => {
  const app = await serve(async (w) => {
    const crew = w.circle("Crew");
    for (const n of ["Alexis", "Mom", "Ann", "Bob"]) w[n.toLowerCase()] = w.person(n, { circle: crew });
    w.env.OWNER_ID = w.alexis.id;
    w.run("INSERT INTO app_keys (name, value) VALUES (?, ?)", await dashKey(w.alexis.token), new Date(Date.now() + 1_800_000).toISOString());
    w.board = w.item(w.mom, "<b>Puzzle</b> board", 6000);
    await w.api(w.ann, "POST claim", { itemId: w.board, on: true });
    await w.api(w.ann, "POST claim", { itemId: w.board, on: false });
    await w.api(w.bob, "POST claim", { itemId: w.board, on: true });
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((token) => localStorage.setItem("wishlist-token", token), app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  await page.goto(`${app.url}/admin.html`);
  await page.locator('[data-go="people"]').first().click();
  await page.locator("#people tbody tr", { hasText: "Mom" }).click();
  await page.locator("[data-hist]").click();
  const box = page.locator("#markHist .item");
  await box.getByText("<b>Puzzle</b> board", { exact: true }).waitFor();
  assert.match((await box.innerText()).replace(/\s+/g, " "), /Ann marked it.*Ann took the mark back.*Bob marked it/);
  await box.scrollIntoViewIfNeeded();
  await shot(page, "admin");
  // Her own page has no history to open.
  await page.locator("#people tbody tr", { hasText: "Alexis" }).click();
  await page.getByText("Taken marks are hidden on your own list.").waitFor();
  assert.equal(await page.locator("[data-hist]").count(), 0);
  await ctx.close();
  await app.close();
});
