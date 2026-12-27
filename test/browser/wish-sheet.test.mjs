// The add and edit wish sheet (public/js/add.js editItem, drawn with lit-html): a wish's name, notes, brand and link
// show as typed in the form and save back unchanged; a new wish saves to Maybe; at phone and desktop.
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

const TITLE = '<img src=x onerror="globalThis.pwned=1">Cozy "socks"';
const NOTE = "<b>Size</b> 9 & up";
const BRAND = "<i>Acme</i>";
const URL = "https://example.com/socks?a=1&b=2";

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.person("Sam", { circle: crew });
    w.socks = w.item(w.alexis, TITLE);
    w.item(w.alexis, "Lamp");
    w.run("UPDATE items SET notes = ?, brand = ?, url = ? WHERE id = ?", NOTE, BRAND, URL, w.socks);
  });
}
async function open(app, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
    localStorage.setItem("wishlist-mine-view", JSON.stringify({ layoutPhone: "list", layout: "list" }));
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  await ctx.route("https://example.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#mine`);
  await page.locator("#mItems .row[data-id]").first().waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#sheetBody img[src='x'], #sheetBody h3 *").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`editing a wish shows it as typed and saves it back unchanged (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    await page.locator(`#mItems .row[data-id="${app.w.socks}"]`).click();
    const form = page.locator("#itemForm");
    await form.waitFor();
    assert.equal(await page.locator("#sheetBody h3").textContent(), TITLE);
    assert.equal(await form.locator('[name="title"]').inputValue(), TITLE);
    assert.equal(await form.locator('[name="notes"]').inputValue(), NOTE);
    assert.equal(await form.locator('[name="brand"]').inputValue(), BRAND);
    assert.equal(await form.locator('[name="url"]').inputValue(), URL);
    await form.locator("#itemSave").click();
    await page.locator("#itemForm").waitFor({ state: "hidden" });
    const [row] = app.w.sql("SELECT title, notes, brand, url FROM items WHERE id = ?", app.w.socks);
    assert.deepEqual(row, { title: TITLE, notes: NOTE, brand: BRAND, url: URL });
    await page.done();
    await app.close();
  });
}

test("a new wish saves to Maybe", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.evaluate(() => globalThis.hintsTest.addThing());
  const form = page.locator("#itemForm");
  await form.locator('[data-kind-pick="experience"]').first().click();
  await form.locator('[name="title"]').fill("<u>Pottery</u> class");
  await form.locator('.actions [data-save="maybe"]').click();
  await page.locator("#itemForm").waitFor({ state: "hidden" });
  const rows = app.w.sql("SELECT title, draft FROM items WHERE owner_id = ? AND title LIKE '%Pottery%'", app.w.alexis.id);
  assert.deepEqual(rows, [{ title: "<u>Pottery</u> class", draft: 1 }]);
  await page.done();
  await app.close();
});

// A 2x2 red PNG, so the photo step has a real picture to shrink.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAxAADAA0FAQ/3t5VCAAAAAElFTkSuQmCC", "base64");

test("a new wish: photo matches and extra details show as typed", async () => {
  const app = await world();
  const page = await open(app, 390);
  const sug = [
    { title: '<img src=x onerror="globalThis.pwned=1">Mug', detail: "<b>Blue</b>", store: "<i>Shop</i>", link: "product", price: 12, url: "https://example.com/mug" },
    { title: "Cup", store: "Store", link: "search", price_low: 5, price_high: 9, url: "https://example.com/cup" },
  ];
  await page.route("**/api/identify", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ suggestions: sug }) }));
  await page.evaluate(() => globalThis.hintsTest.addThing());
  const form = page.locator("#itemForm");
  // "A specific thing": its card is hidden on a new wish (the Camera and Library buttons pick it), so click it directly.
  await form.locator('[data-kind-pick="thing"]').first().dispatchEvent("click");
  await form.locator(".photo-box [data-photo]").setInputFiles({ name: "mug.png", mimeType: "image/png", buffer: PNG });
  const picks = form.locator(".picks");
  await picks.locator(".pick strong").getByText(sug[0].title, { exact: true }).waitFor();
  await picks.locator(".pick small").getByText("<b>Blue</b>", { exact: true }).waitFor();
  await picks.locator(".pick em").getByText("Usually $5 to $9").waitFor();
  await picks.locator(".pick").first().click();
  await form.locator(".photo-status").getByText("The link goes to <i>Shop</i>", { exact: false }).waitFor();
  assert.equal(await form.locator('[name="title"]').inputValue(), sug[0].title);
  assert.equal(await form.locator(".picks b, .picks i, .photo-status i, img[src='x']").count(), 0, "typed markup became elements");
  // Another detail of your own: its name box keeps what you type, and it comes off with its x.
  await form.locator(".sc-add [data-add-x=Other]").click();
  await form.locator("[data-xl]").fill("<u>Signed</u>");
  await form.locator(".sc-add [data-add-x]").first().click();
  assert.equal(await form.locator("[data-xl]").inputValue(), "<u>Signed</u>");
  await form.locator('.sc-x[aria-label="Remove <u>Signed</u>"]').click();
  await form.locator("[data-xl]").waitFor({ state: "detached" });
  await page.done();
  await app.close();
});
