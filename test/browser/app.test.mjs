// Browser smoke tests: the real app page in Chromium against a local Hints (test/browser/server.mjs). They catch
// what the API tests can't: a script that fails to load, a screen that throws, a button that stopped working.
// Run with `npm run test:browser` (part of `npm run check`). Uses Playwright's own Chromium if it's installed
// (`npx playwright install chromium`), else Google Chrome.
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

// A phone-sized page signed in as `who` (or signed out), with the one-time walkthroughs already seen.
// Every uncaught error on the page fails the test.
async function open(app, who, path = "/") {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    if (token) localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, who?.token || null);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url + path);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  page.done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); };
  return page;
}
const view = (page) => page.locator("#view");
// Waits up to 10 seconds for check() to be true.
async function until(check, what) {
  for (let t = Date.now(); Date.now() - t < 10000; await new Promise((r) => setTimeout(r, 100))) if (await check()) return;
  assert.fail(`timed out waiting until ${what}`);
}

// Two people in one circle; Sam has one wish.
async function family() {
  return serve((w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.socks = w.item(w.sam, "Fuzzy socks", 1500);
  });
}

test("signed out: the landing page shows Start your list", async () => {
  const app = await family();
  const page = await open(app, null);
  await view(page).getByText("Start your list").first().waitFor();
  await page.done();
  await app.close();
});

test("every tab opens", async () => {
  const app = await family();
  const page = await open(app, app.w.alexis);
  for (const tab of ["family", "notes", "profile", "mine"]) {
    await page.locator(`.tab[data-tab="${tab}"]`).click();
    await page.locator(`.tab[data-tab="${tab}"][aria-current="page"], .tab[data-tab="${tab}"].on`).first().waitFor().catch(() => {});
    await page.waitForTimeout(300);
    assert.ok((await view(page).innerText()).trim().length > 0, `${tab} tab is empty`);
  }
  for (const hash of ["settings/app", "settings/household", "activity", `person/${app.w.sam.id}`]) {
    await page.evaluate((h) => { globalThis.location.hash = h; }, hash);
    await page.waitForTimeout(300);
    assert.ok((await view(page).innerText()).trim().length > 0, `#${hash} is empty`);
  }
  await page.done();
  await app.close();
});

test("add a wish from the Add button", async () => {
  const app = await family();
  const page = await open(app, app.w.alexis);
  await page.locator("#addTab").click();
  await page.locator("[data-quick-in]").fill("Board game");
  await page.locator("[data-quick-go]").click();
  await page.locator("#addBtn").click();
  await view(page).getByText("Board game").first().waitFor();
  const list = await app.w.api(app.w.alexis, "GET list", { memberId: app.w.alexis.id });
  assert.ok(JSON.stringify(list).includes("Board game"), "the wish was saved");
  await page.done();
  await app.close();
});

test("I'll get this marks a wish, and its owner's screen doesn't change", async () => {
  const app = await family();
  const samBefore = await open(app, app.w.sam);
  const before = await view(samBefore).innerText();
  await samBefore.done();

  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  await page.locator(`[data-mark="item:${app.w.socks}"]`).click();
  await page.locator("#sheet[open]").getByRole("button", { name: "Yes, I'm getting it" }).click();
  await until(() => app.w.sql("SELECT 1 FROM claims WHERE item_id = ?", app.w.socks).length === 1, "the mark is saved");
  await page.done();

  const samAfter = await open(app, app.w.sam);
  assert.equal(await view(samAfter).innerText(), before, "Sam's own list looks exactly the same");
  await samAfter.done();
  await app.close();
});
