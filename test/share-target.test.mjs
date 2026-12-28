// Android's Share menu: the service worker (public/sw.js) keeps a shared picture on the phone and opens the app; the
// server answers the same address with the link and words when the worker isn't running.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import worker from "../src/worker.js";

const share = (parts) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(parts)) f.set(k, v);
  return new Request("https://hints.alexisdavidson.org/share", { method: "POST", body: f });
};
const photo = () => new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" });

test("the manifest shares to the address both of them answer", () => {
  const m = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8")).share_target;
  assert.deepEqual([m.action, m.method, m.enctype, m.params.files[0].name], ["/share", "POST", "multipart/form-data", "share_photo"]);
});

test("service worker: a picture is kept on the phone, and the page is told", async () => {
  const on = {}, kept = new Map();
  const cache = { put: async (k, v) => { kept.set(k, v); }, addAll: async () => {} };
  const self = { location: { origin: "https://hints.alexisdavidson.org" }, addEventListener: (k, f) => { on[k] = f; } };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches: { open: async () => cache }, URL, Response, fetch, console });
  const send = async (parts) => { let out; on.fetch({ request: share(parts), respondWith: (p) => { out = p; } }); return out; };
  const r = await send({ share_text: "Look at this", share_photo: photo() });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "https://hints.alexisdavidson.org/?share_text=Look+at+this&share_photo=1");
  assert.equal((await kept.get("/shared-photo").blob()).size, 3);
  assert.equal(new URL((await send({ share_url: "https://a.test/x" })).headers.get("location")).searchParams.get("share_url"), "https://a.test/x");
});

test("server: the link goes along, the picture doesn't", async () => {
  const r = await worker.fetch(share({ share_url: "https://a.test/x", share_photo: photo() }), {}, { waitUntil() {} });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "https://hints.alexisdavidson.org/?share_url=https%3A%2F%2Fa.test%2Fx");
});
