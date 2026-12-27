import { test } from "node:test";
import { launch } from "./browser.mjs";
import { serve } from "./server.mjs";
/* global document */
for (const sw of ["allow", "block"]) test(`debug ${sw}`, async () => {
  setTimeout(() => { console.log("DBG gave up"); process.exit(1); }, 25000).unref();
  const browser = await launch();
  const app = await serve((w) => { const c = w.circle("Crew"); w.a = w.person("Alexis", { circle: c }); });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce", serviceWorkers: sw });
  await ctx.addInitScript((t) => { localStorage.setItem("wishlist-token", t); localStorage.setItem("wishlist-tour", "1"); }, app.w.a.token);
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const say = (...a) => console.log(`DBG ${sw}`, ...a.map((x) => JSON.stringify(x)));
  page.on("pageerror", (e) => say("pageerror", e.message, e.stack));
  page.on("console", (m) => say("console", m.text()));
  page.on("response", (r) => { if (r.url().includes("/api/")) say("api", r.url().slice(-30), r.status()); });
  await page.route("**/api/identify", (r) => { say("routed"); return r.fulfill({ json: { suggestions: [{ title: "Mug", detail: "Blue", store: "Shop", link: "product", price: 12, url: "https://example.com/mug" }] } }); });
  await page.goto(app.url); await page.waitForTimeout(1500);
  await page.evaluate(() => globalThis.hintsTest.addThing());
  const form = page.locator("#itemForm");
  await form.locator('[data-kind-pick="thing"]').first().dispatchEvent("click");
  await form.locator(".photo-box [data-photo]").setInputFiles({ name: "mug.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAxAADAA0FAQ/3t5VCAAAAAElFTkSuQmCC", "base64") });
  await page.waitForTimeout(2500);
  say("photo", await page.evaluate(() => [document.querySelector(".photo-status")?.textContent, document.querySelector(".picks")?.textContent, document.querySelector("#toast").textContent]));
  await browser.close(); app.close().catch(() => {});
});
