// Your profile (public/js/profile.js renderProfile, drawn with lit-html): everything you typed shows as text, the
// counts and cards are there, and the edit buttons and links still work after the redraw.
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

const BIO = '<img src=x onerror="globalThis.pwned=1">Coffee first';
async function world() {
  return serve((w) => {
    const crew = w.circle("Holiday <b>Crew</b>");
    w.alexis = w.person("Alexis <i>A</i>", { circle: crew, birthday: "05-04" });
    w.run("UPDATE members SET bio = ?, likes = ?, dislikes = ?, owns = ?, avoid = ?, sizes = ? WHERE id = ?", BIO,
      JSON.stringify(["<u>cats</u>", "coffee"]), JSON.stringify(["mugs"]), JSON.stringify(["<s>Switch</s>"]), "<b>peanuts</b>",
      JSON.stringify({ shirt: "<em>M</em>" }), w.alexis.id);
    w.item(w.alexis, "Socks");
  });
}
async function open(app, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#profile`);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`profile at ${width}px: typed text shows as text, and the buttons work`, async () => {
    const app = await world();
    const page = await open(app, width);
    const pf = page.locator(".pf-layout");
    await pf.waitFor();
    await pf.locator(".pf-name").getByText("Alexis <i>A</i>", { exact: true }).waitFor();
    await pf.locator(".pf-bio").getByText(BIO, { exact: true }).waitFor();
    await pf.getByText("<b>peanuts</b>", { exact: true }).waitFor();
    await pf.getByText("<s>Switch</s>", { exact: true }).waitFor();
    await pf.locator(".pf-sz b").getByText("<em>M</em>", { exact: true }).waitFor();
    for (const tag of ["img[src='x']", "i", "em", "s"]) assert.equal(await pf.locator(`.pf-name ${tag}, .pf-bio ${tag}, .careful ${tag}, .pf-sz ${tag}, .gk-v ${tag}`).count(), 0, tag);
    // Counts: 1 wish, 2 loves, 1 circle.
    assert.deepEqual(await pf.locator(".pf-counts b").allInnerTexts(), ["1", "2", "1"]);
    // An edit button opens its sheet; the circles row opens the circles sheet.
    await pf.locator('.hcard [data-edit="tags"]').first().click();
    await page.locator("#sheet[open]").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("#sheet[open]").waitFor({ state: "detached" });
    await pf.locator("#pfCircles").click();
    await page.locator("#sheet[open]").getByText("Your circles").waitFor();
    await page.done();
    await app.close();
  });
}

test("Editing your profile shows what you typed and saves it back unchanged", async () => {
  const app = await world();
  const page = await open(app, 390);
  const pf = page.locator(".pf-layout");
  await pf.waitFor();
  await pf.locator('.hcard [data-edit="tags"]').first().click();
  const sheet = page.locator("#sheet");
  // Loves and nopes: the chips show as typed; a new one with markup stays text.
  await sheet.locator("#likeTags .tag span").getByText("<u>cats</u>", { exact: true }).waitFor();
  await sheet.locator("#tagIn").fill("<b>tea</b>");
  await sheet.locator("#tagAdd").click();
  await sheet.locator("#likeTags .tag span").getByText("<b>tea</b>", { exact: true }).waitFor();
  assert.equal(await sheet.locator("#likeTags u, #likeTags b").count(), 0, "typed markup became elements");
  // The other sections hold every field, so a save sends the whole profile as it was.
  assert.equal(await sheet.locator("#ed-about [name=bio]").inputValue(), BIO);
  assert.equal(await sheet.locator("#ed-careful [name=avoid]").inputValue(), "<b>peanuts</b>");
  assert.equal(await sheet.locator("#ed-sizes [name=owns]").inputValue(), "<s>Switch</s>");
  await sheet.locator("#profileForm [type=submit]").click();
  await sheet.waitFor({ state: "hidden" });
  const [row] = app.w.sql("SELECT bio, likes, avoid, owns FROM members WHERE id = ?", app.w.alexis.id);
  assert.deepEqual({ ...row, likes: JSON.parse(row.likes) },
    { bio: BIO, likes: ["<u>cats</u>", "coffee", "<b>tea</b>"], avoid: "<b>peanuts</b>", owns: JSON.stringify(["<s>Switch</s>"]) });
  await page.done();
  await app.close();
});

test("Cover photo: the cover itself is the button, like the profile photo", async () => {
  const app = await world();
  const page = await open(app, 390);
  await page.locator(".pf-layout").waitFor();
  await page.locator('[data-edit="all"]').first().click();
  const sheet = page.locator("#sheet");
  await sheet.locator('[data-sec="about"]').click();
  const cover = sheet.locator("#pickCover");
  await cover.waitFor();
  assert.equal(await cover.getAttribute("aria-label"), "Add a cover");
  assert.match(await cover.getAttribute("class"), /\bempty\b/);
  assert.equal(await cover.locator(".pic-badge").count(), 1, "camera badge on the cover");
  assert.equal(await sheet.locator("#removeCover").isHidden(), true);
  await sheet.getByText("Tap the picture to add a cover").waitFor();
  assert.equal(await page.locator("#removePhoto").count() <= 1, true, "one Remove photo at most");
  const box = await cover.boundingBox();
  assert.ok(box.width > 300 && box.height >= 44, `cover button is ${box.width}x${box.height}`);
  // Tapping the cover asks for a picture.
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), cover.click()]);
  assert.equal(chooser.isMultiple(), false);
  await page.done();
  await app.close();
});
