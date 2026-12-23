// Settings (public/js/settings.js, drawn with lit-html): the phone menu, every section, the wide-screen side list,
// and that names people typed show as text, never as markup.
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

// The circle's name and a member's name are markup on purpose: they must show as typed.
const EVIL = '<img src=x onerror="globalThis.pwned=1">Crew';
async function world() {
  return serve((w) => {
    const crew = w.circle(EVIL);
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person('<b id="bold">Sam</b>', { circle: crew });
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
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "a typed name ran as markup");
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

test("phone: the menu opens each section, and Back returns to it", async () => {
  const app = await world();
  const page = await open(app, 390, "settings");
  const menu = page.locator(".set-menu");
  await menu.waitFor();
  // The circle card shows the name as typed.
  await menu.locator(".pc-circle strong").getByText(EVIL, { exact: true }).waitFor();
  assert.equal(await page.locator("#view img[src='x']").count(), 0);
  for (const [key, text] of [["notify", "Turned on separately"], ["look", "Light or dark"], ["signin", "Sign-in PIN"], ["list", "Ideas for you"],
    ["account", "Delete my Hints"], ["help", "Replay the welcome tour"], ["circles", "Join a"], ["household", "Your household"], ["looked", "Kids, grandparents"]]) {
    await page.locator(`.set-menu [data-sec="${key}"]`).first().click();
    await page.locator(".set-body").getByText(text).first().waitFor();
    assert.equal(await page.evaluate(() => globalThis.location.hash), `#settings/${key}`);
    await page.locator("#backBtn").click();
    await menu.waitFor();
  }
  await page.done();
  await app.close();
});

test("phone: Appearance buttons still work after the redraw", async () => {
  const app = await world();
  const page = await open(app, 390, "settings/look");
  await page.locator('[data-mode="dark"]').click();
  assert.equal(await page.locator('[data-mode="dark"]').getAttribute("aria-checked"), "true");
  await page.locator('#accents [data-accent="sapphire"]').click();
  assert.equal(await page.locator("#accentName").innerText(), "Sapphire");
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.dataset.accent), "sapphire");
  const motion = page.locator("#motionSw");
  const was = await motion.getAttribute("aria-checked");
  await motion.click();
  assert.notEqual(await motion.getAttribute("aria-checked"), was);
  await page.done();
  await app.close();
});

test("desktop: the side list marks the open section and switches in place", async () => {
  const app = await world();
  const page = await open(app, 1280, "settings/circles");
  const nav = page.locator(".set-nav");
  await nav.waitFor();
  assert.equal(await nav.locator('[aria-current="page"]').getAttribute("data-sec"), "circles");
  assert.equal(await nav.locator("[aria-current]").count(), 1);
  // Circles lists the circle and its admin by name, as text.
  await page.locator(".set-body .fam strong").getByText(EVIL, { exact: true }).waitFor();
  await nav.locator('[data-sec="account"]').click();
  await page.locator(".set-title").getByText("Account & data").waitFor();
  assert.equal(await nav.locator('[aria-current="page"]').getAttribute("data-sec"), "account");
  assert.equal(await page.locator("#bold").count(), 0);
  await page.done();
  await app.close();
});
