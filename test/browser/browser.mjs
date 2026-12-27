// The browser every browser test runs in. Chromium: Playwright's own if it's installed (`npx playwright install
// chromium`), else Google Chrome. With BROWSER=webkit it's WebKit, the engine in Safari and every iPhone browser
// (`npx playwright-core install webkit`); CI runs the whole folder in both (.github/workflows/checks.yml).
import { chromium, webkit } from "playwright-core";

export const WEBKIT = process.env.BROWSER === "webkit";

// Like a Safari tab on an iPhone, which has no web notifications until Hints is on the home screen. (WebKit on Linux
// claims to have them, then the whole page freezes when asked about them.) And no service worker: in WebKit one hides
// requests from page.route(), so tests that fake an answer would get the real one. The Chromium run covers it.
function safari(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (opts) => {
    const ctx = await newContext({ serviceWorkers: "block", ...opts });
    await ctx.addInitScript(() => { delete globalThis.PushManager; });
    return ctx;
  };
  return browser;
}

export async function launch() {
  if (WEBKIT) return safari(await webkit.launch());
  try { return await chromium.launch(); }
  catch { return chromium.launch({ channel: "chrome" }); }
}
