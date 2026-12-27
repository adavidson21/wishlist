// Reads what someone types into the add box: "Nike Dunk Low, size 8, red, around $110" becomes a name plus a size,
// a color and a price. Plain text rules, no AI, so it's instant and free. Each thing it picks up shows as a chip that
// can be taken off (off: the ones taken off), which puts the words back in the name. Tested in test/words.test.mjs.
const COLORS = ["black", "white", "gray", "grey", "navy", "blue", "green", "olive", "red", "burgundy", "pink", "purple", "yellow", "orange",
  "brown", "tan", "beige", "cream", "gold", "silver", "teal", "maroon", "charcoal", "lavender", "sage", "mint", "ivory", "khaki", "rose gold", "turquoise"];
const SHADE = "(?:(?:light|dark|hot|navy|sky|baby|royal|forest|bright|pale|dusty|heather)\\s+)?";
const COLOR = `${SHADE}(?:${COLORS.join("|")})`;
const SIZE = "(?:women'?s\\s+|men'?s\\s+|kids'?\\s+|youth\\s+|toddler\\s+)?(?:\\d{1,2}x\\d{2}|\\d{1,3}(?:\\.5)?(?:\\s?(?:w|m|t|oz|wide|narrow|c|y))?|x{0,3}[sml]|[2-5]xl|extra small|extra large|small|medium|large|queen|king|twin|full)";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const tidy = (s) => s.replace(/\s+/g, " ").replace(/\s+([,;.])/g, "$1").replace(/(?:[,;]\s*)+(?=[,;])/g, "").replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim();
const amount = (s) => Number(String(s).replace(/,/g, ""));
const bracket = (n) => (n < 25 ? "u25" : n < 50 ? "25-50" : n < 100 ? "50-100" : "100+");

// { title, size, color, price, about, priceRange, quantity }: what wasn't there is left out.
export function readWords(text, off = new Set()) {
  let s = ` ${String(text || "").replace(/\s+/g, " ").trim()} `;
  const out = {};
  // take: finds one thing, notes it, and removes its words. Nothing is taken when it would leave no name.
  const take = (key, re, fn) => {
    if (off.has(key)) return false;
    const m = s.match(re);
    const got = m && fn(m);
    if (!got) return false;
    const rest = `${s.slice(0, m.index)}${m[0].startsWith(",") ? "," : ""} ${s.slice(m.index + m[0].length)}`;
    if (!/[\p{L}\p{N}]{2}/u.test(rest)) return false;
    Object.assign(out, got);
    s = rest;
    return true;
  };
  // A gift card's amount is part of what it is ("$50 Target gift card").
  if (!/gift ?card/i.test(s)) {
    take("price", /(?:\b(?:between|from)\s+)?\$\s?(\d[\d,]*)\s*(?:-|to|and)\s*\$?\s?(\d[\d,]*)(?![\d.])/i, (m) => ({ priceRange: bracket((amount(m[1]) + amount(m[2])) / 2) }))
    || take("price", /\b(?:under|less than|below|up to|max)\s+\$\s?(\d[\d,]*(?:\.\d\d?)?)/i, (m) => ({ priceRange: bracket(amount(m[1]) - 1) }))
    || take("price", /(?:(?:\bfor\s+)?(\b(?:around|about|approx\.?|approximately|roughly|like)\s+|~\s?)|\bfor\s+)?(?:\$\s?(\d[\d,]*(?:\.\d\d?)?)|\b(\d[\d,]*(?:\.\d\d)?)\s?(?:dollars|bucks|usd)\b)(ish\b|\s+or so\b)?/i, (m) => {
      const n = amount(m[2] || m[3]);
      return n > 0 && n < 100000 ? { price: n, about: !!(m[1] || m[4]) } : null;
    });
  }
  take("size", new RegExp(`(?:,\\s*)?\\b(?:in\\s+)?(?:a\\s+)?size:?\\s+(${SIZE})(?=[\\s,;.])`, "i"), (m) => ({ size: /^(x{0,3}[sml]|[2-5]xl)$/i.test(m[1]) ? m[1].toUpperCase() : cap(m[1]) }));
  if (!out.size) take("size", /,\s*(x{0,3}[sml]|[2-5]xl|small|medium|large|extra small|extra large)\s*(?=[,;]|\s$)/i, (m) => ({ size: m[1].length < 4 ? m[1].toUpperCase() : cap(m[1]) }));
  // A color only when it stands on its own (", red" or "in navy" or "color: red"), so "Red Dead Redemption" keeps its name.
  take("color", new RegExp(`(?:,\\s*|\\bin\\s+|\\bcolou?r:\\s*)(${COLOR})\\s*(?=[,;.]|\\s$)`, "i"), (m) => ({ color: cap(m[1]) }));
  take("quantity", /\b(?:qty:?|quantity:?|need|want)\s+(\d{1,2})\b(?!\s*(?:x|oz|in|inch|ft|pack|piece))/i, (m) => (m[1] > 1 && m[1] <= 10 ? { quantity: Number(m[1]) } : null))
  || take("quantity", /(?:,\s*|\s)x\s?(\d{1,2})\s$|\s(\d)x\s+(?=\p{L})/iu, (m) => { const n = Number(m[1] || m[2]); return n > 1 && n <= 10 ? { quantity: n } : null; });
  out.title = tidy(s).slice(0, 200);
  return out;
}

// Every web link in something pasted, each once, in order.
export function linksIn(text) {
  const all = (String(text || "").match(/https?:\/\/[^\s<>"']+/gi) || []).map((u) => u.replace(/[).,!?;:\]]+$/, ""));
  return [...new Set(all)];
}
