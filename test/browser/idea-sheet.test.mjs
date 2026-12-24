// The gift idea sheet (public/js/budget.js editIdea, drawn with lit-html): a new idea with markup in its name and note
// saves as typed, and opening it again shows it as typed; at phone and desktop.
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
const TITLE = '<img src=x onerror="globalThis.pwned=1">Cozy "socks"';
const NOTE = "<b>Size</b> 9 & up";

for (const width of [390, 1280]) {
  test(`a gift idea saves and shows as typed (${width}px)`, async () => {
    const app = await serve((w) => {
      const crew = w.circle("Crew");
      w.alexis = w.person("Alexis", { circle: crew });
      w.sam = w.person(SAM, { circle: crew });
    });
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await ctx.addInitScript((token) => {
      localStorage.setItem("wishlist-token", token);
      for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
    }, app.w.alexis.token);
    ctx.setDefaultTimeout(10000);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.url}/#person/${app.w.sam.id}`);
    await page.locator("#view .person-layout").waitFor();

    await page.evaluate((id) => globalThis.hintsTest.editIdea(null, id, { kind: "idea" }), app.w.sam.id);
    const form = page.locator("#ideaForm");
    await form.waitFor();
    await form.locator('[name="title"]').fill(TITLE);
    await form.locator('[name="note"]').fill(NOTE);
    await form.locator("#ideaSave").click();
    await form.waitFor({ state: "hidden" });
    const rows = () => app.w.sql("SELECT id, title, note FROM private_ideas WHERE subject_id = ?", app.w.sam.id);
    for (let k = 0; k < 50 && !rows().length; k++) await page.waitForTimeout(100);
    const [row] = rows();
    assert.deepEqual({ title: row.title, note: row.note }, { title: TITLE, note: NOTE });

    // Open it again: the heading and fields show it as typed.
    const idea = await page.evaluate((id) => globalThis.hintsTest.api(`list?member=${encodeURIComponent(id)}`).then((l) => l.myIdeas[0]), app.w.sam.id);
    await page.evaluate(([i, id]) => globalThis.hintsTest.editIdea(i, id), [idea, app.w.sam.id]);
    await form.waitFor();
    assert.equal(await page.locator("#sheetBody h3").textContent(), TITLE);
    assert.equal(await form.locator('[name="title"]').inputValue(), TITLE);
    assert.equal(await form.locator('[name="note"]').inputValue(), NOTE);
    assert.equal(await page.locator("#sheetBody .what").textContent(), `For ${SAM}`);

    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#sheetBody img[src='x'], #sheetBody h3 img, #sheetBody .what u").count(), 0, "typed markup became elements");
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
    await app.close();
  });
}

test("an idea's nopes warning and Also for show names and words as typed", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew });
    w.kim = w.person("Kim <i>K</i>", { circle: crew });
    w.household([w.sam, w.kim], "Sams");
    w.run("UPDATE members SET dislikes = ?, owns = ? WHERE id = ?", JSON.stringify(["<Socks>", "ties"]), JSON.stringify(["<Lamp>"]), w.sam.id);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#person/${app.w.sam.id}`);
  await page.locator("#view .person-layout").waitFor();
  await page.evaluate((id) => globalThis.hintsTest.editIdea(null, id, { kind: "idea" }), app.w.sam.id);
  const form = page.locator("#ideaForm");
  await page.locator("#alsoFor .chip").filter({ hasText: "Kim <i>K</i>" }).click();
  await page.locator("#alsoHint").getByText("For 2 people", { exact: false }).waitFor();
  await form.locator('[name="title"]').fill("Socks, ties and a lamp");
  const warn = page.locator("#nopeWarn");
  await warn.getByText(`${SAM} put`, { exact: false }).waitFor();
  assert.deepEqual(await warn.locator("b").allTextContents(), ["<Socks>", "ties", "<Lamp>"]);
  assert.equal(await page.locator("#sheetBody #nopeWarn i, #sheetBody #nopeWarn b b, #alsoFor .chip i:not([aria-hidden]), #nopeWarn u").count(), 0, "typed markup became elements");
  await ctx.close();
  assert.deepEqual(errors, [], "errors on the page");
  await app.close();
});
