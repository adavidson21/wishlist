// Product links: sizes and colors, link preview, currency, Amazon, live prices.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { callGemini } from "../gemini.js";
import { LIMITS, fail, now } from "./core.js";
import { imageLink, link } from "./members.js";

// ---------- sizes and colors from a product link ----------
// Three places, best first: a Shopify store's public product JSON (/products/<handle>.js, which lists every
// option and variant), the page's JSON-LD (ProductGroup.hasVariant, or size/color on the Product), and the
// link's own query (?color=navy&size=M, ?variant=<id> on Shopify).
const SIZE_NAME = /^(size|sizes|taille|talla|shoe size|ring size|waist|length|inseam|fit)$/i;
const COLOR_NAME = /^(colou?r|colou?rs|colorway|shade|finish|pattern|style colou?r)$/i;
const SIZE_PARAM = /^(size|sz|selectedsize|size_code|sizecode|shoesize|dimension_size)$/i;
const COLOR_PARAM = /^(colou?r|colou?r_code|selectedcolou?r|colorway|shade|swatch)$/i;
const tidyOption = (v) => decode(String(v ?? "")).replace(/[_+]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
const uniq = (list) => [...new Map(list.map(tidyOption).filter(Boolean).map((v) => [v.toLowerCase(), v])).values()].slice(0, 40);
const niceParam = (v) => {
  const t = tidyOption(v);
  // Codes like "0001" or "BLK-123" aren't worth showing; words and sizes ("M", "8.5", "32x30") are.
  return /^[0-9]{3,}$/.test(t) || /^[A-Z0-9]{2,}-[A-Z0-9-]{2,}$/.test(t) ? "" : t.charAt(0).toUpperCase() + t.slice(1);
};

// Every JSON object in the page's JSON-LD blocks, breadth first (top-level things before what's nested in them).
// Stores write messy JSON-LD: wrapped in CDATA or HTML comments, raw line breaks inside strings, trailing commas,
// and the product nested under a WebPage's mainEntity. All of those still count.
function parseLd(raw) {
  let t = raw.trim().replace(/^\s*(\/\*\s*)?<!\[CDATA\[(\s*\*\/)?|(\/\*\s*)?\]\]>(\s*\*\/)?\s*$/g, "").replace(/^\s*<!--|-->\s*$/g, "").trim();
  try { return JSON.parse(t); } catch {}
  t = t.replace(/[\u0000-\u001f]+/g, " ").replace(/,\s*([}\]])/g, "$1");
  try { return JSON.parse(t); } catch { return null; }
}
const LD_NEST = ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "item", "about", "subjectOf"];
function* ldNodes(html) {
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const queue = [parseLd(m[1])];
    let seen = 0;
    while (queue.length && seen++ < 2000) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) { queue.push(...node); continue; }
      yield node;
      // Only where stores put the page's product, not variants, reviews or "similar products".
      for (const k of LD_NEST) if (node[k] && typeof node[k] === "object") queue.push(node[k]);
    }
  }
}
const ldType = (node) => [].concat(node["@type"] || []).join(" ");

function optionsFromJsonLd(html) {
  const sizes = [], colors = [];
  let size = "", color = "";
  for (const node of ldNodes(html)) {
    const type = ldType(node);
    if (!/Product/i.test(type)) continue;
    for (const v of [].concat(node.hasVariant || [])) {
      if (v?.size) sizes.push(typeof v.size === "object" ? v.size.name : v.size);
      if (v?.color) colors.push(v.color);
    }
    if (!/ProductGroup/i.test(type)) {
      if (node.size && !size) size = typeof node.size === "object" ? node.size.name : node.size;
      if (node.color && !color) color = node.color;
    }
  }
  return { sizes: uniq(sizes), colors: uniq(colors), size: tidyOption(size), color: tidyOption(color) };
}

async function optionsFromShopify(url, html) {
  const handle = url.pathname.match(/\/products\/([^/?#]+)/)?.[1];
  if (!handle || (html && !/shopify/i.test(html))) return null;
  try {
    const res = await safeFetch(`${url.origin}/products/${handle}.js`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(4000) });
    if (!res) return null;
    if (!res.ok || !/json/i.test(res.headers.get("content-type") || "")) { res.body?.cancel().catch(() => {}); return null; }
    const p = JSON.parse(await readCapped(res, 2_000_000));
    const opts = Array.isArray(p.options) ? p.options : [];
    const at = (re) => opts.findIndex((o) => re.test(String(typeof o === "object" ? o.name : o).trim()));
    const si = at(SIZE_NAME), ci = at(COLOR_NAME);
    const values = (i) => (i < 0 ? [] : uniq([].concat(opts[i]?.values || (p.variants || []).map((v) => v[`option${i + 1}`]))));
    const vid = url.searchParams.get("variant");
    const chosen = vid ? (p.variants || []).find((v) => String(v.id) === vid) : null;
    // Every other choice the store offers (Storage, Scent, Style), except Shopify's placeholder "Title" option.
    const more = opts.map((o, i) => ({ i, name: tidyOption(typeof o === "object" ? o.name : o) }))
      .filter(({ i, name }) => i !== si && i !== ci && name && !/^title$/i.test(name))
      .map(({ i, name }) => ({ name: name.slice(0, 24), values: values(i), value: chosen ? tidyOption(chosen[`option${i + 1}`]) : "" }))
      .filter((o) => o.values.length > 1 || o.value);
    return {
      sizes: values(si), colors: values(ci), more,
      size: chosen && si >= 0 ? tidyOption(chosen[`option${si + 1}`]) : "",
      color: chosen && ci >= 0 ? tidyOption(chosen[`option${ci + 1}`]) : "",
      title: p.title ? decode(p.title) : null,
      brand: p.vendor ? decode(p.vendor) : null,
      price: chosen ? toPrice(chosen.price / 100) : toPrice((p.price ?? p.price_min) / 100),
      image: p.featured_image ? (String(p.featured_image).startsWith("//") ? `https:${p.featured_image}` : p.featured_image) : null,
    };
  } catch {
    return null;
  }
}

function optionsFromQuery(url) {
  let size = "", color = "";
  for (const [k, v] of url.searchParams) {
    if (!size && SIZE_PARAM.test(k)) size = niceParam(v);
    if (!color && COLOR_PARAM.test(k)) color = niceParam(v);
  }
  return { size, color };
}

// Everything we can tell about sizes and colors. Lists are what the store offers; size/color is what the link picked.
async function linkOptions(url, html) {
  const shop = await optionsFromShopify(url, html);
  const ld = html ? optionsFromJsonLd(html) : { sizes: [], colors: [], size: "", color: "" };
  const q = optionsFromQuery(url);
  return {
    shop,
    sizes: shop?.sizes.length ? shop.sizes : ld.sizes,
    colors: shop?.colors.length ? shop.colors : ld.colors,
    more: shop?.more || [],
    size: shop?.size || ld.size || q.size,
    color: shop?.color || ld.color || q.color,
  };
}

// ---------- link preview (autofill a wish from a URL) ----------

export const decode = (s) =>
  String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(ndash|mdash);/g, "-").replace(/&(rsquo|lsquo);/g, "'").replace(/&(ldquo|rdquo);/g, '"')
    .replace(/&(trade|reg|copy);/g, "").replace(/&hellip;/g, "...")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

export function meta(html, ...names) {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${n}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0];
    const c = tag?.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const content = c?.[1] ?? c?.[2];
    if (content?.trim()) return decode(content);
  }
  return null;
}

export const toPrice = (v) => {
  if (v === null || v === undefined || v === "") return null;
  let n;
  if (typeof v === "number") n = v;
  else {
    const m = String(v).match(/\d[\d.,]*/);
    if (!m) return null;
    let t = m[0].replace(/[.,]$/, "");
    // 1.299,00 or 12,50: a comma before the last two digits is the decimal point.
    if (/,\d{2}$/.test(t) && !/\.\d{2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
    n = parseFloat(t);
  }
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
};

// ---------- currency: everything is shown in US dollars ----------
// A store's own currency comes from JSON-LD (priceCurrency), price meta tags, or Shopify's page setup. Other
// currencies are converted with the day's ECB rate (Frankfurter, free, no key, cached a day) and marked as a
// guess, since rates move and stores price each country differently.
const CUR_SIGNS = { "$": "USD", "US$": "USD", "£": "GBP", "€": "EUR", "C$": "CAD", "CA$": "CAD", "A$": "AUD", "AU$": "AUD", "¥": "JPY" };
function currencyCode(v) {
  const t = String(v || "").trim();
  if (!t) return null;
  if (CUR_SIGNS[t]) return CUR_SIGNS[t];
  return /^[A-Za-z]{3}$/.test(t) ? t.toUpperCase() : null;
}
export function pageCurrency(html, ld) {
  if (!html) return null;
  return currencyCode(ld?.currency)
    || currencyCode(meta(html, "product:price:currency", "og:price:currency", "priceCurrency"))
    || currencyCode(html.match(/Shopify\.currency\s*=\s*\{[^}]*"active"\s*:\s*"([A-Za-z]{3})"/)?.[1]);
}
// Shopify's product .js prices are in the currency the store shows us; /cart.js says which one.
async function shopifyCurrency(url, html) {
  const fromPage = pageCurrency(html, null);
  if (fromPage) return fromPage;
  try {
    const res = await safeFetch(`${url.origin}/cart.js`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3000) });
    if (!res?.ok) { res?.body?.cancel().catch(() => {}); return null; }
    return currencyCode(JSON.parse(await readCapped(res, 100_000))?.currency);
  } catch { return null; }
}
const FX_TTL = 24 * 3600;
async function usdRate(cur) {
  const key = new Request(`https://fx.wishlist.invalid/${cur}`);
  try { const hit = await caches.default.match(key); if (hit) return Number(await hit.text()) || null; } catch {}
  let rate = null;
  for (const u of [`https://api.frankfurter.dev/v1/latest?base=${cur}&symbols=USD`, `https://api.frankfurter.app/latest?from=${cur}&to=USD`]) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(3000) });
      if (r.ok) rate = Number((await r.json())?.rates?.USD) || null;
    } catch {}
    if (rate) break;
  }
  if (rate) { try { await caches.default.put(key, new Response(String(rate), { headers: { "cache-control": `max-age=${FX_TTL}` } })); } catch {} }
  else console.log(`fx ${cur} unavailable`);
  return rate;
}
// A store price in US dollars. No currency means dollars. A currency we can't convert gives no price.
export async function inUsd(price, currency) {
  const cur = currencyCode(currency);
  if (price == null || !cur || cur === "USD") return { price, guess: false };
  const rate = await usdRate(cur);
  return rate ? { price: Math.round(price * rate * 100) / 100, guess: true, from: cur } : { price: null, guess: false };
}

// Finds a schema.org Product in JSON-LD blocks (most stores include one). The first one with a name wins.
// Price: the first offer (or variant offer) with a real price, including prices tucked in priceSpecification.
const offerPrice = (o) => o && typeof o === "object"
  ? toPrice(o.price) ?? toPrice(o.lowPrice) ?? [].concat(o.priceSpecification || []).map((p) => toPrice(p?.price)).find((p) => p != null) ?? null
  : null;
export function jsonLdProduct(html) {
  let unnamed = null;
  for (const node of ldNodes(html)) {
    if (!/Product/i.test(ldType(node))) continue;
    const offers = [].concat(node.offers || [], ...[].concat(node.hasVariant || []).map((v) => [].concat(v?.offers || [])));
    const flat = offers.flatMap((o) => [o, ...[].concat(o?.offers || [])]);
    const priced = flat.find((o) => offerPrice(o) != null);
    const price = priced ? offerPrice(priced) : null;
    const spec = priced && [].concat(priced.priceSpecification || []).find((x) => x?.priceCurrency);
    const currency = priced ? String(priced.priceCurrency || spec?.priceCurrency || "").trim() || null : null;
    const img = [].concat(node.image || [])[0];
    const image = typeof img === "string" ? img : img?.url || img?.contentUrl || null;
    const avail = String(flat.map((o) => o?.availability).find(Boolean) || "");
    const inStock = /InStock|LimitedAvailability|OnlineOnly|PreOrder|InStoreOnly/i.test(avail) ? true : /OutOfStock|SoldOut|Discontinued/i.test(avail) ? false : null;
    const b = [].concat(node.brand || node.manufacturer || [])[0];
    const brand = typeof b === "string" ? decode(b) : b?.name ? decode(b.name) : null;
    const name = typeof node.name === "string" ? decode(node.name) : null;
    // The regular price a marked-down offer shows crossed out (schema.org StrikethroughPrice or ListPrice).
    const was = flat.flatMap((o) => [].concat(o?.priceSpecification || []))
      .filter((x) => /Strikethrough|ListPrice|MSRP|SRP/i.test(String(x?.priceType || ""))).map((x) => toPrice(x?.price)).find((x) => x != null) ?? null;
    const out = { title: name || null, price, currency, image, inStock, brand, was };
    if (name) return unnamed && out.price == null ? { ...out, price: unnamed.price, currency: unnamed.currency, image: out.image || unnamed.image }
      : unnamed ? { ...out, image: out.image || unnamed.image } : out;
    unnamed ||= out;
  }
  return unnamed || {};
}

function cleanTitle(title, host, siteName) {
  if (!title) return null;
  let t = title.replace(/^Amazon\.com\s*:\s*/i, "");
  if (/amazon\./i.test(host)) t = t.replace(/\s+:\s+[^:]*$/, ""); // Amazon appends " : Category"
  // Drop a trailing " | Store" / " - Store" when it names the store (by site name or domain).
  const label = host.replace(/^www\./, "").split(".")[0].toLowerCase();
  const m = t.match(/^(.*\S)\s+[|\-–—:]\s+([^|\-–—:]{2,40})$/);
  if (m) {
    const suffix = m[2].toLowerCase().replace(/[^a-z0-9]/g, "");
    const site = (siteName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (suffix && (suffix === site || (suffix.length >= 4 && site.includes(suffix)) || label.includes(suffix) || suffix.includes(label))) t = m[1];
  }
  return t.slice(0, LIMITS.title).trim() || null;
}

// Last resort when a store blocks us: turn the URL slug into a name ("/Cozy-Slippers/dp/..." -> "Cozy Slippers").
function titleFromPath(u) {
  const parts = u.pathname.split("/").filter((p) => p && !/^(dp|p|product|products|ip|gp|item|itm|s)$/i.test(p) && !/^(?=.*\d)[a-z0-9]{8,}$/i.test(p));
  const slug = parts.sort((a, b) => b.length - a.length)[0];
  if (!slug || slug.length < 6 || /^\d+$/.test(slug)) return null;
  const words = decodeURIComponent(slug).replace(/\.\w+$/, "").replace(/[-_+]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Outbound fetches (store pages, product photos) only go to ordinary public websites: http(s) on the normal
// ports, a real domain name (no IP addresses, localhost or internal names) and no passwords in the link.
// Stops anyone using Hints as a proxy to poke at other servers.
function fetchable(u) {
  try {
    const x = u instanceof URL ? u : new URL(u);
    if (x.protocol !== "https:" && x.protocol !== "http:") return false;
    if (x.port && x.port !== "80" && x.port !== "443") return false;
    if (x.username || x.password) return false;
    const h = x.hostname.toLowerCase().replace(/\.$/, "");
    if (!h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h)) return false;
    return !/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|test|invalid|example|arpa)$/.test(h);
  } catch {
    return false;
  }
}

// Reads at most `max` characters of a response body, then stops downloading (a huge page can't eat the Worker's memory).
async function readCapped(res, max) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const dec = new TextDecoder();
  let out = "";
  try {
    while (out.length < max) {
      const { done, value } = await reader.read();
      if (done) break;
      out += dec.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return out.slice(0, max);
}

// fetch() that follows up to 5 redirects itself, checking every hop with fetchable(). Null if a hop isn't allowed.
// The answer carries finalUrl: where the last redirect landed.
/** @returns {Promise<(Response & { finalUrl: URL }) | null>} */
async function safeFetch(url, init = {}, hops = 5) {
  let u = url instanceof URL ? url : new URL(url);
  for (let i = 0; i <= hops; i++) {
    if (!fetchable(u)) return null;
    const res = await fetch(u.toString(), { ...init, redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) return /** @type {any} */ (Object.defineProperty(res, "finalUrl", { value: u }));
    res.body?.cancel().catch(() => {});
    u = new URL(loc, u);
  }
  return null;
}

// Fetches a page like a browser would. Returns the final URL after redirects and the HTML ("" if blocked or not HTML).
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
export async function readPage(url, timeoutMs = 6000) {
  let html = "", finalUrl = url, status = 0;
  try {
    const res = await safeFetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent": BROWSER_UA,
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    if (res) {
      status = res.status;
      finalUrl = res.finalUrl;
      if (res.ok && /html/i.test(res.headers.get("content-type") || "")) html = await readCapped(res, 1_500_000);
      else res.body?.cancel().catch(() => {});
    }
  } catch {
    // Unreachable or slow: html stays empty.
  }
  return { html, finalUrl, status };
}

export const BOT_PAGE = /robot check|robot or human|security check|security verification|are you a (robot|human)|captcha|access denied|just a moment|attention required|pardon our interruption|verify you are human|page not found|sorry! something went wrong|^amazon\.com$/i;

// Tracking junk that changes nothing about the product. Variant, size, color and sku parameters stay.
const TRACKING = /^(utm_\w+|gclid|gclsrc|gbraid|wbraid|dclid|fbclid|msclkid|mc_[ce]id|igshid|si|ref|ref_|refRID|_encoding|psc|pd_rd_\w+|pf_rd_\w+|content-id|crid|sprefix|qid|sr|keywords|dib|dib_tag|tag|linkCode|linkId|ascsubtag|th|smid|spLa|campaign|cmpid|cid|clickid|irclickid|irgwc|affid|afsrc|ranMID|ranEAID|ranSiteID|sharedid|share_id|epik|_branch_\w+|ga_\w+|clkid|athbdg|athcpid|athpgid|athznid|athieid|athena|adgrpid|hv\w+|lnk|intsrc|cm_\w+|srsltid|nci|cjevent|sscid|aff_\w+|source|src|from)$/i;
// Cleans a product link: drops tracking parameters and trims Amazon links to /dp/ASIN.
function cleanLink(u) {
  const out = new URL(u);
  out.hash = "";
  for (const k of [...out.searchParams.keys()]) if (TRACKING.test(k)) out.searchParams.delete(k);
  const asin = amazonAsin(out);
  if (asin) return `https://${out.hostname}/dp/${asin}`;
  return out.toString().replace(/\?$/, "");
}

// ---------- Amazon ----------
// Amazon blocks most requests from cloud servers, so its pages usually can't be read. These helpers get what we
// can without the page: the real product link behind a share link, its ASIN, and the main photo.
const isAmazon = (u) => /(^|\.)amazon\.[a-z.]+$/i.test(u.hostname);
export const amazonAsin = (u) => (isAmazon(u) ? u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase() || null : null);
// Short links from the Amazon app's Share button (a.co/d/..., amzn.to/...).
const SHORT_LINK = /^(www\.)?(a\.co|amzn\.to|amzn\.eu|amzn\.asia|amzn\.com)$/i;
// Follows a share link's redirects until it reaches an Amazon product page. Returns the link unchanged if it
// isn't a share link or the redirects don't lead anywhere useful.
async function resolveShortLink(u) {
  if (!SHORT_LINK.test(u.hostname)) return u;
  let cur = u;
  try {
    for (let i = 0; i < 5 && fetchable(cur); i++) {
      const res = await fetch(cur.toString(), { redirect: "manual", signal: AbortSignal.timeout(4000), headers: { "user-agent": BROWSER_UA } });
      res.body?.cancel().catch(() => {});
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!loc) break;
      cur = new URL(loc, cur);
      if (amazonAsin(cur)) return cur;
    }
  } catch {}
  return amazonAsin(cur) ? cur : u;
}
// Amazon's main product photo by ASIN, from the image links Amazon gives affiliate widgets. Both return a tiny
// placeholder when there's no photo, so anything under 1 KB doesn't count.
export async function amazonImage(asin) {
  const tries = [
    `https://ws-na.amazon-adsystem.com/widgets/q?_encoding=UTF8&ASIN=${asin}&Format=_SL500_&ID=AsinImage&MarketPlace=US&ServiceVersion=20070822&WS=1`,
    `https://m.media-amazon.com/images/P/${asin}.01._SCLZZZZZZZ_.jpg`,
  ];
  for (const u of tries) {
    try {
      const res = await safeFetch(u, { signal: AbortSignal.timeout(4000) });
      if (!res) continue;
      if (!res.ok || !/^image\//i.test(res.headers.get("content-type") || "")) { res.body?.cancel().catch(() => {}); continue; }
      const size = (await res.arrayBuffer()).byteLength;
      if (size >= 1024) return imageLink(res.finalUrl.toString());
    } catch {}
  }
  return null;
}

// Previews are cached for a day per link (Cloudflare's edge cache, nothing stored in D1), so the same link
// fills in the same way for everyone and a second Fill tap doesn't call Gemini again.
const PREVIEW_TTL = 86400;
const previewKey = (u) => new Request(`https://preview-cache.wishlist.invalid/${encodeURIComponent(u)}`);
export async function cachedPreview(u) {
  try { const hit = await caches.default.match(previewKey(u)); return hit ? await hit.json() : null; } catch { return null; }
}
export async function cachePreview(u, data) {
  try { await caches.default.put(previewKey(u), new Response(JSON.stringify(data), { headers: { "content-type": "application/json", "cache-control": `max-age=${PREVIEW_TTL}` } })); } catch {}
}

// Words in the link that describe the product ("stanley-quencher-tumbler" -> stanley, quencher, tumbler).
const STOP_WORDS = new Set("the and for with from your this that www com http https html htm product products item items shop store page dp ip p".split(" "));
function linkWords(u) {
  const words = decodeURIComponent(u.pathname).toLowerCase().split(/[^a-z0-9]+/);
  // Skip short words, filler, plain numbers and id-like tokens (letters mixed with digits, like B0BSHF7WHW).
  return new Set(words.filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/\d/.test(w)));
}
// A looked-up name must share a word with a descriptive link; links with no words (Amazon /dp/ASIN) pass.
function matchesLink(title, u) {
  const words = linkWords(u);
  if (words.size < 2) return true;
  const t = title.toLowerCase();
  return [...words].some((w) => t.includes(w) || (w.length > 4 && t.includes(w.slice(0, -1))));
}

// When a store blocks us (many big ones block requests from cloud servers), ask Gemini to look the link up
// through Google instead. It only reports what it found on that page or in search; the photo URL is checked
// to really be an image before we use it.
const LINK_PROMPT = `Someone pasted a product link into a gift wish list, and our server couldn't read the page.
Open the URL (use Google Search if you can't open it) and report the product on that exact page:
- found: false if you can't tell which product the link is for. Never invent or guess a product.
- title: the product's name as a shopper would say it, brand first when known, under 80 characters
- price: what the store charges for it right now as a number, in the store's own currency (the sale price if it's
  on sale, never a "was", "comparable value" or list price), or null if you can't tell
- currency: the 3-letter code of that price's currency (USD, GBP, EUR...), or "" if unsure
- image: the URL of the main product photo exactly as it appears on the page or in search results (an image file,
  usually on the store's image server), or "" if you didn't see one. Never build or guess a URL.
- in_stock: true if that store currently shows it available to buy new, false if sold out or unavailable, null if unclear.
- sizes, colors: the size and color choices that page offers (as written there), or empty lists if none.
- size, color: the size and color this exact link has selected (for example from the URL), or "" if none.
- other_options: any other choices that page offers besides size and color (for example "Storage", "Scent", "Style",
  "Flavor"), each with its name, the choices as written there, and the one this link has selected ("" if none). Empty if none.
- brand: the brand that makes the product (for example "Nike" or "Zara"), not the store selling it unless they're the same, or "" if unclear.`;
const LINK_SCHEMA = {
  type: "object",
  properties: {
    found: { type: "boolean" },
    title: { type: "string" },
    price: { type: "number", nullable: true },
    currency: { type: "string" },
    image: { type: "string" },
    in_stock: { type: "boolean", nullable: true },
    sizes: { type: "array", items: { type: "string" } },
    colors: { type: "array", items: { type: "string" } },
    size: { type: "string" },
    color: { type: "string" },
    other_options: { type: "array", items: { type: "object", properties: { name: { type: "string" }, values: { type: "array", items: { type: "string" } }, selected: { type: "string" } }, required: ["name", "values", "selected"] } },
    brand: { type: "string" },
  },
  required: ["found", "title", "price", "image", "in_stock", "sizes", "colors", "size", "color", "brand"],
};
export async function isImage(u) {
  try {
    const res = await safeFetch(u, { headers: { range: "bytes=0-2047" }, signal: AbortSignal.timeout(4000) });
    if (!res) return false;
    res.body?.cancel().catch(() => {});
    return res.ok && /^image\//i.test(res.headers.get("content-type") || "");
  } catch {
    return false;
  }
}
// True when Gemini's url_context tool really loaded this link (same host), not just a Google search about it.
function openedPage(meta, url) {
  const list = [].concat(meta?.urlMetadata || meta?.url_metadata || []);
  let host;
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { return false; }
  return list.some((m) => {
    const status = String(m?.urlRetrievalStatus || m?.url_retrieval_status || "");
    let h = "";
    try { h = new URL(m?.retrievedUrl || m?.retrieved_url || "").hostname.replace(/^www\./, ""); } catch {}
    return /SUCCESS/i.test(status) && (h === host || h.endsWith("." + host) || host.endsWith("." + h));
  });
}

// Shopify stores answer /products/<handle>.js with exact prices (in cents) and stock per variant.
// Much more reliable than the page, and works on stores whose pages we can't read.
async function shopifyProduct(url) {
  const m = url.pathname.match(/^(.*\/products\/[^/.]+)\/?$/);
  if (!m) return null;
  try {
    const res = await safeFetch(new URL(`${m[1]}.js`, url.origin), {
      signal: AbortSignal.timeout(4000), headers: { "user-agent": BROWSER_UA, accept: "application/json" } });
    if (!res?.ok || !/json|javascript/i.test(res.headers.get("content-type") || "")) { res?.body?.cancel().catch(() => {}); return null; }
    const p = JSON.parse(await readCapped(res, 500_000));
    if (!p || !Array.isArray(p.variants)) return null;
    const want = url.searchParams.get("variant");
    const v = (want && p.variants.find((x) => String(x.id) === want)) || (p.variants.length === 1 ? p.variants[0] : null);
    // No variant picked and the variants cost different amounts: we can't tell which price they meant.
    const prices = new Set(p.variants.map((x) => x.price));
    const cents = Number(v ? v.price : prices.size === 1 ? p.price : NaN);
    // The store's regular price when this one is marked down (Shopify's "compare at" price), for the sale badge.
    const olds = new Set(p.variants.map((x) => x.compare_at_price));
    const was = Number(v ? v.compare_at_price : olds.size === 1 ? p.variants[0].compare_at_price : NaN);
    return {
      price: Number.isFinite(cents) && cents > 0 ? Math.round(cents) / 100 : null,
      was: Number.isFinite(was) && was > 0 ? Math.round(was) / 100 : null,
      inStock: typeof (v ? v.available : p.available) === "boolean" ? (v ? v.available : p.available) : null,
    };
  } catch { return null; }
}

// hints: words that came with the link (share text, the link's own words). Only used to help find the product.
export async function lookupLink(env, url, hints = []) {
  if (!env.GEMINI_API_KEY) return null;
  let msg = url;
  const asin = amazonAsin(new URL(url));
  if (asin) msg += `\nThis is an Amazon product. Its ASIN (Amazon's product ID) is ${asin}. Amazon pages often can't be opened, so search Google for "${asin}" and use the result for this exact ASIN.`;
  const extra = hints.filter(Boolean);
  if (extra.length) msg += `\nWords that came with the link (may help you find it, may be incomplete): ${extra.join(" / ")}`;
  const parts = [{ text: msg }];
  // URL context lets Gemini open the page itself; if this model doesn't offer it, search alone still helps.
  let r = await callGemini(env, LINK_PROMPT, parts, LINK_SCHEMA, 25000, undefined, [{ url_context: {} }, { google_search: {} }]);
  if (r.error && r.status === 400) r = await callGemini(env, LINK_PROMPT, parts, LINK_SCHEMA, 25000, undefined, [{ google_search: {} }]);
  const d = r.data;
  if (!d?.found || !d.title?.trim()) return null;
  const opened = openedPage(r.urlContext, url);
  let image = imageLink(d.image?.trim() || "");
  if (image && !(await isImage(image))) image = null;
  return { opened, title: decode(d.title).slice(0, LIMITS.title), price: toPrice(d.price), currency: currencyCode(d.currency), image, inStock: typeof d.in_stock === "boolean" ? d.in_stock : null,
    sizes: uniq(Array.isArray(d.sizes) ? d.sizes : []), colors: uniq(Array.isArray(d.colors) ? d.colors : []), size: tidyOption(d.size), color: tidyOption(d.color), brand: tidyBrand(d.brand),
    more: moreOptions(d.other_options) };
}
// Other choices from the lookup, tidied like the store's own: a name, its choices, and the one picked.
function moreOptions(list) {
  return (Array.isArray(list) ? list : []).map((o) => ({ name: tidyOption(o?.name).slice(0, 24), values: uniq(Array.isArray(o?.values) ? o.values : []), value: tidyOption(o?.selected) }))
    .filter((o) => o.name && !SIZE_NAME.test(o.name) && !COLOR_NAME.test(o.name) && (o.values.length > 1 || o.value)).slice(0, 4);
}
// A brand name worth showing: trimmed, not a placeholder, short enough for the label.
function tidyBrand(v) {
  const t = decode(v).replace(/\s+/g, " ").trim();
  return !t || t.length > LIMITS.brand || /^(n\/?a|none|unknown|generic|unbranded|null|undefined)$/i.test(t) ? "" : t;
}

// ---------- live prices: what a linked store charges right now ----------
// Checked when someone opens a list, at most every 12 hours per link (shared through Cloudflare's edge cache,
// nothing stored in D1). Reads the store page; Gemini only for stores that block us. Misses are cached for
// 6 hours so a blocked store isn't looked up on every visit.
// Amazon's stock status, read only from the availability box by the Buy button. The rest of the page carries
// "Currently unavailable" and hidden out-of-stock boxes for other sizes and colors even when this one is in stock,
// so matching the whole page marked in-stock items as out. Unknown (null) unless the page clearly says.
function amazonStock(html) {
  const box = html.match(/id=["']availability["'][^>]*>([\s\S]{0,2000}?)<\/div>/i)?.[1] || "";
  const text = decode(box.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  if (/out of stock|currently unavailable|no longer available/i.test(text)) return false;
  if (/in stock|ships|arrives|available|pre-?order|usually/i.test(text)) return true;
  if (/id=["'](add-to-cart-button|buy-now-button)["']/i.test(html)) return true;
  return null;
}
const LIVE_TTL = 12 * 3600, LIVE_MISS_TTL = 6 * 3600;
// v5: drops cached answers from before Amazon stock was read from the availability box only.
// v6: answers also carry the store's regular price when the item is on sale.
const liveKey = (u) => new Request(`https://live-price.wishlist.invalid/v6/${encodeURIComponent(u)}`);
// The saved live price for a link, without reading anything (null when there isn't one yet). Short links
// (a.co/...) need a request to resolve, so they count as not saved.
export async function savedLivePrice(rawUrl) {
  try {
    const u = new URL(link(rawUrl));
    if (SHORT_LINK.test(u.hostname)) return null;
    const clean = cleanLink(u);
    if (!clean) return null;
    const hit = await caches.default.match(liveKey(clean));
    return hit ? await hit.json() : null;
  } catch { return null; }
}
export async function livePrice(env, rawUrl, { ai = true } = {}) {
  let clean;
  try { clean = cleanLink(await resolveShortLink(new URL(link(rawUrl)))); } catch { return null; }
  if (!clean) return null;
  try { const hit = await caches.default.match(liveKey(clean)); if (hit) return await hit.json(); } catch {}
  const url = new URL(clean);
  const site = url.hostname.replace(/^www\./, "");
  let price = null, inStock = null, via = "page", currency = null, guess = false, was = null;
  const shop = await shopifyProduct(url);
  if (shop && (shop.price != null || shop.inStock !== null)) {
    price = shop.price; inStock = shop.inStock; was = shop.was; via = "shopify";
    if (price != null) currency = await shopifyCurrency(url, "");
  }
  const { html } = via === "shopify" ? { html: "" } : await readPage(url, 5000);
  if (html && !BOT_PAGE.test(decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || "")) {
    const ld = jsonLdProduct(html);
    currency = pageCurrency(html, ld);
    price = ld.price
      ?? toPrice(meta(html, "product:price:amount", "og:price:amount", "price"))
      ?? toPrice(html.match(/class=["']a-offscreen["'][^>]*>\s*\$?([\d,.]+)/i)?.[1]); // Amazon
    inStock = ld.inStock ?? null;
    // Regular price while on sale: JSON-LD, then sale meta tags, then Amazon's crossed-out "List Price".
    was = ld.was
      ?? toPrice(meta(html, "product:original_price:amount", "og:price:standard_amount"))
      ?? toPrice(html.match(/data-a-strike=["']true["'][^>]*>\s*<span class=["']a-offscreen["'][^>]*>\s*\$?([\d,.]+)/i)?.[1]);
    const availMeta = meta(html, "product:availability", "og:availability", "availability");
    if (inStock === null && availMeta) inStock = /out|sold|unavailable|discontinued/i.test(availMeta) ? false : /in ?stock|available|preorder/i.test(availMeta) ? true : null;
    if (inStock === null && /(^|\.)amazon\./i.test(site)) inStock = amazonStock(html);
  }
  if (price == null && inStock === null && ai) {
    const found = await lookupLink(env, clean).catch(() => null);
    // Gemini's price only counts when it really opened the page. From Google Search alone it has been wrong
    // (a $129 Coach bag came back as $275), so then only its stock status is used.
    if (found && matchesLink(found.title, url)) {
      inStock = found.inStock;
      if (found.opened) { price = found.price; currency = found.currency; via = "ai-page"; } else via = "search";
    }
  }
  // On sale only when the regular price is higher, and not absurdly so (a misread or an unrelated number).
  const ratio = price != null && was != null && was > price && was < price * 4 ? was / price : null;
  ({ price, guess } = await inUsd(price, currency));
  const out = { price, inStock, site, via, guess, was: ratio && price != null ? Math.round(price * ratio * 100) / 100 : null, checkedAt: now() };
  const hit = price != null || inStock !== null;
  try {
    await caches.default.put(liveKey(clean), new Response(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": `max-age=${hit ? LIVE_TTL : LIVE_MISS_TTL}` } }));
  } catch {}
  console.log(`live ${site} -> ${via}${price != null ? ` $${price}${guess ? ` (from ${currency})` : ""}` : ""}${inStock === false ? " out" : inStock ? " in" : ""}`);
  return out;
}

// ai: when the store blocks us, look it up with Gemini (only for the Fill button, not background lookups).
// hint: words shared along with the link ("Check out X! https://..."), used to help the lookup.
export async function previewLink(env, rawUrl, { ai = false, hint = "" } = {}) {
  // Share links (a.co/d/...) become the real product link first, and the link's words are read before
  // cleaning trims Amazon links down to /dp/ASIN.
  const full = await resolveShortLink(new URL(link(rawUrl) || fail(400, "Paste a link first.")));
  const slugGuess = titleFromPath(full);
  const clean = cleanLink(full);
  const url = new URL(clean);
  const asin = amazonAsin(url);
  if (ai) {
    const hit = await cachedPreview(clean);
    if (hit && hit.price != null) return { ...hit, clean, cached: true };
  }
  const { html, finalUrl, status } = await readPage(url);

  let title = null, price = null, siteName = null, image = null, brand = null, currency = null;
  if (html) {
    siteName = meta(html, "og:site_name");
    const ld = jsonLdProduct(html);
    currency = pageCurrency(html, ld);
    brand = ld.brand || meta(html, "product:brand", "og:brand", "brand")
      || decode(html.match(/id=["']bylineInfo["'][^>]*>([\s\S]*?)<\/a>/i)?.[1]).replace(/^(visit the|brand:)\s*/i, "").replace(/\s+store$/i, ""); // Amazon
    title = ld.title
      || decode(html.match(/id=["']productTitle["'][^>]*>([\s\S]*?)</i)?.[1]) // Amazon
      || meta(html, "og:title", "twitter:title")
      || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
    price = ld.price
      ?? toPrice(meta(html, "product:price:amount", "og:price:amount", "price", "twitter:data1"))
      ?? toPrice(html.match(/class=["']a-offscreen["'][^>]*>\s*\$?([\d,.]+)/i)?.[1]); // Amazon
    image = ld.image
      || meta(html, "og:image:secure_url", "og:image", "twitter:image", "twitter:image:src", "image")
      || decode(html.match(/id=["']landingImage["'][^>]*data-old-hires=["']([^"']+)["']/i)?.[1]) // Amazon
      || decode(html.match(/id=["']landingImage["'][^>]*src=["']([^"']+)["']/i)?.[1]);
    // Captcha and bot-check pages have useless titles.
    if (BOT_PAGE.test(title || "")) title = null;
  }

  title = cleanTitle(title, finalUrl.hostname, siteName);
  // Last resort for the name: the link's words. The app says it's a guess.
  const guess = !title ? slugGuess || titleFromPath(finalUrl) || titleFromPath(url) : null;
  // Same rule as before the lookup existed: keep the page's photo whenever we have any name for it.
  let imageUrl = null;
  if (image && (title || guess)) {
    try { imageUrl = imageLink(new URL(image, finalUrl).toString()); } catch {}
  }
  const site = url.hostname.replace(/^www\./, "");
  const opts = await linkOptions(url, html);
  // A Shopify store's product JSON is often readable even when the page isn't.
  if (!title && opts.shop?.title) title = cleanTitle(opts.shop.title, url.hostname, siteName);
  if (!brand && opts.shop?.brand) brand = opts.shop.brand;
  if (price == null && opts.shop?.price != null) { price = opts.shop.price; currency = await shopifyCurrency(url, html); }
  // Prices are shown in dollars; another currency is converted and flagged as an estimate.
  const conv = await inUsd(price, currency);
  price = conv.price;
  if (!imageUrl && opts.shop?.image && title) imageUrl = imageLink(opts.shop.image);
  let out = { url: finalUrl.toString(), title: title || guess, price, priceGuess: conv.guess, image: imageUrl, site, found: !!title, guessed: !title && !!guess,
    sizes: opts.sizes, colors: opts.colors, size: opts.size, color: opts.color, more: opts.more, brand: tidyBrand(brand) };
  // The page gave us no name, photo or price (blocked, a bot check, or an empty shell): look it up. The page's own
  // details win; the lookup only fills what's missing.
  if (ai && (!title || !imageUrl || out.price == null)) {
    const found = await lookupLink(env, clean, [hint, slugGuess]).catch(() => null);
    if (found && (title || matchesLink(found.title, url))) {
      // Gemini's price is only an estimate unless it really opened the page (and even then if it's another currency).
      let fp = { price: null, guess: false };
      if (price == null && found.price != null) {
        fp = await inUsd(found.price, found.currency);
        if (!found.opened) fp.guess = true;
      }
      out = { ...out, title: title || found.title, price: price ?? fp.price, priceGuess: price != null ? out.priceGuess : fp.guess, image: imageUrl || found.image, found: true, guessed: false, via: "search",
        sizes: out.sizes.length ? out.sizes : found.sizes, colors: out.colors.length ? out.colors : found.colors,
        size: out.size || found.size, color: out.color || found.color, more: out.more.length ? out.more : found.more, brand: out.brand || found.brand };
    }
  }
  // Amazon photo straight from its ASIN when neither the page nor the lookup gave one.
  if (asin && !out.image && (out.title || hint)) {
    out.image = await amazonImage(asin);
    if (out.image) out.imageVia = "asin";
  }
  console.log(`preview ${site} http=${status} page=${title ? "name" : html ? "noname" : "blocked"}${imageUrl ? "+photo" : ""} -> ${out.via || (out.guessed ? "guess" : "page")}${out.image ? " photo" : ""}${out.price != null ? " price" : ""}`);
  if (ai && out.found) await cachePreview(clean, out);
  return { ...out, clean };
}
