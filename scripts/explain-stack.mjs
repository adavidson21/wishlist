// Turns a problem report from Settings > Inbox into real files and lines. Live code is squeezed onto one line, so a
// report says "index-GIvMvF_o.js:1:48213"; this prints "public/js/budget.js:712 renderTracker" for each step.
//   1. Check out the version the report came from (usually main at the last release) and npm run build.
//   2. npm run explain-stack, paste the report, then Ctrl+D. Or: npm run explain-stack -- report.txt
// The file name in the report has to match the one in dist/assets/: a different name means a different version.
import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";

const maps = new Map();
function mapFor(file) {
  if (!maps.has(file)) {
    const at = new URL(`../dist/assets/${file}.map`, import.meta.url);
    maps.set(file, existsSync(at) ? new SourceMap(JSON.parse(readFileSync(at, "utf8"))) : null);
  }
  return maps.get(file);
}
for (const line of readFileSync(process.argv[2] || 0, "utf8").split("\n")) {
  console.log(line.replace(/(?:https?:\/\/[^\s/]+)?\/?(?:assets\/)?([\w-]+\.js):(\d+):(\d+)/g, (all, file, l, c) => {
    const map = mapFor(file);
    if (!map) return `${all} (not in this build)`;
    const o = map.findOrigin(+l, +c);
    return o.fileName ? `${o.fileName.replace(/^(\.\.\/)+/, "")}:${o.lineNumber}${o.name ? ` ${o.name}` : ""}` : all;
  }));
}
