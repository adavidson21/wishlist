// The small add card (public/js/add-card.js): a link, a photo, typed words, several links at once, a slow store, a
// draft closed by accident, and someone whose list you look after. On phone and computer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAxAADAA0FAQ/3t5VCAAAAAElFTkSuQmCC", "base64");
const CANDLE = { found: true, site: "target.com", title: "Fig candle", fullTitle: "Fig candle 3-Wick Large Glass Jar Green", price: 20, sizes: ["14 oz", "20 oz"], colors: ["Green", "Cream"], size: "20 oz", clean: "https://www.target.com/p/fig" };

async function start(width) {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.max = w.person("Max", { circle: crew });
    w.run("UPDATE members SET managed_by = ? WHERE id = ?", w.alexis.id, w.max.id);
  });
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const store = { answer: CANDLE, gate: null };
  await page.route("**/api/preview", async (r) => { await store.gate; await r.fulfill({ json: store.answer }).catch(() => {}); });
  await page.route("**/api/refresh", (r) => r.fulfill({ json: { checked: 0, updated: 0, remaining: 0 } }));
  const go = async (hash) => { await page.goto(`${app.url}/#${hash}`); await page.locator("#view .loading").waitFor({ state: "detached" }); };
  const done = async () => {
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); await app.close();
  };
  const rows = (cols, who = app.w.alexis) => app.w.sql(`SELECT ${cols} FROM items WHERE owner_id = ? ORDER BY created_at, title`, who.id);
  return { app, page, go, done, rows, store, add: page.locator("#addTab"), box: page.locator("[data-quick-in]"), sheet: page.locator("#sheet"), form: page.locator("#itemForm") };
}

for (const width of [390, 1280]) {
  test(`${width}px: a link shows one card; pick a size and color, fix the price, add it`, async () => {
    const { page, go, done, rows, add, box, sheet, form } = await start(width);
    await go("mine");
    await add.click();
    await box.fill("https://www.target.com/p/fig?utm=1");
    const card = page.locator(".acard");
    await card.getByText("$20 at Target").waitFor();
    assert.equal(await form.locator("[name=title]").isVisible(), false, "no boxes to fill in");
    // Everything fits without scrolling, buttons included.
    assert.ok(await page.locator("#sheetBody").evaluate((el) => el.parentElement.scrollHeight - el.parentElement.clientHeight) <= 1, "the card doesn't scroll");
    assert.equal(await page.locator('[data-c-opt=size][data-v="20 oz"]').getAttribute("aria-pressed"), "true", "the link's size is picked");
    await page.locator('[data-c-opt=size][data-v="14 oz"]').click();
    await page.locator('[data-c-opt=color][data-v="Cream"]').click();
    await card.getByRole("button", { name: "Use the full name" }).click();
    await card.locator("[data-c-name]").getByText(CANDLE.fullTitle).waitFor();
    await page.locator("[data-c-edit]").click();
    await form.locator("[name=title]").fill("Fig candle");
    await form.locator("[name=price]").fill("18");
    await card.getByText("$18 at Target").waitFor();
    await page.locator("#addBtn").click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(rows("title, price_cents, size, color, url, draft, details_v"), [{ title: "Fig candle", price_cents: 1800, size: "14 oz", color: "Cream", url: CANDLE.clean, draft: 0, details_v: 1 }]);
    await done();
  });

  test(`${width}px: typed words become a size, color and price; a chip taken off goes back in the name`, async () => {
    const { page, go, done, rows, add, box, sheet } = await start(width);
    await go("mine");
    await add.click();
    await box.fill("Nike Dunk Low, size 8, red, around $110");
    assert.deepEqual((await page.locator("[data-word-off]").allTextContents()).map((x) => x.replace(/\s*×/, "").trim()), ["Size 8", "Red", "About $110"]);
    await page.locator("[data-word-off=color]").click();
    await page.locator(".words-name").getByText("Nike Dunk Low, red").waitFor();
    await page.locator(".quick-saves").getByRole("button", { name: "Add to wish list" }).click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(rows("title, size, color, price_cents"), [{ title: "Nike Dunk Low, red", size: "8", color: null, price_cents: 11000 }]);
    await done();
  });

  test(`${width}px: adding for someone you look after goes on their list, or stays a private idea`, async () => {
    const { app, page, go, done, rows, add, box, sheet } = await start(width);
    await go("family");
    await add.click();
    await box.fill("Lego set");
    await page.locator(".for-who").click();
    await page.locator(`[data-who="${app.w.max.id}"]`).click();
    await page.locator(".for-note").getByText("Goes on Max's wish list.").waitFor();
    await page.locator(".quick-saves").getByRole("button", { name: "Add to Max's list" }).click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(rows("title, draft", app.w.max), [{ title: "Lego set", draft: 0 }]);
    assert.match(page.url(), /#family$/, "stays on the page you were on");
    await add.click();
    await box.fill("Bike");
    await page.locator(".for-who").click();
    await page.locator(`[data-who="${app.w.max.id}"]`).click();
    await page.locator("#asIdea").click();
    await page.locator(".for-note").getByText("Private.").waitFor();
    assert.equal(await box.inputValue(), "Bike");
    await page.locator(".quick-saves").getByRole("button", { name: "Save idea for Max" }).click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(app.w.sql("SELECT title FROM private_ideas WHERE subject_id = ?", app.w.max.id), [{ title: "Bike" }]);
    assert.equal(rows("id", app.w.max).length, 1);
    await done();
  });
}

test("a slow store doesn't hold up adding: it saves with the link's name and says it's getting the details", async () => {
  const { page, go, done, rows, store, add, box, sheet } = await start(390);
  let open;
  store.gate = new Promise((ok) => { open = ok; });
  await go("mine");
  await add.click();
  await box.fill("https://www.target.com/p/cozy-throw-blanket");
  await page.locator(".acard").getByText("You can add it now.", { exact: false }).waitFor();
  const t = Date.now();
  await page.locator("#addBtn").click();
  await sheet.waitFor({ state: "hidden" });
  assert.ok(Date.now() - t < 4000, `took ${Date.now() - t}ms`);
  assert.deepEqual(rows("title, details_v"), [{ title: "Cozy throw blanket", details_v: -1 }]);
  await page.locator("#view").getByText("Getting the details").first().waitFor();
  open();
  await done();
});

test("a photo: matches show on the card; a tap fills it in; none of these asks for the name", async () => {
  const { app, page, go, done, rows, add, form, sheet } = await start(390);
  const asked = [];
  await page.route("**/api/identify", (r) => { asked.push(r.request().postDataJSON()); return r.fulfill({ json: { suggestions: [{ title: "Blue mug", detail: "12 oz", store: "Shop", link: "product", price: 12, url: "https://shop.test/mug" }] } }); });
  await go("mine");
  for (const pick of [".pick[data-i='0']", "[data-none]"]) {
    await add.click();
    await form.locator("[data-photo]").setInputFiles({ name: "mug.png", mimeType: "image/png", buffer: PNG });
    await page.locator(".acard .pick").first().waitFor();
    await page.locator(".acard-pic img").waitFor();
    await page.locator(pick).click();
    if (pick === "[data-none]") {
      await page.locator("#addBtn").click();
      await form.locator(".err").getByText("Type what it is").waitFor();
      await form.locator("[name=title]").fill("Old mug");
    } else await page.locator(".acard").getByText("$12 at Shop").waitFor();
    await page.locator("#addBtn").click();
    await sheet.waitFor({ state: "hidden" });
  }
  assert.deepEqual(rows("title, price_cents, url").sort((a, b) => a.title.localeCompare(b.title)), [{ title: "Blue mug", price_cents: 1200, url: "https://shop.test/mug" }, { title: "Old mug", price_cents: null, url: null }]);
  // Find it in a store: the same search from words.
  await add.click();
  await page.locator("[data-quick-in]").fill("Blue mug, large");
  await page.locator("[data-find-store]").click();
  await page.locator(".acard .pick").first().waitFor();
  assert.deepEqual(asked.at(-1), { text: "Blue mug, size Large" });
  assert.ok(app);
  await done();
});

test("two links pasted at once: Add both saves each; a tap outside keeps what was typed, the × doesn't", async () => {
  const { page, go, done, rows, add, box, sheet } = await start(390);
  await go("mine");
  await add.click();
  await box.evaluate((el) => {
    const d = new globalThis.DataTransfer();
    d.setData("text", "https://a.test/cozy-throw\nhttps://b.test/wool-hat");
    el.dispatchEvent(Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: d }));
  });
  await page.getByRole("button", { name: "Add both" }).click();
  await sheet.waitFor({ state: "hidden" });
  assert.deepEqual(rows("title, url, draft"), [{ title: "Cozy throw", url: "https://a.test/cozy-throw", draft: 0 }, { title: "Wool hat", url: "https://b.test/wool-hat", draft: 0 }]);
  await add.click();
  await box.fill("Half typed");
  await page.mouse.click(5, 5);
  await sheet.waitFor({ state: "hidden" });
  await add.click();
  assert.equal(await box.inputValue(), "Half typed");
  await page.locator("#startOver").click();
  await page.waitForFunction(() => globalThis.document.querySelector("[data-quick-in]").value === "");
  await box.fill("Never mind");
  await page.locator(".sheet-close").click();
  await add.click();
  assert.equal(await box.inputValue(), "");
  await done();
});

test("a picture shared from another app opens the add card with it", async () => {
  const { page, go, done, form } = await start(390);
  await page.route("**/api/identify", (r) => r.fulfill({ json: { suggestions: [] } }));
  await go("mine");
  // What the service worker leaves behind (takeShare in public/sw.js). Put there as the page opens, not before: a test
  // browser's private session in WebKit can drop its caches when the only page using them goes away.
  await page.addInitScript((b64) => {
    if (!globalThis.location.search.includes("share_photo")) return;
    const bytes = Uint8Array.from(globalThis.atob(b64), (c) => c.charCodeAt(0));
    globalThis.stashed = globalThis.caches.open("hints-share").then((c) => c.put("/shared-photo", new Response(bytes, { headers: { "content-type": "image/png" } })));
  }, PNG.toString("base64"));
  await page.route("**/api/**", async (r) => { await page.evaluate(() => globalThis.stashed); await r.fallback(); });
  await page.goto(`${page.url().split("#")[0]}?share_photo=1`);
  await page.locator(".acard-pic img").waitFor();
  await form.locator("[name=title]").waitFor(); // nothing matched, so it asks for the name
  assert.equal(await page.evaluate(async () => (await (await globalThis.caches.open("hints-share")).keys()).length), 0, "the picture isn't kept");
  await done();
});

test("a shared link opens the add card with it; a shared picture that didn't arrive still opens the add box", async () => {
  const { page, go, done, box } = await start(390);
  await go("mine");
  await page.goto(`${page.url().split(/[?#]/)[0]}?share_text=${encodeURIComponent("Look! https://www.target.com/p/fig")}`);
  await page.locator(".acard").getByText("$20 at Target").waitFor();
  await page.goto(`${page.url().split(/[?#]/)[0]}?share_photo=1`);
  await box.waitFor();
  await page.locator("#toast").getByText("That picture didn't come through").waitFor();
  await done();
});

for (const width of [390, 1280]) {
  test(`${width}px: "I want this too" copies someone's wish to your list, without their size or notes`, async () => {
    const { app, page, go, done, rows, sheet } = await start(width);
    const kayak = app.w.item(app.w.sam, "Kayak");
    app.w.run("UPDATE items SET price_cents = 30000, size = 'L', notes = 'for the lake', brand = 'Pelican' WHERE id = ?", kayak);
    await go(`person/${app.w.sam.id}`);
    await page.locator("#view").getByText("Kayak").first().click();
    await page.locator("[data-me-too]").click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(rows("title, price_cents, size, notes, brand, draft"), [{ title: "Kayak", price_cents: 30000, size: null, notes: null, brand: "Pelican", draft: 0 }]);
    await page.locator("#toast").getByRole("button", { name: "View" }).click();
    await page.locator("#view").getByText("Kayak").first().waitFor();
    assert.match(page.url(), /#mine$/);
    await done();
  });
}
