// Reads what a store page says about its product: name, price, photo, brand and stock. Pure functions on the page's HTML,
// no network (src/lib/products.js fetches the page and decides what to do with it).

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
    // 1.299 is a thousand and something where dots split thousands. Three decimals ending in 0 (29.990) stay decimals.
    else if (/^\d{1,3}(\.\d{3})+$/.test(t) && !/^\d+\.\d\d0$/.test(t)) t = t.replace(/\./g, "");
    else t = t.replace(/,/g, "");
    n = parseFloat(t);
  }
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
};

// ---------- JSON-LD: the product data most stores put in the page ----------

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
export function* ldNodes(html, nest = LD_NEST) {
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const queue = [parseLd(m[1])];
    let seen = 0;
    while (queue.length && seen++ < 2000) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) { queue.push(...node); continue; }
      yield node;
      // Only where stores put the page's product, not variants, reviews or "similar products".
      for (const k of nest) if (node[k] && typeof node[k] === "object") queue.push(node[k]);
    }
  }
}
export const ldType = (node) => [].concat(node["@type"] || []).join(" ");

// Finds a schema.org Product in JSON-LD blocks (most stores include one). The first one with a name wins.
// Price: the first offer (or variant offer) with a real price, including prices tucked in priceSpecification.
const offerPrice = (o) => o && typeof o === "object"
  ? toPrice(o.price) ?? toPrice(o.lowPrice) ?? [].concat(o.priceSpecification || []).map((p) => toPrice(p?.price)).find((p) => p != null) ?? null
  : null;
// Which of a product's variants or offers the link is for: the one whose own link matches (?variant=, a path of its own),
// or the one in the color and size the link picked. Null when the link doesn't say.
const sameAs = (a, url) => {
  try {
    const u = new URL(a, url);
    if (u.pathname.replace(/\/+$/, "") !== url.pathname.replace(/\/+$/, "")) return false;
    // Every choice in the variant's link is in ours, and there is at least one to tell it apart.
    const keys = [...u.searchParams];
    return keys.length > 0 && keys.every(([k, v]) => url.searchParams.get(k) === v);
  } catch { return false; }
};
const plain = (v) => decode(typeof v === "object" ? v?.name : v).toLowerCase().replace(/[^a-z0-9.]+/g, "");
function pickedOne(list, url) {
  if (!url || list.length < 2) return null;
  const byLink = list.filter((v) => [v?.url, v?.["@id"], ...[].concat(v?.offers || []).map((o) => o?.url)].some((x) => typeof x === "string" && sameAs(x, url)));
  if (byLink.length === 1) return byLink[0];
  const asked = new Set([...url.searchParams.values()].map(plain).filter(Boolean));
  const known = (v, k) => v?.[k] && asked.has(plain(v[k]));
  const hasColor = list.some((v) => known(v, "color")), hasSize = list.some((v) => known(v, "size"));
  if (!hasColor && !hasSize) return null;
  return list.find((v) => (!hasColor || known(v, "color")) && (!hasSize || known(v, "size"))) || null;
}
const ldImage = (v) => { const img = [].concat(v || [])[0]; return typeof img === "string" ? img : img?.url || img?.contentUrl || null; };
// Products inside a list on the page ("You may also like") only count when nothing else on the page is a product.
const LD_OWN = LD_NEST.filter((k) => k !== "itemListElement");

// url: the link, so a product with many variants gives the price and photo of the one it's for.
export function jsonLdProduct(html, url = null) {
  const own = readProduct(ldNodes(html, LD_OWN), url);
  return own.title ? own : readProduct(ldNodes(html), url);
}
function readProduct(nodes, url) {
  let unnamed = null;
  for (const node of nodes) {
    if (!/Product/i.test(ldType(node))) continue;
    const variants = [].concat(node.hasVariant || []);
    const picked = pickedOne(variants, url);
    const offers = picked?.offers ? [].concat(picked.offers) : [].concat(node.offers || [], ...variants.map((v) => [].concat(v?.offers || [])));
    const all = offers.flatMap((o) => [o, ...[].concat(o?.offers || [])]);
    const pickedOffer = pickedOne(all, url);
    const flat = pickedOffer ? [pickedOffer] : all;
    const priced = flat.find((o) => offerPrice(o) != null);
    const price = priced ? offerPrice(priced) : null;
    const spec = priced && [].concat(priced.priceSpecification || []).find((x) => x?.priceCurrency);
    const currency = priced ? String(priced.priceCurrency || spec?.priceCurrency || "").trim() || null : null;
    const image = ldImage(picked?.image) || ldImage(node.image) || ldImage(variants.find((v) => v?.image)?.image);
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

// ---------- pages without JSON-LD ----------

// The price from the page's own tags. Twitter cards have free-form boxes ("3 minutes", "In stock"), so those only count
// when they're labeled a price or show a currency.
export function metaPrice(html) {
  const p = toPrice(meta(html, "product:price:amount", "og:price:amount", "price"));
  if (p != null) return p;
  for (const n of [1, 2]) {
    const v = meta(html, `twitter:data${n}`);
    if (v && (/price/i.test(meta(html, `twitter:label${n}`) || "") || /[$£€¥]\s*\d|\d\s*(usd|eur|gbp|cad|aud)\b/i.test(v))) return toPrice(v);
  }
  return null;
}

// schema.org written into the page's own tags (itemprop="name") instead of a script.
function microdata(html) {
  const at = html.search(/itemtype=["']https?:\/\/schema\.org\/Product["']/i);
  if (at < 0) return {};
  const part = html.slice(at, at + 200_000);
  const prop = (n) => {
    const m = part.match(new RegExp(`<([a-z0-9]+)\\b[^>]*itemprop=["']${n}["'][^>]*>([^<]{0,300})`, "i"));
    if (!m) return null;
    const attr = m[0].match(/\b(?:content|src|href)\s*=\s*["']([^"']+)["']/i)?.[1];
    return decode(attr || m[2]) || null;
  };
  return { title: prop("name"), price: toPrice(prop("price")), currency: prop("priceCurrency"), image: prop("image") };
}

// The product in the data a page carries for its own scripts (Next.js and similar). A name only counts when it matches the
// link or the page's title, so a "similar products" entry never stands in. Its price is a guess: stores mix up dollars
// and cents in there.
const wordsOf = (s) => new Set(String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
function pageData(html, url) {
  const raw = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!raw) return {};
  let data;
  try { data = JSON.parse(raw); } catch { return {}; }
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch {}
  const about = new Set([...wordsOf(path), ...wordsOf(decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1])), ...wordsOf(meta(html, "og:title"))]);
  const queue = [data];
  for (let seen = 0; queue.length && seen < 20_000; seen++) {
    const node = queue.shift();
    if (!node || typeof node !== "object") continue;
    const name = [node.productName, node.name, node.title].find((v) => typeof v === "string" && v.trim());
    const cost = [node.price, node.currentPrice, node.salePrice, node.finalPrice].find((v) => v != null);
    if (name && cost != null) {
      const words = [...wordsOf(name)], hits = words.filter((w) => about.has(w)).length;
      const price = toPrice(typeof cost === "object" ? cost.value ?? cost.amount ?? cost.current ?? null : cost);
      if (price != null && words.length && hits * 2 >= words.length) return { title: decode(name), price, guess: true, image: ldImage(node.image || node.images || node.imageUrl) };
    }
    for (const v of Object.values(node)) if (v && typeof v === "object") queue.push(v);
  }
  return {};
}
// Name, price and photo from either place, for a page with no JSON-LD product.
export function looseProduct(html, url) {
  const m = microdata(html);
  return m.title ? m : pageData(html, url);
}

// ---------- a page of many things ----------

// True for a home page, a search or a category: nothing on the page says it's one product, and something says it's a list.
// Saving one of those as a wish gives a name like "Women's Boots" with the store's logo.
const LIST_PATH = /\/(search|browse|category|categories|departments?|shop-all|collections?|c)(\/|$)|\/s\/?$/i;
const ITEM_PATH = /\/(products?|p|pd|dp|ip|itm|item|items|listing|gp\/product)\/[^/]+/i;
// A store's front page: "/" or just a country and language ("/us/en").
export const isFrontPage = (url) => /^\/([a-z]{2}([-_][a-z]{2})?\/?){0,2}$/i.test(url.pathname) && !url.search;
export function manyThings(html, url) {
  const own = [...ldNodes(html, LD_OWN)];
  if (own.some((n) => /Product/i.test(ldType(n)))) return false;
  if (/^(og:)?product/i.test(meta(html, "og:type") || "") || meta(html, "product:price:amount", "og:price:amount")) return false;
  if (/id=["']productTitle["']/i.test(html) || /itemtype=["']https?:\/\/schema\.org\/Product["']/i.test(html) || ITEM_PATH.test(url.pathname)) return false;
  if (isFrontPage(url)) return true;
  if (own.some((n) => /CollectionPage|SearchResultsPage/i.test(ldType(n)))) return true;
  const inList = [...ldNodes(html)].filter((n) => /Product/i.test(ldType(n)) && n.name);
  if (new Set(inList.map((n) => decode(n.name))).size > 1) return true;
  return LIST_PATH.test(url.pathname) && !looseProduct(html, url).title;
}
