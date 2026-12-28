// "Find it in a store" on a typed wish (POST identify with text): the photo search, from words. No network.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

const real = globalThis.fetch;
after(() => { globalThis.fetch = real; });

test("typed words are sent as words, matches come back, and nothing at all is refused", async () => {
  const w = world();
  const ann = w.person("Ann", { circle: w.circle() });
  Object.assign(w.env, { GEMINI_API_KEY: "k", GEMINI_DAILY_CAP: "50" });
  const sent = [];
  globalThis.fetch = async (u, init = {}) => {
    if (!/generativelanguage/.test(String(u))) return new Response("", { status: 404 });
    sent.push(String(init.body));
    const text = JSON.stringify({ suggestions: [{ title: "Blue mug", detail: "12 oz", search: "blue mug", price_low: 10, price_high: 15, brand_domain: "", links: [], store: "target" }] });
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  };
  const { suggestions } = await w.api(ann, "POST identify", { text: "  big   blue mug " });
  assert.equal(suggestions[0].title, "Blue mug");
  assert.equal(suggestions[0].link, "search");
  assert.ok(sent[0].includes("big blue mug"), "the words went along");
  assert.ok(!sent[0].includes("inline_data"), "no photo");
  assert.equal((await w.call(ann, "POST identify", { text: "   " })).status, 400);
});
