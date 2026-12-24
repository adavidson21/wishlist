// Static files (src/worker.js): built files named after their contents are cached for a year, nothing else is.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const env = {
  ASSETS: {
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/assets/missing.js") return new Response("", { status: 404 });
      return new Response("x", { headers: { "cache-control": "public, max-age=0, must-revalidate" } });
    },
  },
};
const get = (path) => worker.fetch(new Request(`https://hints.alexisdavidson.org${path}`), env, { waitUntil() {} });

test("hashed build files are kept for a year", async () => {
  const res = await get("/assets/index-DVEYTtNo.js");
  assert.equal(res.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("the page, the service worker and missing files are checked again each time", async () => {
  for (const path of ["/", "/sw.js", "/icons/icon.svg", "/manifest.webmanifest"]) {
    assert.equal((await get(path)).headers.get("cache-control"), "public, max-age=0, must-revalidate", path);
  }
  const missing = await get("/assets/missing.js");
  assert.equal(missing.status, 404);
  assert.notEqual(missing.headers.get("cache-control"), "public, max-age=31536000, immutable");
});

test("pages get the content security policy; other files don't need it", async () => {
  const html = { ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }) } };
  const page = await worker.fetch(new Request("https://hints.alexisdavidson.org/"), html, { waitUntil() {} });
  const csp = page.headers.get("content-security-policy") || "";
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline[^;]*;\s*style|script-src[^;]*unsafe/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal((await get("/assets/index-DVEYTtNo.js")).headers.get("content-security-policy"), null);
});
