// "Ideas for you" pictures: a suggestion keeps the photo Gemini saw in search when it's really an image, and
// POST recommend/photo finds one afterwards for a suggestion that came back with none. Only the idea's name is sent.
import test from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

const IMG = "https://img.shop-test.com/p/";
// Pretend Gemini plus an image server: images under IMG answer as JPEGs (except .../broken.jpg), everything else 404.
function fake(answer) {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("generativelanguage.googleapis.com")) {
      const body = String(opts.body || "");
      sent.push(body);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer(body)) }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u.startsWith(IMG) && !u.endsWith("broken.jpg")) return new Response(new Uint8Array(2048), { status: 200, headers: { "content-type": "image/jpeg" } });
    return new Response("nope", { status: 404 });
  };
  return { sent, restore: () => { globalThis.fetch = real; } };
}
const idea = (title, extra = {}) => ({ title, detail: "For your plants", search: title, price_low: 10, price_high: 20, brand_domain: "", links: [], store: "target", category: "home", image: "", ...extra });
function setup() {
  const w = world();
  w.env.GEMINI_API_KEY = "test";
  const alexis = w.person("Alexis", { circle: w.circle() });
  w.item(alexis, "Lego Botanicals orchid");
  w.item(alexis, "Plant mister");
  return { w, alexis };
}

test("Ideas for you: keeps a real photo from search, drops one that isn't an image", async () => {
  const { w, alexis } = setup();
  const g = fake(() => ({ suggestions: [idea("Self-watering planter", { image: `${IMG}planter.jpg` }), idea("Grow light", { image: `${IMG}broken.jpg` })] }));
  try {
    const r = await w.api(alexis, "POST recommend", {});
    assert.equal(r.suggestions[0].image, `${IMG}planter.jpg`);
    assert.ok(!r.suggestions[1].image);
  } finally { g.restore(); }
});

test("Ideas for you: recommend/photo finds a photo by the idea's name only", async () => {
  const { w, alexis } = setup();
  const g = fake(() => ({ found: true, links: [], brand_domain: "", image: `${IMG}terrarium.jpg` }));
  try {
    const r = await w.api(alexis, "POST recommend/photo", { title: "Terrarium kit", link: "search", url: "https://www.target.com/s?searchTerm=terrarium" });
    assert.equal(r.image, `${IMG}terrarium.jpg`);
    assert.equal(g.sent.length, 1);
    assert.match(g.sent[0], /Terrarium kit/);
    assert.doesNotMatch(g.sent[0], /orchid|mister|Alexis/i, "nothing from the person's list or profile");
  } finally { g.restore(); }
});

test("Ideas for you: recommend/photo says none when nothing is found", async () => {
  const { w, alexis } = setup();
  const g = fake(() => ({ found: false, links: [], brand_domain: "", image: "" }));
  try {
    assert.deepEqual(await w.api(alexis, "POST recommend/photo", { title: "Plant journal", link: "search" }), { image: null });
    assert.equal((await w.call(alexis, "POST recommend/photo", {})).status, 400);
  } finally { g.restore(); }
});
