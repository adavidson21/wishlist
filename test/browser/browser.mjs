// The browser every browser test runs in. Chromium: Playwright's own if it's installed (`npx playwright install
// chromium`), else Google Chrome. With BROWSER=webkit it's WebKit, the engine in Safari and every iPhone browser
// (`npx playwright-core install webkit`); CI runs the whole folder in both (.github/workflows/checks.yml).
import { chromium, webkit } from "playwright-core";

export async function launch() {
  if (process.env.BROWSER === "webkit") return webkit.launch();
  try { return await chromium.launch(); }
  catch { return chromium.launch({ channel: "chrome" }); }
}
