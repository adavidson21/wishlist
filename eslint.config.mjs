// ESLint (npm run lint, part of npm run check). Catches names that don't exist, unused code and likely mistakes.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", ".wrangler/", "dist/", "public/brand/", "backups/"] },
  js.configs.recommended,
  {
    rules: {
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Off on purpose: `[, "gift"]` defaults, regexes that strip control characters, "let x = default" that a
      // branch overwrites, and friendly errors that replace the browser's own message.
      "no-sparse-arrays": "off",
      "no-control-regex": "off",
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",
    },
  },
  {
    files: ["src/**/*.js"],
    languageOptions: { sourceType: "module", globals: { ...globals.worker, HTMLRewriter: "readonly", GIFT_CARDS: "readonly" } },
  },
  {
    files: ["public/js/**/*.js"],
    // ES modules: each file imports what it uses from the others (see docs/DEVELOPERS.md, "The app page").
    languageOptions: { sourceType: "module", globals: { ...globals.browser, GIFT_CARDS: "readonly" } },
  },
  {
    files: ["public/*.js"],
    languageOptions: { sourceType: "script", globals: { ...globals.browser, ...globals.serviceworker } },
    rules: { "no-unused-vars": ["error", { vars: "local", args: "none", caughtErrors: "none" }] },
  },
  {
    files: ["test/**/*.{js,mjs}", "scripts/**/*.mjs", "*.mjs"],
    languageOptions: { sourceType: "module", globals: { ...globals.node } },
  },
  {
    // So the Safari run in CI really runs every browser test in WebKit.
    files: ["test/browser/*.test.mjs"],
    rules: { "no-restricted-imports": ["error", { name: "playwright-core", message: "Use launch() from ./browser.mjs, so the test also runs in Safari's engine." }] },
  },
];
