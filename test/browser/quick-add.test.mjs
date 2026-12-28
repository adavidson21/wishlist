// The one box every new wish and gift idea starts with (public/js/add.js quickBox): save a name right there, open it
// up for details, switch who it's for without losing the words. On phone and computer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

async function start(width) {
  const app = await serve((w) => {
    const crew = w.circle("Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew });
    w.run("UPDATE members SET dislikes = ? WHERE id = ?", JSON.stringify(["ties"]), w.sam.id);
  });
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
  await ctx.addInitScript((token) => {
    localStorage.setItem("wishlist-token", token);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro", "wishlist-tour"]) localStorage.setItem(k, "1");
  }, app.w.alexis.token);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const go = async (hash) => { await page.goto(`${app.url}/#${hash}`); await page.locator("#view .loading").waitFor({ state: "detached" }); };
  const done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); await app.close(); };
  const add = page.locator("#addTab");
  return { app, page, go, done, add, sheet: page.locator("#sheet"), box: page.locator("[data-quick-in]") };
}
const wishes = (app) => app.w.sql("SELECT title, draft FROM items WHERE owner_id = ? ORDER BY created_at", app.w.alexis.id);
const ideas = (app) => app.w.sql("SELECT title, subject_id FROM private_ideas WHERE author_id = ? ORDER BY created_at", app.w.alexis.id);

for (const width of [390, 1280]) {
  test(`${width}px: type a wish and save it from the box; Enter adds it; Save to Maybe keeps it private`, async () => {
    const { app, page, go, done, add, sheet, box } = await start(width);
    await go("mine");
    await add.click();
    assert.equal(await page.locator(".quick-done").isVisible(), false, "nothing to save yet");
    await box.fill("Cozy socks");
    await page.locator(".quick-saves").getByRole("button", { name: "Add to wish list" }).click();
    await sheet.waitFor({ state: "hidden" });
    await page.locator("#view").getByText("Cozy socks").first().waitFor();
    await add.click();
    await box.fill("Board game");
    await box.press("Enter");
    await sheet.waitFor({ state: "hidden" });
    await add.click();
    await box.fill("Kayak");
    await page.locator(".quick-saves").getByRole("button", { name: "Save to Maybe" }).click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(wishes(app), [{ title: "Cozy socks", draft: 0 }, { title: "Board game", draft: 0 }, { title: "Kayak", draft: 1 }]);
    await done();
  });

  test(`${width}px: an idea for someone uses the same box, warns about a nope, and switching who keeps the words`, async () => {
    const { app, page, go, done, add, sheet, box } = await start(width);
    await go(`person/${app.w.sam.id}`);
    await page.locator("#psIdeas").click();
    await page.locator("#addIdea").click();
    await box.fill("Pasta maker");
    await page.locator(".quick-saves").getByRole("button", { name: "Save idea for Sam" }).click();
    await sheet.waitFor({ state: "hidden" });
    await page.locator("#view").getByText("Pasta maker").first().waitFor();
    // From the Add button: type first, then say who it's for.
    await add.click();
    await box.fill("Silk ties");
    await page.locator(".for-who").click();
    await page.locator(`[data-who="${app.w.sam.id}"]`).click();
    await sheet.getByText("What would Sam like?").waitFor();
    assert.equal(await box.inputValue(), "Silk ties");
    await page.locator("#nopeWarn").getByText("ties").waitFor();
    await page.locator(".quick-saves").getByRole("button", { name: "Save anyway" }).click();
    await sheet.waitFor({ state: "hidden" });
    assert.deepEqual(ideas(app).map((x) => x.title), ["Pasta maker", "Silk ties"]);
    assert.equal(wishes(app).length, 0, "nothing landed on your own list");
    await done();
  });
}

test("More details opens the full form with the name in it; a link shows the small card, with the full form one tap away", async () => {
  const { app, page, go, done, add, sheet, box } = await start(390);
  await go("mine");
  await add.click();
  await box.fill("Trail mix");
  await page.locator("[data-quick-go]").click();
  const form = page.locator("#itemForm");
  assert.equal(await form.locator("[name=title]").inputValue(), "Trail mix");
  await form.locator("[name=notes]").waitFor({ state: "attached" });
  await page.locator("#addBtn").click();
  await sheet.waitFor({ state: "hidden" });
  await add.click();
  await box.fill("https://shop.test/p/1");
  await page.locator(".acard").waitFor();
  assert.equal(await form.locator("[name=url]").isVisible(), false);
  await page.locator(".acard-more button").click();
  await form.locator("[name=url]").waitFor();
  assert.equal(await form.locator("[name=url]").inputValue(), "https://shop.test/p/1");
  assert.equal(await page.locator(".acard").isVisible(), false);
  assert.equal(wishes(app).length, 1, "nothing saved until Add is tapped");
  await done();
});
