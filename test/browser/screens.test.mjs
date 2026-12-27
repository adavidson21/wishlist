// Screen checks: every main screen at phone and desktop width, signed in with a small family. Fails on a page error,
// on a page that scrolls sideways, or on anything poking out past the edge of the screen (unless it sits inside
// something that scrolls or clips, like a row of cards). Each screen is also saved as a picture in
// test/browser/screens/ (not committed); CI keeps them with the run (Actions > the run > Artifacts > screens),
// so a PR's screens can be looked at without running the app.
// Each screen also goes through axe, light and dark: text that's too faint to read, buttons and pictures with no name
// for a screen reader, and other WCAG A and AA rules a machine can check.
// Pixel-by-pixel comparisons aren't used on purpose: fonts and anti-aliasing differ between machines, so they
// fail for no reason. These checks are about layout, which is the same everywhere.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import axe from "axe-core";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";

const OUT = new URL("./screens/", import.meta.url).pathname;
const SIZES = [["phone", 390, 844], ["desktop", 1280, 900]];

let browser, app;
before(async () => {
  mkdirSync(OUT, { recursive: true });
  browser = await launch();
  app = await serve((w) => {
    w.today(20261201);
    const crew = w.circle("Holiday Crew");
    w.alexis = w.person("Alexis", { circle: crew });
    w.sam = w.person("Sam", { circle: crew, birthday: "03-05" });
    w.jo = w.person("Jordan", { circle: crew });
    w.mom = w.person("Mom", { circle: crew });
    w.item(w.sam, "Fuzzy socks", 1500);
    w.item(w.sam, "Stanley tumbler in a really long color name that keeps going", 4500);
    w.item(w.jo, "Lego botanical set", 5999);
    w.item(w.mom, "Cookbook", 3000);
    w.item(w.alexis, "Headphones", 19900);
  });
});
after(async () => { await browser?.close(); await app?.close(); });

const screens = () => [
  ["circles", "family"], ["gifts", "notes"], ["profile", "profile"], ["my-list", "mine"],
  ["person", `person/${app.w.sam.id}`], ["settings", "settings/app"], ["household", "settings/household"],
];

/* global document, getComputedStyle, innerWidth -- poking() runs in the page */
// What pokes out past the right edge of the screen, outside anything that scrolls or clips sideways.
function poking() {
  const clips = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
  const out = [];
  for (const el of document.querySelectorAll("#view *")) {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > innerWidth + 1 && getComputedStyle(el).visibility !== "hidden" && !clips(el)) {
      out.push(`${el.tagName.toLowerCase()}.${String(el.className || "").split(" ")[0]} "${(el.textContent || "").trim().slice(0, 30)}"`);
    }
  }
  return { sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth, poking: [...new Set(out)].slice(0, 5) };
}

// Known and left out: rows on My list and Gifts are buttons that hold smaller buttons (nested-interactive).
async function hardToUse(page) {
  const { violations } = await page.evaluate(() => globalThis.axe.run({ runOnly: ["wcag2a", "wcag2aa"], rules: { "nested-interactive": { enabled: false } } }));
  return violations.map((v) => `${v.help}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
}

for (const [size, width, height] of SIZES) {
  test(`every main screen fits a ${size} (${width}px) with no errors`, async () => {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.addInitScript((token) => {
      localStorage.setItem("wishlist-token", token);
      for (const k of ["wishlist-person-tour", "wishlist-budget-tour", "wishlist-circles-intro"]) localStorage.setItem(k, "1");
    }, app.w.alexis.token);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(app.url + "/");
    await page.locator("#view .loading").waitFor({ state: "detached" });
    const problems = [];
    await page.evaluate(axe.source);
    // theme.js adds its own light/dark button to the page; Hints hides it (Settings > Appearance has the choice).
    assert.equal(await page.locator(".theme-toggle:visible").count(), 0, "the floating theme button shows");
    for (const [name, hash] of screens()) {
      await page.evaluate((h) => { globalThis.location.hash = h; }, hash);
      await page.waitForTimeout(500);
      await page.locator("#view .loading").waitFor({ state: "detached" }).catch(() => {});
      const r = await page.evaluate(poking);
      if (r.sideways) problems.push(`${name}: the page scrolls sideways`);
      if (r.poking.length) problems.push(`${name}: past the edge: ${r.poking.join(", ")}`);
      await page.screenshot({ path: `${OUT}${size}-${name}.png`, fullPage: true });
      for (const scheme of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const p of await hardToUse(page)) problems.push(`${name}, ${scheme}: ${p}`);
      }
    }
    await ctx.close();
    assert.deepEqual(errors, [], "errors on the page");
    assert.deepEqual(problems, [], "layout problems");
  });
}
