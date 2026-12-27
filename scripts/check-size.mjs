// Keeps the app quick to open (npm run check, after the build): the script and styles every visit downloads must stay
// under these sizes, compressed. Over the limit? Load the new part only when it's needed, the way js/sharing.js loads
// xlsx.js, or raise the number here on purpose.
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const LIMITS_KB = { js: 190, css: 48 };
const dir = new URL("../dist/assets/", import.meta.url);
let over = false;
for (const [ext, max] of Object.entries(LIMITS_KB)) {
  const files = readdirSync(dir).filter((f) => f.endsWith(`.${ext}`));
  if (!files.length) throw new Error(`no .${ext} files in dist/assets/ (npm run build first)`);
  const kb = files.reduce((n, f) => n + gzipSync(readFileSync(new URL(f, dir))).length, 0) / 1024;
  if (kb > max) over = true;
  console.log(`${kb > max ? "TOO BIG " : ""}${ext}: ${kb.toFixed(1)} KB of ${max} KB compressed`);
}
if (over) process.exit(1);
