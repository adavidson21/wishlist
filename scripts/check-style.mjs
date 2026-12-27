// Keeps the app on its style guide (docs/STYLE.md): text sizes and corners come from the scale in
// public/brand/tokens.css, section titles aren't in capitals, and the header has no band. Reads the stylesheets in
// public/css/ and the inline styles in public/js/. Fails with the file, line and what to use instead.
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../public/", import.meta.url);
const problems = [];
const say = (file, line, text) => problems.push(`public/${file}:${line}  ${text}`);

// Text that is sized by something else on purpose: relative to its parent, to a drawn gift card, or to the text-size setting.
const FONT_OK = /^(var\(--fs-[\w]+\)|inherit|\.?\d*\.?\d+em|max\(.*|min\(.*|calc\(var\(--s\).*|calc\(\d+px \* var\(--z\)\)|\$\{.*)$/;
// Corners: the scale, or a shape (circle, blob, a hairline bar of 3px or less, a drawn gift card).
const corner = (t) => /^(var\(--r(-\w+)?\)|0|inherit|\d+%|[0-3]px|calc\(.*)$/.test(t);
// Codes you type are in capitals because the codes are, and a drawn gift card is a picture of one.
const CAPS_OK = /code-in|gc-tag/;

const files = [...readdirSync(new URL("css/", root)).filter((f) => f.endsWith(".css")).map((f) => `css/${f}`),
  ...readdirSync(new URL("js/", root)).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`)];
for (const file of files) {
  readFileSync(new URL(file, root), "utf8").split("\n").forEach((line, n) => {
    for (const [, v] of line.matchAll(/font-size:\s*([^;}"]+)/g)) if (!FONT_OK.test(v.replace("!important", "").trim())) say(file, n + 1, `font-size ${v.trim()}: use a step, var(--fs-xs) to var(--fs-display)`);
    for (const [, v] of line.matchAll(/border(?:-\w+-\w+)?-radius:\s*([^;}"]+)/g)) {
      const parts = v.replace(/calc\((?:[^()]|\([^()]*\))*\)/g, "calc(").replace("/", " ").replace("!important", "").trim().split(/\s+/);
      if (!parts.every(corner)) say(file, n + 1, `border-radius ${v.trim()}: use a step, var(--r-xs) to var(--r-pill)`);
    }
    if (/text-transform:\s*uppercase/.test(line) && !CAPS_OK.test(line)) say(file, n + 1, "capitals: section titles use .label, small captions stay in sentence case");
    if (/^\s*\.hero\s*\{[^}]*gradient/.test(line)) say(file, n + 1, "gradient on the header: titles sit on the page itself");
  });
}

if (problems.length) {
  console.error(`Off the style guide (docs/STYLE.md):\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(`Style guide OK (${files.length} files)`);
