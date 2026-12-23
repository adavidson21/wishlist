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

// Settings cards drawn on their own (sign-in link, passkeys, notifications, Add to Hints on iPhone): a passkey name
// with markup shows as text, and each card's buttons still redraw it.
test("Sign in: the link and passkey cards draw and redraw", async () => {
  const app = await world();
  app.w.run("INSERT INTO passkeys (id, member_id, public_key, label, created_at) VALUES (?, ?, ?, ?, ?)",
    "pk1", app.w.alexis.id, "x", '<img src=x onerror="pwned=1">iPhone', "2026-12-01T00:00:00Z");
  const page = await open(app, 390, "settings/signin");
  const pk = page.locator("#passkeyCard .pk-row strong");
  await pk.getByText('<img src=x onerror="pwned=1">iPhone', { exact: true }).waitFor();
  assert.equal(await page.locator("#passkeyCard img").count(), 0, "a passkey name became markup");
  await page.locator("#passkeyCard #pkAdd").getByText("Add a passkey on this device").waitFor();
  const link = page.locator("#linkCard");
  await link.locator("#myLinkNew").click();
  await link.locator("#myLinkCopy").waitFor();
  assert.match(await link.locator(".input").textContent(), /^https?:\/\/.+/);
  await page.done();
  await app.close();
});

test("Notifications: the card draws for this device", async () => {
  const app = await world();
  const page = await open(app, 1280, "settings/notify");
  await page.locator("#pushCard .sub").filter({ hasNotText: "Checking" }).first().waitFor();
  await page.done();
  await app.close();
});

test("iPhone: Add to Hints sets up a key and shows it", async () => {
  const app = await world();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#settings/list`);
  const card = page.locator("#addKeyCard");
  await card.locator("#addKeyNew").click();
  await card.locator("#addKeyCopy").waitFor();
  assert.ok((await card.locator(".input").textContent()).length > 10, "the key shows");
  await card.locator("details.more summary").click();
  await card.getByText("/api/quickadd").waitFor();
  await ctx.close();
  assert.deepEqual(errors, []);
  await app.close();
});

test("Household: names show as typed, and Add someone lists who's free", async () => {
  const app = await serve((w) => {
    const crew = w.circle(EVIL);
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person('<b id="bold">Sam</b>', { circle: crew });
    w.jo = w.person("Jo <i>J</i>", { circle: crew });
    w.household([w.alexis, w.sam], "The <u>Ds</u>");
  });
  const page = await open(app, 390, "settings/household");
  const card = page.locator("#view .set-card").filter({ has: page.locator("#hhNameForm") });
  await card.locator("h4").getByText("The <u>Ds</u>", { exact: true }).waitFor();
  await card.locator(".hh-row strong").getByText('<b id="bold">Sam</b>', { exact: true }).waitFor();
  assert.equal(await card.locator("[data-hh-out]").count(), 1, "Remove only beside others");
  assert.equal(await card.locator("[name=name]").inputValue(), "The <u>Ds</u>");
  assert.equal(await card.locator("#bold, u, .sw-row img").count(), 0, "typed markup became elements");
  await card.locator(".sw-row strong").getByText(EVIL, { exact: true }).waitFor();
  await card.locator("#hhAdd").click();
  await page.locator("#sheet [data-hh-in] span").getByText("Jo <i>J</i>", { exact: true }).waitFor();
  assert.equal(await page.locator("#sheet .pick-person i").count(), 0);
  await page.done();
  await app.close();
});

test("Inbox: notes and problems show as typed, Done moves a card, Find someone lists people", async () => {
  const app = await world();
  const t = "2026-12-20T10:00:00Z";
  app.w.run("INSERT INTO reports (id, kind, member_id, body, detail, sig, count, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    "r1", "note", app.w.sam.id, "<b>Love</b> the app", null, "s1", 1, t, t);
  app.w.run("INSERT INTO reports (id, kind, member_id, body, detail, sig, count, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    "r2", "error", null, '<img src=x onerror="pwned=1">Oops', "<i>stack</i>", "s2", 3, t, t);
  const page = await open(app, 1280, "settings/inbox");
  const box = page.locator("#inbox");
  await box.locator(".report-body").getByText("<b>Love</b> the app", { exact: true }).waitFor();
  await box.locator(".report-body").getByText('<img src=x onerror="pwned=1">Oops', { exact: true }).waitFor();
  await box.locator(".report .who strong").getByText('<b id="bold">Sam</b>', { exact: true }).waitFor();
  await box.locator(".report .who strong").getByText("Problem · 3 times").waitFor();
  assert.equal(await box.locator(".report-body b, .report-body img, pre i, #bold").count(), 0, "typed markup became elements");
  await box.locator('[data-rdone="r1"]').click();
  await box.locator(".label").getByText("Done", { exact: true }).waitFor();
  await box.locator('[data-rdone="r1"]').getByText("Reopen").waitFor();
  await box.locator("#ownerFind [name=q]").fill("Sam");
  await box.locator("#ownerFind button[type=submit]").click();
  await box.locator("#ownerFound .pk-row strong").getByText('<b id="bold">Sam</b>', { exact: true }).waitFor();
  await page.done();
  await app.close();
});
