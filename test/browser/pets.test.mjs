// Pets (public/js/person.js petsCard and editPet, homeCard; profile.js preview, drawn with lit-html): a pet added from
// your profile shows its name, notes and favorites as typed, its sheet opens with them, your profile preview shows
// it, and a household's page and someone's household link show it too; at phone and desktop.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const PET = '<img src=x onerror="pwned=1">Bo';
const NOTES = "<b>Size L</b> harness";
const FAV = "<u>ducks</u>";

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.pat = w.person("Pat", { circle: crew });
    w.home = w.household([w.alexis, w.pat], "The <b>Ds</b>");
  });
}
async function open(app, width, who = "alexis") {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w[who].token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("#view img[src='x'], #view .pet b, #view .pet u, #view .hh-link img[src='x']").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`A pet shows as typed on your profile, its sheet and the preview (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width);
    await page.goto(`${app.url}/#profile`);
    await page.locator("#pfPetAdd").click();
    const form = page.locator("#petForm");
    await form.locator("[name=name]").fill(PET);
    await form.locator('[data-kind="cat"]').click();
    assert.equal(await form.locator('[data-kind="cat"]').getAttribute("aria-pressed"), "true");
    await form.locator("[name=favorites]").fill(FAV);
    await form.locator("[name=notes]").fill(NOTES);
    await form.locator("button[type=submit]").click();
    const pet = page.locator("#view .pet");
    await pet.locator("strong").getByText(PET, { exact: true }).waitFor();
    await pet.locator("p").getByText(NOTES, { exact: true }).waitFor();
    await pet.getByText(FAV, { exact: true }).waitFor();
    // Edit opens the sheet with what was typed.
    await pet.locator("[data-pet-edit]").click();
    await page.locator("#sheet h3").getByText(PET, { exact: true }).waitFor();
    assert.equal(await form.locator("[name=name]").inputValue(), PET);
    assert.equal(await form.locator("[name=notes]").inputValue(), NOTES);
    await page.locator("#sheet .sheet-close").click();
    // The preview: your household and its pet.
    await page.locator("#pfPreview").click();
    const hh = page.locator("#view .hh-link[data-open-hh]");
    await hh.locator("strong").getByText("The <b>Ds</b>", { exact: true }).waitFor();
    await hh.locator("small").getByText(PET).waitFor();
    await page.done();
    await app.close();
  });
}

test("Add a pet: a box you're already typing in keeps the cursor when the sheet settles", async () => {
  const app = await world();
  const page = await open(app, 1280);
  await page.goto(`${app.url}/#profile`);
  await page.locator("#pfPetAdd").click();
  await page.locator("#petForm [name=notes]").focus();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => globalThis.document.activeElement.name), "notes");
  await page.done();
  await app.close();
});

test("A household's page shows its pet as typed", async () => {
  const app = await world();
  const page = await open(app, 390, "pat");
  await page.goto(`${app.url}/#budget`);
  await page.locator("#view .ptabs").waitFor();
  await page.evaluate(([n, h]) => globalThis.hintsTest.api("pet/save", { householdId: h, name: n, notes: "", favorites: "", birthday: "", kind: "dog" }), [PET, app.w.home]);
  await page.goto(`${app.url}/#household/${app.w.home}`);
  await page.reload();
  await page.locator("#view .pet strong").getByText(PET, { exact: true }).waitFor();
  await page.done();
  await app.close();
});
