// A person's page (public/js/person.js, drawn with lit-html): their wish names and notes, and the name of whoever is
// getting one, show as typed in the card and simple layouts, the filter chips work, and "I'll get this" still opens
// its sheet, at phone and desktop.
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
const BUYER = "Jo <i>J</i>";

async function world(kite = false) {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam <u>S</u>", { circle: crew });
    w.jo = w.person(BUYER, { circle: crew });
    w.socks = w.item(w.sam, TITLE);
    w.run("UPDATE items SET notes = ? WHERE id = ?", NOTE, w.socks);
    w.lamp = w.item(w.sam, "Lamp");
    w.buy(w.jo, w.lamp);
    if (!kite) return;
    // Sam bought the kite himself after Alexis had marked it.
    w.kite = w.item(w.sam, "Kite");
    w.buy(w.alexis, w.kite);
    w.run("UPDATE items SET received_at = '2026-01-01T00:00:00Z', received_season = 20260101, got_self_at = '2026-01-01T00:00:00Z' WHERE id = ?", w.kite);
  });
}
async function open(app, width, simple = false) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(([token, simple]) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
    if (simple) localStorage.setItem("wishlist-people-simple", "1");
  }, [app.w.alexis.token, simple]);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#person/${app.w.sam.id}`);
  await page.locator("#view article.wish").first().waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#view img[src='x'], #view .wish b:not(.gtitle b, .group-line b), #view .wish i:not(.gbar i), #view .wish u").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`wish names, notes and buyers show as typed (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    const socks = page.locator(`article.wish[data-key="item:${app.w.socks}"]`);
    await socks.locator(".row-title").getByText(TITLE, { exact: true }).waitFor();
    await socks.locator(".gnote").getByText(`“${NOTE}”`, { exact: true }).waitFor();
    assert.equal(await socks.getAttribute("aria-label"), `Details for ${TITLE}`);
    const lamp = page.locator(`article.wish[data-key="item:${app.w.lamp}"]`);
    await lamp.locator(".taken-line").getByText(`${BUYER} is getting this`).waitFor();
    // Filter chips: "Taken" shows just the lamp.
    await page.locator('[data-pq="bought"]').click();
    await socks.waitFor({ state: "detached" });
    assert.equal(await page.locator("article.wish").count(), 1);
    await page.locator('[data-pq="all"]').click();
    await socks.waitFor();
    await page.done();
    await app.close();
  });
}

test("the simple list shows names as typed, and I'll get this marks it in one tap, with Undo", async () => {
  const app = await world();
  const page = await open(app, 390, true);
  const socks = page.locator(`article.wish.crow[data-key="item:${app.w.socks}"]`);
  await socks.locator(".crow-title").getByText(TITLE, { exact: true }).waitFor();
  await page.locator(`article.wish.crow[data-key="item:${app.w.lamp}"] .cbadge`).getByText(`${BUYER} is getting this`).waitFor();
  await page.locator("#pSimple").click();
  const card = page.locator(`article.wish:not(.crow)[data-key="item:${app.w.socks}"]`);
  const marks = () => app.w.sql("SELECT season FROM claims WHERE item_id = ?", app.w.socks).length;
  await card.locator(`[data-mark="item:${app.w.socks}"]`).click();
  await card.locator(".mine-line").getByText("You're getting this").waitFor();
  assert.equal(marks(), 1);
  await card.locator(".mine-line .stage").getByText("To buy", { exact: true }).waitFor();
  assert.equal(await page.locator("article.wish").first().getAttribute("data-key"), `item:${app.w.socks}`, "it stays where it was");
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await card.getByRole("button", { name: "I'll get this" }).waitFor();
  assert.equal(marks(), 0, "Undo takes the mark back");
  // Someone else gets there first: the mark isn't doubled, and it asks whether you already bought it.
  app.w.buy(app.w.jo, app.w.socks);
  await card.locator(`[data-mark="item:${app.w.socks}"]`).click();
  await page.locator('[data-ask="no"]').click();
  assert.equal(marks(), 1);
  await page.done();
  await app.close();
});

test("Wish details, I'll get this and a group gift show the wish and names as typed", async () => {
  const app = await world();
  const page = await open(app, 390);
  const sheet = page.locator("#sheet");
  // Details: tap the card itself.
  const socks = page.locator(`article.wish[data-key="item:${app.w.socks}"]`);
  await socks.locator(".row-title").click();
  await sheet.locator(".wd-title").getByText(TITLE, { exact: true }).waitFor();
  await sheet.locator(".wish-note").getByText(NOTE, { exact: false }).waitFor();
  assert.equal(await sheet.locator(".wd-title img, .wish-note b").count(), 0, "typed markup became elements");
  // Its copy of I'll get this marks it too, and Edit opens the gift with the wish and names as typed.
  await sheet.locator(`.wd-actions [data-wd]`).filter({ hasText: "get this" }).first().click();
  await page.locator("#toast").getByRole("button", { name: "Edit" }).click();
  await sheet.locator("#gpTitle").getByText(TITLE, { exact: true }).waitFor();
  await sheet.locator(".gp-who").getByText("Sam <u>S</u>").waitFor();
  await sheet.locator("#unbuy").click();
  await page.locator('[data-ask="yes"]').click();
  await sheet.waitFor({ state: "hidden" });
  await socks.getByRole("button", { name: "I'll get this" }).waitFor();
  const form = page.locator("#markForm");
  // Go in on it together: start a group gift, then its sheet lists you and the wish.
  await socks.locator(".row-title").click();
  await sheet.locator(".wd-actions [data-wd]").filter({ hasText: "Go in on it together" }).click();
  await form.locator("[name=price]").fill("15");
  await form.locator("[type=submit]").click();
  await sheet.waitFor({ state: "hidden" });
  await socks.locator("[data-mark]").click();
  await sheet.locator("h3").getByText("Group gift").waitFor();
  await sheet.locator(".what").getByText(TITLE, { exact: true }).waitFor();
  await sheet.locator(".gg-row").getByText("You").waitFor();
  await sheet.locator("#ggPay [name=handle]").fill("<b>me</b>");
  await sheet.locator("#ggPay [type=submit]").click();
  await sheet.locator("#ggPay [name=handle]").waitFor();
  assert.equal(await sheet.locator("#ggPay [name=handle]").inputValue(), "<b>me</b>");
  assert.equal(await sheet.locator(".what img, .gg-row b, .what b").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});

test("Giving a gift card shows their name as typed and saves the amount", async () => {
  const app = await world();
  app.w.run("INSERT INTO gift_cards (member_id, brand, created_at) VALUES (?, ?, ?)", app.w.sam.id, "amazon", new Date().toISOString());
  const page = await open(app, 390);
  await page.locator('[data-give="amazon"]').first().click();
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText("Give Sam <u>S</u> a gift card?").waitFor();
  await sheet.locator("#giveForm [name=amount]").fill("25");
  await sheet.locator("#giveActions [type=submit]").click();
  await sheet.waitFor({ state: "hidden" });
  await page.locator('[data-give="amazon"]').first().click();
  await sheet.locator("h3").getByText("Your gift card").waitFor();
  assert.equal(await sheet.locator("#giveForm [name=amount]").inputValue(), "25");
  await sheet.locator("#ungive").waitFor();
  assert.equal(await sheet.locator("h3 u").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});

test("a wish Sam got himself stays for whoever marked it, with a note saying so", async () => {
  const app = await world(true);
  const page = await open(app, 390);
  const kite = page.locator(`article.wish[data-key="item:${app.w.kite}"]`);
  await kite.locator(".taken-line").getByText("Sam <u>S</u> got this themselves", { exact: true }).waitFor();
  await page.done();
  await app.close();
  const app2 = await world(true);
  const simple = await open(app2, 390, true);
  await simple.locator(`article.wish[data-key="item:${app2.w.kite}"] .cbadge`).getByText("Got it themselves").waitFor();
  await simple.done();
  await app2.close();
});

test("I'll get this, just because: pick the day you'll give it, saved and shown on the card", async () => {
  const app = await world();
  const page = await open(app, 390);
  const sheet = page.locator("#sheet");
  const socks = page.locator(`article.wish[data-key="item:${app.w.socks}"]`);
  await socks.locator("[data-mark]").click();
  await page.locator("#toast").getByRole("button", { name: "Edit" }).click();
  const form = sheet.locator(".gp-occ");
  await form.waitFor();
  const day = form.locator("[data-jb]");
  assert.equal(await day.isVisible(), false, "the day only shows for Just because");
  await form.locator('[data-occ] [data-v="jb"]').click();
  await day.waitFor();
  const want = await day.getAttribute("min");
  assert.ok(want && (await day.inputValue()) > want, "starts after today (two weeks out)");
  // Pick a day ten days out.
  const pick = new Date(`${want}T00:00:00Z`);
  pick.setUTCDate(pick.getUTCDate() + 10);
  const iso = pick.toISOString().slice(0, 10);
  await day.fill(iso);
  await day.dispatchEvent("change");
  await sheet.locator(".gp-from").getByText("Just because").waitFor();
  await sheet.locator("#gpDone").click();
  await sheet.waitFor({ state: "hidden" });
  await socks.locator(".mine-line").getByText("You're getting this just because").waitFor();
  const code = Number(iso.replaceAll("-", ""));
  for (let k = 0; k < 50 && !app.w.sql("SELECT season FROM claims WHERE item_id = ?", app.w.socks).length; k++) await page.waitForTimeout(100);
  assert.equal(app.w.sql("SELECT season FROM claims WHERE item_id = ?", app.w.socks)[0].season, code);
  await page.done();
  await app.close();
});

for (const width of [390, 1280]) {
  test(`${width}px: Thinking about it counts like likes on the picture, and names show in the details`, async () => {
    const app = await world();
    await app.w.api(app.w.jo, "POST claim/thinking", { itemId: app.w.socks, on: true });
    const page = await open(app, width);
    const sheet = page.locator("#sheet");
    const socks = page.locator(`article.wish[data-key="item:${app.w.socks}"]`);
    const bubble = (on, n) => socks.locator(`.gthink[aria-pressed="${on}"]`).getByText(n, { exact: true });
    await bubble(false, "1").waitFor();
    const box = await socks.locator(".gthink").evaluate((e) => ({ width: e.offsetWidth, height: e.offsetHeight }));
    assert.ok(box.width >= 44 && box.height >= 44, `big enough to tap: ${JSON.stringify(box)}`);
    // One tap adds yours, without opening the wish; again takes it off.
    await socks.locator(".gthink").click();
    await bubble(true, "2").waitFor();
    assert.equal(await sheet.isVisible(), false);
    await page.locator('[data-pq="think"]').click();
    await page.locator(`article.wish[data-key="item:${app.w.lamp}"]`).waitFor({ state: "detached" });
    // Who it is, and the same button, in the details.
    await socks.locator(".row-title").click();
    await sheet.locator(".think-line").getByText(`You and ${BUYER} are thinking about it`, { exact: false }).waitFor();
    await sheet.getByRole("button", { name: "Stop thinking about it" }).click();
    await bubble(false, "1").waitFor();
    await socks.locator(".gthink").click();
    await bubble(true, "2").waitFor();
    // Getting it is still one tap, and takes yours off.
    await socks.getByRole("button", { name: "I'll get this" }).click();
    await socks.locator(".mine-line").waitFor();
    assert.equal(await socks.locator(".gthink").count(), 0, "it's spoken for now");
    assert.deepEqual(app.w.sql("SELECT member_id FROM wish_thinking").map((r) => r.member_id), [app.w.jo.id]);
    await page.done();
    await app.close();
  });
}
