// Activity (public/js/circles.js feed, drawn with lit-html): posts, comments, wish titles and names show as typed,
// reacting redraws just that card, and removing your own post works.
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

const POST = '<img src=x onerror="globalThis.pwned=1">Tree is up!';
const COMMENT = "<b>So</b> pretty";
const WISH = '<i>Fancy</i> "socks"';

// Calls the local API as someone (the same header the app sends).
async function call(app, who, path, data) {
  const r = await fetch(`${app.url}/api/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-wishlist-token": who.token }, body: JSON.stringify(data) });
  const out = await r.json();
  assert.ok(r.ok, `${path}: ${JSON.stringify(out)}`);
  return out;
}
async function world() {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam <u>S</u>", { circle: crew });
  });
  const { card } = await call(app, app.w.sam, "feed/post", { body: POST });
  await call(app, app.w.sam, "feed/comment", { id: card.id, body: COMMENT });
  await call(app, app.w.alexis, "feed/post", { body: "Mine to remove" });
  app.w.item(app.w.sam, WISH);
  return app;
}
async function open(app) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#activity`);
  await page.locator("#view .fc-list").waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

test("posts, comments and names show as typed", async () => {
  const app = await world();
  const page = await open(app);
  const list = page.locator("#view .fc-list");
  await list.locator(".fc-body").getByText(POST, { exact: true }).waitFor();
  await list.locator(".fc-cmt").getByText(COMMENT).waitFor();
  await list.locator(".fc-txt strong").getByText("Sam <u>S</u>", { exact: true }).first().waitFor();
  for (const tag of ["img[src='x']", ".fc-body b", ".fc-cmt b", ".fc-txt u"]) assert.equal(await list.locator(tag).count(), 0, tag);
  await page.done();
  await app.close();
});

test("reacting updates that card's count and keeps the others", async () => {
  const app = await world();
  const page = await open(app);
  const card = page.locator(".fcard").filter({ hasText: "Tree is up!" });
  const other = page.locator(".fcard").filter({ hasText: "Mine to remove" });
  await other.evaluate((el) => { el.dataset.kept = "1"; });
  await card.locator("[data-react]").click();
  await card.locator('.fc-pick [data-emoji="🎁"]').click();
  await card.locator(".fc-rx span").getByText("1", { exact: true }).waitFor();
  assert.equal(await card.locator("[data-react]").getAttribute("class"), "on");
  // lit-html kept the other card's element instead of redrawing the whole list.
  assert.equal(await other.getAttribute("data-kept"), "1");
  await page.done();
  await app.close();
});

test("removing your own post takes it off the feed", async () => {
  const app = await world();
  const page = await open(app);
  const mine = page.locator(".fcard").filter({ hasText: "Mine to remove" });
  await mine.locator("[data-menu]").click();
  await page.locator("#fcDel").click();
  await mine.waitFor({ state: "detached" });
  await page.locator(".fcard").filter({ hasText: "Tree is up!" }).waitFor();
  await page.done();
  await app.close();
});

test("the comments sheet shows comments as typed and adds one", async () => {
  const app = await world();
  const page = await open(app);
  const card = page.locator(".fcard").filter({ hasText: "Tree is up!" });
  await card.locator(".fc-bar [data-comments]").click();
  const list = page.locator("#fcList");
  await list.locator(".msg-b p").getByText(COMMENT, { exact: true }).waitFor();
  await list.locator(".msg-who").getByText("Sam <u>S</u>", { exact: true }).waitFor();
  await page.locator("#fcCText").fill("<i>Love</i> it");
  await page.locator('#fcCForm [type="submit"]').click();
  await list.locator(".msg.mine p").getByText("<i>Love</i> it", { exact: true }).waitFor();
  assert.equal(await page.locator("#sheetBody .msg-b b, #sheetBody .msg-b i, #sheetBody .msg-who u").count(), 0, "typed markup became elements");
  // The card behind it shows the new comment too.
  await card.locator(".fc-cmts").getByText("<i>Love</i> it").waitFor();
  await page.done();
  await app.close();
});

test("editing your own post keeps what you typed and saves the change", async () => {
  const app = await world();
  const page = await open(app);
  const mine = page.locator(".fcard").filter({ hasText: "Mine to remove" });
  await mine.locator("[data-menu]").click();
  await page.locator("#sheet h3").getByText("Your post").waitFor();
  await page.locator("#fcEdit").click();
  const ta = page.locator("#fcForm .fc-ta");
  await page.locator("#sheet h3").getByText("Edit your post").waitFor();
  assert.match(await ta.inputValue(), /Mine to remove/);
  await ta.fill("Mine, <b>edited</b>");
  await page.locator('#fcForm [type="submit"]').click();
  await page.locator(".fcard").getByText("Mine, <b>edited</b>").waitFor();
  assert.equal(await page.locator(".fcard b").filter({ hasText: "edited" }).count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});
