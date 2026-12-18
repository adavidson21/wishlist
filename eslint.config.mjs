// ESLint (npm run lint, part of npm run check). Catches names that don't exist, unused code and likely mistakes.
import js from "@eslint/js";
import globals from "globals";
import { readFileSync, readdirSync } from "node:fs";

// The app's scripts in public/js/ share one global scope (see docs/DEVELOPERS.md, "The app page"), so a name
// declared at the top of one file is a global in all the others.
const appDir = new URL("./public/js/", import.meta.url);
const appGlobals = {};
for (const f of readdirSync(appDir).filter((f) => f.endsWith(".js"))) {
  const src = readFileSync(new URL(f, appDir), "utf8");
  for (const m of src.matchAll(/^(?:async )?(?:function\*? |const |let |var |class )([A-Za-z_$][\w$]*)/gm)) appGlobals[m[1]] = "writable";
  // const a = 1, b = 2 on one line
  for (const m of src.matchAll(/^(?:const|let) .*$/gm)) for (const n of m[0].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) appGlobals[n[1]] = "writable";
}

export default [
  { ignores: ["node_modules/", ".wrangler/", "public/brand/", "backups/"] },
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
    languageOptions: { sourceType: "script", globals: { ...globals.browser, ...appGlobals, GIFT_CARDS: "readonly" } },
    // A function used only from another file looks unused here.
    rules: { "no-unused-vars": ["error", { vars: "local", args: "none", caughtErrors: "none" }], "no-redeclare": "off" },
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
];
