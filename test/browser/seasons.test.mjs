/* global document, getComputedStyle -- look() runs in the page */
// The header band follows the season (index.html sets data-season; colors in app.css), with the phone's status bar
// to match, in light and dark mode. Each season's Circles screen is saved as a picture in test/browser/screens/
// (CI keeps them: Actions > the run > Artifacts > screens).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";

const OUT = new URL("./screens/", import.meta.url).pathname;
// [season, a day in it, band light, band dark]
const SEASONS = [
  ["winter", "2027-01-15", "#4A0E22", "#2B0D18"],
  ["spring", "2026-04-15", "#8E2F4F", "#5A1A30"],
  ["summer", "2026-07-15", "#B4475F", "#6E2438"],
  ["fall", "2026-10-15", "#6A2318", "#3E150F"],
];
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
const look = (page) => page.evaluate(() => ({
  season: document.documentElement.dataset.season,
  // The band is drawn with gradients of --hero, so read the color itself off a probe.
  band: (() => { const d = document.createElement("div"); d.style.background = "var(--hero)"; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; })(),
  painted: getComputedStyle(document.querySelector("#hero")).backgroundImage,
  bar: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
  doodles: document.querySelector("#hero .snow")?.className || null,
}));

for (const [season, day, light, dark] of SEASONS) {
  test(`${season}: the band and status bar follow the season, in light and dark mode`, async () => {
    const app = await family(day);
    for (const [scheme, color] of [["light", light], ["dark", dark]]) {
      const page = await open(app, day, scheme);
      const got = await look(page);
      assert.equal(got.season, season);
      assert.equal(got.band, rgb(color), `${scheme} band`);
      assert.ok(got.painted.includes(rgb(color)), `${scheme} band is painted with it`);
      assert.deepEqual(got.bar, [light, dark]);
      await page.screenshot({ path: `${OUT}season-${season}-${scheme}.png`, fullPage: true });
      await page.done();
    }
    await app.close();
  });
}

test("each season has its own doodles drifting down the band, and none with motion off", async () => {
  const app = await family("2026-07-15");
  let page = await open(app, "2026-07-15", "light", { motion: true });
  assert.equal((await look(page)).doodles, "snow summer");
  await page.done();
  page = await open(app, "2026-07-15", "light");
  assert.equal((await look(page)).doodles, null);
  await page.done();
  await app.close();
});

test("Black & white keeps its own band and status bar in any season", async () => {
  const app = await family("2026-07-15");
  const page = await open(app, "2026-07-15", "light", { accent: "mono" });
  const got = await look(page);
  assert.equal(got.band, rgb("#161314"));
  assert.deepEqual(got.bar, ["#161314", "#0E0E0E"]);
  await page.done();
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
