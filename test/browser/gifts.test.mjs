// Gifts (public/js/budget.js, People and To do tabs drawn with lit-html): names and gift titles show as typed in the
// rows, an open row and the To do cards; a gift moves to its next step; at phone and desktop.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const SAM = "Sam <u>S</u>";
const GIFT = '<img src=x onerror="globalThis.pwned=1">Cozy socks';

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    w.kim = w.person("Kim <i>K</i>", { circle: crew });
    w.socks = w.item(w.sam, GIFT);
    w.buy(w.alexis, w.socks);
  });
}
async function open(app, width, hash = "#budget") {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/${hash}`);
  await page.locator("#view .ptabs").waitFor();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#view img[src='x'], #view .brow-who u, #view .brow-who i:not(.meter i), #view .td-for u").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`People rows show names and gifts as typed (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    const sam = page.locator(`.brow[data-card="${app.w.sam.id}"]`);
    await sam.locator(".b-nm").getByText(SAM, { exact: true }).waitFor();
    await sam.locator(".brow-who small").getByText(GIFT).waitFor();
    await page.locator(`.brow[data-card="${app.w.kim.id}"] .b-nm`).getByText("Kim <i>K</i>", { exact: true }).waitFor();
    // Tapping the row opens its gifts underneath.
    await sam.locator(".brow-who small").click();
    await page.locator(`.brow-more[data-more="${app.w.sam.id}"] .td-t`).getByText(GIFT, { exact: true }).waitFor();
    await page.done();
    await app.close();
  });
}

test("To do shows the gift as typed and moves it to its next step", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator('[data-btab="bought"]').click();
  const card = page.locator(".td-card").filter({ hasText: "Cozy socks" });
  await card.locator(".td-t").getByText(GIFT, { exact: true }).waitFor();
  await card.locator(".td-for").getByText(SAM).waitFor();
  const before = await card.locator(".stage").textContent();
  await card.locator("[data-next]").click();
  await page.waitForFunction((was) => [...globalThis.document.querySelectorAll(".td-card .stage")].some((s) => s.textContent !== was), before);
  await page.done();
  await app.close();
});

for (const width of [390, 1280]) {
  test(`a gift you said you'd get is To buy: Bought moves it along, and "I have it" goes straight to wrapping (${width}px)`, async () => {
    const app = await world();
    const hat = app.w.item(app.w.sam, "Wool hat");
    await app.w.api(app.w.alexis, "POST claim", { itemId: hat, on: true, status: "tobuy" });
    const status = () => app.w.sql("SELECT status FROM claims WHERE item_id = ?", hat)[0].status;
    const page = await open(app, width);
    await page.locator('[data-btab="bought"]').click();
    await page.locator(".td-rest").getByText("1 to buy").waitFor();
    const card = page.locator(".td-card").filter({ hasText: "Wool hat" });
    await card.locator(".stage").getByText("To buy", { exact: true }).waitFor();
    await card.locator("[data-next]").getByText("Bought").click();
    await card.locator(".stage").getByText("Ordered", { exact: true }).waitFor();
    assert.equal(status(), null);
    await page.locator("#toast").getByRole("button", { name: "I have it" }).click();
    await card.locator("[data-wrap]").waitFor();
    assert.equal(status(), "home");
    // Its own card shows every step, and can go back to To buy.
    await card.locator(".td-t").click();
    const step = page.locator("#tlBox .tl-name");
    assert.deepEqual(await step.allTextContents(), ["To buy", "Ordered", "Shipped", "Arrived", "Wrapped", "Given"]);
    await step.first().click();
    await page.locator("#tlBox .tl-r.now .tl-name").getByText("To buy").waitFor();
    await page.locator("#tlBox .td-go").getByText("Bought").waitFor();
    assert.equal(status(), "tobuy");
    await page.done();
    await app.close();
  });
}

for (const width of [390, 1280]) {
  test(`from thinking about it to given, without leaving To do (${width}px)`, async () => {
    const app = await world();
    const hat = app.w.item(app.w.sam, "Wool hat <b>H</b>");
    await app.w.api(app.w.alexis, "POST claim/thinking", { itemId: hat, on: true });
    const page = await open(app, width);
    await page.locator('[data-btab="bought"]').click();
    const card = page.locator(".td-card").filter({ hasText: "Wool hat <b>H</b>" });
    // Tapping it opens their list on just the ones you're thinking about.
    await card.locator(".td-t").click();
    await page.locator('[data-pq="think"][aria-pressed="true"]').waitFor();
    assert.equal(await page.locator("article.wish").count(), 1);
    await page.goBack();
    await card.getByRole("button", { name: "I'll get this" }).click();
    await card.locator("[data-next]").getByText("Bought").click();
    await card.locator("[data-next]").getByText("Here").click();
    await card.locator("[data-wrap]").click();
    await page.locator('[data-fold="td:wrapped"]').click();
    await card.locator("[data-next]").getByText("Given").click();
    await page.locator('[data-fold="td:given"]').waitFor();
    assert.equal(app.w.sql("SELECT status FROM claims WHERE item_id = ?", hat)[0].status, "given");
    await page.done();
    await app.close();
  });
}

for (const width of [390, 1280]) {
  test(`To do says who got a wish you were thinking about, and OK clears it (${width}px)`, async () => {
    const app = await world();
    const hat = app.w.item(app.w.sam, "Wool hat");
    await app.w.api(app.w.alexis, "POST claim/thinking", { itemId: hat, on: true });
    await app.w.api(app.w.kim, "POST claim", { itemId: hat, on: true });
    const page = await open(app, width);
    await page.locator('[data-btab="bought"]').click();
    const card = page.locator(".td-card").filter({ hasText: "Wool hat" });
    await card.locator(".td-by").getByText("Kim <i>K</i> got this one", { exact: true }).waitFor();
    assert.equal(await card.getByRole("button", { name: "I'll get this" }).count(), 0);
    await card.getByRole("button", { name: "OK" }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(app.w.sql("SELECT 1 FROM wish_thinking").length, 0);
    await page.done();
    await app.close();
  });
}

test("Gifts opens on what's next, Christmas once it's close, or the view you picked", async () => {
  const app = await serve((w) => {
    w.today(20270102);
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew, birthday: "01-20" });
  });
  const page = await open(app, 390);
  assert.equal(await page.locator("#occPick").inputValue(), "birthday");
  await page.locator("#occPick").selectOption("christmas");
  await page.reload();
  await page.locator("#occPick").waitFor();
  assert.equal(await page.locator("#occPick").inputValue(), "christmas");
  await page.done();
  await app.close();
});

test("History shows past gifts as typed, searches, and opens a year's sheet", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    // History is filled in after an occasion passes (src/lib/members.js); write last Christmas's row directly.
    w.run("INSERT INTO gift_history (buyer_id, subject_id, season, kind, ref_id, title, spent_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      w.alexis.id, w.sam.id, 20251225, "item", "old1", GIFT, 2500, "2025-12-01T00:00:00Z");
  });
  const page = await open(app, 390);
  await page.locator('[data-btab="history"]').click();
  const row = page.locator(".buy-person").first();
  await row.locator(".row-title").getByText(SAM, { exact: true }).waitFor();
  await row.locator(".from").getByText(GIFT, { exact: true }).waitFor();
  await page.locator("#histQ").fill("nothing like it");
  await page.locator("#histList").getByText("No gifts match.").waitFor();
  await page.locator("#histQ").fill("cozy");
  await row.click();
  await page.locator("#sheetBody h3").getByText(SAM, { exact: true }).waitFor();
  await page.locator("#sheetBody .hist-card .td-t").getByText(GIFT, { exact: true }).waitFor();
  assert.equal(await page.locator("#sheetBody img[src='x'], #sheetBody h3 u, #histList u").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});

// A budget sheet: names, an idea and a bought gift show as typed, for one person (from their page) and a household.
const IDEA = 'Puzzle <b>1000</b> <img src=x onerror="globalThis.pwned=1">';
const HOME = "The <b>Ks</b>";
async function sheetCheck(page) {
  const sheet = page.locator("#sheet");
  await sheet.locator(".bs-money").waitFor();
  await sheet.locator(".idea-row .td-t").getByText(IDEA, { exact: true }).waitFor();
  await sheet.locator("#bsGifts .td-t, #bsGifts .row-title").getByText(GIFT, { exact: true }).first().waitFor();
  assert.equal(await sheet.locator("img[src='x'], .td-t b, h3 b, .bs-people u, .bs-split b").count(), 0, "typed markup became elements");
  return sheet;
}
for (const width of [390, 1280]) {
  test(`Budget sheets show names, gifts and ideas as typed (${width}px)`, async () => {
    const app = await serve((w) => {
      const crew = w.circle("Crew");
      w.alexis = w.person("Alexis", { circle: crew });
      w.sam = w.person(SAM, { circle: crew });
      w.kim = w.person("Kim <i>K</i>", { circle: crew });
      w.household([w.sam, w.kim], HOME);
      // A household's shared Christmas budget needs your own household too.
      w.household([w.alexis, w.person("Pat", { circle: crew })], "Us");
      w.socks = w.item(w.sam, GIFT);
      w.buy(w.alexis, w.socks);
    });
    const page = await open(app, width);
    await page.evaluate(([t, id]) => globalThis.hintsTest.api("idea/save", { title: t, subjectId: id }), [IDEA, app.w.sam.id]);
    // Sam's page opens the household's sheet picked to Sam; the picker switches to everyone.
    await page.goto(`${app.url}/#person/${app.w.sam.id}`);
    await page.locator("#heroBudget").click();
    let sheet = await sheetCheck(page);
    await sheet.locator(".hh-pick-t").getByText(SAM, { exact: true }).waitFor();
    await sheet.locator("#hhPick").selectOption("all");
    await sheet.locator(".bs-people .chip").filter({ hasText: SAM }).waitFor();
    sheet = await sheetCheck(page);
    // Its budget: one amount, then split per person, each name as typed.
    await sheet.locator("#bsEdit").click();
    await sheet.locator("#budgetForm h3, h3").getByText(`Budget for ${HOME}`, { exact: false }).first().waitFor();
    await sheet.locator("[data-amt='50']").click();
    await sheet.locator("#splitSw").click();
    await sheet.locator(".split-row span").getByText(SAM).first().waitFor();
    assert.equal(await sheet.locator("h3 i:not([aria-hidden]), h3 u, .split-row u, .split-row i:not([aria-hidden])").count(), 0, "typed markup became elements");
    await page.done();
    await app.close();
  });
}

test("Set budgets and Who I'm buying for show names as typed, save a budget and switch someone off", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator("#setBudgets").click();
  const sheet = page.locator("#sheet");
  await sheet.locator(".sb-who strong").getByText(SAM, { exact: true }).waitFor();
  assert.equal(await sheet.locator(".sb-who u, .sb-who i").count(), 0, "typed markup became elements");
  // The x asks first, naming them as typed.
  await sheet.getByLabel(`Not shopping for ${SAM}`).click();
  assert.equal(await page.locator("#askTitle").textContent(), `Not shopping for ${SAM}?`);
  assert.equal(await page.locator("#askBody u").count(), 0, "typed markup became elements");
  await page.locator('#ask [data-ask="no"]').click();
  await sheet.getByLabel(`Budget for ${SAM}`).fill("40");
  await sheet.locator("#sbSum").getByText("$40").waitFor();
  await sheet.locator('#sbForm [type="submit"]').click();
  await page.locator("#sheet").waitFor({ state: "hidden" });
  await page.locator("#whoIn").click();
  await sheet.locator("h3").getByText("Who I'm buying for").waitFor();
  const kim = sheet.locator("label.check").filter({ hasText: "Kim <i>K</i>" });
  await kim.waitFor();
  assert.equal(await sheet.locator("#whoList i:not([aria-hidden]), #whoList u").count(), 0, "typed markup became elements");
  await kim.locator("input").uncheck();
  await page.waitForFunction(() => !globalThis.document.querySelector("#whoList [data-skip]:disabled"));
  await sheet.locator("#whoDone").click();
  await page.done();
  await app.close();
});

test("A gift's sheet shows its name and who it's for as typed, and copies it for someone else", async () => {
  const app = await world();
  const page = await open(app, 390);
  const sam = page.locator(`.brow[data-card="${app.w.sam.id}"]`);
  await sam.locator(".brow-who small").click();
  await page.locator(`.brow-more[data-more="${app.w.sam.id}"] .td-t`).getByText(GIFT, { exact: true }).click();
  const sheet = page.locator("#sheet");
  await sheet.locator("#gpTitle").getByText(GIFT, { exact: true }).waitFor();
  await sheet.locator(".gp-who").getByText(SAM).waitFor();
  await sheet.locator(".gp-note").getByText(`From ${SAM}'s wish list`, { exact: false }).waitFor();
  await sheet.locator("[name=stash]").fill("Hall <b>closet</b>");
  await sheet.locator("[name=stash]").blur();
  await sheet.locator(".tl-saved span").waitFor();
  await sheet.locator("#copyBuy").click();
  await sheet.locator("h3").getByText(`Got ${GIFT} for someone else too?`, { exact: false }).waitFor();
  await sheet.locator("label.check").getByText("Kim <i>K</i>", { exact: true }).waitFor();
  assert.equal(await sheet.locator("img[src='x'], label.check i, .gp-who u, b").count(), 0, "typed markup became elements");
  await sheet.locator("#copyBack").click();
  assert.equal(await sheet.locator("[name=stash]").inputValue(), "Hall <b>closet</b>");
  await sheet.locator("#gpDone").click();
  await page.done();
  await app.close();
});
