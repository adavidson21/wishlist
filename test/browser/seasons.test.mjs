/* global document, getComputedStyle -- look() runs in the page */
// The action color follows the season in light mode (boot.js sets data-season; colors in css/base.css), a jewel picked in
// Settings wins, and the page and the phone's status bar are the same color. Each season's Circles screen is saved as a
// picture in test/browser/screens/
// (CI keeps them: Actions > the run > Artifacts > screens).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";

const OUT = new URL("./screens/", import.meta.url).pathname;
// [season, a day in it, action color in light mode]
const SEASONS = [
  ["winter", "2027-01-15", "#7A1B36"],
  ["spring", "2026-04-15", "#8E2F4F"],
  ["summer", "2026-07-15", "#B4475F"],
  ["fall", "2026-10-15", "#8A2A1C"],
];
const DARK = "#E59AAE";
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

let browser;
before(async () => {
  mkdirSync(OUT, { recursive: true });
  try { browser = await chromium.launch(); }
  catch { browser = await chromium.launch({ channel: "chrome" }); }
});
after(() => browser?.close());

async function family(day) {
  return serve((w) => {
    w.today(Number(day.replaceAll("-", "")));
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew, birthday: "03-05" });
    w.item(w.sam, "Fuzzy socks", 1500);
  });
}
// Signed in as Alexis on `day` (noon in New York), in the given color scheme. opts.accent: a saved app color.
async function open(app, day, scheme, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, reducedMotion: opts.motion ? "no-preference" : "reduce" });
  await ctx.addInitScript(([token, accent]) => {
    localStorage.setItem("wishlist-token", token);
    if (accent) localStorage.setItem("wishlist-accent", accent);
    for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
  }, [app.w.alexis.token, opts.accent || null]);
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(`${day}T12:00:00-05:00`));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url + "/#family");
  await page.locator("#view .loading").waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  page.done = async () => { await ctx.close(); assert.deepEqual(errors, [], "errors on the page"); };
  return page;
}
const look = (page) => page.evaluate(() => {
  const read = (v) => { const d = document.createElement("div"); d.style.background = v; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; };
  return { season: document.documentElement.dataset.season, action: read("var(--brand)"), page: getComputedStyle(document.body).backgroundColor,
    bar: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content) };
});

for (const [season, day, light] of SEASONS) {
  test(`${season}: buttons take the season's color in light mode, and the status bar matches the page`, async () => {
    const app = await family(day);
    for (const [scheme, color, k] of [["light", light, 0], ["dark", DARK, 1]]) {
      const page = await open(app, day, scheme);
      const got = await look(page);
      assert.equal(got.season, season);
      assert.equal(got.action, rgb(color), `${scheme} action color`);
      assert.deepEqual(got.bar, ["#FFFFFF", "#1A1517"]);
      assert.equal(got.page, rgb(got.bar[k]), `${scheme} page matches the status bar`);
      await page.screenshot({ path: `${OUT}season-${season}-${scheme}.png`, fullPage: true });
      await page.done();
    }
    await app.close();
  });
}

test("a color picked in Settings wins over the season", async () => {
  const app = await family("2026-07-15");
  for (const [accent, color] of [["sapphire", "#33407A"], ["mono", "#1F1B1C"]]) {
    const page = await open(app, "2026-07-15", "light", { accent });
    assert.equal((await look(page)).action, rgb(color));
    await page.done();
  }
  await app.close();
});

test("in July, Circles doesn't mention Christmas, and the landing page shows the tagline", async () => {
  const app = await family("2026-07-15");
  const page = await open(app, "2026-07-15", "light");
  assert.doesNotMatch(await page.locator("#view").innerText(), /Christmas/);
  await page.done();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const landing = await ctx.newPage();
  await landing.goto(app.url + "/");
  await landing.getByText("A little list of things you'd love").first().waitFor();
  await ctx.close();
  await app.close();
});
