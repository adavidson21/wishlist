// The cards beside someone's list and on the profiles you can open (public/js/profile.js hintsCard, knowCard, the
// looked-after and pet profiles; person.js chatBar; drawn with lit-html): bios, loves, sizes, allergies, names and
// pet details show as typed, and "You both love" names the loves you share; at phone and desktop.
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
const BIO = '<img src=x onerror="pwned=1">Tea first';
const LOVES = ["<i>cats</i>", "coffee", "jazz", "hiking", "books"];
const KID = "Kid <b>K</b>";
const PET = "<b>Bo</b>";

async function world() {
  return serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person(SAM, { circle: crew, birthday: "06-01" });
    w.kid = w.person(KID, { circle: crew, managedBy: w.alexis });
    w.run("UPDATE members SET likes = ? WHERE id = ?", JSON.stringify(LOVES), w.alexis.id);
    for (const who of [w.sam, w.kid]) {
      w.run("UPDATE members SET bio = ?, likes = ?, dislikes = ?, owns = ?, avoid = ?, sizes = ? WHERE id = ?", BIO,
        JSON.stringify(LOVES), JSON.stringify(["<s>mugs</s>"]), JSON.stringify(["<em>Switch</em>"]), "<b>peanuts</b>",
        JSON.stringify({ shirt: "<em>M</em>" }), who.id);
    }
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
  await page.goto(`${app.url}/${hash}`);
  page.done = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    const bad = await page.locator("#view img[src='x'], #view .tags i:not([aria-hidden]), #view .tags s, #view .tags em, #view .tags u, #view .careful p b, #view .gk-v em, #view .pf-name b, #view .pf-note u, #view .chat-bar u, #view .both-line i")
      .evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 80)));
    assert.deepEqual(bad, [], "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}
async function cardsCheck(v) {
  await v.locator(".hcard-bio").getByText(`“${BIO}”`, { exact: true }).waitFor();
  await v.locator(".tags").getByText("<i>cats</i>", { exact: true }).first().waitFor();
  await v.getByText("<s>mugs</s>", { exact: true }).waitFor();
  await v.getByText("<em>Switch</em>", { exact: true }).waitFor();
  await v.locator(".careful p").getByText("<b>peanuts</b>", { exact: true }).waitFor();
  await v.locator(".gk-v").getByText("<em>M</em>").waitFor();
}

for (const width of [390, 1280]) {
  test(`Someone's page shows their hints, good to know and chat as typed (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width, `#person/${app.w.sam.id}`);
    const v = page.locator("#view");
    await cardsCheck(v);
    // Five loves in common: the first three by name, then "2 more".
    assert.equal(await v.locator(".both-line span").textContent(), "You both love <i>cats</i>, coffee, jazz and 2 more");
    await v.locator(".chat-bar strong").getByText(`Chat about ${SAM}`).waitFor();
    await v.locator(".chat-bar").click();
    await page.locator("#sheet").getByText(`can't see`).first().waitFor();
    await page.done();
    await app.close();
  });
}

test("Profiles you look after and pets show as typed", async () => {
  const app = await world();
  const page = await open(app, 390, "#budget");
  await page.locator("#view .btabs").waitFor();
  await page.evaluate((n) => globalThis.hintsTest.api("pet/save", { name: n, notes: "<u>chews</u> socks", favorites: "<i>ducks</i>", birthday: "", kind: "cat" }), PET);
  await page.goto(`${app.url}/#profile`);
  await page.reload();
  await page.locator(`[data-pf-who="m:${app.w.kid.id}"]`).click();
  const v = page.locator("#view");
  await v.locator(".pf-name").getByText(KID, { exact: true }).waitFor();
  await cardsCheck(v);
  await v.locator("#laList strong").getByText(`${KID}'s wish list`, { exact: true }).waitFor();
  // The pet's own profile.
  await page.locator(`[data-pf-who^="p:"]`).first().click();
  await v.locator(".pf-name").getByText(PET, { exact: true }).waitFor();
  await v.locator(".pf-note").getByText("<u>chews</u> socks", { exact: true }).waitFor();
  await v.getByText("<i>ducks</i>", { exact: true }).waitFor();
  await page.done();
  await app.close();
});

for (const width of [390, 1280]) {
  test(`The card on a list you look after shows the name as typed (${width}px)`, async () => {
    const app = await world();
    app.w.item(app.w.kid, "Blocks");
    const page = await open(app, width, `#person/${app.w.kid.id}`);
    const card = page.locator("#view .manage-card");
    await card.locator("h4").getByText(`You look after ${KID}'s list`, { exact: true }).waitFor();
    await card.locator("#mgAdd").getByText(`Add a wish for ${KID}`).waitFor();
    await card.locator("#mgInvite strong").getByText(`Invite ${KID} to Hints`, { exact: true }).waitFor();
    assert.equal(await card.locator("b, h4 b, .sub b").count(), 0, "typed markup became elements");
    await card.locator("#mgMore").click();
    await page.locator("#sheet h3").getByText(`${KID}'s list`, { exact: true }).waitFor();
    await page.locator("#sheet [data-m=remove]").getByText(`Remove ${KID}`).waitFor();
    await page.locator("#sheet .sheet-close").click();
    await page.done();
    await app.close();
  });
}

test("People you look after: names show as typed, with the menu, Hand off and Add a person", async () => {
  const app = await world();
  const page = await open(app, 390, "#settings/looked");
  const row = page.locator(".la-row").filter({ hasText: KID });
  await row.locator("strong").getByText(KID, { exact: true }).waitFor();
  await row.locator("small b").getByText("No wishes yet").waitFor();
  await row.locator("[data-lk-more]").click();
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText(KID, { exact: true }).waitFor();
  await sheet.locator("[data-m=invite]").getByText(`Invite ${KID} to Hints`).waitFor();
  await sheet.locator("[data-m=handoff]").click();
  await sheet.locator("h3").getByText(`Who should look after ${KID}?`, { exact: true }).waitFor();
  await sheet.locator("#hoList strong").getByText(SAM, { exact: true }).waitFor();
  assert.equal(await sheet.locator("h3 b, .who u, .subtle b").count(), 0, "typed markup became elements");
  await page.locator("#sheet .sheet-close").click();
  await page.locator("#lkAdd").click();
  await sheet.locator("h3").getByText("Add a person who isn't on Hints").waitFor();
  await sheet.locator('#mgSee [data-v="me"]').click();
  await sheet.locator("#mgWhy").getByText("Only you can see them.", { exact: false }).waitFor();
  await page.locator("#sheet .sheet-close").click();
  await page.done();
  await app.close();
});

test("A list you look after: Share and Gift cards sheets show the name as typed, and gift cards save", async () => {
  const app = await world();
  const page = await open(app, 390, `#person/${app.w.kid.id}`);
  const sheet = page.locator("#sheet");
  await page.locator("#mgMore").click();
  await sheet.locator("[data-m=share]").click();
  await sheet.locator("h3").getByText(`Share ${KID}'s list`, { exact: true }).waitFor();
  await sheet.locator("#shareMake").click();
  await sheet.locator(".field span").getByText(`Anyone with this link can see ${KID}'s list`).waitFor();
  assert.match(await sheet.locator("#shareUrl").inputValue(), /\/s\/[A-Za-z0-9]+$/);
  await page.locator("#sheet .sheet-close").click();
  await sheet.waitFor({ state: "hidden" });
  await page.locator("#mgCards").click();
  await sheet.locator("h3").getByText(`Gift cards ${KID} would love`, { exact: true }).waitFor();
  await sheet.locator("[data-pick]").first().click();
  await sheet.locator("#gcSave").getByText("Save 1 gift card").click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(app.w.sql("SELECT COUNT(*) AS n FROM gift_cards WHERE member_id = ?", app.w.kid.id)[0].n, 1);
  assert.equal(await page.locator("#sheet h3 b").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});
