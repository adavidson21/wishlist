// The Profile tab: birthday picker, sizes, loves and nopes, gift styles, your circles card.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- profile (birthday, sizes, please no) ----------
import { $, DI } from "./base.js";
import { API, BACK, CHEV, CHEV_D, PENCIL, PHOTOS, PLUS, api, avatar, buzz, closeSheet, esc, everyone, heroTitle, householdLabel, load, myHouseholdId, nameFields, oops, openSheet, picTap, plural, render, ruleCat, setHero, setTab, sheet, state, tileAvatar, tip, toast, wireForm } from "./core.js";
import { squarePhoto } from "./add.js";
import { circleNewSheet, openInvite, pickCircle } from "./circles.js";
import { PET_KIND, editManagedProfile, editPet, homeCard, openHousehold, petAvatar, petBdayPill, petFavs, petsCard, petsOf, wirePetsCard } from "./person.js";
import { GIFT_LIST } from "./sharing.js";
import { isAdmin, openCircleManage, seg, wireSeg } from "./settings.js";
import { html, nothing, raw, show } from "./view.js";
import { celebrateRows, dateRows, openDateSheet, wireCelebrate, wireDateRows } from "./holidays.js";
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// A month and day picker in the app's own look (in place of two native dropdowns). One pill shows the date; tapping it
// opens month chips and a grid of days right below. The picks go in hidden inputs named mName and dName, so forms
// read them like before. Wired once for the whole app by the click handler below. clear: show a Clear link.
const MON3 = MONTHS.map((m) => m.slice(0, 3));
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const bdLabel = (m, d) => (m && d ? `${MONTHS[m - 1]} ${d}` : m ? `${MONTHS[m - 1]}, pick a day` : d ? `Day ${d}, pick a month` : "");
export function bdayPick(mName, dName, m = 0, d = 0, { label = "Birthday", placeholder = "Pick a date", clear = true, icon = "cake" } = {}) {
  m = +m || 0; d = +d || 0;
  const max = m ? MONTH_DAYS[m - 1] : 31;
  return `<div class="bd" data-bd>
    <input type="hidden" name="${mName}" value="${m || ""}"><input type="hidden" name="${dName}" value="${d || ""}">
    <button class="bd-btn${m && d ? " set" : ""}" type="button" aria-expanded="false"><span class="vh">${esc(label)}: </span>${DI(icon, 18)}<span class="bd-v" data-ph="${esc(placeholder)}">${esc(bdLabel(m, d) || placeholder)}</span>${CHEV_D}</button>
    <div class="bd-pick" hidden>
      <div class="bd-months" role="group" aria-label="Month">${MON3.map((t, k) => `<button class="bd-m" type="button" data-m="${k + 1}" aria-label="${MONTHS[k]}" aria-pressed="${m === k + 1}">${t}</button>`).join("")}</div>
      <div class="bd-days" role="group" aria-label="Day">${Array.from({ length: 31 }, (_, k) => `<button class="bd-d" type="button" data-d="${k + 1}" aria-pressed="${d === k + 1}"${k + 1 > max ? " disabled" : ""}>${k + 1}</button>`).join("")}</div>
      ${clear ? `<div class="bd-foot"><button class="linkbtn" type="button" data-bd-clear${m || d ? "" : " hidden"}>Clear</button></div>` : ""}
    </div>
  </div>`;
}
// Opens a picker (for a "Set your birthday" shortcut).
export const openBdPick = (root) => { const b = root?.querySelector(".bd-btn"); if (b && b.getAttribute("aria-expanded") !== "true") b.click(); };
document.addEventListener("click", (e) => {
  const box = e.target.closest?.("[data-bd]");
  if (!box) return;
  const [mIn, dIn] = box.querySelectorAll('input[type="hidden"]');
  const btn = box.querySelector(".bd-btn"), pick = box.querySelector(".bd-pick");
  const show = (open) => { pick.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  const paint = () => {
    const m = +mIn.value || 0, d = +dIn.value || 0;
    const txt = btn.querySelector(".bd-v");
    txt.textContent = bdLabel(m, d) || txt.dataset.ph;
    btn.classList.toggle("set", !!(m && d));
    box.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.m === m)));
    box.querySelectorAll("[data-d]").forEach((b) => { b.setAttribute("aria-pressed", String(+b.dataset.d === d)); b.disabled = !!m && +b.dataset.d > MONTH_DAYS[m - 1]; });
    const c = box.querySelector("[data-bd-clear]"); if (c) c.hidden = !(m || d);
  };
  const t = e.target.closest("button");
  if (!t) return;
  if (t === btn) { show(pick.hidden); if (!pick.hidden) (pick.querySelector('[aria-pressed="true"]') || pick.querySelector("[data-m]"))?.focus({ preventScroll: true }); return; }
  if (t.dataset.m) {
    mIn.value = t.dataset.m;
    // A day the month doesn't have (April 31) is dropped.
    if (+dIn.value > MONTH_DAYS[+mIn.value - 1]) dIn.value = "";
    paint(); buzz();
    if (dIn.value) show(false);
  } else if (t.dataset.d) {
    dIn.value = t.dataset.d;
    paint(); buzz();
    if (mIn.value) show(false);
  } else if (t.hasAttribute("data-bd-clear")) {
    mIn.value = ""; dIn.value = "";
    paint();
  }
});
const SIZE_LABELS = [["shirt", "Shirt / top"], ["pants", "Pants"], ["shoe", "Shoe"], ["ring", "Ring"]];
// Optional extra sizes, tucked under "More sizes" in the editors. Keys must match SIZE_KEYS in src/lib/members.js.
const SIZE_MORE = [["tshirt", "T-shirt"], ["sweater", "Sweater"], ["jacket", "Jacket / coat"], ["dress", "Dress"], ["bra", "Bra"], ["hat", "Hat"], ["gloves", "Gloves"], ["socks", "Socks"]];
export const SIZE_ALL = [...SIZE_LABELS, ...SIZE_MORE];
const SIZE_EG = { shirt: "Medium", pants: "32 x 30", shoe: "8.5", ring: "7", tshirt: "Large", sweater: "Medium", jacket: "Medium", dress: "8", bra: "34C", hat: "7 1/4", gloves: "Medium", socks: "Large" };
// The size inputs for an editor: the basics, then the extras in a "More sizes" fold (open when any is filled).
export function sizeFieldsHtml(sizes = {}, labelStyle = "") {
  const field = ([k, l]) => `<label class="field"><span${labelStyle ? ` style="${labelStyle}"` : ""}>${l}</span><input class="input" name="size_${k}" maxlength="30" value="${esc(sizes[k] || "")}" placeholder="${SIZE_EG[k]}"></label>`;
  const anyMore = SIZE_MORE.some(([k]) => sizes[k]);
  return `<div class="two">${SIZE_LABELS.map(field).join("")}</div>
    <details class="sz-more"${anyMore ? " open" : ""}><summary>More sizes <small>(optional)</small></summary><div class="two">${SIZE_MORE.map(field).join("")}</div></details>`;
}
export function bdayText(b) {
  const [m, d] = b.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}
// Days until the next birthday (0 = today).
export function bdayIn(b) {
  const [m, d] = b.split("-").map(Number);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  let next = new Date(t.getFullYear(), m - 1, d);
  if (next < t) next = new Date(t.getFullYear() + 1, m - 1, d);
  return Math.round((next - t) / 86400000);
}
// Fun profile extras. Keys must match GIFT_STYLES and FAV_COLORS in src/lib/members.js (never rename one).
// Labels can change freely; keys can't. "surprise" and "list" can't both be picked.
const GIFT_STYLES = [["surprise", "Surprise me"], ["list", "Stick to my list"], ["experiences", "Experiences"], ["practical", "Practical"],
  ["homemade", "Handmade"], ["sentimental", "Sentimental"], ["funny", "Make me laugh"], ["consumable", "No clutter"],
  ["books", "Books"], ["together", "Quality time"], ["thrifted", "Thrifted is great"],
  ["giftcards", "Gift cards"], ["cash", "Cash works"]];
const GIFT_STYLE_MAX = 5;
const FAV_COLORS = [["red", "Red", "#C62E2E"], ["pink", "Pink", "#F08AB0"], ["orange", "Orange", "#EE8A2E"], ["yellow", "Yellow", "#F2C94C"],
  ["green", "Green", "#4E9A5A"], ["teal", "Teal", "#2A9D8F"], ["blue", "Blue", "#4A8FD8"], ["navy", "Navy", "#1F3263"], ["purple", "Purple", "#8A5CC2"],
  ["brown", "Brown", "#8B5E3C"], ["black", "Black", "#1C1C1C"], ["white", "White", "#FFFFFF"], ["gray", "Gray", "#9A9A9A"], ["gold", "Gold", "#C9A227"], ["silver", "Silver", "#C4C8CC"]];
// Jewelry metals. Keys must match METALS in src/lib/members.js. The color is a little metallic gradient.
const METALS = [["gold", "Gold", "linear-gradient(135deg,#F6E27A,#C9A227 55%,#9C7A12)"], ["silver", "Silver", "linear-gradient(135deg,#F4F6F8,#BFC4C9 55%,#8E949A)"],
  ["rosegold", "Rose gold", "linear-gradient(135deg,#F7D3C4,#D99A85 55%,#B0705C)"], ["gunmetal", "Gunmetal", "linear-gradient(135deg,#7A7F86,#4A4F55 55%,#2B2E33)"]];
const METAL_OF = Object.fromEntries(METALS.map(([k, l, c]) => [k, { l, c }]));
const STYLE_ICON = { surprise: "gift", list: "list", experiences: "ticket", practical: "tools", homemade: "yarn", sentimental: "letter",
  funny: "laugh", consumable: "leaf", books: "book", together: "mug", thrifted: "recycle", giftcards: "card", cash: "cash" };
const CAKE_I = DI("cake", 16);
export const GIFT_I = DI("gift", 16);
// A gift style's name, and a chip with its drawn icon.
const styleName = (k) => STYLE_LABEL[k] || "";
const styleChip = (k, cls = "gk") => `<span class="${cls}">${DI(STYLE_ICON[k] || "gift", 16)}${esc(styleName(k))}</span>`;
const STYLE_LABEL = Object.fromEntries(GIFT_STYLES), COLOR_OF = Object.fromEntries(FAV_COLORS.map(([k, l, c]) => [k, { l, c }]));
// ---------- loves and nopes ----------
// A little drawing for a love or nope, guessed from its words. No match shows a plain dot.
const TAG_ICON = [
  // Shops and everyday foods people type a lot.
  [/gift ?cards?/, "card"], [/(card|board) games?/, "dice"],
  [/poshmark|depop|thrift|second ?hand|vintage|used\b|pre-?loved|consign/, "hanger"], [/etsy|handmade|hand-made|artisan|small (shop|business)/, "yarn"],
  [/amazon|target|walmart|costco|\bshop(ping)?\b|\bstores?\b|\bmall\b/, "bag"], [/sephora|ulta/, "lipstick"],
  [/\bnuts?\b|almond|cashew|pecan|walnut|pistachio|peanut/, "acorn"], [/olive oil|\boils?\b|vinegar/, "oil"], [/bread|bagel|croissant|pastr|bakery|sourdough/, "bread"],
  [/greeting card|\bcards?\b|letters?\b|postcard|stationery|\bnotes?\b/, "letter"], [/honey|jam\b|jelly|syrup/, "jar"], [/pasta|noodle|ramen|soup|\brice\b/, "bowl"],
  [/\bice cream|gelato|frozen yogurt/, "cupcake"], [/\bmugs?\b|tumbler|water bottle/, "mug"],
  // Pet favorites first, so "tennis balls" gets a ball rather than a sports medal.
  [/tennis ball|\bfetch\b/, "ball"], [/\bbones?\b|\bchews?\b|chew toy/, "bone"], [/belly rub|scritch|head scratch/, "heart"], [/catnip/, "leaf"], [/peanut butter/, "jar"],
  [/squeak/, "teddy"], [/zoomies|walkies/, "paw"], [/\bnaps?\b|sunbeam|sun spot/, "moon"], [/\btreats?\b|\bkibble\b/, "bone"], [/cardboard box|\bboxes\b/, "box"], [/laser|feather/, "feather"],
  [/\bcats?\b|kitt(y|ies|en)/, "cat"], [/\bdogs?\b|pupp(y|ies)|doggo/, "dog"], [/pok[eé]mon|pikachu/, "bolt"], [/bunn(y|ies)|rabbit/, "bunny"], [/\bbirds?\b/, "bird"],
  [/\bfrogs?\b/, "paw"], [/\bfox(es)?\b/, "paw"], [/\bbears?\b/, "teddy"], [/\bduck/, "bird"], [/horse/, "horse"], [/dino/, "paw"], [/\bwool|sheep/, "yarn"],
  [/coffee|latte|espresso|cold brew|cappuccino/, "mug"], [/\bteas?\b|matcha|chai/, "tea"], [/chocolate/, "candy"], [/candy|gumm(y|ies)|sweets|licorice/, "candy"],
  [/\bwine\b/, "wine"], [/\bbeer/, "beer"], [/cocktail|margarita|martini/, "cocktail"], [/cheese/, "cheese"], [/pizza/, "pizza"], [/sushi/, "bowl"], [/taco/, "bowl"],
  [/spic|hot sauce|pepper/, "pepper"], [/bak(e|ing)|cupcake|cookie|dessert/, "cupcake"], [/cook|kitchen|recipe/, "pan"], [/fruit|berr(y|ies)|strawberr/, "berry"], [/mint\b/, "leaf"],
  [/sock/, "sock"], [/candle/, "candle"], [/plant|succulent/, "plant"], [/flower|bouquet|\broses?\b|tulip/, "flower"], [/garden/, "sun"], [/lavender/, "flower"],
  [/house ?ware|home ?decor|\bdecor|neutral|throw pillow|furniture/, "sofa"], [/blanket|cozy|cosy|comfy/, "yarn"], [/scarf|scarves|beanie|gloves|mittens/, "scarf"], [/hoodie|sweater|sweatshirt|jacket/, "shirt"],
  [/shoe|sneaker|boots?\b/, "shoe"], [/\bbags?\b|purse|tote/, "purse"], [/jewel|necklace|earring|bracelet|\brings?\b/, "gem"], [/perfume|fragrance|cologne|scent/, "flower"],
  [/skin ?care|lotion|serum/, "bottle"], [/\bbath|bubble/, "bath"], [/makeup|lipstick|nail polish/, "lipstick"], [/glitter|sparkl|shiny/, "spark"],
  [/\bbooks?\b|reading|novels?\b|kindle/, "book"], [/puzzle/, "puzzle"], [/lego/, "bricks"], [/video game|gaming|nintendo|xbox|playstation|\bswitch\b|\bsteam\b/, "game"], [/board game|card game|\bgames?\b/, "dice"], [/video game|gaming|nintendo|xbox|playstation|\bswitch\b|\bsteam\b/, "game"],
  [/music|vinyl|\brecords?\b|concert|guitar/, "music"], [/\bart\b|paint|draw|sketch|craft/, "palette"], [/movie|film|cinema/, "film"], [/photo|camera/, "camera"],
  [/travel|trip|flight|vacation/, "plane"], [/beach|ocean/, "sun"], [/camp/, "tent"], [/hik(e|ing)/, "mountain"], [/\brun(ning)?\b/, "shoe"], [/yoga/, "lotus"], [/gym|workout|fitness|weights/, "dumbbell"],
  [/golf/, "flag"], [/fishing|\bfish\b/, "fish"], [/football|baseball|basketball|hockey|soccer|\bsports?\b/, "medal"], [/space|astronom|\bstars?\b/, "rocket"],
  [/headphone|earbud|speaker/, "headphones"], [/\btech|gadget/, "device"], [/gift card/, "card"], [/surprise/, "gift"], [/clutter|knick|trinket|dust collector/, "box"], [/\bpink\b/, "heart"],
  [/\banimals?\b|\bpets?\b/, "paw"], [/grill|bbq|barbecue/, "flame"], [/pajama|\bpjs?\b/, "moon"], [/\bhats?\b|\bcaps?\b/, "hat"], [/\bwatch(es)?\b/, "watch"],
  [/\bhair\b/, "scissors"], [/self ?care|massage|\bspa\b/, "leaf"], [/audiobook|podcast/, "headphones"], [/journal|stationery|notebook/, "notebook"], [/knit|crochet|yarn|sew/, "yarn"],
  [/theat(er|re)|broadway/, "mask"], [/\btv\b|\bshows?\b/, "tv"], [/smart home|phone/, "device"], [/\bbik(e|es|ing)\b|cycling/, "bike"], [/\bski(ing)?\b|snowboard/, "mountain"],
  [/swim/, "wave"], [/\bcars?\b/, "car"], [/\btools?\b|\bdiy\b/, "tools"], [/organiz/, "box"], [/sustainab|\beco\b/, "recycle"], [/handmade/, "yarn"],
  [/experience|\bclass(es)?\b/, "ticket"], [/subscription/, "letter"], [/donation|charit/, "heart"], [/science/, "flask"], [/history/, "museum"], [/fantasy|dragon/, "spark"],
  [/myster/, "search"], [/sci-?fi|alien/, "rocket"], [/collectib/, "trophy"], [/building set/, "bricks"], [/\bloud\b/, "megaphone"], [/local shop/, "store"], [/\bshoes?\b/, "shoe"], [/snack|popcorn/, "popcorn"], [/novelty|gag gift/, "party"], [/fabric|itchy/, "yarn"],
  // Broad words last, so "vegan chocolate" still gets the chocolate.
  [/\bclothes|clothing|outfit|fashion|dress/, "hanger"], [/vegan|plant-?based|organic|healthy|salad|veggie|vegetable|mushroom/, "leaf"],
];
const TAG_CAT_ICON = { beauty: "bottle", tech: "device", clothing: "shirt", shoes: "shoe", accessories: "gem", home: "sofa", kitchen: "pan", books: "book",
  toys: "game", outdoors: "mountain", treats: "candy", experiences: "ticket" };
// Every love or nope gets a drawing: its own words first, then the wish categories, then a heart (or a no sign for a nope).
const tagIcon = (t, nope) => {
  const s = t.toLowerCase();
  for (const [re, e] of TAG_ICON) if (re.test(s)) return DI(e, 18);
  const cat = ruleCat(t);
  return DI(TAG_CAT_ICON[cat] || (nope ? "no" : "heart"), 18);
};
// Tap-to-add ideas while editing. A mix of things people love and things people would rather not get.
const TAG_IDEAS = ["Animals", "Cats", "Dogs", "Coffee", "Tea", "Chocolate", "Candy", "Snacks", "Baking", "Cooking", "Kitchen gadgets", "Grilling", "Spicy food", "Cheese",
  "Fruit", "Wine", "Beer", "Cocktails", "Candles", "Plants", "Flowers", "Gardening", "Home decor", "Organizing", "Blankets", "Socks", "Pajamas",
  "Comfy clothes", "Hats", "Scarves", "Bags", "Shoes", "Jewelry", "Watches", "Fragrance", "Skincare", "Makeup", "Hair care", "Nail polish", "Bath stuff",
  "Self care", "Books", "Audiobooks", "Mystery novels", "Sci-fi", "Fantasy", "Journals", "Stationery", "Puzzles", "Board games", "Card games", "Video games",
  "Building sets", "Collectibles", "Art supplies", "Crafts", "Knitting", "Sewing", "Photography", "Music", "Vinyl", "Concerts", "Movies", "TV shows",
  "Theater", "Podcasts", "Tech", "Gadgets", "Headphones", "Smart home", "Phone accessories", "Travel", "Beach", "Camping", "Hiking", "Fishing", "Biking",
  "Running", "Yoga", "Fitness", "Sports", "Golf", "Skiing", "Swimming", "Cars", "Tools", "DIY", "Space", "Science", "History", "Dinosaurs", "Experiences",
  "Classes", "Subscriptions", "Handmade", "Local shops", "Sustainable", "Donations", "Gift cards", "Surprises", "Clutter", "Knickknacks", "Strong scents",
  "Itchy fabrics", "Novelty gifts", "Loud toys"];
const HEART_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.4h2c.7-1.2 2.2-2.4 4.3-2.4 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z"/></svg>';
export const NOPE_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>';
const CAREFUL_I = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/></svg>';
export const CHECK_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
export const SPARK_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const PEOPLE_I = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.2.7 3.5 2.8 3.5 5.7"/></svg>';
const tagChip = (t, kind, k, extra = "") => `<span class="tag ${kind}${extra}" style="--i:${k}"><i aria-hidden="true">${tagIcon(t, kind === "nope")}</i><span>${esc(t)}</span></span>`;
// Read-only tag lists: tidy chips, shared ones first, the first 8 shown and the rest behind "+N more".
const TAG_SHOW = 8;
export const tagList = (tags, kind, both = new Set()) => {
  const isBoth = t => both.has(t.toLowerCase());
  const sorted = [...tags.filter(isBoth), ...tags.filter(t => !isBoth(t))];
  const extra = sorted.length - TAG_SHOW > 1 ? sorted.length - TAG_SHOW : 0;
  const chips = sorted.map((t, k) => tagChip(t, kind, k, (isBoth(t) ? " both" : "") + (extra && k >= TAG_SHOW ? " more-hid" : ""))).join("");
  return `<div class="tags tidy">${chips}${extra ? `<button type="button" class="tag-more" aria-expanded="false">+${extra} more</button>` : ""}</div>`;
};
document.addEventListener("click", e => {
  const b = e.target.closest?.(".tag-more"); if (!b) return;
  const box = b.closest(".tags"), open = box.classList.toggle("all");
  b.setAttribute("aria-expanded", open); b.textContent = open ? "Show less" : `+${box.querySelectorAll(".more-hid").length} more`;
});
export const andList = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const hasHints = (p) => !!p && !!(p.bio || p.likes?.length || p.dislikes?.length || p.owns?.length);
// Kids: under 18, from their birthday and birth year. "Baby" under 1.
// Sizes older than this get an "Updated 5 months ago" note (kids outgrow them fast).
export const SIZES_STALE_DAYS = 90;
export const daysSince = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : null);
export const monthsAgo = (iso) => { const d = daysSince(iso); const m = Math.floor(d / 30); return d < 30 ? "this month" : m === 1 ? "a month ago" : `${m} months ago`; };
const brandChips = (brands, edit) => `<span class="brand-chips${edit ? " edit" : ""}">${brands.map((b, k) => `<span class="brand-chip">${esc(b)}${edit
  ? `<button type="button" data-unbrand="${k}" aria-label="Remove ${esc(b)}">&times;</button>` : ""}</span>`).join("")}</span>`;
const hasProfile = (p) => !!p && !!(p.birthday || p.avoid || p.brands?.length || p.giftStyle?.length || p.colors?.length || p.colorsNo?.length || p.metals?.length || p.mixedMetals || Object.values(p.sizes || {}).some(Boolean));

// Someone else's bio, loves and nopes, at the top of their page. Loves you share are gold.
// self: your own page (or someone you look after), so no "You both love".
// tagList(), detailsHtml(), carefulHtml() and birthdayPill() return escaped strings, so they go in raw().
export function hintsCard(p, self = false) {
  if (!hasHints(p)) return nothing;
  const mine = new Set(self ? [] : (state.me?.profile?.likes || []).map((t) => t.toLowerCase()));
  const shared = (p.likes || []).filter((t) => mine.has(t.toLowerCase()));
  const both = new Set(shared.map((t) => t.toLowerCase()));
  const named = shared.slice(0, 3).map((t, k, a) => html`${k ? (k === a.length - 1 && shared.length <= 3 ? " and " : ", ") : ""}<b>${t}</b>`);
  return html`<section class="hcard">
    ${p.bio ? html`<p class="hcard-bio">“${p.bio}”</p>` : nothing}
    ${shared.length ? html`<p class="both-line">${raw(SPARK_I)}<span>You both love ${named}${shared.length > 3 ? ` and ${shared.length - 3} more` : ""}</span></p>` : nothing}
    ${p.likes?.length ? html`<h3 class="hcard-h love"><span class="ico">${raw(HEART_I)}</span>Loves</h3>${raw(tagList(p.likes, "love", both))}` : nothing}
    ${p.dislikes?.length ? html`<h3 class="hcard-h nope"><span class="ico">${raw(NOPE_I)}</span>Nopes</h3>${raw(tagList(p.dislikes, "nope"))}` : nothing}
    ${p.owns?.length ? html`<h3 class="hcard-h owns"><span class="ico">${raw(CHECK_I)}</span>Already has</h3>${raw(tagList(p.owns, "owns"))}` : nothing}
  </section>`;
}
// The profile card's birthday: plain words, gold when it's close.
function birthdayLine(b) {
  const n = bdayIn(b);
  const soon = n === 0 ? "Today!" : n === 1 ? "Tomorrow" : n <= 45 ? `In ${n} days` : "";
  return `<p class="pf-bday">${CAKE_I}<span>Birthday <b>${esc(bdayText(b))}</b></span>${soon ? `<span class="soon">${soon}</span>` : ""}</p>`;
}
export function birthdayPill(p) {
  if (!p.birthday) return "";
  const n = bdayIn(p.birthday);
  const soon = n === 0 ? "today!" : n === 1 ? "tomorrow" : n <= 45 ? `in ${n} days` : "";
  return `<span class="pf-pill${soon ? " gold" : ""}">${CAKE_I}${esc(bdayText(p.birthday))}${soon ? ` · ${soon}` : ""}</span>`;
}
// Sizes, brands, gift style and colors. Used on your profile and on other people's pages.
// noSizes / noStyle: your own page, where the card already shows them.
function detailsHtml(p, { noSizes = false, noStyle = false } = {}) {
  const sizes = noSizes ? [] : SIZE_ALL.filter(([k]) => p.sizes?.[k]);
  const chip = (inner, cls = "") => `<span class="gk${cls}">${inner}</span>`;
  const rows = [];
  if (sizes.length) rows.push(["Sizes", sizes.map(([k, l]) => chip(`<small>${l.replace(" / top", "")}</small>${esc(p.sizes[k])}`)).join("")]);
  if (p.giftStyle?.length && !noStyle) rows.push(["Gift style", p.giftStyle.filter((k) => STYLE_LABEL[k]).sort((x, y) => styleName(x).localeCompare(styleName(y))).map((k) => styleChip(k)).join("")]);
  if (p.brands?.length) rows.push(["Brands", p.brands.map((x) => chip(esc(x))).join("")]);
  const colors = (keys) => keys.filter((k) => COLOR_OF[k]).map((k) => chip(`<i style="--c:${COLOR_OF[k].c}"></i>${COLOR_OF[k].l}`));
  if (p.colors?.length) rows.push(["Colors", colors(p.colors).join("")]);
  if (p.colorsNo?.length) rows.push(["Skip colors", p.colorsNo.filter((k) => COLOR_OF[k]).map((k) => chip(`<i style="--c:${COLOR_OF[k].c}"></i>${COLOR_OF[k].l}`, " no")).join("")]);
  if (p.metals?.length || p.mixedMetals) rows.push(["Metals", [...(p.metals || []).filter((k) => METAL_OF[k]).map((k) => chip(`<i style="--c:${METAL_OF[k].c}"></i>${METAL_OF[k].l}`)),
    ...(p.mixedMetals ? [chip(`<i style="--c:conic-gradient(#C9A227 0 33%,#BFC4C9 0 66%,#D99A85 0)"></i>${p.metals?.length ? "Mixing is fine" : "Mixed metals are fine"}`)] : [])].join("")]);
  const stale = SIZE_ALL.some(([k]) => p.sizes?.[k]) && p.sizesAt && daysSince(p.sizesAt) >= SIZES_STALE_DAYS;
  return `${rows.length ? `<div class="gk-rows">${rows.map(([t, d]) => `<div class="gk-row"><span class="gk-l">${t}</span><div class="gk-v">${d}</div></div>`).join("")}</div>` : ""}
    ${stale ? `<p class="sz-age">Sizes updated ${monthsAgo(p.sizesAt)}${p.kid ? ". Kids grow fast, so check with their family." : ""}</p>` : ""}`;
}
const carefulHtml = (p) => (p.avoid ? `<div class="careful">${CAREFUL_I}<div><strong>Allergies and hard nos</strong><p>${esc(p.avoid)}</p></div></div>` : "");
// "Good to know" on someone's page: birthday, sizes and style, then allergies.
// noBirthday: someone's list, where the birthday is in the header.
export function knowCard(p, { noBirthday = false } = {}) {
  if (!hasProfile(p)) return nothing;
  const details = detailsHtml(p);
  return html`${(p.birthday && !noBirthday) || details.trim() ? html`<section class="hcard">
      <h3 class="hcard-h"><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(SPARK_I)}</span>Good to know</h3>
      ${p.birthday && !noBirthday ? html`<div class="pf-meta" style="justify-content:flex-start;margin:0 0 14px">${raw(birthdayPill(p))}</div>` : nothing}${raw(details)}</section>` : nothing}
    ${raw(carefulHtml(p))}`;
}

// ---------- profile ----------
// The profile card's cover: their own cover photo, or circles in their favorite colors (wine and gold until they pick some).
// src: a just-cropped photo to show before the server's version comes back.
const coverUrl = (memberId, v) => `${API}photo?c=${encodeURIComponent(memberId)}&v=${encodeURIComponent(v)}`;
function coverHtml(p, src, memberId = state.me?.id) {
  const url = src || (p?.cover && memberId ? coverUrl(memberId, p.cover) : "");
  if (url) return `<div class="pf-cover has-img"><img src="${esc(url)}" alt="" data-gone="remove"></div>`;
  const cols = (p?.colors || []).map((k) => COLOR_OF[k]?.c).filter(Boolean);
  const [c1, c2, c3] = cols.length ? [cols[0], cols[1] || cols[0], cols[2] || cols[1] || cols[0]] : ["#B23A5B", "#D9A94A", "#7A1B36"];
  return `<div class="pf-cover" style="--c1:${c1};--c2:${c2};--c3:${c3}"></div>`;
}
// The header on someone's page: their cover photo, if they added one.
export function heroCover(member) {
  const p = member?.profile;
  if (p?.cover) return `<div class="hero-cover has-img" aria-hidden="true"><img src="${esc(coverUrl(member.id, p.cover))}" alt="" data-gone="parent"></div>`;
  return "";
}
// Its own tab: your page, exactly as your people see it, and an Edit profile mode. The gear opens Settings.
const GEAR = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';
// Profile > Your circles: every circle you're in (who's in it, whether you run it), your household, and a way to
// start or join another. Tapping a circle opens Circles with just that circle picked.
function myCirclesCard() {
  const hh = myHouseholdId();
  const rows = state.groups.map((g) => {
    const ppl = g.members.filter((m) => m.id !== state.me.id);
    const faces = ppl.slice(0, 5).map((m) => avatar(m.name, m.id, "xs")).join("");
    return `<div class="mc-row"><button class="mc-open" type="button" data-mc-open="${esc(g.id)}">${tileAvatar(g.name, `g:${g.id}`)}
      <span class="mc-txt"><strong>${esc(g.name)}${isAdmin(g) ? '<span class="mc-admin">Admin</span>' : ""}</strong><small>${faces ? `<span class="mc-faces">${faces}</span>` : ""}${plural(g.members.length, "person", "people")}</small></span>${CHEV}</button>
      <span class="mc-btns"><button class="linkbtn" type="button" data-mc-share="${esc(g.id)}">Invite</button>${isAdmin(g) ? `<button class="linkbtn" type="button" data-mc-manage="${esc(g.id)}">Manage</button>` : ""}</span></div>`;
  }).join("");
  return `<section class="hcard" id="myCircles">
    <h3 class="hcard-h"><span class="ico" style="background:var(--soft);color:var(--brand)">${PEOPLE_I}</span>Your circles ${state.groups.length ? `<small>${state.groups.length}</small>` : ""}</h3>
    <div class="my-circles">${rows || `<p class="hcard-empty" style="margin:0">You're not in a circle yet.</p>`}
      ${hh ? `<button class="hh-link" type="button" data-open-hh="${esc(hh)}">${tileAvatar(householdLabel(hh), `h:${hh}`)}
        <span class="mg-txt">Household: <strong>${esc(householdLabel(hh))}</strong></span>${CHEV}</button>` : ""}
    </div>
    <button class="btn small" type="button" data-mc-new style="margin-top:12px">${PLUS} Start or join a circle</button>
  </section>`;
}
function wireMyCircles(v) {
  v.querySelectorAll("[data-mc-open]").forEach((b) => (b.onclick = () => { pickCircle(b.dataset.mcOpen); setTab("family"); }));
  v.querySelectorAll("[data-mc-share]").forEach((b) => (b.onclick = () => openInvite(state.groups.find((g) => g.id === b.dataset.mcShare))));
  v.querySelectorAll("[data-mc-manage]").forEach((b) => (b.onclick = () => openCircleManage(b.dataset.mcManage)));
  v.querySelectorAll("[data-mc-new]").forEach((b) => (b.onclick = () => (state.groups.length ? circleNewSheet() : setTab("family"))));
}

// Profile: your page (a "Finish your profile" list while it's missing things, then your loves, nopes, good to know
// and allergies), your pets, one row for your circles, and a Preview of what your people see. Each section edits
// in its own sheet. When you look after someone (a kid, Grandma) or have pets, a strip of faces at the top switches
// the page to their profile. state.profileWho: "" (you), "m:<member id>" or "p:<pet id>".
const PF_TODO_KEY = "wishlist-pf-todo-hide";
// Everyone in your household (people with their own account show view only), then the people you look after
// outside it (not on Hints, and you keep their list), and your pets.
const canEditMember = (m) => !!(m.managedBy && m.canManage);
function profilePeople() {
  const hh = myHouseholdId();
  const others = everyone().filter((m) => m.id !== state.me.id);
  const house = hh ? others.filter((m) => m.householdId === hh) : [];
  const looked = others.filter((m) => !house.includes(m) && canEditMember(m) && m.managedBy === state.me.id);
  return { looked: [...house, ...looked], pets: petsOf(hh ? `h:${hh}` : `m:${state.me.id}`), petOwner: hh ? { householdId: hh } : {} };
}
function profileStrip(looked, pets, who) {
  if (!looked.length && !pets.length) return "";
  const items = [["", avatar(state.me.name, state.me.id), "You"], ...looked.map((m) => [`m:${m.id}`, avatar(m.name, m.id), m.name]),
    ...pets.map((p) => [`p:${p.id}`, petAvatar(p), p.name])];
  return `<div class="pf-strip" role="group" aria-label="Whose profile">${items.map(([k, av, label]) =>
    `<button class="pf-who" type="button" data-pf-who="${esc(k)}" aria-pressed="${k === who}" title="${esc(label)}">${av}<span>${esc(label)}</span></button>`).join("")}</div>`;
}
function wireProfileStrip(v) {
  const strip = $(".pf-strip", v);
  if (!strip) return;
  strip.querySelectorAll("[data-pf-who]").forEach((b) => (b.onclick = () => { state.profileWho = b.dataset.pfWho; state.pfStripX = strip.scrollLeft; window.scrollTo(0, 0); render(); }));
  // Keep where you were scrolled, but make sure the one you picked is fully in view. Fades show only where there's more.
  const edge = () => { strip.classList.toggle("fl", strip.scrollLeft > 4); strip.classList.toggle("fr", strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 4); };
  const place = () => {
    strip.scrollLeft = state.pfStripX || 0;
    const on = strip.querySelector('[aria-pressed="true"]');
    if (on) {
      // Rects are in screen pixels and scrollLeft in CSS pixels (they differ when the page is zoomed).
      const sr = strip.getBoundingClientRect(), or = on.getBoundingClientRect(), k = strip.offsetWidth / (sr.width || 1), pad = 30 / k;
      if (or.left - pad < sr.left) strip.scrollLeft += (or.left - pad - sr.left) * k;
      else if (or.right + pad > sr.right) strip.scrollLeft += (or.right + pad - sr.right) * k;
    }
    edge();
  };
  strip.addEventListener("scroll", () => { state.pfStripX = strip.scrollLeft; edge(); }, { passive: true });
  strip.addEventListener("wheel", (e) => {
    if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const max = strip.scrollWidth - strip.clientWidth;
    if ((e.deltaY > 0 && strip.scrollLeft >= max) || (e.deltaY < 0 && strip.scrollLeft <= 0)) return;
    e.preventDefault();
    strip.scrollLeft += e.deltaY;
  }, { passive: false });
  place();
  requestAnimationFrame(place);
}
// Profile's header band. The kicker opens your household; the faces under the title (you, your household, people
// you look after, pets) switch whose profile the page shows.
function profileHero(strip, title) {
  const hh = myHouseholdId();
  const kicker = hh ? `<button class="kicker pf-hh-k" type="button" id="pfHhBtn"><span>${esc(householdLabel(hh))}</span>${CHEV}</button>` : `<p class="kicker">Hi ${esc(state.me.name)}</p>`;
  setHero(`${kicker}<h1>${esc(title)}</h1>${strip}`);
  if (hh) $("#pfHhBtn").onclick = () => openHousehold(hh);
  wireProfileStrip($("#hero"));
}
const wireGear = () => $("#gearBtn")?.addEventListener("click", () => { state.setSec = "app"; setTab("settings"); });
// "Holiday Crew and Fam Squad", or "your 3 circles".
function circlesSeeing() {
  const n = state.groups.map((g) => g.name);
  return n.length > 2 ? `your ${n.length} circles` : andList(n.map(esc));
}
// Good to know's pencil: which part to change.
function pickKnowSection() {
  openSheet(html`<h3>Good to know</h3><div class="stack">
    <button class="hh-link" type="button" data-sec="sizes"><span class="mg-txt"><strong>Sizes</strong><small>Clothes, shoes, rings and things you already have</small></span>${raw(CHEV)}</button>
    <button class="hh-link" type="button" data-sec="style"><span class="mg-txt"><strong>Style</strong><small>Gift style, brands, colors and metals</small></span>${raw(CHEV)}</button></div>`, (el) => {
    el.querySelectorAll("[data-sec]").forEach((b) => (b.onclick = () => openProfileSection(b.dataset.sec)));
  });
}
// The card's pencil: everything on your profile, one part at a time.
function pickProfileSection() {
  const row = (k, t, d) => html`<button class="hh-link" type="button" data-sec=${k}><span class="mg-txt"><strong>${t}</strong><small>${d}</small></span>${raw(CHEV)}</button>`;
  openSheet(html`<h3>Edit your profile</h3><div class="stack">
    ${row("about", "About you", "Photo, cover, name, a line about you and birthday")}
    ${row("tags", "Loves and nopes", "What you're into and what to skip")}
    ${row("sizes", "Sizes", "Clothes, shoes, rings and things you already have")}
    ${row("style", "Style", "Gift style, brands, colors and metals")}
    ${row("careful", "Allergies and hard nos", "So nobody misses them")}</div>`, (el) => {
    el.querySelectorAll("[data-sec]").forEach((b) => (b.onclick = () => openProfileSection(b.dataset.sec)));
  });
}
// What's still missing, in the order that helps your people most. [key, label, why, done]
function profileTodo(p) {
  return [
    ["birthday", "Your birthday", "So your people get a heads up", !!p.birthday],
    ["sizes", "Your sizes", "So clothes and shoes fit", Object.values(p.sizes || {}).some(Boolean)],
    ["careful", "Allergies and hard nos", "So nobody misses them", !!p.avoid],
    ["tags", "Things you love", "The easiest gift ideas", !!p.likes?.length],
    ["tags-nope", "Things to skip", "No more mugs", !!p.dislikes?.length],
    ["photo", "A photo", "So people spot you", PHOTOS.has(state.me.id)],
  ];
}
const todoHidden = () => { try { return localStorage.getItem(PF_TODO_KEY) === state.me.id; } catch { return false; } };

// The holidays your circles keep for everyone (not the per-person ones), for the Holidays card: "Christmas and Hanukkah".
const SHARED_NAMES = { christmas: "Christmas", hanukkah: "Hanukkah" };
function sharedHolidays() {
  const names = new Set();
  for (const g of state.groups) for (const h of g.holidays || []) { const n = SHARED_NAMES[h.kind] || (h.kind.startsWith("custom:") && h.name); if (n) names.add(n); }
  return andList([...names]);
}
export async function renderProfile() {
  if (state.profilePreview) return renderProfilePreview();
  const { looked, pets, petOwner } = profilePeople();
  let who = state.profileWho || "";
  const m = who.startsWith("m:") ? looked.find((x) => `m:${x.id}` === who) : null;
  const pet = who.startsWith("p:") ? pets.find((x) => `p:${x.id}` === who) : null;
  if (!m && !pet) who = "";
  state.profileWho = who;
  const strip = profileStrip(looked, pets, who);
  if (m) return renderLookedAfterProfile(m, strip);
  if (pet) return renderPetProfile(pet, strip, petOwner);

  const p = state.me.profile || { sizes: {} };
  const likes = p.likes || [], nopes = p.dislikes || [], owns = p.owns || [];
  profileHero(strip, "Your profile");
  const todo = profileTodo(p), left = todo.filter((t) => !t[3]);
  const showTodo = left.length > 0 && !todoHidden();
  const details = detailsHtml(p, { noSizes: true, noStyle: true });
  const edit = (focus, label = "Edit") => html`<button class="hc-ib" type="button" data-edit=${focus} aria-label=${label} title=${label}>${raw(PENCIL)}</button>`;
  const hh = myHouseholdId();
  const cel = state.me.holidays;
  const shared = sharedHolidays();
  const dates = state.me.dates || [];
  // The card's quick facts: sizes in one line, up to 3 gift styles, and counts (wishes, loves, circles).
  const sizes = SIZE_ALL.filter(([k]) => p.sizes?.[k]);
  // Selection order isn't kept (they save in the picker's order), so A to Z reads best.
  const styles = (p.giftStyle || []).filter((k) => STYLE_LABEL[k]).sort((x, y) => styleName(x).localeCompare(styleName(y)));
  const wishN = everyone().find((m) => m.id === state.me.id)?.itemCount ?? null;
  const v = $("#view");
  // Strings below wrapped in raw() come from helpers that still build markup, with esc() on every typed value.
  show(v, html`<div class="pf-layout">
    <section class="pf">
      ${raw(coverHtml(p))}
      <div class="pf-acts"><button class="pf-ib" type="button" data-edit="all" aria-label="Edit profile" title="Edit profile">${raw(PENCIL)}</button>
        <button class="pf-ib" type="button" id="gearBtn" aria-label="Settings" title="Settings">${raw(GEAR)}</button></div>
      <div class="pf-body">
        ${raw(avatar(state.me.name, state.me.id).replace('class="avatar"', 'class="avatar huge"'))}
        <h2 class="pf-name">${state.me.name}</h2>
        ${p.bio ? html`<p class="pf-bio">${p.bio}</p>` : html`<p class="pf-bio"><button class="pf-addbio" type="button" data-edit="about">${raw(PLUS)}Add a line about you</button></p>`}
        ${p.birthday ? raw(birthdayLine(p.birthday)) : nothing}
        <div class="pf-counts">
          <button type="button" id="pfWishes"><b>${wishN ?? "–"}</b><span>${wishN === 1 ? "wish" : "wishes"}</span></button>
          <button type="button" data-edit="tags"><b>${likes.length}</b><span>${likes.length === 1 ? "love" : "loves"}</span></button>
          <button type="button" id="pfCirclesN"><b>${state.groups.length}</b><span>${state.groups.length === 1 ? "circle" : "circles"}</span></button>
        </div>
        ${styles.length ? html`<div class="pf-blk">
          <span class="pf-blk-h">Gift style</span>
          <div class="pf-tiles${styles.length > 3 ? " more" : ""}" id="pfTiles">${styles.map((k) => html`<button class="pf-tile" type="button" data-edit="style" aria-label=${`${styleName(k)}. Edit gift style`}><span class="ic">${raw(DI(STYLE_ICON[k] || "gift", 20))}</span>${styleName(k)}</button>`)}</div></div>` : nothing}
        ${sizes.length ? html`<button class="pf-blk pf-sizes-b" type="button" data-edit="sizes" aria-label="Your sizes. Edit">
          <span class="pf-blk-h">Sizes</span>
          <span class="pf-sz">${sizes.map(([k, l]) => html`<span><small>${l.replace(" / top", "")}</small><b>${p.sizes[k]}</b></span>`)}</span></button>` : nothing}
      </div>
    </section>
    <div class="pf-main">
      ${showTodo ? html`<section class="hcard pf-todo">
        <div class="pf-todo-h"><h3 class="hcard-h" style="margin:0">Finish your profile</h3><small>${todo.length - left.length} of ${todo.length}</small></div>
        <div class="pf-bar" aria-hidden="true"><i style=${`width:${Math.round(((todo.length - left.length) / todo.length) * 100)}%`}></i></div>
        ${left.slice(0, 3).map(([k, label, why]) => html`<button class="pf-todo-row" type="button" data-edit=${k}><span class="ring" aria-hidden="true"></span>
          <span class="txt">${label}<small>${why}</small></span>${raw(CHEV)}</button>`)}
        <button class="linkbtn pf-todo-hide" type="button" id="todoHide">Not now</button>
      </section>` : nothing}
      ${likes.length || !showTodo ? html`<section class="hcard">
        <h3 class="hcard-h love"><span class="ico">${raw(HEART_I)}</span>Loves ${likes.length ? html`<small>${likes.length}</small>` : nothing}${likes.length ? edit("tags", "Edit loves") : nothing}</h3>
        ${likes.length ? raw(tagList(likes, "love")) : html`<div class="hcard-empty">What makes you happy? Cats, coffee, cozy stuff, a show you're into.
          <br><button class="btn small" type="button" data-edit="tags">${raw(PLUS)} Add loves</button></div>`}
      </section>` : nothing}
      ${nopes.length || !showTodo ? html`<section class="hcard">
        <h3 class="hcard-h nope"><span class="ico">${raw(NOPE_I)}</span>Nopes ${nopes.length ? html`<small>${nopes.length}</small>` : nothing}${nopes.length ? edit("tags-nope", "Edit nopes") : nothing}</h3>
        ${nopes.length ? raw(tagList(nopes, "nope")) : html`<div class="hcard-empty">Anything you'd rather not get? Tea, fuzzy socks, more mugs.
          <br><button class="btn small" type="button" data-edit="tags-nope">${raw(PLUS)} Add nopes</button></div>`}
      </section>` : nothing}
      ${details.trim() || owns.length || !showTodo ? html`<section class="hcard">
        <h3 class="hcard-h"><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(SPARK_I)}</span>Good to know${edit("know", "Edit sizes and style")}</h3>
        ${details.trim() || owns.length ? raw(details) : html`<div class="hcard-empty">Sizes, favorite brands and colors help your people shop for you.
          <br><button class="btn small" type="button" data-edit="sizes">${raw(PLUS)} Add details</button></div>`}
        ${owns.length ? html`<div class="gk-rows gk-more"><div class="gk-row"><span class="gk-l">Already have</span><div class="gk-v">${owns.map((x) => html`<span class="gk">${x}</span>`)}</div></div></div>` : nothing}
      </section>` : nothing}
      ${p.avoid ? html`<div class="careful">${raw(CAREFUL_I)}<div><strong>Allergies and hard nos</strong><p>${p.avoid}</p></div>${edit("careful", "Edit allergies")}</div>` : nothing}
      ${cel?.offered.length ? html`<section class="hcard" id="pfHolidays">
        <h3 class="hcard-h"><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(DI("party", 18))}</span>Holidays you celebrate</h3>
        <p class="hcard-sub">Your circles shop for you on the ones that are on.${shared ? ` ${shared} ${shared.includes(" and ") ? "are" : "is"} on for everyone in your circles.` : ""}</p>
        ${raw(celebrateRows(cel, "pfh"))}
      </section>` : nothing}
      ${dates.length ? html`<section class="hcard" id="pfDates">
        <h3 class="hcard-h"><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(DI("party", 18))}</span>Special days</h3>
        <div class="date-rows">${dateRows(dates)}</div>
        <button class="btn small" type="button" id="pfDateAdd" style="margin-top:12px">${raw(PLUS)} Add a special day</button>
      </section>` : html`<button class="hh-link" type="button" id="pfDateAdd"><span class="pf-circ-ico" style="background:var(--gold-soft);color:var(--ink)" aria-hidden="true">${raw(DI("party", 22))}</span>
        <span class="mg-txt"><strong>Special days</strong><small>A graduation, an anniversary, a wedding: days your people can shop for</small></span>${raw(PLUS)}</button>`}
      ${pets.length ? petsCard(pets, { edit: true, title: hh ? "Our pets" : "Pets" })
        : html`<button class="hh-link" type="button" id="pfPetAdd"><span class="pf-circ-ico" style="background:var(--gold-soft);color:var(--ink)" aria-hidden="true">${raw(DI("paw", 22))}</span>
          <span class="mg-txt"><strong>Got pets?</strong><small>Add them so your people can spoil them too</small></span>${raw(PLUS)}</button>`}
      <button class="hh-link" type="button" id="pfCircles"><span class="pf-circ-ico" aria-hidden="true">${raw(PEOPLE_I)}</span>
        <span class="mg-txt"><strong>${state.groups.length ? plural(state.groups.length, "circle", "circles") : "Start or join a circle"}${hh ? ` · ${householdLabel(hh)}` : ""}</strong>${state.groups.length ? html`<small>${state.groups.map((g) => g.name).join(", ")}</small>` : nothing}</span>${raw(CHEV)}</button>
      ${state.groups.length ? html`<p class="pf-seen">Everyone in ${raw(circlesSeeing())} sees this page. <button class="linkbtn" type="button" id="pfPreview">Preview</button></p>` : nothing}
    </div>
  </div>`);
  wirePetsCard(v, pets, petOwner);
  if (cel?.offered.length) wireCelebrate(v, cel, "pfh");
  wireDateRows(v, dates, { hh: !!hh });
  $("#pfDateAdd", v).onclick = () => openDateSheet(null, { hh: !!hh });
  wireGear();
  v.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => (b.dataset.edit === "know" ? pickKnowSection() : b.dataset.edit === "all" ? pickProfileSection() : openProfileSection(b.dataset.edit))));
  // Gift style tiles scroll sideways: touch and trackpads do that on their own; a mouse wheel scrolls them too,
  // and the fade on the right goes away once you reach the end.
  const tiles = $("#pfTiles", v);
  if (tiles) {
    const edge = () => tiles.classList.toggle("more", tiles.scrollLeft + tiles.clientWidth < tiles.scrollWidth - 4);
    tiles.addEventListener("scroll", edge, { passive: true });
    tiles.addEventListener("wheel", (e) => {
      if (tiles.scrollWidth <= tiles.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const max = tiles.scrollWidth - tiles.clientWidth;
      if ((e.deltaY > 0 && tiles.scrollLeft >= max) || (e.deltaY < 0 && tiles.scrollLeft <= 0)) return;
      e.preventDefault();
      tiles.scrollLeft += e.deltaY;
    }, { passive: false });
    requestAnimationFrame(edge);
  }
  $("#todoHide", v)?.addEventListener("click", () => { try { localStorage.setItem(PF_TODO_KEY, state.me.id); } catch {} render(); });
  $("#pfPreview", v)?.addEventListener("click", () => { state.profilePreview = true; window.scrollTo(0, 0); render(); });
  $("#pfWishes", v).onclick = () => setTab("mine");
  $("#pfPetAdd", v)?.addEventListener("click", () => editPet(null, petOwner));
  $("#pfCirclesN", v).onclick = () => $("#pfCircles", v).click();
  $("#pfCircles", v).onclick = () => {
    if (!state.groups.length) return setTab("family");
    openSheet(`<h3>Your circles</h3>${myCirclesCard().replace(/<h3 class="hcard-h"[\s\S]*?<\/h3>/, "")}`, (el) => {
      wireMyCircles(el);
      el.querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => { closeSheet(); openHousehold(b.dataset.openHh); }));
      el.querySelectorAll("[data-mc-open]").forEach((b) => b.addEventListener("click", closeSheet));
    });
  };
}

// Your page as someone in your circles sees it: household and pets, bio, loves, nopes, already has, good to know.
function renderProfilePreview() {
  const p = state.me.profile || { sizes: {} };
  const me = everyone().find((m) => m.id === state.me.id) || { id: state.me.id, name: state.me.name };
  setHero(`<button class="back" type="button" id="backBtn">${BACK} Profile</button>${heroTitle("", state.me.name)}`, heroCover({ id: state.me.id, profile: p }));
  const home = me.householdId ? homeCard(me, false) : petsCard(petsOf(`m:${state.me.id}`), { title: `${state.me.name}'s pets` });
  const hints = hintsCard(p, true), know = knowCard(p);
  const v = $("#view");
  show(v, html`<div class="pf-main">
    <div class="pv-note"><strong>This is how your people see you</strong>Everyone in ${raw(circlesSeeing())} sees the same page. They never see your circles, budget or gift ideas.</div>
    ${home === nothing && hints === nothing && know === nothing ? html`<div class="empty"><strong>Nothing here yet</strong><p>Add a birthday, sizes and a few loves so your people know what to get you.</p></div>` : html`${home}${hints}${know}`}
    <button class="hh-link" type="button" id="pvList"><span class="mg-txt"><strong>Your wish list</strong><small>Shown right under this</small></span>${raw(CHEV)}</button>
  </div>`);
  const back = () => { state.profilePreview = false; window.scrollTo(0, 0); render(); };
  $("#backBtn").onclick = back;
  v.querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => openHousehold(b.dataset.openHh)));
  $("#pvList", v).onclick = () => setTab("mine");
}

// Someone in your household or someone you look after, on the same page as yours. Edit (only for people you look after) uses
// their profile sheet; their list has the rest (add wishes, hand it over, remove them).
async function renderLookedAfterProfile(m, strip) {
  const name = m.name;
  profileHero(strip, `${name}'s profile`);
  const v = $("#view");
  const list = await load(`list?member=${encodeURIComponent(m.id)}`);
  if (state.tab !== "profile" || state.profileWho !== `m:${m.id}`) return;
  const member = list.member, p = member.profile || { sizes: {} };
  const n = (list.items || []).length;
  const filled = hasHints(p) || hasProfile(p);
  // Someone in your household with their own account: their page, view only.
  const edit = canEditMember(m);
  const bio = p.bio || (edit ? `You look after ${name}'s list${m.kid ? "" : `. ${name} isn't on Hints`}.` : "");
  show(v, html`<div class="pf-layout">
    <section class="pf">
      ${raw(coverHtml(p, "", m.id))}
      ${edit ? html`<div class="pf-acts"><button class="pf-ib" type="button" id="laEdit" aria-label=${`Edit ${name}'s profile`} title=${`Edit ${name}'s profile`}>${raw(PENCIL)}</button></div>` : nothing}
      <div class="pf-body">
        ${raw(avatar(name, m.id).replace('class="avatar"', 'class="avatar huge"'))}
        <h2 class="pf-name">${name}</h2>
        ${bio ? html`<p class="pf-bio">${bio}</p>` : nothing}
        ${p.birthday ? html`<div class="pf-meta">${raw(birthdayPill(p))}</div>` : nothing}
      </div>
    </section>
    <div class="pf-main">
      ${filled ? html`${hintsCard(p, true)}${knowCard(p)}` : edit ? html`<section class="hcard"><div class="hcard-empty">Add ${name}'s birthday, sizes, loves and allergies so everyone knows what to get.
        <br><button class="btn small" type="button" id="laEdit2">${raw(PLUS)} Add details</button></div></section>`
        : html`<section class="hcard"><div class="hcard-empty">${name} hasn't added a birthday, sizes or loves yet.</div></section>`}
      <button class="hh-link" type="button" id="laList">${raw(avatar(name, m.id))}<span class="mg-txt"><strong>${name}'s wish list</strong><small>${plural(n, "wish", "wishes")}${edit ? ". Add wishes, hand the list over" : ""}</small></span>${raw(CHEV)}</button>
    </div>
  </div>`);
  wireGear();
  const editIt = () => editManagedProfile(member, name);
  $("#laEdit", v)?.addEventListener("click", editIt);
  $("#laEdit2", v)?.addEventListener("click", editIt);
  $("#laList", v).onclick = () => setTab("family", m.id);
}

// A pet's page: photo, kind, birthday, favorite things and notes.
function renderPetProfile(pet, strip, owner) {
  profileHero(strip, `${pet.name}'s profile`);
  const favs = petFavs(pet);
  const v = $("#view");
  show(v, html`<div class="pf-layout">
    <section class="pf">
      ${raw(coverHtml(null))}
      <div class="pf-acts"><button class="pf-ib" type="button" id="petEdit" aria-label=${`Edit ${pet.name}`} title=${`Edit ${pet.name}`}>${raw(PENCIL)}</button></div>
      <div class="pf-body">
        ${raw(petAvatar(pet, "huge"))}
        <h2 class="pf-name">${pet.name}</h2>
        <p class="pf-bio">${(PET_KIND[pet.kind] || PET_KIND.other).label}</p>
        ${pet.birthday ? html`<div class="pf-meta">${raw(petBdayPill(pet))}</div>` : nothing}
      </div>
    </section>
    <div class="pf-main">
      ${favs.length || pet.notes ? html`<section class="hcard">
        ${favs.length ? html`<h3 class="hcard-h love"><span class="ico">${raw(HEART_I)}</span>Favorite things</h3>${raw(tagList(favs, "love"))}` : nothing}
        ${pet.notes ? html`<h3 class="hcard-h" style=${favs.length ? "margin-top:14px" : nothing}><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(SPARK_I)}</span>Good to know</h3><p class="pf-note">${pet.notes}</p>` : nothing}
      </section>` : html`<section class="hcard"><div class="hcard-empty">Favorite toys and treats, harness size, things they chew up. Your people will spoil ${pet.name} better.
        <br><button class="btn small" type="button" id="petEdit2">${raw(PLUS)} Add details</button></div></section>`}
    </div>
  </div>`);
  wireGear();
  const editIt = () => editPet(pet, owner);
  $("#petEdit", v).onclick = editIt;
  $("#petEdit2", v)?.addEventListener("click", editIt);
}

// One section of your profile in a sheet: about (photo, cover, name, line, birthday), tags (loves and nopes),
// sizes (and already have), style, careful (allergies). The whole form is there but only that section shows, so
// Save keeps the rest as it was. focus can also be "tags-nope", "birthday" or "photo" (the checklist's items).
const PF_SECTIONS = { about: "About you", tags: "Loves and nopes", sizes: "Sizes", style: "Your style", careful: "Allergies and hard nos" };
function openProfileSection(focus) {
  const prof = state.me.profile || { sizes: {} };
  const sec = { "tags-nope": "tags", birthday: "about", photo: "about" }[focus] || (PF_SECTIONS[focus] ? focus : "about");
  const [bm, bd] = prof.birthday ? prof.birthday.split("-").map(Number) : [0, 0];
  // Photos save right away; anything saved repaints the page when the sheet closes.
  let changed = false;
  sheet.addEventListener("close", () => { if (changed) { state.stale = true; render(); } }, { once: true });
  const done = (msg) => { changed = true; closeSheet(); if (msg) toast(msg); };
  // The app's own helpers (picTap, avatar, coverHtml, nameFields, bdayPick, seg, sizeFieldsHtml, brandChips, tip) escape
  // what they draw, so they go in raw(). Typed values are bound with value= and .value=.
  openSheet(html`<h3>${PF_SECTIONS[sec]}</h3><form class="pf-edit pf-sheet" id="profileForm" autocomplete="off">
    <div class="set-card" id="ed-about" ?hidden=${sec !== "about"}>
      <h4>About you</h4>
      <div class="photo-row">
        ${raw(picTap(`<span id="mePhoto">${avatar(state.me.name, state.me.id).replace('class="avatar"', 'class="avatar huge"')}</span>`, PHOTOS.has(state.me.id), 'id="pickPhoto"'))}
        <input type="file" accept="image/*" id="photoFile" hidden>
      </div>
      <hr class="set-div">
      <span class="flabel">Cover photo</span>
      ${raw(picTap(`<span class="cover-prev" id="meCover">${coverHtml(prof)}</span>`, !!prof.cover, 'id="pickCover" data-cover', "cover"))}
      <button class="linkbtn danger" type="button" id="removeCover" ?hidden=${!prof.cover}>Remove cover</button>
      <input type="file" accept="image/*" id="coverFile" hidden>
      <hr class="set-div">
      ${raw(nameFields("Your", state.me.name, state.me.lastName || ""))}
      <label class="field"><span>A line about you <span class="counter" id="bioCount"></span></span>
        <input class="input" name="bio" id="bioIn" maxlength="100" value=${prof.bio || ""} placeholder="A few words about you"></label>
      <span class="flabel">Birthday</span>
      ${raw(bdayPick("bmonth", "bday", bm, bd))}
    </div>

    <div class="set-card" id="ed-tags" ?hidden=${sec !== "tags"}>
      <h4>Loves and nopes</h4>
      <p>Big or small, anything that helps someone pick a gift. Tap one to move it to the other side.</p>
      ${raw(seg("Add to", [["likes", `${DI("heart", 15)} Loves`], ["dislikes", "Nopes"]], focus === "tags-nope" ? "dislikes" : "likes", "two lovenope"))}
      <div class="tag-add">
        <input class="input" id="tagIn" maxlength="40" enterkeyhint="done" autocomplete="off" aria-label="Add a love or nope">
        <button class="btn small" type="button" id="tagAdd">${raw(PLUS)} Add</button>
      </div>
      <div class="tag-cols">
        <div class="tag-col" data-col="likes"><button class="tag-col-h" type="button" data-mode="likes"><span style="color:var(--brand);display:inline-flex" aria-hidden="true">${raw(HEART_I)}</span>Loves <em id="likeN"></em><span class="here" aria-hidden="true">Adding here</span></button><div class="tags edit" id="likeTags"></div></div>
        <div class="tag-col" data-col="dislikes"><button class="tag-col-h" type="button" data-mode="dislikes"><span style="display:inline-flex" aria-hidden="true">${raw(NOPE_I)}</span>Nopes <em id="nopeN"></em><span class="here" aria-hidden="true">Adding here</span></button><div class="tags edit" id="nopeTags"></div></div>
      </div>
      <div class="tag-ideas">
        <div class="tag-ideas-h"><span>Need ideas? Tap to add</span><button class="linkbtn" type="button" id="moreIdeas">More ideas</button></div>
        <div class="tags" id="ideaTags"></div>
      </div>
    </div>

    <div class="set-card" id="ed-sizes" ?hidden=${sec !== "sizes"}>
      <h4>Sizes</h4>
      ${raw(sizeFieldsHtml(prof.sizes || {}, "font-size:var(--fs-md);color:var(--muted);margin-bottom:4px"))}
      <label class="field" style="margin-top:10px"><span style="font-size:var(--fs-md);color:var(--muted);margin-bottom:4px">Already have <em style="font-weight:600">(commas between)</em></span><input class="input" name="owns" maxlength="400" value=${(prof.owns || []).join(", ")} placeholder="So nobody buys you a second one"></label>
    </div>

    <div class="set-card" id="ed-style" ?hidden=${sec !== "style"}>
      <h4>Your style</h4>
      <span class="flabel" style="margin-top:8px">Favorite brands</span>
      <div id="brandChips">${raw(brandChips(prof.brands || [], true))}</div>
      <div class="brand-add">
        <input class="input" id="brandIn" maxlength="40" placeholder="Add a store or brand" autocomplete="off" enterkeyhint="done" aria-label="Add a favorite brand">
        <button class="btn small" type="button" id="brandAdd">${raw(PLUS)} Add</button>
      </div>
      <div class="pick-chips brand-sug" id="brandSug" aria-label="Suggestions" hidden></div>
      <span class="flabel">Gift style${raw(tip(`How you like to get gifts. Pick up to ${GIFT_STYLE_MAX}.`))}</span>
      <div class="pick-chips" id="styleChips">${GIFT_STYLES.map(([k]) => html`<button class="chip" type="button" data-style=${k} aria-pressed=${String((prof.giftStyle || []).includes(k))}>${raw(DI(STYLE_ICON[k], 16))}${styleName(k)}</button>`)}</div>
      <span class="flabel">Favorite colors <em>(pick any)</em></span>
      <div class="swatches" id="colorPick">${FAV_COLORS.map(([k, l, c]) => html`<button class="swatch" type="button" data-color=${k} aria-pressed=${String((prof.colors || []).includes(k))} aria-label=${l} title=${l} style=${`--c:${c};${["white", "yellow", "silver"].includes(k) ? "--tick:#2A1E22" : ""}`}></button>`)}</div>
      <span class="flabel">Colors to skip <em>(the ones you'd never wear)</em></span>
      <div class="swatches" id="colorNoPick">${FAV_COLORS.map(([k, l, c]) => html`<button class="swatch no" type="button" data-colorno=${k} aria-pressed=${String((prof.colorsNo || []).includes(k))} aria-label=${`Skip ${l}`} title=${l} style=${`--c:${c};${["white", "yellow", "silver"].includes(k) ? "--tick:#2A1E22" : ""}`}></button>`)}</div>
      <span class="flabel">Jewelry metals <em>(pick any)</em></span>
      <div class="swatches" id="metalPick">${METALS.map(([k, l, c]) => html`<button class="swatch" type="button" data-metal=${k} aria-pressed=${String((prof.metals || []).includes(k))} aria-label=${l} title=${l} style=${`--c:${c};${k === "gunmetal" ? "" : "--tick:#2A1E22"}`}></button>`)}</div>
      <label class="check"><span>I like mixed metals<small>Gold and silver together is fine</small></span><input type="checkbox" name="mixedMetals" ?checked=${!!prof.mixedMetals}></label>
    </div>

    <div class="set-card" id="ed-careful" ?hidden=${sec !== "careful"}>
      <h4>Allergies and hard nos</h4>
      <p>Shown with a heads up on your page, so nobody misses it.</p>
      <textarea class="input" name="avoid" maxlength="300" aria-label="Allergies and hard nos" placeholder="Allergies, materials or anything to avoid" .value=${prof.avoid || ""}></textarea>
    </div>

    <div class="err" hidden></div>
    <button class="btn primary wide" type="submit">Save</button>
  </form>`, (v) => {
  if (focus === "birthday") setTimeout(() => openBdPick(v), 300);

  // Photo saves right away, like before.
  const file = $("#photoFile", v);
  $("#pickPhoto", v).onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    const btn = $("#pickPhoto", v);
    btn.disabled = true;
    try {
      const photo = await squarePhoto(f);
      if (!photo) { btn.disabled = false; return; }
      await api("profile", { photo }); changed = true; toast("Photo saved"); $("#mePhoto", v).innerHTML = avatar(state.me.name, state.me.id).replace('class="avatar"', 'class="avatar huge"'); }
    catch (e) { oops(e.message); }
    btn.disabled = false;
  };
  $("#removePhoto", v)?.addEventListener("click", async () => {
    try { await api("profile", { photo: "" }); PHOTOS.delete(state.me.id); changed = true; toast("Photo removed"); $("#mePhoto", v).innerHTML = avatar(state.me.name, state.me.id).replace('class="avatar"', 'class="avatar huge"'); }
    catch (e) { oops(e.message); }
  });

  // Cover photo saves right away too, cropped wide (3:1). Removing it brings back the favorite-colors cover.
  const coverFile = $("#coverFile", v), pickCover = $("#pickCover", v), removeCover = $("#removeCover", v);
  const showCover = (src) => {
    const has = !!state.me.profile?.cover;
    $("#meCover", v).innerHTML = coverHtml(state.me.profile, src);
    pickCover.classList.toggle("empty", !has);
    pickCover.setAttribute("aria-label", has ? "Change cover" : "Add a cover");
    const hint = pickCover.nextElementSibling?.querySelector(".pic-hint");
    if (hint) hint.textContent = has ? "Tap the picture to change it" : "Tap the picture to add a cover";
    removeCover.hidden = !has;
  };
  pickCover.onclick = () => coverFile.click();
  coverFile.onchange = async () => {
    const f = coverFile.files[0];
    coverFile.value = "";
    if (!f) return;
    pickCover.disabled = true;
    try {
      const cover = await squarePhoto(f, { side: 960, aspect: 3 });
      if (cover) {
        await api("profile", { cover });
        state.me.profile = { ...state.me.profile, cover: String(Date.now()) }; changed = true;
        toast("Cover saved"); showCover(cover);
      }
    } catch (e) { oops(e.message); }
    pickCover.disabled = false;
  };
  removeCover.onclick = async () => {
    try { await api("profile", { cover: "" }); state.me.profile = { ...state.me.profile, cover: null }; changed = true; toast("Cover removed"); showCover(); }
    catch (e) { oops(e.message); }
  };

  // Bio counter.
  const bioIn = $("#bioIn", v), bioCount = $("#bioCount", v);
  const countBio = () => { const left = 100 - bioIn.value.length; bioCount.textContent = left <= 30 ? `${left} left` : ""; };
  bioIn.oninput = countBio; countBio();

  // Loves and nopes. Kept here until Save.
  const lists = { likes: [...(prof.likes || [])], dislikes: [...(prof.dislikes || [])] };
  let mode = focus === "tags-nope" ? "dislikes" : "likes", ideaAt = 0;
  const tagIn = $("#tagIn", v);
  const other = (m) => (m === "likes" ? "dislikes" : "likes");
  const find = (m, t) => lists[m].findIndex((x) => x.toLowerCase() === t.toLowerCase());
  const editChip = (t, m, k) => html`<span class=${`tag ${m === "likes" ? "love" : "nope"}`} style="--i:0" data-move=${`${m}:${k}`} role="button" tabindex="0" aria-label=${`${t}, move to ${m === "likes" ? "Nopes" : "Loves"}`}>
    <i aria-hidden="true">${raw(tagIcon(t, m === "dislikes"))}</i><span>${t}</span><button type="button" data-drop=${`${m}:${k}`} aria-label=${`Remove ${t}`}>&times;</button></span>`;
  const paint = () => {
    for (const [m, el, n] of [["likes", "#likeTags", "#likeN"], ["dislikes", "#nopeTags", "#nopeN"]]) {
      show($(el, v), lists[m].length ? lists[m].map((t, k) => editChip(t, m, k)) : html`<p class="tags-empty">${m === "likes" ? "Nothing yet" : "Nothing yet. Lucky them."}</p>`);
      $(n, v).textContent = lists[m].length ? `(${lists[m].length})` : "";
    }
    v.querySelectorAll(".tag-col").forEach((c) => c.classList.toggle("on", c.dataset.col === mode));
    v.querySelectorAll(".tag-col-h").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    v.querySelectorAll(".seg.lovenope button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === mode)));
    tagIn.placeholder = mode === "likes" ? "Something you love" : "Something to skip";
    const used = new Set([...lists.likes, ...lists.dislikes].map((t) => t.toLowerCase()));
    const ideas = TAG_IDEAS.filter((t) => !used.has(t.toLowerCase()));
    const start = ideas.length ? (ideaAt * 12) % ideas.length : 0;
    $("#ideaTags", v).innerHTML = [...ideas.slice(start), ...ideas.slice(0, start)].slice(0, 12)
      .map((t, k) => `<button class="tag" type="button" style="--i:${k}" data-idea="${esc(t)}"><i aria-hidden="true">${tagIcon(t)}</i><span>${esc(t)}</span></button>`).join("");
    $("#moreIdeas", v).hidden = ideas.length <= 12;
  };
  const add = (raw, m = mode) => {
    let added = 0;
    for (const part of raw.split(/[,;\n]+/)) {
      const t = part.replace(/\s+/g, " ").trim().slice(0, 40);
      if (!t) continue;
      if (find(m, t) >= 0) { toast(`${t} is already there`); continue; }
      const o = find(other(m), t);
      if (o >= 0) lists[other(m)].splice(o, 1);
      if (lists[m].length >= 30) { toast("That's plenty. Keep it to 30."); break; }
      lists[m].push(t); added++;
    }
    if (added) buzz();
    paint();
  };
  wireSeg($(".seg.lovenope", v), (val) => { mode = val; paint(); tagIn.focus(); });
  $("#tagAdd", v).onclick = () => { add(tagIn.value); tagIn.value = ""; tagIn.focus(); };
  tagIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(tagIn.value); tagIn.value = ""; } });
  $("#moreIdeas", v).onclick = () => { ideaAt++; paint(); };
  const moveTo = (el) => {
    const [m, k] = el.dataset.move.split(":");
    const [t] = lists[m].splice(+k, 1);
    lists[other(m)].push(t);
    buzz(); paint();
    toast(`Moved ${t} to ${m === "likes" ? "Nopes" : "Loves"}`);
  };
  v.querySelector("#ed-tags").addEventListener("click", (e) => {
    const drop = e.target.closest("[data-drop]"), move = e.target.closest("[data-move]"), idea = e.target.closest("[data-idea]"), pick = e.target.closest("[data-mode]");
    if (pick) { mode = pick.dataset.mode; paint(); }
    else if (drop) { const [m, k] = drop.dataset.drop.split(":"); lists[m].splice(+k, 1); paint(); }
    else if (move) moveTo(move);
    else if (idea) add(idea.dataset.idea);
  });
  v.querySelector("#ed-tags").addEventListener("keydown", (e) => {
    const move = e.target.closest?.("[data-move]");
    if (move && e.target === move && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); moveTo(move); }
  });
  paint();

  // Favorite brands: typed or picked from the list, shown as chips.
  const brands = [...(prof.brands || [])];
  const brandIn = $("#brandIn", v);
  const paintBrands = () => {
    $("#brandChips", v).innerHTML = brandChips(brands, true);
    v.querySelectorAll("[data-unbrand]").forEach((b) => (b.onclick = () => { brands.splice(+b.dataset.unbrand, 1); paintBrands(); }));
  };
  const addBrand = () => {
    const name = brandIn.value.replace(/\s+/g, " ").trim();
    brandIn.value = "";
    paintSug();
    if (!name) return;
    if (brands.some((b) => b.toLowerCase() === name.toLowerCase())) return toast(`${name} is already on there`);
    if (brands.length >= 20) return toast("That's a lot of brands. Keep it to 20.");
    brands.push(name);
    paintBrands();
  };
  paintBrands();
  $("#brandAdd", v).onclick = () => { addBrand(); brandIn.focus(); };
  brandIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBrand(); } });
  // Stores that match what's typed show as chips to tap (names starting with it first), like the gift card picker.
  const sug = $("#brandSug", v);
  const paintSug = () => {
    const q = brandIn.value.trim().toLowerCase();
    const have = new Set(brands.map((b) => b.toLowerCase()));
    const names = !q ? [] : [...GIFT_LIST.filter((g) => g.name.toLowerCase().startsWith(q)), ...GIFT_LIST.filter((g) => !g.name.toLowerCase().startsWith(q) && g.name.toLowerCase().includes(q))]
      .map((g) => g.name).filter((n) => !have.has(n.toLowerCase())).slice(0, 6);
    show(sug, html`${names.map((n) => html`<button class="chip" type="button" data-v=${n}>${raw(PLUS)}${n}</button>`)}`);
    sug.hidden = !names.length;
    sug.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => { brandIn.value = b.dataset.v; addBrand(); paintSug(); buzz(); }));
  };
  brandIn.addEventListener("input", paintSug);
  // Gift style: tap on and off, up to GIFT_STYLE_MAX. Surprise me and Stick to my list swap with each other.
  const picked = (attr) => [...v.querySelectorAll(`[${attr}][aria-pressed="true"]`)].map((b) => b.getAttribute(attr));
  v.querySelectorAll("[data-style]").forEach((b) => (b.onclick = () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    const other = { surprise: "list", list: "surprise" }[b.dataset.style];
    if (on && other) v.querySelector(`[data-style="${other}"]`)?.setAttribute("aria-pressed", "false");
    if (on && picked("data-style").length >= GIFT_STYLE_MAX) return toast(`Pick up to ${GIFT_STYLE_MAX}`);
    b.setAttribute("aria-pressed", String(on));
    buzz();
  }));
  // Favorite colors and colors to skip: pick any. Picking one on one side takes it off the other.
  for (const [attr, other] of [["data-color", "data-colorno"], ["data-colorno", "data-color"]]) {
    v.querySelectorAll(`[${attr}]`).forEach((b) => (b.onclick = () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      if (on) v.querySelector(`[${other}="${b.getAttribute(attr)}"]`)?.setAttribute("aria-pressed", "false");
      buzz();
    }));
  }
  v.querySelectorAll("[data-metal]").forEach((b) => (b.onclick = () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); buzz(); }));
  wireForm($("#profileForm", v), async (f) => {
    if (!!f.bmonth !== !!f.bday) throw new Error("Pick both a month and a day for your birthday, or leave both empty.");
    if (brandIn.value.trim()) addBrand();
    if (tagIn.value.trim()) { add(tagIn.value); tagIn.value = ""; }
    const pad = (n) => String(n).padStart(2, "0");
    await api("profile", {
      name: f.name,
      lastName: f.lastName,
      bio: f.bio,
      birthday: f.bmonth ? `${pad(f.bmonth)}-${pad(f.bday)}` : "",
      sizes: Object.fromEntries(SIZE_ALL.map(([k]) => [k, f[`size_${k}`] || ""])),
      avoid: f.avoid,
      brands,
      giftStyle: picked("data-style"),
      colors: picked("data-color"),
      colorsNo: picked("data-colorno"),
      metals: picked("data-metal"),
      mixedMetals: !!f.mixedMetals,
      likes: lists.likes,
      dislikes: lists.dislikes,
      owns: String(f.owns || "").split(",").map((x) => x.trim()).filter(Boolean),
    });
    buzz();
    done("Saved");
  });
  });
}

// Settings section icons (menu rows and the side list).
const svgI = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const SET_I = {
  look: svgI('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>'),
  notify: svgI('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
  signin: svgI('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  list: svgI('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>'),
  circles: svgI('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>'),
  household: svgI('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  help: svgI('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.3-2.5 4"/><path d="M12 17.5h.01"/>'),
  account: svgI('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  inbox: svgI('<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/>'),
  out: svgI('<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>'),
  looked: svgI('<circle cx="8" cy="7" r="3"/><path d="M2.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="10" r="2.3"/><path d="M14 19a3.8 3.8 0 0 1 7 0"/>'),
};
export const CHEV_R = '<svg class="chev-r" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
