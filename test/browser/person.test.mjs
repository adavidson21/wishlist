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

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam <u>S</u>", { circle: crew });
    w.jo = w.person(BUYER, { circle: crew });
    w.socks = w.item(w.sam, TITLE);
    w.run("UPDATE items SET notes = ? WHERE id = ?", NOTE, w.socks);
    w.lamp = w.item(w.sam, "Lamp");
    w.buy(w.jo, w.lamp);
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
    assert.equal(await page.locator("#view img[src='x'], #view .wish b:not(.meta-note b), #view .wish i:not(.gbar i), #view .wish u").count(), 0, "typed markup became elements");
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
    await socks.locator(".meta-note").getByText(`Sam <u>S</u>'s note: ${NOTE}`, { exact: true }).waitFor();
    assert.equal(await socks.getAttribute("aria-label"), `Details for ${TITLE}`);
    const lamp = page.locator(`article.wish[data-key="item:${app.w.lamp}"]`);
    await lamp.locator(".taken-line").getByText(`${BUYER} is getting this`).waitFor();
    // Filter chips: "Already bought" shows just the lamp.
    await page.locator('[data-pq="bought"]').click();
    await page.locator("article.wish").first().waitFor();
    assert.equal(await page.locator("article.wish").count(), 1);
    await page.locator('[data-pq="all"]').click();
    await socks.waitFor();
    await page.done();
    await app.close();
  });
}

test("the simple list shows names as typed, and I'll get this opens its sheet", async () => {
  const app = await world();
  const page = await open(app, 390, true);
  const socks = page.locator(`article.wish.crow[data-key="item:${app.w.socks}"]`);
  await socks.locator(".crow-title").getByText(TITLE, { exact: true }).waitFor();
  await page.locator(`article.wish.crow[data-key="item:${app.w.lamp}"] .cbadge`).getByText(`${BUYER} is getting this`).waitFor();
  await page.locator("#pSimple").click();
  const card = page.locator(`article.wish:not(.crow)[data-key="item:${app.w.socks}"]`);
  await card.locator(`[data-mark="item:${app.w.socks}"]`).click();
  await page.locator("#sheetBody").getByText(TITLE).first().waitFor();
  await page.done();
  await app.close();
});

test("the chat about someone shows messages as typed and sends one", async () => {
  const app = await world();
  const [group] = app.w.sql("SELECT id FROM groups LIMIT 1");
  const r = await fetch(`${app.url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", "x-wishlist-token": app.w.jo.token }, body: JSON.stringify({ group: group.id, member: app.w.sam.id, body: "<b>Size</b> M?" }) });
  assert.ok(r.ok, await r.text());
  const page = await open(app, 390);
  await page.locator("#chatBar").click();
  const list = page.locator("#chatList");
  await list.locator(".msg-b p").getByText("<b>Size</b> M?", { exact: true }).waitFor();
  await list.locator(".msg-who").getByText(BUYER, { exact: true }).waitFor();
  assert.equal(await page.locator("#sheetBody h3").textContent(), "Chat about Sam <u>S</u>");
  await page.locator("#chatText").fill("<i>Got</i> it");
  await page.locator("#chatSend").click();
  await list.locator(".msg.mine p").getByText("<i>Got</i> it", { exact: true }).waitFor();
  assert.equal(await page.locator("#sheetBody .msg-b b, #sheetBody .msg-b i, #sheetBody h3 u, #sheetBody .msg-who i").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});
