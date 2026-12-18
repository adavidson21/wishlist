// Gemini helpers: iPhone Share button quick add, name cleanup, photo to suggestions, Ideas for you, details refresh, price and category guesses.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { callGemini } from "../gemini.js";
import { LIMITS as ABUSE } from "../limits.js";
import { PROMPT_STORE_LIST, STORE_KEYS, isBlocked, isBrandHost, storeFor, STORES, cleanBrandDomain } from "../stores.js";
import { CATEGORIES, LIMITS, category, fail, newId, now, rateLimit, underLimit } from "./core.js";
import { sha256 } from "./looked-after.js";
import { cents, forScope, imageLink, link, sharedUrl } from "./members.js";
import {
  BOT_PAGE, amazonAsin, amazonImage, decode, inUsd, jsonLdProduct, meta, pageCurrency, previewLink, readPage,
  toPrice,
} from "./products.js";

// ---------- Add to Hints from the iPhone Share button (POST quickadd) ----------

// Turn "Check out Lip Oil on Ulta Beauty!" into "Lip Oil". Must match shareHint() in public/js/add.js.
function shareHint(t) {
  t = t.replace(/\s+/g, " ").trim()
    .replace(/^(hey[,!]?\s*)?(check (this|it) out|check out( this( product| item)?)?|look (at )?(what|this)( i found)?|i found this|found this|shop( now)?|buy( now)?)\s*(on|at|from)?\s*[:!.-]*\s*/i, "")
    .replace(/(\s+(on|at|from|via)\s+|\s+[|\-–]\s+)[\w&'. ]{2,30}[!.]*$/i, (x) => (/\b(app|beauty|store|shop|amazon|target|walmart|sephora|ulta|etsy)\b/i.test(x) ? "" : x))
    .replace(/^[\w&'. ]{2,30}:\s*/, (x) => (/\b(app|beauty|store|shop|amazon|target|walmart|sephora|ulta|etsy)\b/i.test(x) ? "" : x))
    .replace(/^["'\s:!.\-([]+|["'\s:!.\-([]+$/g, "");
  return t.length >= 3 && t.length <= 150 && /[a-z]/i.test(t) ? t : "";
}

// What a Shortcut sends: JSON ({ text } or { url }), a form, or the shared text as the whole body.
async function sharedInput(req) {
  if (Number(req.headers.get("content-length") || 0) > 20_000) fail(413, "That's too much to send at once.");
  const raw = (await req.text().catch(() => "")).slice(0, 20_000);
  let b = {};
  try { const j = JSON.parse(raw); if (j && typeof j === "object") b = j; } catch {
    const form = new URLSearchParams(raw);
    b = form.has("text") || form.has("url") ? Object.fromEntries(form) : { text: raw };
  }
  const str = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.filter((x) => typeof x === "string").join(" ") : "");
  return { key: str(b.key), text: [str(b.url), str(b.text)].join(" ").replace(/\s+/g, " ").trim() };
}

export async function quickAdd(req, env) {
  const input = await sharedInput(req);
  const key = (req.headers.get("x-hints-key") || input.key || "").trim();
  if (!/^hk_[A-Za-z0-9]{40}$/.test(key)) fail(401, "This Shortcut needs your add key. Get one in Hints: Settings > Add from the Share button.");
  const me = await env.DB.prepare("SELECT id, created_at, ai_trusted FROM members WHERE add_key_hash = ?").bind(await sha256(key)).first();
  if (!me) fail(401, "That add key doesn't work anymore. Make a new one in Hints: Settings > Add from the Share button.");
  forScope(me);
  await rateLimit(env, `quickadd:${me.id}`, ABUSE.quickAddPerMember, "That's a lot of links for now. Try again in a bit.");

  const shared = input.text.slice(0, LIMITS.url + 300);
  if (!/(https?:\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,}\/)/i.test(shared)) fail(400, "No link in what you shared. Try sharing the product page.");
  const url = link(sharedUrl(shared).slice(0, LIMITS.url));
  const at = shared.indexOf(sharedUrl(shared));
  const hint = shareHint(at >= 0 ? `${shared.slice(0, at)} ${shared.slice(at + sharedUrl(shared).length)}` : "");

  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE owner_id = ? AND removed_at IS NULL").bind(me.id).first();
  if (n >= ABUSE.itemsPerMember) fail(409, `Your list is full (${ABUSE.itemsPerMember} wishes). Remove a few in Hints to add more.`);

  // Fill it in like the Fill button. Over the autofill limit (or if the store fights back), save the link with a guess.
  let p = null;
  try {
    const ai = await underLimit(env, `preview:${me.id}`, ABUSE.previewPerMember);
    p = await previewLink(env, url, { ai, hint: hint.slice(0, 150) });
  } catch (err) {
    console.log("quickadd preview failed", String(err?.message || err));
  }
  const saveUrl = p?.clean || url;
  const dupe = await env.DB.prepare("SELECT title, draft FROM items WHERE owner_id = ? AND url = ? AND removed_at IS NULL").bind(me.id, saveUrl).first();
  if (dupe) return `Already in Hints${dupe.draft ? " (in Maybe)" : ""}: ${dupe.title}`;

  const site = new URL(saveUrl).hostname.replace(/^www\./, "");
  // Share text beats a name guessed from the link, same as in the app.
  const title = ((p?.found && p.title) || hint || p?.title || `Something from ${site}`).replace(/\s+/g, " ").trim().slice(0, LIMITS.title);
  const price = p?.price != null ? cents(p.price) : null;
  const image = p?.image ? imageLink(p.image) : null;
  const t = now();
  const id = newId();
  const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO items (id, owner_id, title, url, price_cents, notes, priority, created_at, updated_at, image_url, image_checked_at, category, draft, details_v) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, 1, ?)`,
    // Not filled now (store blocked us, or over the limit): details_v 0 lets the app's details refresh try once more.
    ).bind(id, me.id, title, saveUrl, price, t, t, image, image ? t : null, p?.found ? DETAILS_V : 0),
    env.DB.prepare("UPDATE items SET price_auto = ?, quantity = 1, brand = ?, size = ?, color = ? WHERE id = ?")
      .bind(price != null ? (p.priceGuess ? 2 : 1) : 0, str(p?.brand, LIMITS.brand), str(p?.size, LIMITS.size), str(p?.color, LIMITS.color), id),
  ]);
  console.log(`quickadd ${site} -> ${p?.found ? "filled" : "guess"}`);
  return `Added to your Maybe list in Hints: ${title}`;
}

// ---------- clean up a wish name (the ✨ button) ----------

export const NAME_PROMPT = `You tidy up the name of one item on a gift wish list so family can tell at a glance what it is.
The input is JSON: name (often a long, messy store page title), link (the product URL, may be empty), brand (may be empty),
and avoid (names the person already saw and didn't want).
Return title: a short, clear name a shopper would say out loud, ideally 2 to 7 words and under 60 characters, brand first when known.
- Keep what matters to the gift: brand, product type, model or edition, and a defining variant (scent, flavor, edition).
- Drop store names, SEO keyword stuffing, marketing words ("Premium", "Best Seller", "2026 New"), pack and size details, emoji, and ALL CAPS.
- Use normal capitalization (brand names as the brand writes them).
- If name is empty, work it out from the words in the link. Never invent details that aren't in the input.
- If avoid has entries, return a noticeably different wording from all of them (shorter, or a different angle), still accurate.
- If the name is already short and clear and avoid is empty, return it unchanged.`;
export const NAME_SCHEMA = { type: "object", properties: { title: { type: "string" } }, required: ["title"] };

// ---------- photo to suggestions ----------

export const IDENTIFY_PROMPT = `You help someone add an item to a gift wish list from a photo they took or uploaded.
Look at the main product in the photo and suggest up to 4 specific products it could be, most likely first.
Read any visible brand names, logos, labels, or model numbers. Prefer exact brand and model when you can tell;
otherwise give a clear generic name a shopper would search for (for example "Women's grey knit cardigan").
Then use Google Search to find where each one is sold new by a legitimate seller.
For each suggestion give:
- title: a short shopping name, under 70 characters, brand first when known
- detail: one short line on how it differs from the others (color, size, model, version)
- search: the words to type into a store's search box to find it
- price_low and price_high: a typical new retail price range in US dollars, or null if you have no idea
- brand_domain: the domain of the brand's own official online store (for example "nike.com"), or "" if unknown or the brand has none
- links: up to 3 product page URLs for this item that appeared in your search results, best first. Only use
  1) the brand's official site, 2) these retailers: ${PROMPT_STORE_LIST}, 3) amazon.com.
  Never use marketplaces, resellers, or used sellers (eBay, Etsy, Poshmark, Mercari, Temu, AliExpress, Shein, StockX).
  Copy each URL exactly as found. Never guess or build a URL. Product pages only, not search or category pages.
  Use an empty list if you found none.
- store: of the retailers above (or amazon), the one most likely to carry it, used to search if no link works
If the photo has no product in it, return an empty list.`;

export const IDENTIFY_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          search: { type: "string" },
          price_low: { type: "number", nullable: true },
          price_high: { type: "number", nullable: true },
          brand_domain: { type: "string" },
          links: { type: "array", items: { type: "string" } },
          store: { type: "string", enum: STORE_KEYS },
        },
        required: ["title", "detail", "search", "price_low", "price_high", "brand_domain", "links", "store"],
      },
    },
  },
  required: ["suggestions"],
};

// Host plus path, for comparing a URL the AI wrote with one Google Search actually returned.
const urlKey = (u) => {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
  } catch { return ""; }
};

// Google Search grounding returns its sources as redirect links. Follow each once to learn the real URL.
async function resolveRedirect(uri) {
  try {
    const res = await fetch(uri, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    return res.headers.get("location") || uri;
  } catch { return uri; }
}

export async function groundedUrls(grounding) {
  const uris = (grounding?.groundingChunks || []).map((c) => c?.web?.uri).filter(Boolean).slice(0, 15);
  const real = await Promise.all(uris.map((u) => (/vertexaisearch\.cloud\.google\.com/.test(u) ? resolveRedirect(u) : u)));
  return new Set(real.map(urlKey).filter(Boolean));
}

// Does this page look like a single product (not a search, category, or home page)?
function looksLikeProduct(html, url) {
  if (url.pathname === "/" || /\/(search|s|sr|keyword\.php|searchpage\.jsp)$/i.test(url.pathname)) return false;
  return !!(jsonLdProduct(html).title || /^product/i.test(meta(html, "og:type") || "") || meta(html, "product:price:amount")
    || /id=["']productTitle["']/i.test(html));
}

// Amazon only counts as a trusted store when the page shows Amazon itself shipping and selling it.
const soldByAmazon = (html) =>
  /Ships from[\s\S]{0,400}?>\s*Amazon(?:\.com)?\s*</i.test(html) && /Sold by[\s\S]{0,400}?>\s*Amazon(?:\.com)?\s*</i.test(html);

// Rank: 0 brand site, 1 retailer (or Amazon selling it itself), 2 Amazon with an unknown seller. null = not allowed.
function tierFor(host, brandDomain, html) {
  if (isBlocked(host)) return null;
  if (isBrandHost(host, brandDomain)) return 0;
  const store = storeFor(host);
  if (!store) return null;
  if (store !== "amazon") return 1;
  return html && soldByAmazon(html) ? 1 : 2;
}

// Checks one URL the AI offered. Accepts it if the page loads as a product on an allowed store, or if a store
// blocked us but Google Search really returned that exact URL. Returns null to drop it.
async function checkLink(raw, brandDomain, grounded) {
  let url;
  try { url = new URL(/vertexaisearch\.cloud\.google\.com/.test(raw) ? await resolveRedirect(raw) : raw); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (tierFor(url.hostname, brandDomain, "") === null) return null;
  const { html, finalUrl } = await readPage(url, 6000);
  const page = html && !BOT_PAGE.test(decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1])) ? html : "";
  const tier = tierFor(finalUrl.hostname, brandDomain, page);
  if (tier === null) return null; // redirected somewhere we don't link to
  if (page) {
    if (!looksLikeProduct(page, finalUrl)) return null;
    const ld = jsonLdProduct(page);
    const raw = ld.price ?? toPrice(meta(page, "product:price:amount", "og:price:amount"))
      ?? toPrice(page.match(/class=["']a-offscreen["'][^>]*>\s*\$?([\d,.]+)/i)?.[1]);
    const { price } = await inUsd(raw, pageCurrency(page, ld));
    return { url: finalUrl.toString(), host: finalUrl.hostname, tier, price, verified: true, image: pageImage(page, ld, finalUrl) };
  }
  // Store blocked the check. Only trust the link if it came straight from Google Search.
  if (grounded.has(urlKey(url.toString()))) return { url: url.toString(), host: url.hostname, tier, price: null, verified: false };
  return null;
}

const storeName = (host, brandDomain) =>
  isBrandHost(host, brandDomain) ? host.replace(/^www\./, "") : STORES[storeFor(host)]?.name || host.replace(/^www\./, "");

// The main product photo on a page we read (JSON-LD, then Open Graph, then Amazon's own), as an https link.
function pageImage(html, ld, base) {
  const raw = ld.image || meta(html, "og:image:secure_url", "og:image", "twitter:image", "twitter:image:src")
    || decode(html.match(/id=["']landingImage["'][^>]*data-old-hires=["']([^"']+)["']/i)?.[1]);
  if (!raw) return null;
  try { return imageLink(new URL(raw, base).toString()); } catch { return null; }
}

// Picks the best confirmed link for a suggestion, or falls back to a search on the likeliest store.
export async function bestLink(x, grounded) {
  const brandDomain = cleanBrandDomain(x.brand_domain);
  const raws = [...new Set((Array.isArray(x.links) ? x.links : []).filter((u) => typeof u === "string").map((u) => u.trim()))].slice(0, 3);
  const found = (await Promise.all(raws.map((u) => checkLink(u, brandDomain, grounded)))).filter(Boolean);
  // Best tier first; within a tier, a page we could read beats one we couldn't.
  found.sort((a, b) => a.tier - b.tier || Number(b.verified) - Number(a.verified));
  const best = found[0];
  if (best) {
    // No photo from the page (stores that block us, Amazon above all): Amazon's own photo by ASIN still works.
    let image = best.image || null;
    if (!image) { try { const asin = amazonAsin(new URL(best.url)); if (asin) image = await amazonImage(asin); } catch {} }
    return { url: best.url, store: storeName(best.host, brandDomain), link: "product", price: best.price, image };
  }
  const key = STORES[x.store] ? x.store : "target";
  return { url: STORES[key].search(x.search || x.title), store: STORES[key].name, link: "search", price: null };
}

// ---------- "Ideas for you": new wishes based on your list ----------
// Only product names, brands and categories from the person's own list are sent. Never who it's for, their name,
// notes, or anything from their profile (the privacy page promises that).
export const RECOMMEND_PROMPT = `You help someone add to their own gift wish list. The input is JSON: wishes (what is already on
their list: name, brand, category) and avoid (ideas they've already been shown).
First work out what the list says about them: their hobbies, interests, style and the kinds of things they enjoy.
Then suggest 6 products they would probably love that fit those interests but are a different kind of thing.
Variety rules:
- Never another version of something on the list: no other color, size, model, edition, flavor, scent, set,
  bundle or brand of the same type of product. If they want a tumbler, don't suggest another tumbler or water bottle.
- Each of the 6 must be a different type of product from the others, and ideally speak to a different interest.
- At most one may be an accessory for a wish already on the list.
- Nothing in avoid, and nothing too close to it.
For example, a list with a Lego Botanicals orchid and a plant mister could get a self-watering planter, a botanical
print, a gardening book, a terrarium kit, a grow light and a plant journal, not another Lego flower set.
Keep prices near the range of their list. Prefer well reviewed, widely sold, currently available products with an
exact brand and model. Nothing used, nothing adult, no gift cards.
Use Google Search to find where each one is sold new by a legitimate seller.
For each suggestion give:
- title: a short shopping name, under 70 characters, brand first when known
- detail: why it fits, under 60 characters, naming the interest or wish it connects to (for example
  "For your plant collection" or "Pairs with your espresso machine")
- search: the words to type into a store's search box to find it
- price_low and price_high: a typical new retail price range in US dollars, or null if you have no idea
- brand_domain: the domain of the brand's own official online store (for example "nike.com"), or "" if unknown or none
- links: up to 3 product page URLs for this item that appeared in your search results, best first. Only use
  1) the brand's official site, 2) these retailers: ${PROMPT_STORE_LIST}, 3) amazon.com.
  Never use marketplaces, resellers, or used sellers (eBay, Etsy, Poshmark, Mercari, Temu, AliExpress, Shein, StockX).
  Copy each URL exactly as found. Never guess or build a URL. Product pages only, not search or category pages.
  Use an empty list if you found none.
- store: of the retailers above (or amazon), the one most likely to carry it, used to search if no link works
- image: the URL of this exact product's main photo as it appeared in your search results (an image file, usually on
  the store's or brand's image server), or "" if you didn't see one. Never build or guess a URL.
- category: the one that fits best: beauty, tech, clothing, shoes, accessories (bags and jewelry), home, kitchen,
  books, toys (games, hobbies and toys: video games, board games, puzzles, LEGO, crafts, collectibles), outdoors (outdoors and fitness), treats (food and drink), experiences, or other
If the list is too vague to suggest anything, return an empty list.`;
// Same as photo search, plus a category: the app draws that category's icon when there's no product photo.
export const RECOMMEND_SCHEMA = {
  ...IDENTIFY_SCHEMA,
  properties: { suggestions: { ...IDENTIFY_SCHEMA.properties.suggestions, items: {
    ...IDENTIFY_SCHEMA.properties.suggestions.items,
    properties: { ...IDENTIFY_SCHEMA.properties.suggestions.items.properties, category: { type: "string", enum: [...CATEGORIES] }, image: { type: "string" } },
    required: [...IDENTIFY_SCHEMA.properties.suggestions.items.required, "category"],
  } } },
};
// Finding one "Ideas for you" product that came back with only a store search link, for its photo and product page.
export const FIND_PROMPT = `The input is the name of a product someone might want as a gift. Use Google Search to find this exact
product (or the closest well known match) sold new by a legitimate seller.
- found: false if you can't find it. Never invent a product.
- links: up to 3 product page URLs for it from your search results, best first. Only the brand's official site,
  these retailers: ${PROMPT_STORE_LIST}, or amazon.com. Never marketplaces, resellers or used sellers. Copy each URL
  exactly as found; never guess or build one. Product pages only, not search or category pages.
- brand_domain: the domain of the brand's own official online store, or "" if unknown
- image: the URL of the product's main photo exactly as it appeared in your search results (an image file), or "".
  Never build or guess a URL.`;
export const FIND_SCHEMA = {
  type: "object",
  properties: { found: { type: "boolean" }, links: { type: "array", items: { type: "string" } }, brand_domain: { type: "string" }, image: { type: "string" } },
  required: ["found", "links", "brand_domain", "image"],
};
// Words that tell two product names apart ("Stanley Quencher 40oz" vs "stanley quencher 40 oz").
export const nameKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// The words that say what a product is, without sizes, colors and filler ("Stanley Quencher 40oz tumbler, rose"
// -> stanley quencher tumbler). Two names sharing most of these are the same kind of thing.
const FILLER = new Set(("a an and the of for with in on to by set pack piece pcs inch oz ml lb new edition version " +
  "black white grey gray red blue green pink purple yellow orange brown beige navy rose gold silver small medium large xl").split(" "));
const coreWords = (t) => new Set(nameKey(t).split(" ").filter((w) => w.length > 2 && !FILLER.has(w) && !/^\d/.test(w)));
export function tooClose(a, b) {
  const x = coreWords(a), y = coreWords(b);
  if (!x.size || !y.size) return false;
  let same = 0;
  for (const w of x) if (y.has(w)) same++;
  return same / Math.min(x.size, y.size) >= 0.6;
}

// ---------- details refresh: bring older wishes and ideas up to date ----------
// Bump DETAILS_V when a new field is filled from links, and every saved wish and idea gets re-read once more.
// Runs for the signed-in person's own wishes and ideas, a few per call (the app keeps calling while
// `remaining` > 0). Everything except the name and notes comes from the link: photo, brand, size and color fill
// only when empty, and the price is set from the store and synced from then on (price_auto), replacing a
// typed price. A link that gives nothing is still stamped, so it's tried only once.
export const DETAILS_V = 1;
// The app couldn't read the link when it was saved (store slow, offline, over the limit, or Add tapped before the
// lookup finished): try it again in the background so the photo and price still show up without anyone typing
// them. nameGuess: the name was made up from the link's words, so the store's name replaces it (details_v -1).
// Any later save from the wish form sets details_v back to DETAILS_V, so a name someone typed is never replaced.
export async function markUnfilled(env, table, id, b, url) {
  if (b.unfilled === true && url) await env.DB.prepare(`UPDATE ${table} SET details_v = ? WHERE id = ?`).bind(b.nameGuess === true ? -1 : 0, id).run();
}
export const REFRESH_BATCH = 3;
export async function refreshRow(env, table, row) {
  const p = await previewLink(env, row.url, { ai: true }).catch(() => null);
  const ok = p && p.found && !p.guessed;
  const t = now();
  const price = ok && p.price != null ? Math.round(p.price * 100) : null;
  const image = ok ? p.image || null : null;
  const extra = table === "items"
    ? `, brand = COALESCE(NULLIF(brand, ''), ?7), size = COALESCE(NULLIF(size, ''), ?8), color = COALESCE(NULLIF(color, ''), ?9)`
    : "";
  const stmt = env.DB.prepare(
    `UPDATE ${table} SET details_v = ?1, image_url = COALESCE(image_url, ?2), image_checked_at = ?3, price_checked_at = ?3,
       price_cents = COALESCE(?4, price_cents), price_auto = CASE WHEN ?4 IS NOT NULL THEN ?10 ELSE price_auto END${extra},
       title = CASE WHEN details_v = -1 AND ?11 IS NOT NULL THEN ?11 ELSE title END
      WHERE id = ?5 AND url IS ?6`,
  );
  const args = [DETAILS_V, image, t, price, row.id, row.url];
  args.push(...(table === "items" ? [ok ? p.brand || null : null, ok ? p.size || null : null, ok ? p.color || null : null] : [null, null, null]), p?.priceGuess ? 2 : 1);
  args.push(ok && p.title ? String(p.title).trim().slice(0, LIMITS.title) || null : null);
  await stmt.bind(...args).run();
  return !!ok;
}

// ---------- price guess: "~$40" when the store price can't be read ----------
const ESTIMATE_PROMPT = `You estimate prices for a gift wish list when the store's price couldn't be read.
The input is JSON: name, brand, store (the website it's from, may be empty), size and color (may be empty).
Return price: what this exact product typically costs new in US dollars, as a number. Use what you know about the
brand and product line. Return null if you can't make a reasonable guess (too vague, or you don't know the product).`;
const ESTIMATE_SCHEMA = { type: "object", properties: { price: { type: "number", nullable: true } }, required: ["price"] };
export async function estimatePrice(env, row) {
  if (!env.GEMINI_API_KEY || !row.title) return null;
  let store = "";
  try { store = row.url ? new URL(row.url).hostname.replace(/^www\./, "") : ""; } catch {}
  const input = { name: row.title, brand: row.brand || "", store, size: row.size || "", color: row.color || "" };
  const r = await callGemini(env, ESTIMATE_PROMPT, [{ text: JSON.stringify(input) }], ESTIMATE_SCHEMA, 12000);
  if (r.error) return undefined; // try again another time (rate limit, daily cap)
  const p = toPrice(r.data?.price);
  return p != null && p > 0 && p < 100000 ? Math.round(p * 100) : null;
}

// ---------- category guess: sort wishes the owner didn't put in a category ----------
// The app's keyword rules (CAT_RULES in public/js/core.js) only catch obvious names, so most wishes landed in Other.
// Gemini sorts them instead, from the name, brand and store only, many per call, saved in items.category_auto.
// The owner's own pick (items.category) always wins. Runs right after a save and hourly for anything missed.
const CATEGORY_PROMPT = `You sort gift wish list items into categories.
The input is JSON: a list of items, each with id, name, brand (may be empty) and store (the website, may be empty).
For every item return its id and the category that fits best: beauty, tech, clothing, shoes, accessories (bags,
jewelry, watches, sunglasses, hair accessories), home (decor, bedding, furniture, cleaning, organizing), kitchen
(cookware, appliances, drinkware, tableware), books (and journals, planners, calendars), toys (games, hobbies and toys,
including video games, consoles, puzzles, LEGO, crafts and collectibles), outdoors (outdoors, sports and fitness), treats (food and drink),
experiences (tickets, classes, trips, memberships, subscriptions, gift cards), or other.
Use other only when nothing fits. Use what you know about the brand and store when the name is vague.`;
const CATEGORY_SCHEMA = {
  type: "object",
  properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, category: { type: "string", enum: [...CATEGORIES] } }, required: ["id", "category"] } } },
  required: ["items"],
};
const CATEGORY_BATCH = 40;
// id: just that wish (after a save). Without it, the oldest wishes still waiting, up to a batch.
export async function guessCategories(env, id = null) {
  if (!env.GEMINI_API_KEY || !env.DB) return 0;
  const where = "category IS NULL AND category_auto IS NULL AND removed_at IS NULL AND title IS NOT NULL AND title != ''";
  const { results } = await (id
    ? env.DB.prepare(`SELECT id, title, brand, url FROM items WHERE id = ? AND ${where}`).bind(id)
    : env.DB.prepare(`SELECT id, title, brand, url FROM items WHERE ${where} ORDER BY created_at DESC LIMIT ?`).bind(CATEGORY_BATCH)).all();
  if (!results.length) return 0;
  const input = results.map((r) => {
    let store = "";
    try { store = r.url ? new URL(r.url).hostname.replace(/^www\./, "") : ""; } catch {}
    return { id: r.id, name: String(r.title).slice(0, 200), brand: r.brand || "", store };
  });
  const r = await callGemini(env, CATEGORY_PROMPT, [{ text: JSON.stringify({ items: input }) }], CATEGORY_SCHEMA, 20000);
  if (r.error) return 0; // try again next run (rate limit, daily cap)
  const got = new Map((Array.isArray(r.data?.items) ? r.data.items : []).map((x) => [String(x?.id), category(x?.category)]));
  // Only if the name is still the one we sent, so a rename in the meantime gets its own guess.
  const rows = results.map((x) => env.DB.prepare("UPDATE items SET category_auto = ? WHERE id = ? AND title IS ? AND category_auto IS NULL")
    .bind(got.get(x.id) || "other", x.id, x.title));
  await env.DB.batch(rows);
  return rows.length;
}
export function guessCategorySoon(env, ctx, id) {
  const p = guessCategories(env, id).catch((err) => console.error("category guess", err));
  if (ctx?.waitUntil) ctx.waitUntil(p);
}
