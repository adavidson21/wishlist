// When the app itself breaks, whoever is using it gets words and a way out, and whoever runs Hints hears about it:
// a start that failed (public/boot.js) and a screen that threw while drawing (public/js/core.js sayError).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

let browser, app;
before(async () => {
  browser = await launch();
  app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
  });
});
after(async () => { await browser?.close(); await app?.close(); });

// A page whose problem reports land in page.reports. `rig(page)` breaks something before the app loads.
async function open(width, rig = () => {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  page.reports = [];
  await page.route("**/api/report", (route) => { page.reports.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await rig(page);
  await page.goto(app.url + "/");
  return page;
}
const reported = async (page) => {
  for (let t = Date.now(); !page.reports.length && Date.now() - t < 5000;) await new Promise((r) => setTimeout(r, 50));
  return page.reports;
};

for (const width of [390, 1280]) {
  test(`the app's script doesn't download: says so, reports it, and Refresh gets in (${width}px)`, async () => {
    const page = await open(width, (p) => p.route("**/assets/*.js", (r) => r.fulfill({ status: 404, body: "" })));
    await page.locator("#view .err").getByText("Hints didn't load").waitFor();
    const [r, ...more] = await reported(page);
    assert.equal(more.length, 0, "one report");
    assert.equal(r.message, "The app didn't start: a script didn't load");
    assert.match(r.where, /^\/assets\/.+\.js$/);
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await page.unroute("**/assets/*.js");
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.locator("#tabs:not([hidden])").waitFor();
    assert.equal(await page.locator("#view .err").count(), 0);
    await page.context().close();
  });
}

test("the app's script breaks while loading: the report has the error", async () => {
  const page = await open(390, (p) => p.route("**/assets/*.js", (r) => r.fulfill({ contentType: "text/javascript", body: "null.nope;" })));
  await page.locator("#view .err").getByText("Hints didn't load").waitFor();
  const [r] = await reported(page);
  assert.match(r.message, /^The app didn't start: .*null/);
  assert.ok(r.stack || r.where, "says where");
  await page.context().close();
});

test("a normal start reports nothing", async () => {
  const page = await open(390);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.deepEqual(page.reports, []);
  await page.context().close();
});

test("a screen that throws while drawing: plain words, a report, and Try again works", async () => {
  // An answer without its wishes, which the person page doesn't expect.
  const page = await open(390, (p) => p.route("**/api/list?*", (r) => r.fulfill({ json: {} })));
  await page.locator("#view .loading").waitFor({ state: "detached" });
  await page.evaluate((id) => { globalThis.location.hash = `person/${id}`; }, app.w.sam.id);
  await page.locator("#view .err").getByText("Something went wrong. Try again.").waitFor();
  const [r] = await reported(page);
  assert.ok(r.message && !r.message.startsWith("The app didn't start"), r.message);
  assert.ok(r.stack, "has a stack");
  await page.unroute("**/api/list?*");
  await page.locator("#retry").click();
  await page.locator("#hero").getByText("Sam").first().waitFor();
  await page.context().close();
});

test("an API that says no shows its own words and isn't reported as an app problem", async () => {
  const page = await open(390, (p) => p.route("**/api/list?*", (r) => r.fulfill({ status: 404, json: { error: "That list isn't here." } })));
  await page.locator("#view .loading").waitFor({ state: "detached" });
  await page.evaluate((id) => { globalThis.location.hash = `person/${id}`; }, app.w.sam.id);
  await page.locator("#view .err").getByText("That list isn't here.").waitFor();
  await page.waitForTimeout(300);
  assert.deepEqual(page.reports, []);
  await page.context().close();
});

test("a bug caught by a button: plain words in the toast, and a report", async () => {
  const page = await open(390);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  await page.evaluate(() => { try { null.nope(); } catch (e) { globalThis.hintsTest.oops(e); } });
  await page.locator("#toast").getByText("Something went wrong. Try again.").waitFor();
  const [r] = await reported(page);
  assert.match(r.message, /null/);
  await page.context().close();
});
