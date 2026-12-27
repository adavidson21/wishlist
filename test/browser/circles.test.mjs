// Circles home (public/js/circles.js renderFamily and My people, drawn with lit-html): names, household names and wish
// titles show as typed in Fresh wishes, Still need a gift for and the people cards; search still filters, at phone and desktop.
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

const SAM = "Sam <u>S</u>";
const HOME = '<img src=x onerror="globalThis.pwned=1">Home';
const WISH = "<b>Fancy</b> socks";

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew <i>C</i>");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    w.kim = w.person("Kim", { circle: crew });
    w.household([w.sam, w.kim], HOME);
    for (const n of ["Pat", "Lee", "Max"]) w.person(n, { circle: crew });
    w.item(w.sam, WISH);
  });
}
async function open(app, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#family`);
  await page.locator("#view .member[data-id]").first().waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#view img[src='x'], #view .who u, #view .fw b, #hero i").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`names, households and wish titles show as typed (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    await page.locator(`.member[data-id="${app.w.sam.id}"] .who strong`).getByText(SAM).waitFor();
    await page.locator(".hh-card .hh-head strong").getByText(HOME, { exact: true }).waitFor();
    await page.locator(".c-fresh .fw strong").getByText(WISH, { exact: true }).waitFor();
    await page.locator(`.c-faces [data-cu="${app.w.sam.id}"] strong`).getByText(SAM, { exact: true }).waitFor();
    // Tapping a fresh wish opens that person's list.
    await page.locator(".c-fresh .fw").first().click();
    await page.locator("#view article.wish").first().waitFor();
    await page.done();
    await app.close();
  });
}

test("search filters the people cards", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator(".c-stoggle").click();
  await page.locator(".c-search").fill("<u>");
  await page.locator(`.member[data-id="${app.w.sam.id}"]`).waitFor();
  assert.equal(await page.locator(".member[data-q]:not([hidden])").count(), 1);
  await page.locator(".c-search").fill("zzz");
  await page.locator(".c-nomatch").waitFor();
  await page.locator(".c-stoggle").click();
  assert.ok((await page.locator(".member[data-q]:not([hidden])").count()) > 1);
  await page.done();
  await app.close();
});

// The invite sheets (circles.js inviteCard, openCircleMenu, sendPersonalInvite, drawn with lit-html).
test("Invite: the circle's ticket shows its name as typed, copies, and shows a QR code", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator("#hero [data-circle-menu]").click();
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText("Invite to Crew <i>C</i>", { exact: true }).waitFor();
  await sheet.locator(".ticket-top p").getByText("Crew <i>C</i>", { exact: true }).waitFor();
  assert.equal(await sheet.locator(".code-big span").count() > 3, true, "the code shows letter by letter");
  assert.equal(await sheet.locator("h3 i, .ticket i").count(), 0, "typed markup became elements");
  await sheet.locator("[data-copy]").click();
  await sheet.locator("[data-copy]").getByText("Copied!").waitFor();
  await sheet.locator("[data-qr]").click();
  await sheet.locator(".qr svg").waitFor();
  await page.locator("#sheet .sheet-close").click();
  await page.done();
  await app.close();
});

test("Invite: a personal link for someone you look after", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.kid = w.person("Kid <b>K</b>", { circle: crew, managedBy: w.alexis });
  });
  const page = await open(app, 1280);
  await page.goto(`${app.url}/#person/${app.w.kid.id}`);
  await page.locator("#mgInvite").click();
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText("Invite Kid <b>K</b>", { exact: true }).waitFor();
  await sheet.locator("#hiBody .input").getByText("/join/").waitFor();
  assert.equal(await sheet.locator("b").count(), 0, "typed markup became elements");
  await page.locator("#sheet .sheet-close").click();
  await page.done();
  await app.close();
});

test("Manage: the circle and households sheets show names as typed and still switch", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew <i>C</i>");
    w.crew = crew;
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    w.kim = w.person("Kim", { circle: crew });
    w.pat = w.person("Pat <b>P</b>", { circle: crew });
    w.home = w.household([w.sam, w.kim], HOME);
    w.run("UPDATE groups SET created_by = ? WHERE id = ?", w.alexis.id, crew);
  });
  const page = await open(app, 390);
  await page.locator("#hero [data-circle-menu]").click();
  const sheet = page.locator("#sheet");
  await sheet.locator("[data-cm-manage]").click();
  await sheet.locator("h3").getByText("Manage Crew <i>C</i>", { exact: true }).waitFor();
  assert.equal(await sheet.locator("#circleForm [name=name]").inputValue(), "Crew <i>C</i>");
  await sheet.locator(".hh-row strong").getByText(SAM).first().waitFor();
  assert.ok(await sheet.locator(`#adminForm option[value="${app.w.pat.id}"]`).count() === 1);
  assert.equal(await sheet.locator("#adminForm option").filter({ hasText: "Pat <b>P</b>" }).count(), 1);
  assert.equal(await sheet.locator("h3 i, .hh-row u, .hh-row b, img[src='x']").count(), 0, "typed markup became elements");
  // Manage households: the household's name, then its Edit sheet.
  await sheet.locator("#cmHh").click();
  await sheet.locator("h3").getByText("Households in Crew <i>C</i>").waitFor();
  await sheet.locator(".hh-name").getByText(HOME).waitFor();
  assert.equal(await sheet.locator(".hh-name img[src='x'], .hh-row u").count(), 0, "typed markup became elements");
  await sheet.locator(`[data-rename="${app.w.home}"]`).click();
  assert.equal(await sheet.locator("#hhRename [name=name]").inputValue(), HOME);
  await sheet.locator("#hhBack").click();
  await sheet.locator("#newHh").click();
  await sheet.locator(`[data-pick="${app.w.pat.id}"] span`).getByText("Pat <b>P</b>").waitFor();
  await sheet.locator(`[data-pick="${app.w.pat.id}"]`).click();
  assert.equal(await sheet.locator(`[data-pick="${app.w.pat.id}"]`).getAttribute("aria-pressed"), "true");
  await page.locator("#sheet .sheet-close").click();
  await page.done();
  await app.close();
});

test("Show: the circle picker and How circles work show circle names as typed", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew <i>C</i>");
    const club = w.circle('<img src=x onerror="pwned=1">Club');
    w.alexis = w.person("Alexis", { circle: [crew, club] });
    w.person(SAM, { circle: crew });
    w.person("Kim", { circle: club });
  });
  const page = await open(app, 390);
  await page.locator("#hero [data-circle-pick]").click();
  const sheet = page.locator("#sheet");
  await sheet.locator(".cp-row strong").getByText("Crew <i>C</i>", { exact: true }).waitFor();
  await sheet.locator(".cp-row strong").getByText('<img src=x onerror="pwned=1">Club', { exact: true }).waitFor();
  await sheet.locator("#cpHow").click();
  await sheet.locator("h3").getByText("You're in 2 circles").waitFor();
  await sheet.locator(".subtle strong").getByText("Crew <i>C</i>", { exact: true }).waitFor();
  assert.equal(await sheet.locator("img[src='x'], strong i").count(), 0, "typed markup became elements");
  await sheet.locator("#ciDone").click();
  await page.locator("#hero [data-circle-pick]").click();
  await sheet.locator("#cpNew").click();
  await sheet.locator("h3").getByText("Another circle").waitFor();
  await sheet.locator("#cnStart").click();
  await page.locator("#startForm [name=groupName]").fill("New <b>one</b>");
  await page.locator("#startForm [type=submit]").click();
  await sheet.locator("h3").getByText("Invite to New <b>one</b>", { exact: true }).waitFor();
  await page.locator("#sheet .sheet-close").click();
  await page.done();
  await app.close();
});

test("No circle yet: the Circles tab explains circles and starts one", async () => {
  const app = await serve((w) => { w.alexis = w.person("Alexis"); });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#family`);
  await page.locator("#ncJoin").waitFor();
  await page.locator("#ncStart").click();
  await page.locator("#startForm").waitFor();
  await ctx.close();
  assert.deepEqual(errors, []);
  await app.close();
});

test("Manage: Add from your other circles shows names as typed and picks people", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew <i>C</i>");
    const club = w.circle("Club");
    w.alexis = w.person("Alexis", { circle: [crew, club] });
    w.person(SAM, { circle: crew });
    w.kim = w.person("Kim <b>K</b>", { circle: club });
    w.run("UPDATE groups SET created_by = ? WHERE id = ?", w.alexis.id, crew);
    w.crew = crew;
  });
  const page = await open(app, 390);
  await page.goto(`${app.url}/#family`);
  await page.locator("#hero [data-circle-pick]").click();
  const sheet = page.locator("#sheet");
  await sheet.locator(`[data-cp="${app.w.crew}"]`).click();
  await sheet.waitFor({ state: "hidden" });
  await page.locator("#hero [data-circle-menu]").click();
  await sheet.locator("[data-cm-manage]").click();
  await sheet.locator("#cmAddFrom").click();
  await sheet.locator("h3").getByText("Add to Crew <i>C</i>", { exact: true }).waitFor();
  const kim = sheet.locator(`[data-pick="${app.w.kim.id}"]`);
  await kim.locator("span").getByText("Kim <b>K</b>").first().waitFor();
  await kim.click();
  await sheet.locator("#afAdd").getByText("Add Kim <b>K</b>").waitFor();
  assert.equal(await sheet.locator("h3 i, .pick-person b, #afAdd b").count(), 0, "typed markup became elements");
  await sheet.locator("#afCancel").click();
  await page.done();
  await app.close();
});

for (const width of [390, 1280]) {
  test(`Circles home leads with fresh wishes as picture cards, under one line naming the next date (${width}px)`, async () => {
    const app = await serve((w) => {
      const crew = w.circle("Crew");
      w.alexis = w.person("Alexis", { circle: crew });
      w.sam = w.person(SAM, { circle: crew, birthday: "04-14" });
      w.kim = w.person("Kim", { circle: crew, birthday: "06-30" });
      for (const t of ["Mug", "Socks", WISH]) w.item(w.sam, t);
      w.item(w.kim, "Garden gloves");
      w.today(20260401);
    });
    const page = await open(app, width);
    // The next date is Sam's birthday (13 days), not Kim's or Christmas; no countdown card in April.
    const next = page.locator(".c-next");
    await next.getByText(`${SAM}’s birthday`, { exact: true }).waitFor();
    assert.match(await next.innerText(), /in 13 days/);
    assert.equal(await page.locator(".c-count").count(), 0);
    // Everyone's faces lead, then the date, the new wishes and the full list.
    const order = await page.evaluate(() => [...globalThis.document.querySelectorAll("#view .c-faces, #view .c-next, #view .c-fresh, #view .c-evlbl")].map((e) => ["c-faces", "c-next", "c-fresh", "c-evlbl"].find((c) => e.classList.contains(c))));
    assert.deepEqual(order, ["c-faces", "c-next", "c-fresh", "c-evlbl"]);
    const cards = page.locator(".c-fresh .fw");
    assert.equal(await cards.count(), 4);
    // Every card is the same size, so they line up.
    const [a, b] = [await cards.nth(0).locator(".gimg").boundingBox(), await cards.nth(1).locator(".gimg").boundingBox()];
    assert.ok(Math.abs(a.width - b.width) < 1 && Math.abs(a.width - a.height) < 1 && a.y === b.y, `cards ${JSON.stringify([a, b])}`);
    await cards.locator("strong").getByText(WISH, { exact: true }).waitFor();
    // The line opens Sam's list.
    await next.click();
    await page.locator("#view article.wish").first().waitFor();
    await page.done();
    await app.close();
  });
}
