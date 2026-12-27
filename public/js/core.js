// Shared by every screen: small helpers, drawn icons, the API call, header, sheets and confirm dialogs, app state and routing (render, readHash), occasions and the desktop sidebar.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
import { $, LOCK } from "./base.js";
import { finishJoin, invite, openTour, renderWaiting, renderWelcome, requirePin } from "./welcome.js";
import { renderMine } from "./my-list.js";
import { addThing, rangeLabel, squarePhoto } from "./add.js";
import { copySeenOnce, renderFamily, updateAppBadge } from "./circles.js";
import { renderHousehold, renderPerson } from "./person.js";
import { renderTracker } from "./budget.js";
import { MONTHS, renderProfile } from "./profile.js";
import { dropBrowserPush, noteHouseholdChange, renderSettings, syncPush, wireSeg } from "./settings.js";
import { draw, html, nothing, raw, show } from "./view.js";
export const API = "/api/";
const TOKEN_KEY = "wishlist-token";
export const CACHE_KEY = "wishlist-cache";
export const TEXT_KEY = "wishlist-text";

// ---------- tiny helpers ----------
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const money = (c) => (c == null ? "" : (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: c % 100 ? 2 : 0 }));
export const priceIn = (c) => (c == null ? "" : String(c / 100));
export const initial = (n) => (n || "?").trim().charAt(0).toUpperCase();
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const reduceMotion = () => document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
export const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
export const AV_COLORS = ["#7A1B36", "#2F6B4F", "#33407A", "#6A3667", "#A0651A", "#A23B6D", "#4F7A2B", "#2C7A86"];
// A circle's own colour: the same one its initials tile uses, so the tile, the switcher and the header all match.
export const circleColor = (id) => AV_COLORS[hash(`g:${id}`) % AV_COLORS.length];
// Profile photos: member id -> photo version (when it was last changed). Filled from every API answer that lists people.
export const PHOTOS = new Map();
export function notePhotos(people) { for (const p of people || []) if (p?.id) p.photo ? PHOTOS.set(p.id, p.photo) : PHOTOS.delete(p.id); }
// Keys: a person's id, "g:<id>" for a circle, "h:<id>" for a household, "p:<id>" for a pet.
export const photoUrl = (id) => {
  const [k, v] = id.startsWith("g:") ? ["g", id.slice(2)] : id.startsWith("h:") ? ["h", id.slice(2)] : id.startsWith("p:") ? ["p", id.slice(2)] : ["m", id];
  return `${API}photo?${k}=${encodeURIComponent(v)}&v=${encodeURIComponent(PHOTOS.get(id))}`;
};
// Up to two initials for a circle or household: "Book club" BC, "Alexis & Sam" AS, "Jen's household" J.
function initials2(n) {
  const w = String(n || "").replace(/'s household$/i, "").split(/\s+/).filter((x) => x && !/^(&|and|the|\+)$/i.test(x));
  return (w.slice(0, 2).map((x) => x.charAt(0)).join("") || "?").toUpperCase();
}
// Picture for a circle (key "g:<id>") or household ("h:<id>"): its photo, or initials on a rounded square.
// A household without a photo is split down the middle between two of its people (their photos or initials),
// people who use the app and have a photo first.
// memberIds: whose faces to split it between, when it isn't a household in state.households (a household request).
export function tileAvatar(name, key, size, memberIds) {
  if ((key.startsWith("h:") || memberIds) && !PHOTOS.has(key)) {
    const ids = memberIds || state.households?.[key.slice(2)]?.memberIds || [];
    const known = new Map(everyone().map((m) => [m.id, m]));
    if (state.me) known.set(state.me.id, { id: state.me.id, name: state.me.name });
    const people = ids.map((id) => known.get(id)).filter(Boolean)
      .map((m, n) => ({ m, rank: (m.id === state.me?.id ? 0 : 4) + (PHOTOS.has(m.id) ? 0 : 2) + (m.managedBy ? 1 : 0), n }))
      .sort((a, b) => a.rank - b.rank || a.n - b.n).slice(0, 2).map((x) => x.m);
    if (people.length === 2) {
      const half = (m) => `<span class="half" style="background:${AV_COLORS[hash(m.id) % AV_COLORS.length]}">${esc(initial(m.name))}${PHOTOS.has(m.id) ? `<img src="${esc(photoUrl(m.id))}" alt="" loading="lazy" data-gone="remove">` : ""}</span>`;
      return `<span class="avatar tile split${size === true ? " big" : size ? ` ${size}` : ""}" aria-hidden="true">${people.map(half).join("")}</span>`;
    }
  }
  return avatar(name, key, size).replace('class="avatar', 'class="avatar tile').replace(`aria-hidden="true">${esc(initial(name))}`, `aria-hidden="true">${esc(initials2(name))}`);
}
// "Add a photo / Remove" row for a circle or household. save(dataUrl) and save("") to remove.
// The picture itself is the button (a camera badge on it says so), with one line beside it saying what a tap does.
// what: "photo" (with its own Remove photo link) or another word (the caller adds its own remove, as the cover does).
export const picTap = (pic, has, attrs, what = "photo") => `<button class="pic-tap${has ? "" : " empty"}" type="button" ${attrs} aria-label="${has ? `Change ${what}` : `Add a ${what}`}">${pic}<span class="pic-badge" aria-hidden="true">${CAMERA}</span></button>
  <div class="btns"><span class="pic-hint">${has ? "Tap the picture to change it" : `Tap the picture to add a ${what}`}</span>
  ${has && what === "photo" ? `<button class="linkbtn pic-drop" type="button" ${attrs.includes("id=") ? 'id="removePhoto"' : "data-drop-photo"}>Remove photo</button>` : ""}</div>`;
export const photoRowHtml = (name, key) => `<div class="photo-row">${picTap(tileAvatar(name, key, "huge"), PHOTOS.has(key), "data-pick-photo")}
  <input type="file" accept="image/*" data-photo-file hidden></div>`;
export function wirePhotoRow(el, save, { tile = true } = {}) {
  const file = el.querySelector("[data-photo-file]"), pick = el.querySelector("[data-pick-photo]");
  if (!pick) return;
  pick.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    pick.disabled = true;
    try { const photo = await squarePhoto(f, { tile }); if (photo) await save(photo); else pick.disabled = false; }
    catch (e) { oops(e); pick.disabled = false; }
  };
  el.querySelector("[data-drop-photo]")?.addEventListener("click", async () => { try { await save(""); } catch (e) { oops(e); } });
}
export function avatar(name, id, size) {
  const pic = id && PHOTOS.has(id) ? `<img src="${esc(photoUrl(id))}" alt="" loading="lazy" data-gone="remove">` : "";
  return `<span class="avatar${size === true ? " big" : size ? ` ${size}` : ""}" style="background:${AV_COLORS[hash(id || name) % AV_COLORS.length]}" aria-hidden="true">${esc(initial(name))}${pic}</span>`;
}
// ---------- drawn icons ----------
// "How it works" in a header: a round question mark button.
export const HELP_Q = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.2v.4"/><path d="M12 18.5h.01" stroke-width="3.2"/></svg>';
// The same ? in the same spot (top right of the header) on My list, Circles and Budget.
export const helpQ = (id) => `<button class="hero-gear hero-q" type="button" id="${id}" aria-label="How it works" title="How it works">${HELP_Q}</button>`;
// A soft letter tile, like a label on a jar, until the item has a photo.
// Item tiles: the product photo when the link gave us one, otherwise a little drawing picked from the name.
export const ICON_PATHS = {
  gift: "M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z",
  card: "M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20M6 15h4",
  bottle: "M10 2h4v4h-4zM7 9a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM7 13h10",
  device: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2",
  headphones: "M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3",
  game: "M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.6C2.6 9.4 2 14.5 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.4-1.4A2 2 0 0 1 9.8 16h4.4a2 2 0 0 1 1.4.6L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.5-.6-6.6-.7-7.3A4 4 0 0 0 17.3 5z",
  toy: "M6 11h4M8 9v4M15 12h.01M18 10h.01M17.32 5H6.68a4 4 0 0 0-3.98 3.59C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.41.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.69-7.26A4 4 0 0 0 17.32 5z", // game controller
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z",
  shoe: "M3 17V12l2-3h2v2h3l1.5-4H14l1 4 3.5 1A3 3 0 0 1 21 15v2zM3 17v1.5a.5.5 0 0 0 .5.5h17a.5.5 0 0 0 .5-.5V17M10 11l1 2M13 11l.5 2",
  shirt: "M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.2a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.4-2.2z",
  gem: "M6 3h12l4 6-10 13L2 9zM11 3 8 9l4 13 4-13-3-6M2 9h20",
  mug: "M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2",
  pan: "M2 11h14a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5zM16 11h6M6 8c0-1 1-1 1-2M10 8c0-1 1-1 1-2",
  candle: "M9 10h6v11H9zM12 10V7M12 2c1.5 1.5 1.5 3 0 4.5C10.5 5 10.5 3.5 12 2zM6 21h12",
  pack: "M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M8 21v-5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v5M8 10h8",
  treat: "M8 22h8M7 10h10M12 15v7M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5z",
  ticket: "M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2zM13 5v2M13 17v2M13 11v2",
};
const ICON_RULES = [
  [/gift ?card|e-?gift|voucher/i, "card"],
  [/perfume|parfum|cologne|fragrance|eau de|lipstick|makeup|mascara|skin ?care|serum|lotion|moisturi|nail polish|shampoo|beauty/i, "bottle"],
  [/kindle|paperwhite|ipad|tablet|laptop|iphone|phone|camera|smart ?watch|apple watch|charger|\btv\b|monitor|echo|alexa|keyboard|mouse/i, "device"],
  [/headphone|earbud|airpod|speaker|soundbar|beats/i, "headphones"],
  [/playstation|ps5|xbox|nintendo|switch|controller|video game/i, "game"],
  [/lego|puzzle|\btoy|doll|plush|board game|blocks/i, "toy"],
  [/book|novel|journal|notebook|comic|kindle unlimited/i, "book"],
  [/slipper|shoe|sneaker|boot|sandal|heels|loafer|crocs/i, "shoe"],
  [/shirt|\btop\b|\btee\b|blouse|turtleneck|mock neck|sweater|cardigan|hoodie|jacket|coat|dress|pants|jeans|sock|pajama|scarf|\bhat\b|beanie|glove|legging|robe|sweatshirt/i, "shirt"],
  [/necklace|\bring\b|earring|bracelet|jewel|pendant/i, "gem"],
  [/skillet|\bpans?\b|\bpots?\b|cookware|dutch oven|air fryer|wok|griddle/i, "pan"],
  [/mug|coffee|\btea\b|kitchen|knife|blender|baking/i, "mug"],
  [/candle|blanket|throw|pillow|vase|decor|lamp|frame|plant/i, "candle"],
  [/backpack|tent|camping|hiking|yoga|golf|bike|fitness|dumbbell|\bball\b|fishing/i, "pack"],
  [/wine|whiskey|bourbon|beer|chocolate|candy|cookie|snack/i, "treat"],
  [/ticket|concert|experience|\bspa\b|massage|lesson|class\b/i, "ticket"],
];
export const iconFor = (title) => (ICON_RULES.find(([re]) => re.test(title || "")) || [, "gift"])[1];
// Wish categories: [key, label, icon]. Must match CATEGORIES in src/lib/core.js. The owner can pick one;
// otherwise it's guessed from the title (first match wins, so bags beat "Hat Company" and Kindle beats books).
export const CATS = [
  ["beauty", "Beauty", "bottle"], ["tech", "Tech", "device"], ["clothing", "Clothing", "shirt"], ["shoes", "Shoes", "shoe"],
  ["accessories", "Bags & jewelry", "gem"], ["home", "Home", "candle"], ["kitchen", "Kitchen", "pan"], ["books", "Books", "book"],
  ["toys", "Games & hobbies", "toy"], ["outdoors", "Outdoors & fitness", "pack"], ["treats", "Food & drink", "treat"],
  ["experiences", "Experiences", "ticket"], ["other", "Other", "gift"],
];
export const CAT = Object.fromEntries(CATS.map(([k, label, icon]) => [k, { label, icon }]));
// Fallback for wishes Gemini hasn't sorted yet (items.category_auto, filled right after a save): checked against the
// name and brand. Order matters: first match wins.
const CAT_RULES = [
  [/perfume|parfum|cologne|fragrance|eau de|lipstick|lip (gloss|balm|oil|liner|mask)|makeup|mascara|eyeliner|eyeshadow|eye ?shadow|palette|foundation|concealer|blush|bronzer|highlighter|primer|setting spray|skin ?care|serum|cleanser|toner|moisturi|sunscreen|\bspf\b|retinol|face (mask|wash|oil)|lotion|body (wash|butter|oil|mist|scrub)|bath bomb|nail polish|press-?on|shampoo|conditioner|hair (mask|oil|dryer|straightener)|flat iron|curling|airwrap|hair ?brush|beauty|razor|beard|deodorant|sephora|ulta|glossier|rare beauty|fenty|drunk elephant|sol de janeiro|laneige|olaplex|cerave/i, "beauty"],
  [/kindle|paperwhite|e-?reader|ipad|tablet|laptop|macbook|chromebook|iphone|phone|camera|gopro|polaroid|instax|smart ?watch|apple watch|fitbit|garmin|charger|power ?bank|\bcable\b|\busb\b|\btv\b|monitor|projector|printer|webcam|\becho\b|alexa|google (home|nest)|roku|fire (tv|stick)|chromecast|apple tv|keyboard|(gaming|wireless|computer|magic) mouse|headphone|headset|earbud|airpod|speaker|soundbar|beats|bose|sonos|jbl|drone|\bssd\b|hard drive|router|\bvr\b|oculus|meta quest|smart (plug|bulb|light)|ring doorbell|tile tracker|airtag/i, "tech"],
  [/playstation|ps5|xbox|nintendo|switch|steam deck|controller|video game|lego|puzzle|\btoys?\b|doll|plush|stuffed|squishmallow|funko|barbie|hot wheels|nerf|action figure|play ?set|board game|blocks|card game|\bgames?\b|jigsaw|rc car|remote control car|crayons|coloring|art set|craft kit|slime|magna-?tiles|fisher-?price|melissa (&|and) doug|baby (toy|gym)|teether|rattle/i, "toys"],
  [/book|novel|journal|notebook|comic|manga|planner|calendar|bible|paperback|hardcover|audible|audiobook/i, "books"],
  [/slipper|shoe|sneaker|boot|sandal|heels|loafer|crocs|clogs|\buggs?\b|birkenstock|flip ?flops|mules|cleats|jordans|air max|air force|new balance|converse|\bvans\b|hoka|on cloud/i, "shoes"],
  [/\bbags?\b|tote|purse|handbag|wallet|backpack|duffel|crossbody|clutch|necklace|\brings?\b|earring|bracelet|anklet|jewel|pendant|locket|charm|\bwatch\b|watch band|sunglasses|belt\b|keychain|claw clip|hair clip|scrunchie|headband|cufflink|\btie\b|pandora|kendra scott|mejuri/i, "accessories"],
  [/shirt|crewneck|turtleneck|henley|quarter-?zip|\btee\b|t-shirt|tank top|blouse|\btop\b|sweater|cardigan|hoodie|sweatshirt|pullover|fleece|jacket|coat|parka|puffer|\bvests?\b|dress|skirt|shorts|pants|jeans|joggers|sweatpants|leggings?|sock|pajama|pjs|loungewear|scarf|\bhats?\b|\bcap\b|beanie|gloves?|mittens|robe|underwear|\bbra\b|lingerie|swimsuit|bikini|onesie|romper|jumpsuit|overalls|polo|flannel|outfit|lululemon|aritzia|uniqlo|old navy|\bgap\b|zara|h&m|abercrombie|american eagle|carhartt|patagonia/i, "clothing"],
  [/skillet|\bpans?\b|\bpots?\b|cookware|bakeware|cast iron|dutch oven|air fryer|instant pot|wok|griddle|mug|tumbler|water bottle|stanley|yeti|owala|hydro ?flask|thermos|coffee|espresso|keurig|nespresso|french press|kettle|toaster|blender|stand mixer|kitchenaid|ninja|\btea\b|kitchen|knife|knives|cutting board|spatula|utensil|plates|bowls|cutlery|flatware|glassware|wine glass|baking|lunch ?box|le creuset|our place|caraway|vitamix|cuisinart/i, "kitchen"],
  [/candle|blanket|throw|pillow|vase|decor|lamp|frame|plant|towel|sheets|bedding|duvet|comforter|quilt|mattress|rug|curtain|diffuser|wall art|poster|mirror|clock|storage|organizer|basket|shelf|furniture|chair|desk|ottoman|vacuum|roomba|humidifier|air purifier|bath mat|ornament|christmas tree|wreath|bath ?(&|and) ?body works|pottery barn|west elm|crate (&|and) barrel|target home/i, "home"],
  [/tent|camping|hiking|yoga|golf|bike|cycling|fitness|dumbbell|kettlebell|weights|resistance band|jump rope|treadmill|peloton|running|\bball\b|basketball|football|soccer|baseball|softball|tennis|pickleball|hockey|fishing|kayak|paddle|surf|\bski\b|skis|snowboard|sled|skateboard|scooter|helmet|climbing|hammock|cooler|grill|swim|goggles/i, "outdoors"],
  [/wine|whiskey|whisky|bourbon|beer|vodka|tequila|\bgin\b|\brum\b|champagne|prosecco|cocktail|spirits|chocolate|candy|sweets|cookie|snack|gift basket|cheese|charcuterie|jerky|hot sauce|popcorn|nuts|gourmet|truffle|treats|godiva|harry (&|and) david/i, "treats"],
  [/tickets?|concert|experience|\bspa\b|massage|facial|manicure|lesson|class(es)?\b|workshop|course|membership|subscription|gift card|getaway|\btrip\b|museum|\bzoo\b|aquarium|theater|theatre|broadway|disney ?(world|land)/i, "experiences"],
];
export const ruleCat = (text) => (CAT_RULES.find(([re]) => re.test(text)) || [, "other"])[1];
// The owner's pick, then Gemini's guess, then the keyword rules on the name and brand.
export const catOf = (i) => (i.category && CAT[i.category] ? i.category
  : i.category_auto && CAT[i.category_auto] ? i.category_auto
  : ruleCat(`${i.title || ""} ${i.brand || ""}`));
export const catIcon = (k, size = 15) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON_PATHS[CAT[k].icon]}"/></svg>`;
// "Added today", "Added 3 days ago", "Added Oct 2".
export function addedOn(iso) {
  if (!iso) return "";
  const d = new Date(iso), days = Math.floor((Date.now() - d) / 86400000);
  if (days < 1) return "Added today";
  if (days < 2) return "Added yesterday";
  if (days < 7) return `Added ${days} days ago`;
  return `Added ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) })}`;
}
export const iconTile = (title, id) => `<span class="tile t${hash(id || title) % 4}" data-tile-title="${esc(title)}" data-tile-id="${esc(id)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON_PATHS[iconFor(title)]}"/></svg></span>`;
export const photoTile = (src, title, id, fresh, own) => `<span class="tile photo t${hash(id || title) % 4}${fresh ? " fresh" : ""}${own ? " own" : ""}" data-tile-title="${esc(title)}" data-tile-id="${esc(id)}" aria-hidden="true"><img class="thumb" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
// kind: "item" or "idea". A link we haven't looked at yet gets its photo fetched after the page draws.
// Also looks up a missing price from the link, once (price_checked).
export function tile(i, kind) {
  const src = i.image_url || (kind && imageFound.get(`${kind}:${i.id}`));
  const html = src ? photoTile(src, i.title, i.id, false, i.own_photo) : iconTile(i.title, i.id);
  const need = i.url && kind && (!i.image_checked || (i.price_cents == null && !i.price_checked));
  return need ? html.replace('<span class="tile', `<span data-fetch="${kind}:${esc(i.id)}" class="tile`) : html;
}
// Price under the photo: the real one, a "~$40" guess when the store's price can't be read, or an empty slot that
// fills in when the store price or the guess comes back. cents: the price to show (your own price paid, say).
export const estFound = new Map(); // guesses that came back this session, so redrawn cards keep them
const estTag = (c, extra = "") => `<span class="side-price est"${extra} title="Estimated price">~${money(Math.max(100, Math.round(c / 100) * 100))}</span>`;
// A saved price that's only an estimate (converted from another currency, or found by search, not on the page).
export const isGuess = (i, cents = i.price_cents) => !!i.price_guess && cents === i.price_cents;
export const GUESS_TITLE = "Estimated price. The store's exact price couldn't be read.";
// An estimated price explains itself when tapped (or hovered), instead of a warning line that makes the card taller.
const GUESS_TIP = "Estimated price. The store's exact price couldn't be read, so open the wish to check it.";
export const guessTip = ` role="button" tabindex="0" aria-expanded="false" aria-label="${GUESS_TITLE}" data-tip="${GUESS_TIP}"`;
export function sidePrice(i, kind, cents = i.price_cents) {
  if (cents != null && isGuess(i, cents)) return `<span class="side-price est guess"${guessTip}>~${money(cents)}</span>`;
  if (cents != null) return `<span class="side-price">${money(cents)}</span>`;
  // A ballpark the owner picked beats any estimate.
  if (i.price_range) return `<span class="side-price range">${rangeLabel(i.price_range)}</span>`;
  const key = kind ? `${kind}:${i.id}` : "";
  const lookingUp = !!(kind && i.url && !i.price_checked);
  const slot = lookingUp ? ` data-price-slot="${esc(key)}"` : "";
  const est = i.price_est ?? (key && estFound.get(key));
  if (est) return estTag(est, slot);
  if (kind && (!i.est_checked || lookingUp)) return `<span class="side-price pending"${slot}${i.est_checked ? "" : ` data-est="${esc(key)}"`}></span>`;
  return "";
}
// A store image that won't load (moved, blocked) falls back to the drawing.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (img?.matches?.("img.thumb")) { const t = img.closest(".tile"); t.outerHTML = iconTile(t.dataset.tileTitle, t.dataset.tileId); }
}, true);
// Live prices on someone's list: what the linked store charges right now, and whether it's in stock.
// The server checks each link at most every 12 hours; this remembers answers for the session so going back
// and forth doesn't ask again.
export const liveSeen = new Map();
function liveLine(r, listed, short = false) {
  const at = short ? "" : `at ${esc(r.site)}`;
  if (r.inStock === false) return ["out", `Out of stock ${at} right now`.replace("  ", " ")];
  if (r.price == null) return r.inStock ? ["ok", `In stock ${at}`.trim()] : null;
  if (r.odd) return ["odd", short ? "Price may have changed" : `Price may have changed. Check ${esc(r.site)}`];
  const cents = Math.round(r.price * 100);
  // Converted from another currency (or otherwise not exact): an estimate, never "Now $X".
  if (r.guess) return ["est", short ? `About ${money(cents)} right now` : `About ${money(cents)} right now ${at}`.trim()];
  // The store shows it marked down from a higher regular price.
  if (r.was > r.price) {
    const tag = `<span class="sale-tag">Sale</span>`, was = `<s>${money(Math.round(r.was * 100))}</s>`;
    return ["sale", short ? `${tag} ${money(cents)} ${was}` : `${tag} ${money(cents)} ${was} ${at}`.trim()];
  }
  if (listed != null && Math.abs(cents - listed) >= 100) return cents < listed ? ["down", `↓ Now ${money(cents)} ${at}`.trim()] : ["up", `Now ${money(cents)} ${at}`.trim()];
  return ["ok", short ? "✓ Price checked just now" : `✓ ${money(cents)} right now ${at}`];
}
export function paintLive(el, r) {
  const listed = el.dataset.listed === "" ? null : Number(el.dataset.listed);
  const line = r && liveLine(r, listed, "short" in el.dataset);
  if (!line) { el.hidden = true; return; }
  el.className = `live ${line[0]}`;
  el.innerHTML = line[1];
  if (r.checkedAt) el.title = `Checked ${new Date(r.checkedAt).toLocaleString()}`;
  el.hidden = false;
}
async function fetchLive(root) {
  const slots = [...root.querySelectorAll("[data-live]")];
  const ask = [];
  for (const el of slots) {
    const key = el.dataset.live;
    if (liveSeen.has(key)) paintLive(el, liveSeen.get(key));
    else if (!ask.includes(key)) ask.push(key);
  }
  for (let i = 0; i < ask.length; i += 12) {
    const batch = ask.slice(i, i + 12);
    batch.forEach((k) => liveSeen.set(k, null));
    try {
      const { prices } = await api("prices", { keys: batch });
      for (const k of batch) {
        liveSeen.set(k, prices[k] || null);
        document.querySelectorAll(`[data-live="${CSS.escape(k)}"]`).forEach((el) => paintLive(el, prices[k]));
      }
    } catch { batch.forEach((k) => liveSeen.delete(k)); }
  }
}
// Fetch photos for items saved before photos existed, two at a time, once per session.
const imageTried = new Set();
export const imageFound = new Map(); // photos found this session, so cards redrawn by filters keep them
const imageQueue = [];
let imageBusy = 0;
export function fetchImages(root) {
  root.querySelectorAll("[data-fetch]").forEach((el) => {
    const key = el.dataset.fetch;
    if (imageTried.has(key)) return;
    imageTried.add(key);
    imageQueue.push(key);
  });
  pumpImages();
  root.querySelectorAll("[data-est]").forEach((el) => {
    const key = el.dataset.est;
    if (estTried.has(key)) return;
    estTried.add(key);
    estQueue.push(key);
  });
  pumpEstimates();
}
// Price guesses for wishes with no price, two at a time, once per session.
const estTried = new Set(), estQueue = [];
let estBusy = 0;
function pumpEstimates() {
  while (estBusy < 2 && estQueue.length) {
    const key = estQueue.shift();
    const [kind, id] = key.split(":");
    estBusy++;
    api("estimate", { kind, id }).then(({ price_est }) => {
      if (!price_est) return;
      estFound.set(key, price_est);
      // Filled in place so a store price that turns up later (data-price-slot) still replaces it.
      document.querySelectorAll(`[data-est="${CSS.escape(key)}"]`).forEach((el) => {
        el.removeAttribute("data-est");
        el.outerHTML = estTag(price_est, el.dataset.priceSlot ? ` data-price-slot="${esc(el.dataset.priceSlot)}"` : "").replace('class="side-price est"', 'class="side-price est fresh"');
      });
    }, () => {}).finally(() => { estBusy--; pumpEstimates(); });
  }
}
function pumpImages() {
  while (imageBusy < 2 && imageQueue.length) {
    const key = imageQueue.shift();
    const [kind, id] = key.split(":");
    imageBusy++;
    api("image", { kind, id }).then(({ image, price_cents }) => {
      if (image) imageFound.set(key, image);
      if (image) document.querySelectorAll(`[data-fetch="${CSS.escape(key)}"]:not(.photo)`).forEach((t) => (t.outerHTML = photoTile(image, t.dataset.tileTitle, t.dataset.tileId, true)));
      if (price_cents != null) document.querySelectorAll(`[data-price-slot="${CSS.escape(key)}"]`).forEach((el) => {
        el.outerHTML = `<span class="side-price fresh">${money(price_cents)}</span>`;
      });
    }, () => {}).finally(() => { imageBusy--; pumpImages(); });
  }
}
export const GIFT_SM = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>';
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "Link"; } };
export const CHEV = '<svg class="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
export const CHEV_D = '<svg class="chev-d" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
export const BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
export const PUBLISH_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
// Help button: one line of guidance in a tooltip (hover or focus on desktop, tap on touch), instead of a paragraph under every heading.
export const tip = (text) => `<button class="tip" type="button" aria-label="More info" aria-expanded="false" data-tip="${esc(text)}">?</button>`;
// Same tooltip, but the lock icon is the trigger. Use for "only you see this" style notes.
export const lockTip = (text, hero) => `<button class="tip lock-tip${hero ? " on-hero" : ""}" type="button" aria-label="${esc(text)}" aria-expanded="false" data-tip="${esc(text)}">${LOCK}</button>`;
let tipEl = null, tipFor = null;
function hideTip() {
  tipEl?.remove();
  tipFor?.setAttribute("aria-expanded", "false");
  tipEl = tipFor = null;
}
function showTip(b) {
  if (tipFor === b) return;
  hideTip();
  tipFor = b;
  b.setAttribute("aria-expanded", "true");
  tipEl = document.createElement("div");
  tipEl.className = "tip-pop";
  tipEl.setAttribute("role", "tooltip");
  tipEl.id = "tipPop";
  tipEl.textContent = b.dataset.tip;
  document.body.append(tipEl);
  // Sheets are modal <dialog>s in the top layer, which sits above any z-index. As a popover the tip
  // joins the top layer too, so it shows over the open sheet instead of hiding behind it.
  if (tipEl.showPopover) { tipEl.popover = "manual"; tipEl.showPopover(); }
  else b.closest("dialog")?.append(tipEl);
  b.setAttribute("aria-describedby", "tipPop");
  const r = b.getBoundingClientRect(), t = tipEl.getBoundingClientRect(), pad = 12;
  const left = Math.min(Math.max(pad, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - pad);
  const below = r.bottom + 8, above = r.top - t.height - 8;
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${below + t.height > innerHeight - pad && above > pad ? above : below}px`;
}
const hoverable = matchMedia("(hover: hover)");
document.addEventListener("mouseover", (e) => {
  if (!hoverable.matches) return;
  const b = e.target.closest?.("[data-tip]");
  if (b) showTip(b);
  else if (tipFor && tipFor.dataset.pinned !== "1") hideTip();
});
document.addEventListener("focusin", (e) => { if (e.target.matches?.("[data-tip]:focus-visible")) showTip(e.target); });
document.addEventListener("focusout", (e) => { if (e.target === tipFor) hideTip(); });
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-tip]");
  if (!b) { if (tipFor) hideTip(); return; }
  e.preventDefault();
  e.stopPropagation();
  if (tipFor === b && b.dataset.pinned === "1") { delete b.dataset.pinned; hideTip(); return; }
  showTip(b);
  b.dataset.pinned = "1";
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tipFor) hideTip(); });
addEventListener("scroll", () => tipFor && hideTip(), { passive: true, capture: true });
addEventListener("resize", () => tipFor && hideTip());
export const CAMERA = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/></svg>';
export const OUT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>';
export const PENCIL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
export const CLEAR_I = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
export const PASTE_I = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/></svg>';
export const PLUS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
export const CHECK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
export const STAR = '<svg width="18" height="18" viewBox="0 0 24 24" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.7 5.4 5.9.8-4.3 4.2 1.1 5.9L12 16.7l-5.3 2.8 1-5.9-4.2-4.2 5.9-.8z"/></svg>';
export const MSG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z"/></svg>';
export const DOWN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
export const DOODLE = '<svg class="doodle" viewBox="0 0 230 170" aria-hidden="true"><path d="M8 150 C 50 90, 96 170, 120 104 S 176 18, 150 52 S 108 112, 168 84 S 222 30, 226 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M150 52 c -14 -18 -40 -16 -34 -2 c 4 9 22 6 34 2 z M150 52 c 4 -22 28 -32 30 -16 c 1 10 -18 14 -30 16 z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
export const GIFTBOX = `<svg viewBox="0 0 120 112" aria-hidden="true">
  <rect class="box" x="22" y="50" width="76" height="54" rx="8" stroke-width="3"/><rect class="ribbon" x="54" y="50" width="12" height="54"/>
  <g class="lid"><rect class="lidfill" x="16" y="36" width="88" height="18" rx="6" stroke-width="3"/><rect class="ribbon" x="54" y="36" width="12" height="18"/>
  <path class="bow" d="M60 36c-6-12-22-17-22-6 0 6 12 6 22 6zM60 36c6-12 22-17 22-6 0 6-12 6-22 6z" stroke-width="2.5" stroke-linejoin="round"/></g></svg>`;
export const CONFETTI = [["#7A1B36", -40, -46, -140], ["#D9A94A", -8, -62, 200], ["#2F6B4F", 30, -50, 120], ["#E8A5B5", 58, -24, -90], ["#D9A94A", 70, 6, 160],
  ["#7A1B36", -60, -10, 90], ["#E8A5B5", -30, 18, -200], ["#2F6B4F", 16, -74, 60], ["#D9A94A", 44, -70, -60], ["#7A1B36", 92, -40, 220]]
  .map(([c, x, y, r]) => `<i class="bit" style="background:${c};--dx:${x}px;--dy:${y}px;--r:${r}deg"></i>`).join("");
export const SPARKS = '<i class="spark" style="left:16px;top:10px;--dx:-10px;--dy:-14px"></i><i class="spark" style="left:20px;top:12px;--dx:12px;--dy:-12px;background:#E8A5B5"></i><i class="spark" style="left:18px;top:26px;--dx:-12px;--dy:10px;width:4px;height:4px"></i>';

export function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
export function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} }
function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch { return {}; } }
function writeCache(key, value) { try { const c = readCache(); c[key] = value; localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch {} }

// Anything you tap that has to wait on the server shows it. The tapped button gets a small spinner and ignores more
// taps until it's done (no double saves), and a thin bar slides along the top of the screen. Both wait a beat first,
// so quick saves never flicker. Background work (photos, prices, the refresh after coming back) stays quiet.
export const SPIN = '<span class="spin" aria-hidden="true"></span>';
const QUIET_API = /^(prices|image|estimate|refresh)$|[?&]after=/;
const waitFor = { el: null, at: -1e9, n: 0, endAt: -1e9, bar: 0 };
const busyOn = (el) => {
  if (!el) return;
  el._waits = (el._waits || 0) + 1;
  clearTimeout(el._waitOff);
  el._waitOn ||= setTimeout(() => { if (el._waits) { el.classList.add("is-waiting"); el.setAttribute("aria-busy", "true"); } }, 200);
};
const busyOff = (el) => {
  if (!el || !el._waits) return;
  if (--el._waits) return;
  // A beat before letting go, so a save that runs two calls back to back stays one wait.
  el._waitOff = setTimeout(() => {
    if (el._waits) return;
    clearTimeout(el._waitOn); el._waitOn = 0;
    el.classList.remove("is-waiting"); el.removeAttribute("aria-busy");
  }, 120);
};
const loadbar = $("#loadbar");
function waitStart(path) {
  if (QUIET_API.test(path)) return null;
  const now = performance.now();
  // Only waits someone caused: right after a tap, or a call that follows straight on from one.
  if (now - waitFor.at > 1500 && !waitFor.n && now - waitFor.endAt > 150) return null;
  const el = waitFor.el?.isConnected && now - waitFor.at <= 1500 ? waitFor.el : null;
  busyOn(el);
  if (!waitFor.n++) {
    clearTimeout(waitFor.bar);
    waitFor.bar = setTimeout(() => {
      loadbar.classList.add("on");
      // In the top layer, so it shows above an open sheet too (where the browser can).
      try { if (loadbar.matches(":popover-open")) loadbar.hidePopover(); loadbar.showPopover(); } catch {}
    }, 300);
  }
  return { el };
}
function waitEnd(w) {
  if (!w) return;
  busyOff(w.el);
  waitFor.endAt = performance.now();
  if (--waitFor.n) return;
  setTimeout(() => {
    if (waitFor.n) return;
    clearTimeout(waitFor.bar);
    loadbar.classList.remove("on");
    try { loadbar.hidePopover(); } catch {}
  }, 150);
}
// Remember what was just tapped, and swallow taps on something that's still waiting.
const TAPPABLE = "button, a, [role=button], label, summary";
window.addEventListener("click", (e) => {
  const el = e.target.closest?.(TAPPABLE);
  if (el?._waits) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  waitFor.el = el && !el.closest(".tab") ? el : null;
  waitFor.at = performance.now();
}, true);
window.addEventListener("submit", (e) => {
  const by = e.submitter || e.target.querySelector('[type="submit"]');
  if (by?._waits) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  waitFor.el = by; waitFor.at = performance.now();
}, true);
window.addEventListener("change", () => { waitFor.at = performance.now(); }, true);

export async function api(path, data) {
  const w = waitStart(path);
  try { return await apiCall(path, data); } finally { waitEnd(w); }
}
async function apiCall(path, data) {
  const opts = { headers: { "content-type": "application/json" } };
  const t = getToken();
  if (t) opts.headers["x-wishlist-token"] = t;
  if (data !== undefined) { opts.method = "POST"; opts.body = JSON.stringify(data); }
  let res;
  try { res = await fetch(API + path, opts); }
  catch { const e = new Error("You're offline. Try again when you have a connection."); e.offline = true; throw e; }
  noteVersion(res.headers.get("x-app-version"));
  const out = await res.json().catch(() => ({}));
  // Signed out by the server (the sign-in expired or was ended elsewhere): close any open sheet too, since its
  // buttons (Add an idea, I bought a gift) need to know who you are and would fail with no one signed in.
  if (res.status === 401 && t) { setToken(null); state.me = null; dropBrowserPush(); delete sheet.dataset.locked; closeSheet(); render(); }
  // A PIN sign-in that needs a quick Turnstile check first (only when Hints has it set up): pass it, then try again.
  if (!res.ok && out.turnstile && data && typeof data === "object" && !data.turnstile) {
    const token = await turnstileToken(out.turnstile);
    if (token) return apiCall(path, { ...data, turnstile: token });
  }
  if (!res.ok) { const e = new Error(out.error || "Something went wrong."); e.status = res.status; e.detail = out.detail; throw e; }
  return out;
}

// Cloudflare Turnstile, loaded only when the server asks for it. Its own small overlay, so it never closes a sheet
// that's open underneath (Delete my Hints asks for a PIN in one). Resolves to a token, or null if cancelled.
let turnstileJs = null;
function turnstileToken(siteKey) {
  turnstileJs ||= new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    sc.async = true;
    sc.onload = ok;
    sc.onerror = () => { turnstileJs = null; no(); };
    document.head.append(sc);
  });
  return turnstileJs.then(() => new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "ts-overlay";
    box.innerHTML = `<div class="card"><h3 style="margin-top:0">Quick check</h3>
      <p class="subtle">This keeps people from guessing PINs.</p><div class="ts-widget"></div>
      <button class="btn quiet wide" type="button">Cancel</button></div>`;
    document.body.append(box);
    let done = false;
    const finish = (t) => { if (done) return; done = true; box.remove(); resolve(t); };
    $("button", box).onclick = () => finish(null);
    window.turnstile.render($(".ts-widget", box), { sitekey: siteKey, callback: (t) => finish(t), "error-callback": () => finish(null) });
  })).catch(() => null);
}

// ---------- passkeys ----------
// Sign in with Face ID or a fingerprint (src/api/account.js "passkey/*"). The passkey syncs through iCloud Keychain or
// Google Password Manager, so it's there on a new phone. WebAuthn wants bytes; the server speaks base64url.
export const passkeyOk = () => !!window.PublicKeyCredential && window.isSecureContext;
const fromB64u = (str) => Uint8Array.from(atob(String(str).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
const toB64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const credCancelled = (e) => e?.name === "NotAllowedError" || e?.name === "AbortError";
// Makes a passkey for whoever is signed in. Returns the new list, or null if they cancelled.
export async function createPasskey() {
  const { options, id } = await api("passkey/new", {});
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      ...options, challenge: fromB64u(options.challenge), user: { ...options.user, id: fromB64u(options.user.id) },
      excludeCredentials: (options.excludeCredentials || []).map((c) => ({ ...c, id: fromB64u(c.id) })),
    } });
  } catch (e) {
    if (e?.name === "InvalidStateError") throw new Error("This phone already has a Hints passkey for you.");
    if (credCancelled(e)) return null;
    throw new Error("That passkey didn't save. Try again.");
  }
  if (!cred) return null;
  const r = cred.response;
  const { passkeys } = await api("passkey/save", { id, response: {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), transports: r.getTransports?.() || [] },
    clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
  } });
  state.me.passkeys = passkeys;
  return passkeys;
}
// Signed out: the phone offers its Hints passkey, then we're in.
export async function passkeySignIn() {
  try {
    const { options, id } = await api("passkey/start", {});
    const cred = await navigator.credentials.get({ publicKey: {
      ...options, challenge: fromB64u(options.challenge),
      allowCredentials: (options.allowCredentials || []).map((c) => ({ ...c, id: fromB64u(c.id) })),
    } });
    if (!cred) return;
    const r = cred.response;
    finishJoin(await api("passkey/signin", { id, response: {
      id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
      response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature),
        userHandle: r.userHandle ? toB64u(r.userHandle) : undefined },
      clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
    } }), { returning: true });
  } catch (e) {
    if (credCancelled(e)) return;
    oops(e);
  }
}
export const passkeyBtn = () => (passkeyOk() ? '<p style="text-align:center;margin:12px 0 0"><button class="btn quiet" type="button" id="passkeyIn">Sign in with a passkey</button></p>' : "");

// New version check. The Worker stamps every response with its deploy id (x-app-version). The first API answer
// sets the version this page is running; if a later one differs, a deploy happened while the app was open, so
// show the "Refresh" pill. Checks ride along on normal API calls (including the refresh when you come back to the app).
export let appVersion = null;
function noteVersion(v) {
  if (!v) return;
  if (!appVersion) appVersion = v;
  else if (v !== appVersion) $("#update").hidden = false;
}
// ---------- problem reports ----------
// Uncaught errors and failed promises go to whoever runs Hints (Settings > Inbox), up to 5 different ones per page
// load. Only the message, where in the code, the screen and the browser. Never anything typed into a form.
const reportedProblems = new Set();
function reportProblem(message, { stack = "", where = "" } = {}) {
  try {
    message = String(message || "").slice(0, 300);
    if (!message || reportedProblems.has(message) || reportedProblems.size >= 5) return;
    reportedProblems.add(message);
    const headers = { "content-type": "application/json" };
    const t = getToken();
    if (t) headers["x-wishlist-token"] = t;
    fetch(API + "report", {
      method: "POST", headers, keepalive: true,
      body: JSON.stringify({ message, where, stack: String(stack || "").slice(0, 3000), page: location.hash.split("/")[0] || "#", version: appVersion }),
    }).catch(() => {});
  } catch {}
}
// The words to show someone for a caught error. Offline, API answers and the app's own new Error("...") are already
// written for people. The browser's own kinds ("Cannot read properties of undefined") are a bug in the app: catching
// one hides it from the listeners below, so report it here and say something plain instead.
const BUGS = [TypeError, ReferenceError, RangeError, SyntaxError];
export function sayError(e) {
  if (!BUGS.some((B) => e instanceof B)) return e?.message || "Something went wrong. Try again.";
  console.error(e);
  reportProblem(e.message, { stack: e.stack });
  return "Something went wrong. Try again.";
}
addEventListener("error", (e) => {
  // No message: an image or file didn't load. "Script error.": another site's script, nothing to see.
  if (!e.message || e.message === "Script error.") return;
  reportProblem(e.message, { stack: e.error?.stack, where: `${String(e.filename || "").replace(location.origin, "")}:${e.lineno}:${e.colno}` });
});
// Pictures that don't load (no inline onerror: the security policy blocks inline handlers). data-gone says what goes:
// "remove" the picture, "parent" its box, "broken" marks the box so its icon shows instead.
document.addEventListener("error", (e) => {
  const el = /** @type {HTMLElement} */ (e.target);
  const how = el instanceof HTMLImageElement ? el.dataset.gone : null;
  if (how === "remove") el.remove();
  else if (how === "parent") el.parentElement?.remove();
  else if (how === "broken") el.parentElement?.classList.add("broken");
}, true);
// Anything the security policy (src/lib/csp.js) blocks goes to the problem inbox, so a missed host shows up there.
addEventListener("securitypolicyviolation", (e) => {
  reportProblem(`Blocked by the security policy: ${e.effectiveDirective} ${String(e.blockedURI || "inline").slice(0, 120)}`, { where: `${String(e.sourceFile || "").replace(location.origin, "")}:${e.lineNumber}` });
});
addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  // Offline, or an API answer (it has a status, and the server already logged anything that broke there).
  if (!r || r.offline || r.status || r.name === "AbortError") return;
  reportProblem(r.message || String(r), { stack: r.stack });
});

// Hard refresh: fetch the newest service worker, drop the offline copy of the app, then reload from the network.
export async function hardRefresh() {
  $("#update button").disabled = true;
  try {
    await (await navigator.serviceWorker?.getRegistration())?.update();
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("wishlist-")).map((k) => caches.delete(k)));
  } catch {}
  location.reload();
}

// Loads from the API, falling back to the last copy saved on this device when offline.
export async function load(path) {
  try {
    const data = await api(path);
    writeCache(path, data);
    $("#offline").hidden = true;
    return data;
  } catch (e) {
    const cached = readCache()[path];
    if (e.offline && cached) { $("#offline").hidden = false; return cached; }
    throw e;
  }
}
// The private tracker feeds budget bars on other screens; those screens still work without it.
export const loadTracker = () => load("tracker").then((t) => (notePhotos(t?.people), t), () => null);

let toastTimer;
const ALERT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5.5"/><path d="M12 16.6v.1"/></svg>';
// Shows or hides a toast. Re-opening the popover puts it on top of any sheet that opened after it.
function showToastEl(el, on) {
  el.hidden = !on;
  if (!el.showPopover) return;
  try { if (el.matches(":popover-open")) el.hidePopover(); if (on) el.showPopover(); } catch {}
}
// more: an optional second button, { label, fn } (Add another, after adding a wish or idea).
export function toast(msg, undo, label = "Undo", err = false, more = null) {
  const el = $("#toast");
  msg = String(msg || (err ? "That didn't work. Try again." : ""));
  showToastEl(el, false);
  el.classList.toggle("is-err", err);
  clearTimeout(el._out);
  el.classList.remove("out");
  el.innerHTML = (err ? ALERT : CHECK.replace('width="15" height="15"', 'width="20" height="20"')) + `<span>${esc(msg)}</span>` + (undo ? `<button type="button" data-t="undo">${esc(label)}</button>` : "") + (more ? `<button type="button" data-t="more">${esc(more.label)}</button>` : "");
  void el.offsetWidth;
  showToastEl(el, true);
  if (undo) el.querySelector('[data-t="undo"]').onclick = () => { toastAway(el); undo(); };
  if (more) el.querySelector('[data-t="more"]').onclick = () => { toastAway(el); more.fn(); };
  clearTimeout(toastTimer);
  // Longer messages stay up longer so there's time to read them.
  const ms = Math.min(7000, Math.max(undo || more ? 5000 : 2600, msg.length * 65));
  toastTimer = setTimeout(() => toastAway(el), ms);
}
// Segmented controls: the selected pill slides from the old choice to the new one. Each control's own handler does
// the picking; this only watches (capture phase, before it runs), so it covers every .seg in the app. A control that
// redraws itself on tap just switches without the slide.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".seg > button[role=radio]");
  const seg = b?.parentElement;
  const was = seg?.querySelector(':scope > button[aria-checked="true"]');
  // Loves / Nopes colors its two sides differently, so it keeps its plain switch.
  if (!was || was === b || b.disabled || seg.matches(".lovenope") || reduceMotion()) return;
  const from = [was.offsetLeft, was.offsetTop, was.offsetWidth, was.offsetHeight];
  requestAnimationFrame(() => {
    const now = seg.isConnected && seg.querySelector(':scope > button[aria-checked="true"]');
    if (!now || now === was) return;
    seg.querySelector(":scope > .seg-pill")?.remove();
    const pill = document.createElement("i");
    pill.className = "seg-pill";
    const put = ([x, y, w, h]) => Object.assign(pill.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${x}px, ${y}px)` });
    pill.style.transition = "none";
    put(from);
    seg.appendChild(pill);
    seg.classList.add("gliding");
    void pill.offsetWidth;
    pill.style.transition = "";
    put([now.offsetLeft, now.offsetTop, now.offsetWidth, now.offsetHeight]);
    clearTimeout(seg._glide);
    seg._glide = setTimeout(() => { pill.remove(); seg.classList.remove("gliding"); }, 380);
  });
}, true);
// Chips: a small pop on the one you just picked. Many chip rows redraw on tap, so it finds the chip again by its data.
document.addEventListener("click", (e) => {
  const c = e.target.closest?.(".chip[aria-pressed]");
  if (!c || c.getAttribute("aria-pressed") === "true" || reduceMotion()) return;
  const key = JSON.stringify(c.dataset), text = c.textContent;
  requestAnimationFrame(() => {
    const now = c.isConnected ? c : [...document.querySelectorAll('.chip[aria-pressed="true"]')].find((x) => JSON.stringify(x.dataset) === key && x.textContent === text);
    if (!now || now.getAttribute("aria-pressed") !== "true") return;
    now.classList.remove("picked"); void now.offsetWidth; now.classList.add("picked");
    setTimeout(() => now.classList.remove("picked"), 360);
  });
}, true);
// Hide a toast with a short slide down (instantly with Reduce Motion). A new toast in the meantime cancels it.
function toastAway(el) {
  if (el.hidden || reduceMotion()) return showToastEl(el, false);
  el.classList.add("out");
  clearTimeout(el._out);
  el._out = setTimeout(() => { el.classList.remove("out"); showToastEl(el, false); }, 200);
}
// Takes the error itself (oops(e)) or your own words. Prefer the error: a bug in the app then gets reported too.
export const oops = (e) => toast(typeof e === "string" ? e : sayError(e), null, "Undo", true);


export function buzz() { try { navigator.vibrate?.(12); } catch {} }

// ---------- page header ----------
// cover: optional markup behind the header (someone's cover photo, see heroCover).
export function setHero(html, cover = "") {
  const h = $("#hero");
  h.hidden = false; document.body.classList.remove("no-hero");
  h.innerHTML = cover + `<div class="hero-in">${html}</div>`;
}
export const heroTitle = (kicker, title) => `${kicker ? `<p class="kicker">${esc(kicker)}</p>` : ""}<h1>${esc(title)}</h1>`;

// ---------- sheet (bottom drawer) ----------
export const sheet = $("#sheet");
// body: an HTML string (the app's own markup, esc() on typed values) or a lit-html template (see js/view.js).
export function openSheet(body, onReady) {
  if (sheet.dataset.locked) return; // the "Pick a PIN" sheet stays until it's done
  const box = $("#sheetBody");
  box.innerHTML = '<div class="grab"></div><button class="iconbtn sheet-close" type="button" aria-label="Close">&times;</button>' + (typeof body === "string" ? body : "");
  if (typeof body !== "string") {
    const host = document.createElement("div");
    host.className = "lit-host";
    box.append(host);
    draw(body, host);
  }
  sheetSlip.fn = null;
  $("#sheetBody .sheet-close").onclick = closeSheet;
  if (!sheet.open) sheet.showModal();
  onReady?.($("#sheetBody"));
}
export function closeSheet() { if (sheet.open && !sheet.dataset.locked) sheet.close(); }
// fn: runs when a sheet closes by a tap outside it, Escape or the phone's back button (not the ×, not saving). The
// add form uses it to keep what was typed.
export const sheetSlip = { fn: null };
sheet.addEventListener("click", (e) => { if (e.target === sheet) { sheetSlip.fn?.(); closeSheet(); } });
sheet.addEventListener("cancel", (e) => { if (sheet.dataset.locked) e.preventDefault(); else if (e.target === sheet) sheetSlip.fn?.(); });

// A 4-digit PIN box. Everyone has a PIN: it's what stops someone with the circle link from signing in as you.
export const pinField = (label = "Pick a 4-digit PIN", hint = "You'll use it to sign in on a new phone. Nobody else ever sees it.") =>
  `<label class="field"><span>${esc(label)}</span><input class="input pin-in" name="pin" type="tel" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="off" required></label>${hint ? `<p class="hint" style="margin-top:-4px">${esc(hint)}</p>` : ""}`;

// ---------- confirm (in-app, replaces window.confirm) ----------
// ask("Remove Sam? They'll leave the circle.", { yes: "Remove", danger: true }) resolves true or false.
// The first question becomes the heading and the rest the explanation.
const askBox = $("#ask");
// alt: an optional third button (trusted HTML label) that resolves "alt".
export function ask(msg, { yes = "OK", no = "Cancel", danger = false, alt = "" } = {}) {
  const cut = msg.indexOf("? ");
  const title = cut === -1 ? msg : msg.slice(0, cut + 1), body = cut === -1 ? "" : msg.slice(cut + 2);
  // The question often names people and wishes, so it's drawn as text. alt is the app's own label.
  show($("#askBody"), html`<h3 id="askTitle">${title}</h3>${body ? html`<p>${body}</p>` : nothing}<div class=${alt ? "ask-btns three" : "ask-btns"}>${alt ? html`<button class="btn" type="button" data-ask="alt">${raw(alt)}</button>` : nothing}<button class="btn" type="button" data-ask="no">${no}</button><button class=${danger ? "btn primary danger" : "btn primary"} type="button" data-ask="yes">${yes}</button></div>`);
  return new Promise((resolve) => {
    const done = (v) => { askBox.onclick = askBox.oncancel = null; if (askBox.open) askBox.close(); resolve(v); };
    askBox.onclick = (e) => {
      if (e.target === askBox) return done(false);
      const b = e.target.closest("[data-ask]");
      if (b) done(b.dataset.ask === "alt" ? "alt" : b.dataset.ask === "yes");
    };
    askBox.oncancel = (e) => { e.preventDefault(); done(false); };
    askBox.showModal();
    askBox.querySelector('[data-ask="no"]').focus();
  });
}

// Changes a button's label (the app's own markup), leaving it alone when it already says that. Safari drops a tap when
// the words under the finger are swapped mid-tap, and a form's "change" event fires right then (tapping Save leaves the
// box you were typing in), so relabeling Save with the same words made the first tap do nothing.
export function relabel(btn, markup) {
  if (btn._says === markup || btn.innerHTML === markup) return;
  btn._says = markup;
  btn.innerHTML = markup;
}

// Wires a form: collects named fields, runs submit, shows errors inline.
export function wireForm(form, submit) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btns = form.querySelectorAll('[type="submit"]');
    const errEl = form.querySelector(".err");
    errEl.hidden = true;
    btns.forEach((b) => (b.disabled = true));
    const by = e.submitter || btns[0];
    busyOn(by);
    try { await form.beforeSubmit?.(); } catch {}
    // Forms with more than one submit button can read which one in data.submitter.
    const data = { submitter: e.submitter?.value || "" };
    for (const el of form.elements) {
      if (!el.name || el.type === "submit" || (el.type === "radio" && !el.checked)) continue;
      data[el.name] = el.type === "checkbox" ? el.checked : el.value;
    }
    try { await submit(data); }
    catch (err) { errEl.textContent = sayError(err); errEl.hidden = false; }
    finally { btns.forEach((b) => (b.disabled = false)); busyOff(by); }
  });
}

// ---------- state + routing ----------
// One-shot animation flags: the next render plays them once, then they're cleared.
export const state = { me: null, groups: [], households: {}, pets: {}, today: null, tab: "mine", person: null, household: null, view: null, openPeople: new Set(), flash: null, burst: null, pop: null, lastLeft: null };

const hashFor = (tab) => (tab === "notes" ? "budget" : tab);
export function setTab(tab, person = null) {
  if (tab === "mine" && (state.tab !== "mine" || state.person) && !state.mineViewPinned) state.mineView = "list";
  state.mineViewPinned = false;
  state.tab = tab;
  state.profilePreview = false;
  state.profileWho = "";
  state.person = person;
  state.household = null;
  state.view = null;
  const h = person ? `#person/${person}` : `#${hashFor(tab)}`;
  if (location.hash !== h) history.pushState(null, "", h);
  window.scrollTo(0, 0);
  render();
}
window.addEventListener("popstate", () => { $(".coach")?._done?.(); readHash(); render(); });
export function readHash() {
  const h = location.hash.slice(1);
  state.household = null;
  // #household/ID: a household's page (its people and pets).
  if (h.startsWith("household/")) { state.tab = "family"; state.person = null; state.household = h.slice(10); return; }
  // #person/ID. Anything after the id is ignored (old chat notifications linked to #person/ID/chat/CIRCLE).
  if (h.startsWith("person/")) {
    const [pid] = h.slice(7).split("/");
    if (state.person !== pid) state.view = null;
    state.tab = "family"; state.person = pid;
  }
  else if (h === "budget" || h === "notes") { state.tab = "notes"; state.person = null; }
  else if (h.startsWith("settings/")) { state.tab = "settings"; state.person = null; state.setSec = h.slice(9); }
  else if (h === "activity") { state.tab = "family"; state.person = null; } // the old Activity page (saved links)
  else if (["mine", "family", "profile", "settings"].includes(h)) { state.tab = h; state.person = null; if (h === "settings") state.setSec = "app"; }
}
// Tapping the tab you're already on scrolls back to the top instead of redrawing the screen. If the screen is
// over a minute old it also refreshes quietly (no entrance animations), so a few quick taps never flicker.
document.querySelectorAll(".tab[data-tab]").forEach((b) => (b.onclick = () => {
  const tab = b.dataset.tab;
  if (tab === state.tab && !state.person && !state.profilePreview && !state.profileWho) {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
    if (Date.now() - lastDrawAt > 60000) { state.stale = true; render(); }
    return;
  }
  setTab(tab);
}));
$("#addTab").onclick = () => addThing();

// ---------- links from other apps ----------
// Share sheet (installed app on Android): the OS posts to /share (manifest share_target), the service worker keeps a shared
// picture and opens /?share_url=...&share_text=...&share_photo=1.
// Store apps like TikTok Shop often put the link inside share_text, so keep every part and let splitShared() sort it out.
let pendingPhoto = false;
let pendingShare = (() => {
  const q = new URLSearchParams(location.search);
  const parts = ["share_title", "share_text", "share_url"].map((k) => q.get(k) || "").filter(Boolean);
  pendingPhoto = q.get("share_photo") === "1";
  if (!parts.length && !pendingPhoto) return "";
  history.replaceState(null, "", location.pathname + location.hash);
  return parts.join(" ");
})();
async function openPendingShare() {
  if ((!pendingShare && !pendingPhoto) || !state.me || !getToken()) return;
  const raw = pendingShare, photo = pendingPhoto;
  pendingShare = "";
  pendingPhoto = false;
  // A link says more than a picture of it. A screenshot alone goes to "Is it one of these?".
  if (photo) {
    const box = await caches.open("hints-share").catch(() => null), hit = await box?.match("/shared-photo");
    // Copied out before the cache lets go of it: a blob can still point at the entry that's about to be deleted.
    const type = hit?.headers.get("content-type") || "image/jpeg", bytes = await hit?.arrayBuffer();
    const file = bytes?.byteLength ? new Blob([bytes], { type }) : null;
    await box?.delete("/shared-photo");
    if (file && !/https?:\/\/\S/i.test(raw)) return addThing(undefined, { photo: file });
    // The picture didn't make it: still open the add box, so sharing never looks like it did nothing.
    if (!raw) { addThing(); return toast("That picture didn't come through. Add it from here.", null, "Undo", true); }
  }
  if (!raw) return;
  addThing(undefined, { carry: { url: raw }, fill: true });
}
// Paste a link anywhere in the app (not into a box) to start a new wish with it.
document.addEventListener("paste", (e) => {
  if (e.target.closest?.("input, textarea, select, [contenteditable]") || sheet.open || !state.me || !getToken()) return;
  const raw = e.clipboardData?.getData("text") || "";
  if (!/https?:\/\/\S+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S/i.test(raw)) return;
  e.preventDefault();
  addThing(undefined, { carry: { url: raw }, fill: true });
});

export const group = () => state.groups[0] || null;
// You can be in several families. People are listed once even if they share more than one with you.
export const multi = () => state.groups.length > 1;
export function everyone() {
  const seen = new Map();
  for (const g of state.groups) for (const m of g.members) if (!seen.has(m.id)) seen.set(m.id, m);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
export const others = () => everyone().filter((m) => m.id !== state.me.id);
// Someone who doesn't use the app, and you're one of the people who looks after their list.
export const canManageId = (id) => !!everyone().find((m) => m.id === id)?.canManage;
export const personName = (id) => (everyone().find((m) => m.id === id) || justMePeople().find((m) => m.id === id))?.name || "Someone";
// People only you shop for (teacher, coworkers), plus ones your household shared with you. Budget only, never in a circle.
export const justMePeople = () => state.me?.justMe || [];
// Everyone you can plan a gift for: people in your circles, then people only you shop for.
export const buyFor = () => [...others(), ...justMePeople()];
// Two people you can see with the same first name (two Marias): a small tag saying which one. Their household
// when the two are in different households, otherwise their last name. Empty when the name is unique.
export function dupeTag(m) {
  if (!m) return "";
  const key = (x) => String(x.name || "").trim().toLowerCase();
  const twins = everyone().filter((x) => x.id !== m.id && key(x) === key(m));
  if (!twins.length) return "";
  const hhDiffers = m.householdId && twins.every((x) => x.householdId !== m.householdId);
  if (hhDiffers) return householdLabel(m.householdId);
  if (m.lastName && twins.every((x) => String(x.lastName || "").toLowerCase() !== m.lastName.toLowerCase())) return m.lastName;
  // Someone not in a household never gets a tag for that (it would call them out). Their twin's household tag
  // already tells the two apart.
  return m.lastName || "";
}
export const dupeHtml = (m) => { const t = dupeTag(m); return t ? `<span class="dupe-tag">${esc(t)}</span>` : ""; };
// People who don't use the app (someone looks after their list). Kids already get a Kid chip, so the tag is for adults.
export const offApp = (m) => !!(m && m.managedBy);
export const offAppTag = (m) => (offApp(m) && !m.kid ? `<span class="pchip off-chip">Not on Hints</span>` : "");
export const keeperName = (m) => (m.managedBy === state.me?.id ? "You" : everyone().some((x) => x.id === m.managedBy) ? personName(m.managedBy) : "Someone in your circle");
// First and last name inputs side by side. The last name is optional; it's only needed when someone in the same
// circle (and same household, or both in none) already has that first name. The server says so when it is.
export const nameFields = (label, first = "", last = "", firstName = "name", lastName = "lastName") => `<div class="two">
  <label class="field"><span>${label ? `${label} first name` : "First name"}</span><input class="input" name="${firstName}" maxlength="40" value="${esc(first)}" required autocomplete="off"></label>
  <label class="field"><span>Last name <em style="font-weight:600;color:var(--muted)">(optional)</em></span><input class="input" name="${lastName}" maxlength="40" value="${esc(last)}" autocomplete="off"></label></div>`;
export const groupName = (id) => state.groups.find((g) => g.id === id)?.name || "a circle";

// ---------- households ----------
// Three layers: people, optional households (people who live or gift together), and circles (the
// groups you share lists with). A circle can hold whole households and single people.
export const householdLabel = (id) => state.households?.[id]?.label || "Household";
// The automatic name, same as householdLabel() in src/lib/households.js: "Alexis & Sam", "Jen, Mike & Ella", "Jen, Mike & 3 more".
export function householdAuto(names) {
  const f = names.map((n) => String(n || "").trim().split(/\s+/)[0]).filter(Boolean);
  if (!f.length) return "Household";
  if (f.length === 1) return `${f[0]}'s household`;
  if (f.length <= 3) return `${f.slice(0, -1).join(", ")} & ${f.at(-1)}`;
  return `${f.slice(0, 2).join(", ")} & ${f.length - 2} more`;
}
// The household you're in (or null).
export const myHouseholdId = () => everyone().find((m) => m.id === state.me?.id)?.householdId || null;
// ---------- occasions ----------
// Marks and budgets belong to an occasion: Christmas for everyone, plus a person's birthday if they added
// one. The server sends each person's upcoming occasions, soonest first (src/lib/occasions.js): { code: YYYYMMDD,
// date, kind, kinds, name, christmas, birthday }. Things reset the day after an occasion.
// Just Christmas (not a Dec 25 birthday, which is both).
export const xmasOnly = (o) => o.christmas && !o.birthday;
export const occParts = (o) => o.date.split("-").map(Number);
export const occDay = (o) => { const [, m, d] = occParts(o); return `${MONTHS[m - 1].slice(0, 3)} ${d}`; };
export const daysUntil = (o) => {
  const t = state.today || 0, [y, m, d] = occParts(o);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(Math.floor(t / 10000), Math.floor(t / 100) % 100 - 1, t % 100)) / 86400000);
};
export const inDays = (o) => { const n = daysUntil(o); return n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`; };
export const occasionsOf = (id) => everyone().find((m) => m.id === id)?.occasions || [];
// "Christmas", "birthday", "birthday & Christmas" or "just because", for "for ___" phrases.
export const occName = (o) => (o.justBecause ? "just because" : o.christmas && o.birthday ? "birthday & Christmas" : o.christmas ? "Christmas" : o.birthday ? "birthday" : o.name);
const isHoliday = (o) => !o.justBecause && !o.christmas && !o.birthday; // Mother's Day, Hanukkah, a circle's own day
// "Christmas 2026", "Sam's birthday · Mar 5", "Just because · Jan 7": one occasion of a person's, on its own.
export const occTitle = (name, o) => (o.justBecause ? `Just because · ${occDay(o)}` : xmasOnly(o) ? `Christmas ${occParts(o)[0]}` : `${isHoliday(o) ? "" : `${name}'s `}${occName(o)} · ${occDay(o)}`);
const occFind = (id, code) => occasionsOf(id).find((o) => o.code === code);
// A date code that isn't one of the person's upcoming occasions is a just-because gift (src/lib/occasions.js).
const isJustBecause = (personId, code) => !!code && code % 10000 !== 1225 && !occFind(personId, code);
// A short "for Christmas" / "for their birthday" tag, only when the person has more than one occasion, or
// "just because" for a gift for no occasion.
export function occTag(personId, code) {
  if (isJustBecause(personId, code)) return " just because";
  if (occasionsOf(personId).length < 2 || !code) return "";
  const o = occFind(personId, code);
  return o ? ` for ${xmasOnly(o) || isHoliday(o) ? occName(o) : `their ${occName(o)}`}` : "";
}
// A day code n days from today, and as YYYY-MM-DD for a date box.
export const codeIn = (n) => { const t = state.today || 0, d = new Date(Date.UTC(Math.floor(t / 10000), Math.floor(t / 100) % 100 - 1, t % 100 + n)); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
const isoDay = (code) => `${Math.floor(code / 10000)}-${String(Math.floor(code / 100) % 100).padStart(2, "0")}-${String(code % 100).padStart(2, "0")}`;
// Picker for which occasion a gift is for. justBecause: also offers "Just because", with the day you'll give it
// (two weeks out to start), for a gift for no occasion. Without it, empty when the person has just one occasion.
export function occPicker(personId, current, { justBecause = false } = {}) {
  const occ = occasionsOf(personId);
  if (occ.length < (justBecause ? 1 : 2)) return "";
  const jb = justBecause && isJustBecause(personId, current);
  const pick = jb ? "jb" : occ.some((o) => o.code === current) ? current : occ[0].code;
  const n = occ.length + (justBecause ? 1 : 0);
  return `<div class="field occ-field"><span>It's for</span>
    <div class="seg${n === 2 ? " two" : ""}" role="radiogroup" aria-label="Which occasion" data-occ>${occ.map((o) =>
      `<button type="button" role="radio" data-v="${o.code}" aria-checked="${o.code === pick}">${esc(o.name)}${xmasOnly(o) && justBecause ? "" : ` · ${occDay(o)}`}</button>`).join("")}${justBecause
      ? `<button type="button" role="radio" data-v="jb" aria-checked="${jb}">Just because</button>` : ""}</div>
    ${justBecause ? `<label class="jb-day"${jb ? "" : " hidden"}><span>When you'll give it</span>
      <input class="input" type="date" data-jb value="${isoDay(jb ? current : codeIn(14))}" min="${isoDay(codeIn(0))}" max="${isoDay(codeIn(365))}"></label>
      <small class="hint jb-note"${jb ? "" : " hidden"}>No budget. It stays a surprise until that day.</small>` : ""}</div>`;
}
// onChange: called when the occasion or the just-because day changes.
export function wireOccPicker(root, onChange = () => {}) {
  const el = root.querySelector("[data-occ]");
  const day = root.querySelector("[data-jb]");
  if (el) wireSeg(el, (v) => {
    for (const x of [day?.closest(".jb-day"), root.querySelector(".jb-note")]) if (x) x.hidden = v !== "jb";
    onChange();
  });
  day?.addEventListener("change", onChange);
  return () => {
    const v = el?.querySelector('[aria-checked="true"]')?.dataset.v;
    return v === "jb" ? Number((day?.value || "").replaceAll("-", "")) || undefined : v;
  };
}

export let meAt = 0;
// Circles and My people reuse the main data when it's this fresh. Anything you change marks it stale right away, so
// this only decides how soon other people's changes show up there.
export const ME_FRESH_MS = 30_000;
export async function refreshMe() {
  const data = await load("me");
  meAt = Date.now();
  state.me = data.me;
  state.me.owner = data.owner || null; // whoever runs Hints (Settings > Questions or problems, and their Inbox)
  state.groups = data.groups;
  state.pending = data.pending || []; // circles you asked to join (Ask to join) and are waiting on
  state.circleInvites = data.circleInvites || []; // circles an admin asked you to join (family/add)
  state.households = data.households || {};
  state.pets = data.pets || {};
  for (const g of data.groups) notePhotos(g.members);
  notePhotos(Object.values(state.pets).flat().map((p) => ({ id: `p:${p.id}`, photo: p.photo })));
  notePhotos(data.groups.map((g) => ({ id: `g:${g.id}`, photo: g.photo })));
  notePhotos(Object.values(state.households).map((h) => ({ id: `h:${h.id}`, photo: h.photo })));
  notePhotos([data.me]);
  state.today = data.today;
  state.seen = data.seen || {};
  copySeenOnce();
  updateAppBadge();
  syncPush();
  noteHouseholdChange();
}

// Older wishes and ideas get their link details (photo, price, brand, size, color) refreshed once on the server,
// a few at a time, after sign-in. Quiet: nothing shows while it runs; the screen redraws if anything changed.
let detailsRefreshing = false;
// After saving a wish the lookup hadn't finished: fill in its photo, price and name shortly, then once more later.
// looking: the lookup that was still going; its answer is kept on the server, so the refresh right after it is quick.
export function refreshSoon(looking) {
  if (looking) looking.finally(() => setTimeout(refreshDetails, 1000)); else setTimeout(refreshDetails, 5000);
  setTimeout(refreshDetails, 30000);
}
async function refreshDetails() {
  if (detailsRefreshing || !getToken()) return;
  detailsRefreshing = true;
  let changed = 0;
  try {
    for (let i = 0; i < 40; i++) {
      const r = await api("refresh", {});
      changed += r.checked || 0; // even with nothing found, "Getting the details" comes off
      if (!r.remaining || !r.checked) break;
    }
  } catch {} finally {
    detailsRefreshing = false;
    if (changed && !document.querySelector("dialog[open]")) render();
  }
}

// Each render() gets a number. A screen that's still loading when a newer render starts (another tap, coming
// back to the app, a background refresh) drops its result instead of drawing over the newer one.
let renderSeq = 0, lastDrawAt = 0;
export const renderLive = () => { const n = renderSeq; return () => n === renderSeq; };
export async function render() {
  const seq = ++renderSeq;
  const signedIn = !!getToken();
  $("#tabs").hidden = !signedIn;
  if (!signedIn) return renderWelcome(invite?.hi ? "claim" : invite ? "invite" : "code");
  $("#hero").classList.remove("tall");

  // Settings lives under Profile, so the Profile tab stays lit there.
  const lit = state.tab === "settings" ? "profile" : state.tab;
  document.querySelectorAll(".tab[data-tab]").forEach((b) => b.setAttribute("aria-current", !state.person && !state.household && b.dataset.tab === lit ? "page" : "false"));
  if (state.person || state.household) $('.tab[data-tab="family"]').setAttribute("aria-current", "page");
  placeTabInd();
  // Which screen is showing (for the desktop layouts), and a soft entrance when it changes.
  const viewKey = state.person ? "person" : state.household ? "household" : state.tab;
  document.body.dataset.view = viewKey;
  const changed = (state.person || (state.household && `h:${state.household}`) || state.tab) !== lastViewKey;
  // Same screen redrawn with fresh data: keep it still (no cards sliding in again, no bars refilling).
  $("#view").classList.toggle("still", !changed);
  $("#hero").classList.toggle("still", !changed);
  try {
    // Stale: refetch, but keep the old copy in place meanwhile so a tap during the reload still knows who you are.
    if (!state.me || state.stale) { const first = !state.me; state.stale = false; await refreshMe(); if (first) setTimeout(refreshDetails, 1500); }
    // Asked to join a circle with Ask to join on, and not in any circle yet: nothing to show but the wait.
    if (!state.groups.length && state.pending.length) return renderWaiting();
    $("#tabs").hidden = false;
    fillNavMe();
    // The header band is shown or hidden by the screen itself (setHero / noHero) once its content is ready. Showing it
    // here, before the screen draws, flashed an empty band for a frame when leaving Profile (which has none).
    // Your own list always opens on My list, which is the only place Maybe wishes show.
    if (state.person && state.person === state.me?.id) { state.person = null; state.tab = "mine"; }
    if (state.person) await renderPerson(state.person);
    else if (state.household) await renderHousehold(state.household);
    else if (state.tab === "family") await renderFamily();
    else if (state.tab === "notes") await renderTracker();
    else if (state.tab === "profile") await renderProfile();
    else if (state.tab === "settings") await renderSettings();
    else await renderMine();
    if (seq !== renderSeq) return;
    lastViewKey = state.person || (state.household && `h:${state.household}`) || state.tab;
    lastDrawAt = Date.now();
    if (!state.me.onboarded && !state.toured) openTour();
    else if (!state.me.hasPin) requirePin();
    else openPendingShare();
    if (changed) enter($("#view"), $("#hero"));
  } catch (e) {
    if (!getToken() || seq !== renderSeq) return;
    show($("#view"), html`<div class="err">${sayError(e)}</div><button class="btn" type="button" id="retry">Try again</button>`);
    $("#retry").onclick = () => { state.stale = true; render(); };
  }
  state.flash = state.burst = state.pop = state.gcNew = null;
  fetchImages($("#view"));
  fetchLive($("#view"));
}

// ---------- desktop sidebar ----------
// On wide screens the bottom tabs become a sidebar: a pill slides to the current tab, and your name sits at the bottom.
let lastViewKey = null;
function placeTabInd() {
  const ind = $("#tabInd"), cur = $('.tab[data-tab][aria-current="page"]');
  if (!ind) return;
  if (!cur || !cur.offsetHeight) { ind.style.opacity = "0"; return; }
  ind.style.opacity = "1";
  ind.style.height = cur.offsetHeight + "px";
  ind.style.transform = `translateY(${cur.offsetTop}px)`;
}
addEventListener("resize", placeTabInd);
document.fonts?.ready.then(placeTabInd);
function fillNavMe() {
  const b = $("#navMe");
  if (!b || !state.me) return;
  b.hidden = false;
  $("#navSet").hidden = false;
  $("#navSet").setAttribute("aria-current", state.tab === "settings" ? "page" : "false");
  show(b, html`${raw(avatar(state.me.name, state.me.id))}<span class="who"><strong>${state.me.name}</strong><small>${state.groups.map((g) => g.name).join(" · ")}</small></span>${raw(CHEV)}`);
}
$("#navMe").onclick = () => setTab("profile");
$("#navSet").onclick = () => { state.setSec = "app"; setTab("settings"); };
$(".nav-brand").onclick = (e) => { e.preventDefault(); setTab("mine"); };
// Replays the entrance animation (desktop only, see .enter in the CSS).
function enter(...els) {
  for (const el of els) {
    el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter");
    clearTimeout(el._enter); el._enter = setTimeout(() => el.classList.remove("enter"), 1200);
  }
}
// N adds a wish from anywhere (when you're not typing and nothing is open).
document.addEventListener("keydown", (e) => {
  if (e.key !== "n" && e.key !== "N") return;
  if (e.metaKey || e.ctrlKey || e.altKey || !getToken() || $("#tabs").hidden) return;
  if (e.target.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
  e.preventDefault();
  $("#addTab").click();
});

