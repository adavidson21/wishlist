// Reading a store link (previewLink in src/lib/products.js) against saved shapes of store pages: product pages, categories,
// short links, variants, stores that block us, and prices written in odd places. No network: fetch is a stand-in.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { livePrice, previewLink } from "../src/lib/products.js";
import { jsonLdProduct, manyThings, metaPrice, toPrice } from "../src/lib/product-page.js";

const real = { fetch: globalThis.fetch, caches: globalThis.caches };
let pages = {}, calls = [], cache = new Map();
globalThis.caches = { default: { match: async (r) => cache.get(r.url)?.clone(), put: async (r, v) => { cache.set(r.url, v); } } };
globalThis.fetch = async (u, init = {}) => {
  u = String(u);
  calls.push({ u, body: init.body });
  let p = pages[u] ?? pages[u.split("?")[0]];
  if (Array.isArray(p)) p = p.length > 1 ? p.shift() : p[0];
  if (!p) return new Response("", { status: 404 });
  if (p.to) return new Response(null, { status: 302, headers: { location: p.to } });
  return new Response(p.body ?? "", { status: p.status || 200, headers: { "content-type": p.type || "text/html" } });
};
after(() => Object.assign(globalThis, real));
beforeEach(() => { pages = {}; calls = []; cache = new Map(); });

const ld = (x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`;
const product = (name, price) => ({ "@type": "Product", name, image: "https://img.shop.com/a.jpg", offers: { price, priceCurrency: "USD" } });
const page = (title, more = "") => ({ body: `<html><head><title>${title}</title>${more}</head></html>` });
const look = (url, env = {}) => previewLink(env, url, { ai: true });

test("a product page gives its name, price and photo, without the tracking in the link", async () => {
  pages["https://shop.com/p/fig-candle"] = page("Fig Candle | Shop", ld(product("Fig Candle", 32)));
  const r = await look("https://shop.com/p/fig-candle?utm_source=x");
  assert.deepEqual([r.title, r.price, r.priceGuess, !!r.image, r.clean, r.found, !!r.many], ["Fig Candle", 32, false, true, "https://shop.com/p/fig-candle", true, false]);
});

test("a category, search or home page isn't a wish: no logo, no price, and it says so", async () => {
  const logo = '<meta property="og:image" content="https://n.com/logo.png">';
  pages["https://www.nordstrom.com/browse/women/shoes/boots"] = page("Women's Boots | Nordstrom", logo);
  pages["https://www.target.com/s"] = page("candle : Target", logo);
  pages["https://www.zara.com/us/"] = page("ZARA United States", logo);
  pages["https://shop.com/gifts"] = page("Gifts", ld({ "@type": "ItemList", itemListElement: [{ item: product("Mug", 5) }, { item: product("Pen", 6) }] }));
  for (const u of ["https://www.nordstrom.com/browse/women/shoes/boots", "https://www.target.com/s?searchTerm=candle", "https://www.zara.com/us/", "https://shop.com/gifts"]) {
    const r = await look(u);
    assert.deepEqual([r.many, r.found, r.image, r.price], [true, false, null, null], u);
  }
  assert.equal((await look("https://www.nordstrom.com/browse/women/shoes/boots")).title, "Women's Boots");
  assert.equal((await look("https://www.zara.com/us/")).title, null);
});

test("a product page that also lists similar things is still that product", async () => {
  const similar = ld({ "@type": "ItemList", itemListElement: [{ item: product("Mug", 5) }, { item: product("Pen", 6) }] });
  const html = `${similar}${ld(product("Fig Candle", 32))}`;
  assert.equal(manyThings(html, new URL("https://shop.com/c/fig-candle")), false);
  assert.equal(jsonLdProduct(html).title, "Fig Candle");
  // No product data at all, but a product's address.
  assert.equal(manyThings("<title>Boot</title>", new URL("https://shop.com/c/shoes/p/boot")), false);
  assert.equal(manyThings("<title>Boot</title>", new URL("https://www.nordstrom.com/s/ugg-classic-boot/123456")), false);
});

test("short links become the store's own link, even when the store blocks us", async () => {
  pages["https://etsy.me/3xYz"] = { to: "https://www.etsy.com/listing/123456789/hand-poured-fig-candle?utm_source=share" };
  pages["https://www.etsy.com/listing/123456789/hand-poured-fig-candle"] = page("Fig Candle", ld(product("Fig Candle", 32)));
  const r = await look("https://etsy.me/3xYz");
  assert.equal(r.clean, "https://www.etsy.com/listing/123456789/hand-poured-fig-candle");
  assert.equal(r.price, 32);
  // The saved answer for the short link gives the store's link too.
  const again = await look("https://etsy.me/3xYz");
  assert.deepEqual([again.cached, again.clean], [true, r.clean]);
  cache.clear();
  pages["https://www.etsy.com/listing/123456789/hand-poured-fig-candle"] = { status: 403 };
  const blocked = await look("https://etsy.me/3xYz");
  assert.deepEqual([blocked.clean, blocked.title, blocked.guessed], [r.clean, "Hand poured fig candle", true]);
});

test("a store sending us to its page for another country, or to sign in, keeps the link that was pasted", async () => {
  pages["https://shop.com/p/lamp"] = { to: "https://shop.co.uk/p/lamp" };
  pages["https://shop.co.uk/p/lamp"] = page("Lamp", ld(product("Lamp", 20)));
  assert.equal((await look("https://shop.com/p/lamp")).clean, "https://shop.com/p/lamp");
  pages["https://club.com/p/lamp"] = { to: "https://auth.other.com/login?next=x" };
  assert.equal((await look("https://club.com/p/lamp")).clean, "https://club.com/p/lamp");
});

const coat = { "@type": "ProductGroup", name: "Coat", hasVariant: [
  { color: "Red", size: "S", image: "https://i.com/red.jpg", offers: { price: 50, priceCurrency: "USD" } },
  { color: "Navy", size: "M", image: "https://i.com/navy.jpg", offers: { price: 90, priceCurrency: "USD" } },
] };
test("the price and photo are for the color and size in the link, and the live price agrees", async () => {
  pages["https://shop.com/p/coat"] = page("Coat", ld(coat));
  const r = await look("https://shop.com/p/coat?color=navy&size=M");
  assert.deepEqual([r.price, r.image, r.color, r.size], [90, "https://i.com/navy.jpg", "Navy", "M"]);
  assert.equal((await livePrice({}, "https://shop.com/p/coat?color=navy&size=M")).price, 90);
  assert.equal((await look("https://shop.com/p/coat")).price, 50);
  const offers = ld({ "@type": "Product", name: "Tee", offers: [{ price: 20, url: "https://b.com/products/tee?variant=1" }, { price: 25, url: "https://b.com/products/tee?variant=2" }] });
  assert.equal(jsonLdProduct(offers, new URL("https://b.com/products/tee?variant=2")).price, 25);
});

test("a Shopify variant link beats what the page says", async () => {
  pages["https://b.com/products/tee"] = page("Tee", `shopify <meta property="og:type" content="product">${ld(product("Tee", 20))}`);
  pages["https://b.com/products/tee.js"] = { type: "application/json", body: JSON.stringify({ title: "Tee", vendor: "B", price: 2000, featured_image: "//c.com/red.jpg", options: [{ name: "Size", values: ["S", "M"] }],
    variants: [{ id: 1, price: 2000, option1: "S" }, { id: 2, price: 2500, option1: "M", featured_image: { src: "//c.com/blue.jpg" } }] }) };
  pages["https://b.com/cart.js"] = { type: "application/json", body: '{"currency":"USD"}' };
  const r = await look("https://b.com/products/tee?variant=2");
  assert.deepEqual([r.price, r.image, r.size], [25, "https://c.com/blue.jpg", "M"]);
});

test("only real prices count as prices", () => {
  const card = (label, data) => `<meta name="twitter:label1" content="${label}"><meta name="twitter:data1" content="${data}">`;
  assert.equal(metaPrice(card("Reading time", "3 minutes")), null);
  assert.equal(metaPrice(card("Price", "24.50")), 24.5);
  assert.equal(metaPrice(card("", "$24.50")), 24.5);
  assert.equal(toPrice("1.299"), 1299);
  assert.equal(toPrice("29.990"), 29.99);
  assert.equal(toPrice("1.299,00"), 1299);
  assert.equal(toPrice("$1,299.00"), 1299);
  assert.equal(toPrice("19.99"), 19.99);
});

test("pages with no product script: tags on the page, or the page's own data (its price is a guess)", async () => {
  pages["https://shop.com/p/vase"] = page("Shop", '<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Blue Vase</span><span itemprop="price" content="44.00">$44</span></div>');
  const v = await look("https://shop.com/p/vase");
  assert.deepEqual([v.title, v.price, v.priceGuess], ["Blue Vase", 44, false]);
  const data = { props: { similar: [{ name: "Other Mirror", price: 9 }], product: { name: "Arc Lamp", price: 120 } } };
  pages["https://shop.com/p/arc-lamp"] = page("Shop", `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`);
  const l = await look("https://shop.com/p/arc-lamp");
  assert.deepEqual([l.title, l.price, l.priceGuess], ["Arc Lamp", 120, true]);
});

test("a busy store gets one more try, a blocked one doesn't, and codes stay out of the name", async () => {
  pages["https://shop.com/p/z"] = [{ status: 503 }, page("Zed", ld(product("Zed", 10)))];
  assert.equal((await look("https://shop.com/p/z")).title, "Zed");
  pages["https://www.sephora.com/product/laneige-lip-sleeping-mask-P420652"] = { status: 403 };
  calls = [];
  const r = await look("https://www.sephora.com/product/laneige-lip-sleeping-mask-P420652");
  assert.equal(r.title, "Laneige lip sleeping mask");
  assert.equal(calls.length, 1);
  pages["https://www.lego.com/product/orchid-lego-10311"] = { status: 403 };
  assert.equal((await look("https://www.lego.com/product/orchid-lego-10311")).title, "Orchid lego 10311");
});

test("long store names are shortened with the store's own words, and the full one comes along", async () => {
  const long = "Threshold Fig and Cedar 3-Wick Glass Jar Candle 20oz Dark Green Holiday Collection";
  const env = { GEMINI_API_KEY: "k" };
  const gemini = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
  const says = (t) => ({ type: "application/json", body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: t }) }] } }] }) });
  pages["https://shop.com/p/fig"] = page("x", ld(product(long, 20)));
  pages[gemini] = says("Threshold Fig and Cedar Candle");
  const r = await look("https://shop.com/p/fig", env);
  assert.deepEqual([r.title, r.fullTitle], ["Threshold Fig and Cedar Candle", long]);
  // Something else entirely is ignored, and so is an AI that isn't answering.
  for (const bad of [says("Lavender Soap Bar"), { status: 400, type: "application/json", body: "{}" }]) {
    cache.clear();
    pages[gemini] = bad;
    assert.equal((await look("https://shop.com/p/fig", env)).title, long);
  }
});
