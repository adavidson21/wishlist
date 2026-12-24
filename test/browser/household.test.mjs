// A household's page (public/js/person.js renderHousehold, drawn with lit-html) and gift ideas (budget.js ideaRow and
// ideaCard): names, an idea's title and note, and the household's name show as typed; an idea row opens its sheet;
// a person's Ideas tab shows the idea card as typed; at phone and desktop.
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
const KIM = "Kim <i>K</i>";
const HOME = "The <b>Ks</b>";
const IDEA = '<img src=x onerror="globalThis.pwned=1">Puzzle';
const NOTE = "<b>1000</b> pieces";

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    w.kim = w.person(KIM, { circle: crew });
    w.home = w.household([w.sam, w.kim], HOME);
    w.household([w.alexis, w.person("Pat", { circle: crew })], "Us");
    w.item(w.sam, "Socks");
  });
}
async function open(app, width, hash) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#budget`);
  await page.locator("#view .btabs").waitFor();
  await page.evaluate(([t, n, id]) => globalThis.hintsTest.api("idea/save", { title: t, note: n, subjectId: id }), [IDEA, NOTE, app.w.sam.id]);
  await page.goto(`${app.url}/${hash}`);
  await page.reload();
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#view img[src='x'], #view .who u, #view .who i, #view .td-note b, #view .gsub b, #view .hh-date b").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`A household's page shows names and ideas as typed (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width, `#household/${app.w.home}`);
    const v = page.locator("#view");
    await v.locator(".member .who strong").getByText(SAM, { exact: true }).waitFor();
    await v.locator(".member .who strong").getByText(KIM, { exact: true }).waitFor();
    const row = v.locator(".idea-row");
    await row.locator(".td-t").getByText(IDEA, { exact: true }).waitFor();
    await row.locator(".td-note").getByText(NOTE, { exact: true }).waitFor();
    await row.locator(".td-for").getByText(`For ${SAM}`).waitFor();
    await v.locator("#hhBudget").waitFor();
    // The idea row opens the idea sheet.
    await row.click();
    await page.locator("#sheet form").waitFor();
    await page.locator("#sheet .sheet-close").first().click();
    await page.done();
    await app.close();
  });
}

test("A person's Ideas tab shows the idea card as typed", async () => {
  const app = await world();
  const page = await open(app, 390, `#person/${app.w.sam.id}`);
  await page.locator("#psIdeas").click();
  const card = page.locator(".gcard[data-idea-card]");
  await card.locator(".gtitle").getByText(IDEA, { exact: true }).waitFor();
  await card.locator(".gsub").getByText(NOTE, { exact: true }).waitFor();
  await card.locator("[data-iget]").waitFor();
  await page.done();
  await app.close();
});

test("Your household's Edit sheet shows its name as typed and saves a new one", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    // open() saves an idea for w.sam first.
    w.sam = w.person(SAM, { circle: crew });
    w.us = w.household([w.alexis, w.sam], HOME);
  });
  const page = await open(app, 390, `#household/${app.w.us}`);
  await page.locator("#hhEdit").click();
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText(HOME, { exact: true }).waitFor();
  const name = sheet.locator("#hhRename2 [name=name]");
  assert.equal(await name.inputValue(), HOME);
  await name.fill("The <i>Ds</i>");
  await sheet.locator("#hhRename2 [type=submit]").click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(app.w.sql("SELECT name FROM households WHERE id = ?", app.w.us)[0].name, "The <i>Ds</i>");
  await page.done();
  await app.close();
});
