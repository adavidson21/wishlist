// The signed-out join flow (public/js/welcome.js, drawn with lit-html): an invite link, picking your name, a list set
// up for you, a PIN, joining as someone new and a personal link, with circle and people's names as typed; at phone
// and desktop. Also the Join sheet for an invite opened while signed in.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";

let browser;
before(async () => {
  try { browser = await chromium.launch(); }
  catch { browser = await chromium.launch({ channel: "chrome" }); }
});
after(() => browser?.close());

const CREW = '<img src=x onerror="globalThis.pwned=1">Crew';
const SAM = "Sam <u>S</u>";
const KID = "Kid <i>K</i>";
const LINK = "abcdefghjkmnpqrstuvwxyz2";

async function world() {
  return serve((w) => {
    w.crew = w.circle(CREW);
    w.alexis = w.person("Alexis", { circle: w.crew });
    w.sam = w.person(SAM, { circle: w.crew });
    w.kid = w.person(KID, { circle: w.crew, managedBy: w.sam });
    w.run("UPDATE members SET claim_hash = ? WHERE id = ?", createHash("sha256").update(LINK).digest("hex"), w.kid.id);
    w.code = w.sql("SELECT join_code FROM groups WHERE id = ?", w.crew)[0].join_code;
    // An older circle: a list set up for someone can be taken over from the circle link.
    w.run("UPDATE groups SET link_claims = 1 WHERE id = ?", w.crew);
  });
}
async function open(app, width, path, token = null) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((tk) => {
    if (tk) localStorage.setItem("wishlist-token", tk);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}${path}`);
  page.check = async () => {
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined, "typed text ran as markup");
    assert.equal(await page.locator("img[src='x'], .who strong u, .who strong i, .avs-cap u, #sheet u").count(), 0, "typed markup became elements");
    const wide = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
    assert.ok(wide <= 1, `page scrolls sideways by ${wide}px`);
  };
  page.done = async () => {
    await page.check();
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
  };
  return page;
}

for (const width of [390, 1280]) {
  test(`An invite link shows the circle and names as typed, and someone new joins (${width}px)`, async () => {
    const app = await world();
    const page = await open(app, width, `/join/${app.w.code}`);
    await page.locator("#joinBtn").getByText(`Join ${CREW}`, { exact: true }).waitFor();
    // Two names, then "and 1 other": whichever two show, they show as typed.
    const cap = await page.locator(".avs-cap").textContent();
    assert.match(cap, /already here/);
    assert.ok(cap.includes(SAM) || cap.includes(KID), cap);
    await page.check();
    await page.locator("#joinBtn").click();
    // Find your name: someone set up for you, and someone with a PIN.
    const kid = page.locator(".member").filter({ hasText: KID });
    await kid.locator("small").getByText(`Ready for you, set up by ${SAM}`).waitFor();
    await page.locator(".member").filter({ has: page.locator("strong", { hasText: SAM }) }).locator("small").getByText("PIN protected").waitFor();
    await page.check();
    await kid.click();
    await page.locator("#mineForm").getByText(`I'm ${KID}, let's go`).waitFor();
    await page.locator(".lead").getByText(`${SAM} set up your wish list`, { exact: false }).waitFor();
    await page.check();
    await page.locator("#notMine").click();
    await page.locator(".member").filter({ has: page.locator("strong", { hasText: SAM }) }).click();
    await page.locator("#pinForm").waitFor();
    await page.locator("#backBtn").click();
    await page.locator("#newBtn").click();
    await page.locator("#newForm").getByText(`Join ${CREW}`, { exact: true }).waitFor();
    await page.locator("#newForm [name=name]").fill("Pat <b>P</b>");
    await page.locator("#newForm [name=pin]").fill("4826");
    await page.locator("#newForm [type=submit]").click();
    await page.locator("#tabs").waitFor();
    const [row] = app.w.sql("SELECT name FROM members WHERE name LIKE 'Pat%'");
    assert.equal(row.name, "Pat <b>P</b>");
    await page.done();
    await app.close();
  });
}

test("A personal link shows the name as typed and the list's circle", async () => {
  const app = await world();
  const page = await open(app, 390, `/?hi=${LINK}`);
  await page.locator("#claimForm").getByText(`I'm ${KID}, let's go`).waitFor();
  await page.locator(".lead strong").getByText(CREW, { exact: true }).waitFor();
  await page.locator("#notMe").getByText(`Not ${KID}?`).waitFor();
  await page.done();
  await app.close();
});

test("An invite opened while signed in offers to join, with names as typed", async () => {
  const app = await serve((w) => {
    w.crew = w.circle(CREW);
    w.sam = w.person(SAM, { circle: w.crew });
    w.alexis = w.person("Alexis", { circle: w.circle("Home") });
    w.code = w.sql("SELECT join_code FROM groups WHERE id = ?", w.crew)[0].join_code;
  });
  const page = await open(app, 390, `/join/${app.w.code}`, app.w.alexis.token);
  const sheet = page.locator("#sheet");
  await sheet.locator("h3").getByText(`Join ${CREW}?`, { exact: true }).waitFor();
  await sheet.locator(".avs-cap strong").getByText(SAM, { exact: true }).waitFor();
  await page.done();
  await app.close();
});
