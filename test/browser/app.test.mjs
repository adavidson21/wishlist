// Browser smoke tests: the real app page in Chromium against a local Hints (test/browser/server.mjs). They catch
// what the API tests can't: a script that fails to load, a screen that throws, a button that stopped working.
// Run with `npm run test:browser` (part of `npm run check`). Uses Playwright's own Chromium if it's installed
// (`npx playwright install chromium`), else Google Chrome.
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

// A phone-sized page signed in as `who` (or signed out), with the one-time walkthroughs already seen.
// Every uncaught error on the page fails the test.
async function open(app, who, path = "/") {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    if (token) localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, who?.token || null);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url + path);
  await page.locator("#view .loading").waitFor({ state: "detached" });
  page.done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); };
  return page;
}
const view = (page) => page.locator("#view");
// Waits up to 10 seconds for check() to be true.
async function until(check, what) {
  for (let t = Date.now(); Date.now() - t < 10000; await new Promise((r) => setTimeout(r, 100))) if (await check()) return;
  assert.fail(`timed out waiting until ${what}`);
}

// Two people in one circle; Sam has one wish.
async function family() {
  return serve((w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.socks = w.item(w.sam, "Fuzzy socks", 1500);
  });
}

test("signed out: the landing page shows Start your list", async () => {
  const app = await family();
  const page = await open(app, null);
  await view(page).getByText("Start your list").first().waitFor();
  await page.done();
  await app.close();
});

test("every tab opens", async () => {
  const app = await family();
  const page = await open(app, app.w.alexis);
  for (const tab of ["family", "notes", "profile", "mine"]) {
    await page.locator(`.tab[data-tab="${tab}"]`).click();
    await page.locator(`.tab[data-tab="${tab}"][aria-current="page"], .tab[data-tab="${tab}"].on`).first().waitFor().catch(() => {});
    await page.waitForTimeout(300);
    assert.ok((await view(page).innerText()).trim().length > 0, `${tab} tab is empty`);
  }
  for (const hash of ["settings/app", "settings/household", "activity", `person/${app.w.sam.id}`]) {
    await page.evaluate((h) => { globalThis.location.hash = h; }, hash);
    await page.waitForTimeout(300);
    assert.ok((await view(page).innerText()).trim().length > 0, `#${hash} is empty`);
  }
  await page.done();
  await app.close();
});

test("add a wish from the Add button", async () => {
  const app = await family();
  const page = await open(app, app.w.alexis);
  await page.locator("#addTab").click();
  await page.locator("[data-quick-in]").fill("Board game");
  await page.locator(".quick-saves").getByRole("button", { name: "Add to wish list" }).click();
  await view(page).getByText("Board game").first().waitFor();
  const list = await app.w.api(app.w.alexis, "GET list", { memberId: app.w.alexis.id });
  assert.ok(JSON.stringify(list).includes("Board game"), "the wish was saved");
  await page.done();
  await app.close();
});

test("I'll get this marks a wish, and its owner's screen doesn't change", async () => {
  const app = await family();
  const samBefore = await open(app, app.w.sam);
  const before = await view(samBefore).innerText();
  await samBefore.done();

  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  await page.locator(`[data-mark="item:${app.w.socks}"]`).click();
  // One tap: no sheet, and Undo right there.
  await page.locator("#toast").getByText("You're getting this").waitFor();
  assert.equal(await page.locator("#sheet[open]").count(), 0, "nothing to fill in");
  await until(() => app.w.sql("SELECT 1 FROM claims WHERE item_id = ?", app.w.socks).length === 1, "the mark is saved");
  await page.done();

  const samAfter = await open(app, app.w.sam);
  assert.equal(await view(samAfter).innerText(), before, "Sam's own list looks exactly the same");
  await samAfter.done();
  await app.close();
});

test("Gifts: someone with no gift is listed first, a planned gift card waits in To do and Bought skips shipping", async () => {
  const app = await serve(async (w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.ava = w.person("Ava", { circle: crew });
    w.card = (await w.api(w.alexis, "POST idea/save", { subjectId: w.sam.id, title: "Target gift card", price: "25" })).id;
  });
  const page = await open(app, app.w.alexis, "/#budget");
  // People: 1 of 2 covered (Sam has a planned card); Ava still needs a gift and comes first with + Gift.
  await view(page).getByText("1 of 2 covered").waitFor();
  const first = view(page).locator(".brow[data-card]").first();
  assert.match(await first.innerText(), /Ava/);
  await first.locator("[data-add]").waitFor();
  // Sam's row opens in place with the planned card.
  await view(page).locator(".brow[data-card]", { hasText: "Sam" }).click();
  await view(page).locator(".brow-more:not([hidden])").getByText("Target gift card").waitFor();
  // To do: Gift cards to buy, grouped by store. Bought starts it at Bought (no Ordered or Shipped).
  await page.locator('[data-btab="bought"]').click();
  await view(page).getByText("Gift cards to buy").waitFor();
  await view(page).locator("[data-plan-buy]").click();
  await until(() => app.w.sql("SELECT status FROM idea_claims WHERE idea_id = ?", app.w.card)[0]?.status === "home", "the card is bought");
  await view(page).locator(".td-sec", { hasText: "To wrap" }).waitFor();
  await page.done();
  await app.close();
});

test("Gifts: a bought gift's card changes its price, size and who it's for", async () => {
  const app = await serve(async (w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.ava = w.person("Ava", { circle: crew });
    w.gift = (await w.api(w.alexis, "POST idea/save", { subjectId: w.sam.id, title: "Sweater", price: "40", bought: true, paid: "40" })).id;
  });
  const page = await open(app, app.w.alexis, "/#budget");
  await page.locator('[data-btab="bought"]').click();
  await view(page).locator(".td-card", { hasText: "Sweater" }).click();
  const sheet = page.locator("#sheet[open]");
  await sheet.locator("input[name=paid]").fill("35");
  await sheet.locator("input[name=paid]").press("Tab");
  await sheet.locator("input[name=size]").fill("M");
  await sheet.locator("input[name=size]").press("Tab");
  await until(() => app.w.sql("SELECT size FROM private_ideas WHERE id = ?", app.w.gift)[0]?.size === "M", "the size is saved");
  await until(() => app.w.sql("SELECT price_cents FROM idea_claims WHERE idea_id = ?", app.w.gift)[0]?.price_cents === 3500, "the price is saved");
  // Move it from Sam to Ava.
  await sheet.locator("#gpForChg").click();
  await sheet.locator(`[data-for="${app.w.sam.id}"]`).click();
  await sheet.locator(`[data-for="${app.w.ava.id}"]`).click();
  await sheet.locator("#gpForSave").click();
  await until(() => app.w.sql("SELECT subject_id FROM private_ideas WHERE id = ?", app.w.gift)[0]?.subject_id === app.w.ava.id, "it's for Ava now");
  await page.done();
  await app.close();
});

test("Edit on a wish you're getting opens the gift's card, which moves it to their birthday", async () => {
  const app = await serve(async (w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew, birthday: "06-15" });
    w.boots = w.item(w.sam, "Hiking boots", 9000);
    w.buy(w.alexis, w.boots);
  });
  const season0 = app.w.sql("SELECT season FROM claims WHERE item_id = ?", app.w.boots)[0].season;
  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  await page.locator(`[data-mark="item:${app.w.boots}"]`).click();
  const sheet = page.locator("#sheet[open]");
  await sheet.locator(".gp-head").waitFor();
  await sheet.locator("[data-occ] button", { hasText: "Birthday" }).click();
  await until(() => app.w.sql("SELECT season FROM claims WHERE item_id = ?", app.w.boots)[0]?.season !== season0, "it counts toward the birthday now");
  await page.done();
  await app.close();
});

test("Forms: the nickname sheet is just the nickname, and a looked-after profile opens by section", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.grandma = w.person("Grandma", { circle: crew, managedBy: w.alexis });
  });
  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  const sheet = page.locator("#sheet[open]");
  await page.locator("#editBtn").click();
  await sheet.locator("input[name=nickname]").waitFor();
  assert.equal(await sheet.locator("input[name=amount]").count(), 0, "no budget on the nickname sheet");
  await sheet.locator("input[name=nickname]").fill("Sammy");
  await sheet.getByRole("button", { name: "Save" }).click();
  await until(() => app.w.sql("SELECT nickname FROM nicknames WHERE subject_id = ?", app.w.sam.id)[0]?.nickname === "Sammy", "the nickname is saved");
  await page.done();

  const g = await open(app, app.w.alexis, `/#person/${app.w.grandma.id}`);
  await g.locator("#mgProfile").click();
  const gs = g.locator("#sheet[open]");
  await gs.locator('[data-sec="sizes"]').click();
  await gs.locator("input[name=size_shoe]").fill("8.5");
  await gs.getByRole("button", { name: "Save" }).click();
  await until(() => JSON.parse(app.w.sql("SELECT sizes FROM members WHERE id = ?", app.w.grandma.id)[0]?.sizes || "{}").shoe === "8.5", "the shoe size is saved");
  await g.done();
  await app.close();
});

test("Forms: an idea's form says who it's for, and editing a wish ends with Save then Remove", async () => {
  const app = await serve((w) => {
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.mine = w.item(w.alexis, "Cozy blanket", 5000);
  });
  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  await page.locator("#psIdeas").click();
  await page.locator("#addIdea").click();
  const sheet = page.locator("#sheet[open]");
  await sheet.locator(".for-row.gp-for", { hasText: "Sam" }).waitFor();
  await page.done();

  const me = await open(app, app.w.alexis, "/#mine");
  await view(me).getByText("Cozy blanket").first().click();
  const s2 = me.locator("#sheet[open]");
  await s2.locator(".actions #itemSave").waitFor();
  await s2.locator(".actions .end-link #removeItem").waitFor();
  await me.done();
  await app.close();
});

test("Circles home: the Christmas countdown shows only in December, fresh wishes show all year", async () => {
  const app = await family();
  for (const [day, days] of [[20261201, "24"], [20261115, null], [20260901, null]]) {
    app.w.today(day);
    const page = await open(app, app.w.alexis);
    await page.locator('.tab[data-tab="family"]').click();
    await view(page).getByText("Fuzzy socks").first().waitFor();
    const count = page.locator(".c-count .cc-days b[data-days]");
    if (days) assert.equal(await count.getAttribute("data-days"), days, `countdown on ${day}`);
    else assert.equal(await count.count(), 0, `no countdown on ${day}`);
    await page.done();
  }
  app.w.today(null);
  await app.close();
});

test("Signed out by the server while a sheet is open: the sheet closes and adding an idea doesn't crash", async () => {
  const app = await family();
  const page = await open(app, app.w.alexis, `/#person/${app.w.sam.id}`);
  await page.locator("#psIdeas").click();
  await page.locator("#addIdea").click();
  await page.locator("#sheet[open]").waitFor();
  // The sign-in ends elsewhere: the next call gets a 401.
  await page.route("**/api/**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  // hintsTest: app code the test build exposes (public/js/app.js).
  await page.evaluate(() => globalThis.hintsTest.api("me").catch(() => {}));
  await page.locator("#sheet[open]").waitFor({ state: "detached" });
  // A button left on screen from before still does nothing harmful.
  await page.evaluate((id) => globalThis.hintsTest.editIdea(null, id), app.w.sam.id);
  await page.done();
  await app.close();
});

test("Start a circle: the tour's last slide shows the invite ticket with the circle's name as typed", async () => {
  const app = await family();
  const page = await open(app, null);
  await page.locator("#circleTop, #startBtn").first().click();
  const form = page.locator("#newForm");
  await form.locator("[name=groupName]").fill("Book <b>club</b>");
  await form.locator("[name=name]").fill("Robin");
  await form.locator("[name=pin]").fill("4821");
  await form.locator("button[type=submit]").click();
  const ticket = page.locator("#tourInvite .ticket-top p");
  await ticket.waitFor({ state: "attached" });
  assert.equal(await ticket.textContent(), "Book <b>club</b>");
  assert.equal(await page.locator("#tourInvite b").count(), 0, "typed markup became elements");
  // The first slide's title has the circle's name, as typed.
  assert.equal(await page.locator('#tour .slide-card[data-i="0"] h2').textContent(), "Book <b>club</b> is ready!");
  assert.equal(await page.locator("#tour h2 b").count(), 0, "typed markup became elements");
  await page.done();
  await app.close();
});

test("the security policy: injected markup runs no script, the app reports the block, pictures that fail go away", async () => {
  const app = await family();
  try {
    const page = await open(app, app.w.alexis);
    // As if a name slipped through as markup: an inline handler and an inline script.
    await page.evaluate(() => {
      const d = globalThis.document.createElement("div");
      d.innerHTML = `<img src="/nope.png" onerror="window.pwned = 1"><svg onload="window.pwned = 2"></svg>`;
      globalThis.document.body.append(d);
      const s = globalThis.document.createElement("script");
      s.textContent = "window.pwned = 3";
      globalThis.document.body.append(s);
    });
    await until(() => app.blocked.length >= 1, "the app reported the block");
    assert.equal(await page.evaluate(() => globalThis.pwned), undefined);
    assert.ok(app.blocked.every((m) => /script-src/.test(m)), app.blocked.join("; "));
    // A picture marked data-gone="remove" that fails to load is taken out, with no inline handler.
    await page.evaluate(() => {
      const img = globalThis.document.createElement("img");
      img.id = "gone"; img.dataset.gone = "remove"; img.src = "/missing-photo.png";
      globalThis.document.body.append(img);
    });
    await until(async () => (await page.locator("#gone").count()) === 0, "the broken picture was removed");
    app.blocked.length = 0; // expected here; any other test with a block fails in close()
    await page.done();
  } finally { await app.close(); }
});
