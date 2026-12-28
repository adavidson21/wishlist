// What the add box picks up from typed words (public/js/words.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { linksIn, readWords } from "../public/js/words.js";

const cases = {
  "Nike Dunk Low, size 8, red, around $110": { title: "Nike Dunk Low", size: "8", color: "Red", price: 110, about: true },
  "Cozy socks": { title: "Cozy socks" },
  "Levi's 501 size 32x30 in dark blue": { title: "Levi's 501", size: "32x30", color: "Dark blue" },
  "Hoodie, XL, $45.50": { title: "Hoodie", size: "XL", price: 45.5, about: false },
  "running shoes size women's 8.5": { title: "running shoes", size: "Women's 8.5" },
  "scented candle for about 20 dollars": { title: "scented candle", price: 20, about: true },
  "a good cookbook under $25": { title: "a good cookbook", priceRange: "u25" },
  "headphones $50-100": { title: "headphones", priceRange: "50-100" },
  "2x wool socks": { title: "wool socks", quantity: 2 },
  "wine glasses x4": { title: "wine glasses", quantity: 4 },
  "TV $1,299": { title: "TV", price: 1299, about: false },
  // Left alone: these words are the name.
  "Red Dead Redemption 2": { title: "Red Dead Redemption 2" },
  "The Color Purple": { title: "The Color Purple" },
  "8x42 binoculars": { title: "8x42 binoculars" },
  "4x4 toy truck": { title: "4x4 toy truck" },
  "Fifty Shades, Large print": { title: "Fifty Shades, Large print" },
  "$50 Target gift card": { title: "$50 Target gift card" },
  "$20": { title: "$20" },
  "": { title: "" },
};
for (const [text, want] of Object.entries(cases)) test(`"${text}"`, () => assert.deepEqual(readWords(text), want));

test("a chip taken off puts its words back in the name", () => {
  assert.deepEqual(readWords("Socks, red, $10", new Set(["color"])), { title: "Socks, red", price: 10, about: false });
});

test("links: every one in a paste, once, without the sentence around them", () => {
  assert.deepEqual(linksIn("Look https://a.test/1, and\nhttps://b.test/2?x=1. https://a.test/1"), ["https://a.test/1", "https://b.test/2?x=1"]);
  assert.deepEqual(linksIn("nothing"), []);
});
