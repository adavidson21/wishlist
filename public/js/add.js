// The Add sheet (wishes and gift ideas), the Which one? size and color section, and autofill from a store link.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- add: one button for your own wishes and gift ideas for family ----------
// Every new add starts with "Who's it for?". You (the default): a wish for your list. Anyone else: a private
// gift idea for them. Switching swaps in the other form and keeps what you've typed.
// Someone whose list you look after: a wish on their list, unless opts.idea says a private idea is meant (the Gifts
// tab, and their Ideas). target: a member id, null for "not picked yet", or leave it out for you.
import { $, DI, LOCK } from "./base.js";
import { CAMERA, CAT, CATS, CHECK, CHEV, CHEV_D, CLEAR_I, PASTE_I, PLUS, PUBLISH_ICON, SPIN, STAR, api, ask, avatar, buyFor, buzz, canManageId, catIcon, catOf, closeSheet, esc, guessTip, host, iconTile, imageFound, isGuess, money, multi, oops, openSheet, others, personName, photoTile, priceIn, reduceMotion, relabel, refreshSoon, render, setTab, sheetSlip, state, tile, toast, wireForm } from "./core.js";
import { CLOSE_I, LINK_I, MAYBE_NOTE, confirmPublish, familySwitches, hiddenFromForm, poofOut } from "./my-list.js";
import { addCard, cardMore, quickBox, saveEach, wireCard, wireQuick } from "./add-card.js";
import { editIdea } from "./budget.js";
import { pickGiftCards } from "./sharing.js";
import { SPARK_I, andList } from "./profile.js";
import { seg, wireSeg } from "./settings.js";
import { html, nothing, raw, show as showTpl } from "./view.js";
export function addThing(target, opts = {}) {
  const me = state.me?.id, draft = takeDraft(target, opts);
  if (draft) { target = draft.target; opts = { ...opts, carry: draft.carry, idea: draft.idea, again: true }; }
  if (target === undefined) target = me;
  if (target && target !== me && !opts.idea && canManageId(target)) return editItem(null, { ...opts, as: target, chooser: true });
  return target && target === me ? editItem(null, { ...opts, chooser: true }) : editIdea(null, target, { ...opts, chooser: true });
}
// "Who's it for?": one picker. It starts on you; pick anyone else to make it a private gift idea for them. The list
// is you, then your household, then everyone else, then people only you shop for, with search once it gets big.
// self: false leaves you out (I bought a gift for someone). The last person you picked is remembered until the app
// reloads, so "I bought a gift" starts on them.
let lastWho = null;
function forPeople() {
  const hh = state.me.household?.id;
  const all = buyFor();
  const home = hh ? all.filter((p) => p.householdId === hh) : [];
  return { home, rest: all.filter((p) => !home.includes(p)), all };
}
export function whoChips(selected, { self = true, theirList = false } = {}) {
  const { home, rest, all } = forPeople();
  if (!all.length) return "";
  const me = state.me;
  const mine = self && selected === me.id;
  const who = mine ? me : selected ? all.find((p) => p.id === selected) : null;
  const many = all.length > 8;
  const note = who && !mine && theirList ? `<p class="for-note"><span>Goes on ${esc(who.name)}'s wish list. <button class="linkbtn" type="button" id="asIdea">Keep it as my private idea</button></span></p>` : who && !mine ? `<p class="for-note">${LOCK}<span>Private. ${esc(who.name)} never sees this</span></p>` : "";
  const search = many ? `<input class="input for-search" type="search" placeholder="Search people" aria-label="Search people" autocomplete="off" enterkeyhint="search">` : "";
  const row = (p, label) => `<li><button type="button" role="option" aria-selected="${p.id === who?.id}" data-who="${esc(p.id)}" data-q="${esc((label || p.name).toLowerCase())}">${avatar(p.name, p.id, "sm")}<span>${esc(label || p.name)}</span>${p.id === who?.id ? CHECK : ""}</button></li>`;
  const head = (t) => `<li class="for-h" role="presentation">${t}</li>`;
  return `<fieldset class="for for-dd"><legend class="vh">Who's it for?</legend>
    <div class="for-row gp-for"><span class="gp-lbl">For</span>
      <span class="gp-whos">${who ? `<span class="gp-who">${avatar(who.name, who.id, "xs")}${mine ? "Me" : esc(who.name)}</span>` : '<span class="for-none-yet">Choose someone</span>'}</span>
      <button class="linkbtn for-who" type="button" aria-haspopup="listbox" aria-expanded="${who ? "false" : "true"}" aria-controls="forPick" aria-label="Change who it's for">${who ? "Change" : "Pick"}</button></div>
    ${note}
    <div class="for-pick" id="forPick"${who ? " hidden" : ""}>
      ${search}
      <ul role="listbox" aria-label="Who's it for?">
        ${self ? row(me, "Me") : ""}
        ${home.length ? head("Your household") + home.map((p) => row(p)).join("") : ""}
        ${rest.length ? (home.length || self ? head(home.length ? "Everyone else" : "Your people") : "") + rest.map((p) => row(p)).join("") : ""}
      </ul>
      <p class="for-none" hidden>No one by that name.</p>
    </div>
  </fieldset>`;
}
export const toCents = (v) => { const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : null; };
// Switching reopens the sheet as the right form, carrying over the name, link, price, notes and photo.
export function wireWhoChips(root) {
  const fs = root.querySelector("fieldset.for");
  if (!fs) return;
  const go = (id) => {
    const form = root.querySelector("form");
    if (id && id !== state.me.id) lastWho = id;
    const purchase = form.id === "ideaForm" && !!form.elements.bought?.value;
    addThing(id, { idea: purchase || form.dataset.idea === "1", carry: { ...carryOf(form), status: purchase ? "getting" : "" } });
  };
  const search = fs.querySelector(".for-search");
  // The button opens and closes the list.
  const btn = fs.querySelector(".for-who"), pick = fs.querySelector(".for-pick");
  btn?.addEventListener("click", () => {
    pick.hidden = !pick.hidden;
    btn.setAttribute("aria-expanded", String(!pick.hidden));
    // Search gets focus only with a mouse; on a phone the keyboard would cover the list.
    if (!pick.hidden) ((matchMedia("(pointer: fine)").matches && search) || pick.querySelector('[aria-selected="true"]') || pick.querySelector("[data-who]"))?.focus();
  });
  search?.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    fs.querySelectorAll("[data-q]").forEach((b) => { const hit = b.dataset.q.includes(q); b.closest("li").hidden = !hit; shown += hit; });
    fs.querySelectorAll(".for-h").forEach((x) => (x.hidden = !!q));
    fs.querySelector(".for-none").hidden = shown > 0;
  });
  search?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    fs.querySelector("li:not([hidden]) [data-q]")?.click();
  });
  fs.querySelectorAll("[data-who]").forEach((b) => b.addEventListener("click", () => {
    if (b.getAttribute("aria-selected") === "true") { pick.hidden = true; btn.setAttribute("aria-expanded", "false"); return; }
    go(b.dataset.who);
  }));
}
// Everything typed or picked so far in a new wish or idea, to open the other form with (or this one again).
// quick: still in the one box (words: what's in it). card: on the small card.
export function carryOf(form) {
  const f = form.elements, v = (k) => (f[k]?.value === "__other" ? "" : f[k]?.value);
  return { kind: form.dataset.kind || "", quick: !form.dataset.kind && !!form.words, words: form.words?.() || "", card: form.hasAttribute("data-card"),
    title: f.title.value, url: f.url.value, price: f.price?.value, priceAuto: autoPrice(form), notes: (f.notes || f.note)?.value, size: v("size"), color: v("color"),
    image: form.dataset.image, imageFor: form.dataset.imageFor, photo: form.dataset.photo };
}
export function restoreImage(form, carry) {
  if (carry?.image) { form.dataset.image = carry.image; form.dataset.imageFor = carry.imageFor || ""; }
  if (carry?.photo) form.showPhoto?.(carry.photo);
}
// Closed by a stray tap outside, or the phone's back button, with something in it: the next Add picks it up again.
// The × closes it for good. (Kept until the app reloads.)
let kept = null;
export function keepDraft(form, target, opts = {}) {
  sheetSlip.fn = () => {
    const c = carryOf(form);
    if (c.words.trim() || c.title.trim() || c.url.trim() || c.photo) kept = { target, carry: c, idea: !!opts.idea };
  };
}
// Only a plain Add for the same person (or the + button) picks it up; a link or a starter idea starts fresh.
export function takeDraft(target, opts) {
  const k = kept;
  if (!k || opts.carry || opts.fill || opts.title || opts.placeholder || opts.kind || opts.photo) return null;
  if (target !== undefined && target !== k.target) return null;
  kept = null;
  return k;
}

// ---------- size and color on a wish ----------
// Shown for clothing, shoes, and bags & jewelry (picked or guessed from the name), or whenever the link offered
// sizes or colors. A store's own list becomes a dropdown (with "Other..." to type); otherwise a box with suggestions.
export const SC_CATS = new Set(["clothing", "shoes", "accessories"]);
const SIZE_SUGGEST = {
  clothing: ["XS", "S", "M", "L", "XL", "XXL", "0", "2", "4", "6", "8", "10", "12", "14", "16"],
  shoes: ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "10.5", "11", "11.5", "12", "13"],
  accessories: ["One size", "4", "5", "6", "7", "8", "9", "10"],
};
const COLOR_SUGGEST = ["Black", "White", "Gray", "Navy", "Blue", "Green", "Olive", "Red", "Burgundy", "Pink", "Purple", "Yellow", "Orange", "Brown", "Tan", "Beige", "Cream", "Gold", "Silver"];
// Which of your profile sizes fit this kind of thing.
const MY_SIZE_KEYS = { clothing: ["shirt", "pants"], shoes: ["shoe"], accessories: ["ring"] };
// A dot of the wish's color when the name is one we can draw ("Brown", "Heather Navy", "Burgundy").
const SWATCH = { burgundy: "#800020", wine: "#722F37", cream: "#F3E9D2", charcoal: "#36454F", camel: "#C19A6B", oatmeal: "#D8CBB3", mocha: "#7B5B47",
  nude: "#E3BC9A", rose: "#E8A0A8", "rose gold": "#B76E79", sage: "#9CAF88", mauve: "#B784A7", taupe: "#8B8589", natural: "#E8DCC4", stone: "#B9B1A3",
  ecru: "#E8DFC8", espresso: "#4B3621", cognac: "#9A463D", denim: "#3B5B8C", mint: "#AAF0D1", blush: "#F4C2C2", heather: "#B7B2B5",
  multi: "conic-gradient(#E85D75, #F2C14E, #5BBF8A, #4A90D9, #9B6BD3, #E85D75)", multicolor: "conic-gradient(#E85D75, #F2C14E, #5BBF8A, #4A90D9, #9B6BD3, #E85D75)" };
const NOT_COLORS = new Set(["inherit", "initial", "unset", "revert", "transparent", "currentcolor"]);
function swatchOf(name) {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return "";
  const words = n.split(/[\s/-]+/).filter(Boolean);
  for (const w of [n, n.replace(/[\s-]+/g, ""), words[words.length - 1], words[0]]) {
    if (!w) continue;
    if (SWATCH[w]) return SWATCH[w];
    if (/^[a-z]+$/.test(w) && !NOT_COLORS.has(w) && window.CSS?.supports?.("color", w)) return w;
  }
  return "";
}
const OPEN_I = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
export const EXT_I = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>';
// The brand: what was saved, or the store's name when the title starts with it ("Zara Puffer" from zara.com).
export function brandOf(i) {
  if (i.brand) return i.brand;
  if (!i.url || !i.title) return "";
  const label = host(i.url).replace(/^www\./, "").split(".")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  const words = i.title.split(/\s+/);
  for (let n = 1; n <= Math.min(3, words.length - 1); n++) {
    const lead = words.slice(0, n).join(" ");
    if (label.length > 2 && lead.toLowerCase().replace(/[^a-z0-9]/g, "") === label) return lead;
  }
  return "";
}
// The two lines under a picture (My list, someone's list, ideas): the name with its brand in front, then the store
// (a link that opens it without opening the wish), size and color. Lit-html templates.
export function cardTitle(i) {
  const brand = brandOf(i);
  let title = i.title;
  if (brand && title.toLowerCase().startsWith(brand.toLowerCase() + " ")) title = title.slice(brand.length + 1).replace(/^[-|:,]\s*/, "");
  return html`<span class="gtitle">${brand ? html`<b>${brand}</b> ` : nothing}<span class="row-title">${title}</span></span>`;
}
export function cardSub(i) {
  // Added before the store gave its name.
  if (i.filling) return html`<span class="gsub is-filling">Getting the details</span>`;
  const parts = [i.url ? html`<a class="gshop" href=${i.url} target="_blank" rel="noopener" aria-label=${`Open at ${host(i.url)}`}>${host(i.url)}${raw(EXT_I)}</a>` : null, i.size ? `Size ${i.size}` : null, i.color || null].filter(Boolean);
  return parts.length ? html`<span class="gsub">${parts.map((x, k) => html`${k ? html`<span class="gdot" aria-hidden="true"> · </span>` : nothing}${x}`)}</span>` : nothing;
}
// A color as a chip, with a dot of it when it's a color we can draw.
function colorChip(c) {
  const sw = swatchOf(c);
  return `<span class="dchip var">${sw ? `<i class="sw" style="background:${esc(sw)}"></i>` : ""}${esc(c)}</span>`;
}
// Size, color, other details, category and (optionally) the store as small chips under a wish's name.
export function detailChips(i, { store = false, price = false, links = true, who = "" } = {}) {
  const out = [];
  if (price && i.price_cents != null) out.push(isGuess(i) ? `<span class="dchip price guess"${guessTip}>~${money(i.price_cents)}</span>` : `<span class="dchip price">${money(i.price_cents)}</span>`);
  else if (price && i.price_range) out.push(`<span class="dchip price">${rangeLabel(i.price_range)}</span>`);
  if (i.size) out.push(`<span class="dchip var"><small>Size</small>${esc(i.size)}</span>`);
  if (i.color) out.push(colorChip(i.color));
  for (const x of i.extras || []) out.push(`<span class="dchip var"><small>${esc(x.label)}</small>${esc(x.value)}</span>`);
  if (i.quantity != null && i.quantity !== 1) out.push(`<span class="dchip qty">${i.quantity ? `Wants ${i.quantity}` : "As many as you like"}</span>`);
  const c = catOf(i);
  out.push(`<span class="dchip cat">${catIcon(c, 13)}${esc(CAT[c].label)}</span>`);
  if (i.flex && FLEX_SAY[i.flex]) out.push(`<span class="dchip flex">${esc(FLEX_SAY[i.flex])}</span>`);
  if (store && i.url) out.push(`<a class="dchip store" href="${esc(i.url)}" target="_blank" rel="noopener">${esc(host(i.url))}${EXT_I}</a>`);
  return `<div class="dchips">${out.join("")}</div>${links ? linkLine(i, who) : ""}`;
}
// Linked wishes ("Goes with", from the API): together = both or neither, needs = only wanted with that one,
// pairs = that one is only wanted with this. On your own list, a partner in Maybe keeps a published wish hidden.
const LINK_WORDS = { together: "Together with", needs: "Only with", pairs: "Goes with" };
export const LINK_TAGS = { together: "Both or neither", needs: "Needed for this one", pairs: "Only wanted with this" };
// A linked wish as a small card: photo, name, and how it's doing. tag: small label on top. extra: buttons on the right.
export function lkCard(p, { tag = "", sub = "", attrs = "", extra = "", on = false } = {}) {
  return `<div class="lk-card${on ? " on" : ""}" role="button" tabindex="0" ${attrs}>${tile(p, "item")}
    <span class="lk-txt">${tag ? `<span class="lk-tag">${tag}</span>` : ""}<strong>${esc(p.title)}</strong>${sub ? `<small>${sub}</small>` : ""}</span>${extra || CHEV}</div>`;
}
// How a linked wish on someone's list is doing, for whoever's looking.
export const lkStatus = (p) => p.claim?.mine ? `<span class="lk-ok">You're getting it</span>`
  : p.claim ? `${esc(p.claim.buyerName)} ${p.claim.many ? "are" : "is"} getting it`
  : p.price_cents != null ? `${money(p.price_cents)} · Still available` : "Still available";
// Tap a linked wish on a card: scroll to its card and flash it.
export function gotoLinked(id) {
  const q = CSS.escape(id);
  const card = document.querySelector(`#view [data-key="item:${q}"], #view .row[data-id="${q}"]`);
  if (!card) {
    const mine = (state.myItems || []).find((o) => o.id === id);
    return toast(mine?.draft ? "That one is in your Maybe list." : "It's hidden by your filters right now.");
  }
  card.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
  card.classList.remove("lk-flash"); void card.offsetWidth; card.classList.add("lk-flash");
  setTimeout(() => card.classList.remove("lk-flash"), 3400);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-goto]");
  if (!b || b.closest("dialog")) return;
  e.stopPropagation();
  gotoLinked(b.dataset.goto);
});
// Linked wishes on a card: a gold strip per link with the partner's photo, a short tag (Set, Only with, Goes with)
// and one plain sentence. who: the list owner's name on someone else's list; empty on your own list.
const LINK_SHORT = { together: "Set", needs: "Only with", pairs: "Goes with" };
const linkPartner = (id) => (state.myItems || []).find((o) => o.id === id) || (state.personItems || []).find((o) => o.id === id);
// The partner's photo without starting another photo lookup (its own card already does that).
const lkThumb = (p) => { const src = p.image_url || imageFound.get(`item:${p.id}`); return src ? photoTile(src, p.title, p.id) : iconTile(p.title, p.id); };
function linkSentence(k, title, who) {
  const t = `<b>${esc(title)}</b>`;
  if (k === "together") return who ? `${esc(who)} wants this and ${t} together` : `Both or neither with ${t}`;
  if (k === "needs") return who ? `${esc(who)} only wants this with ${t}` : `Only want this with ${t}`;
  return who ? `${t} is only wanted with this one` : `${t} only comes with this one`;
}
function linkLine(i, who = "") {
  const l = i.goesWith || [];
  if (!l.length) return "";
  const out = Object.keys(LINK_WORDS).map((k) => l.filter((x) => x.kind === k).map((x) => {
    if (x.removed) return `<span class="link-line warn">${LINK_I}<span>${LINK_WORDS[k]} a removed wish</span></span>`;
    const p = linkPartner(x.id);
    const maybe = x.draft && !i.draft ? `<small>It's in Maybe, so this stays hidden for now</small>` : "";
    return `<button type="button" class="link-line" data-goto="${esc(x.id)}" aria-label="${esc(LINK_SHORT[k])}: go to ${esc(x.title)}">
      <span class="lk-thumb">${p ? lkThumb(p) : LINK_I}</span>
      <span class="lk-say"><span class="lk-pill">${LINK_I}${LINK_SHORT[k]}</span><span>${linkSentence(k, x.title, who)}</span>${maybe}</span></button>`;
  }).join("")).join("");
  return `<div class="links">${out}</div>`;
}
// Gallery cards have no room for the strip, so the photo gets a gold "Set with X" badge instead.
export function linkBadge(i) {
  const l = (i.goesWith || []);
  if (!l.length) return "";
  const x = l.find((o) => !o.removed) || l[0];
  const words = x.removed ? `${LINK_WORDS[x.kind]} a removed wish` : `${x.kind === "together" ? "Set with" : LINK_WORDS[x.kind]} ${x.title}`;
  return `<span class="glink${x.removed ? " warn" : ""}" title="${esc(words)}">${LINK_I}<span>${esc(words)}</span>${l.length > 1 ? `<small>+${l.length - 1}</small>` : ""}</span>`;
}

// "Which one?": color and size, plus any other detail that makes it this exact one (Storage, Scent, Style...).
// On a specific thing it's always there; for ideas and experiences only when it's something you wear or the link had
// choices. Wishes (extras: true) can add more details with the chips under it; the store's other choices fill those in.
export function sizeColorRow() {
  return `<div class="sc-row" id="scRow" hidden>
    <span class="flabel sc-h">Which one? <em>(optional)</em></span>
    <div class="sc-grid">
      <div data-sc="color" class="sc-f"><small class="sc-l">Color</small><div class="sc-in"></div></div>
      <div data-sc="size" class="sc-f"><small class="sc-l">Size</small><div class="sc-in"></div><div class="sc-mine"></div></div>
    </div>
    <p class="sc-found" id="scFound" hidden></p>
    <div class="sc-add" hidden></div>
  </div>`;
}
// Detail names to offer as one-tap chips, by kind of thing. Always ends with "Other" (name it yourself).
const EXTRA_SUGGEST = { tech: ["Storage", "Model", "Style"], beauty: ["Shade", "Scent"], home: ["Scent", "Material", "Style"],
  kitchen: ["Material", "Style", "Model"], treats: ["Flavor"], books: ["Edition", "Format"], toys: ["Edition", "Style"],
  clothing: ["Fit", "Length", "Style"], shoes: ["Width", "Style"], accessories: ["Material", "Style"], outdoors: ["Style", "Model"] };
const EXTRA_DEFAULT = ["Style", "Model", "Material"];
const EXTRAS_MAX = 6;
// Wires the Which one? block on a wish or idea form. Returns values() for the save.
// mine: whose saved sizes to offer as one-tap buttons ({ sizes, who }); your own by default, the person's for a gift idea.
// extras: the form can add more details (wishes only).
export function wireSizeColor(form, item, mine = () => ({ sizes: state.me?.profile?.sizes, who: "My" }), { extras = false } = {}) {
  const row = form.querySelector("#scRow");
  const grid = row.querySelector(".sc-grid"), addBox = row.querySelector(".sc-add");
  const lists = { size: [], color: [] };
  const kindOf = () => form.elements.category?.value || catOf({ title: form.elements.title.value });
  const valueOf = (k) => form.elements[k]?.value === "__other" ? "" : (form.elements[k]?.value || "").trim();
  // A box with suggestions, or the store's list as a dropdown (with "Other..." to type your own).
  const control = (name, label, value, opts, sug, ph, max) => opts.length
    ? `<select class="input" name="${name}" aria-label="${esc(label)}"><option value="">Pick one</option>
        ${(value && !opts.some((o) => o.toLowerCase() === value.toLowerCase()) ? [value, ...opts] : opts).map((o) => `<option${o.toLowerCase() === (value || "").toLowerCase() ? " selected" : ""}>${esc(o)}</option>`).join("")}<option value="__other">Other...</option></select>`
    : `<input class="input" name="${name}" maxlength="${max}" ${sug.length ? `list="${name}-list" ` : ""}value="${esc(value)}" placeholder="${esc(ph)}" aria-label="${esc(label)}" autocomplete="off">
        ${sug.length ? `<datalist id="${name}-list">${sug.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>` : ""}`;
  const paint = (k, value) => {
    const box = row.querySelector(`[data-sc="${k}"] .sc-in`);
    box.innerHTML = control(k, k === "size" ? "Size" : "Color", value, lists[k], k === "size" ? SIZE_SUGGEST[kindOf()] || SIZE_SUGGEST.clothing : COLOR_SUGGEST, k === "size" ? "M, 8.5, 40 oz" : "Navy", k === "size" ? 30 : 40);
    const sel = box.querySelector("select");
    if (sel) sel.onchange = () => { if (sel.value === "__other") { lists[k] = []; paint(k, ""); form.elements[k].focus(); } };
  };
  // Other details: { label, value, opts, own } (own: the person names it).
  const more = [];
  const moreValue = (f) => { const el = f.querySelector("[data-xv]"); return el.value === "__other" ? "" : el.value.trim(); };
  const moreLabel = (f) => (f.dataset.label || f.querySelector("[data-xl]")?.value || "").trim();
  // What's typed now, so a repaint keeps it.
  const readMore = () => grid.querySelectorAll("[data-x]").forEach((f) => { const d = more[f.dataset.x]; if (d) { d.value = moreValue(f); if (d.own) d.label = moreLabel(f); } });
  const paintMore = () => {
    grid.querySelectorAll("[data-x]").forEach((f) => f.remove());
    more.forEach((d, n) => {
      const f = document.createElement("div");
      f.className = "sc-f"; f.dataset.x = n;
      if (!d.own) f.dataset.label = d.label;
      // control() is the app's own markup and escapes the label and value it draws.
      showTpl(f, html`${d.own ? html`<input class="sc-l sc-li" data-xl maxlength="24" value=${d.label} placeholder="Name it" aria-label="Detail name">` : html`<small class="sc-l">${d.label}</small>`}
        ${raw(control(`x${n}`, d.label || "Detail", d.value, d.opts || [], [], d.own ? "Like Signed copy" : "", 40).replace('name="x', 'data-xv name="x'))}
        <button type="button" class="sc-x" aria-label=${`Remove ${d.label || "this detail"}`}>${raw(CLOSE_I)}</button>`);
      grid.append(f);
      const sel = f.querySelector("select[data-xv]");
      if (sel) sel.onchange = () => { if (sel.value === "__other") { readMore(); d.opts = []; d.value = ""; paintMore(); grid.querySelector(`[data-x="${n}"] [data-xv]`)?.focus(); } };
      f.querySelector(".sc-x").onclick = () => { readMore(); more.splice(n, 1); paintMore(); buzz(); form.dispatchEvent(new Event("input", { bubbles: true })); };
    });
    paintAdd();
  };
  const paintAdd = () => {
    if (!extras) return;
    const have = new Set(more.map((d) => d.label.toLowerCase()));
    const sug = (EXTRA_SUGGEST[kindOf()] || EXTRA_DEFAULT).filter((l) => !have.has(l.toLowerCase())).slice(0, 3);
    addBox.hidden = more.length >= EXTRAS_MAX;
    showTpl(addBox, html`<small>Add</small>${[...sug, "Other"].map((l) => html`<button type="button" data-add-x=${l}>+ ${l}</button>`)}`);
    addBox.querySelectorAll("[data-add-x]").forEach((b) => (b.onclick = () => {
      readMore();
      const own = b.dataset.addX === "Other";
      more.push({ label: own ? "" : b.dataset.addX, value: "", own });
      paintMore();
      const f = grid.querySelector(`[data-x="${more.length - 1}"]`);
      (own ? f.querySelector("[data-xl]") : f.querySelector("[data-xv]"))?.focus();
      buzz();
    }));
  };
  // Your own sizes from your profile, one tap to use.
  const paintMine = () => {
    const { sizes = {}, who } = mine() || {};
    const keys = (MY_SIZE_KEYS[kindOf()] || []).filter((k) => sizes?.[k]);
    row.querySelector(".sc-mine").innerHTML = keys.map((k) => `<button type="button" data-my-size="${esc(sizes[k])}">${esc(who)} ${k}: ${esc(sizes[k])}</button>`).join("");
    row.querySelectorAll("[data-my-size]").forEach((b) => (b.onclick = () => {
      const v = b.dataset.mySize, el = form.elements.size;
      if (el.tagName === "SELECT" && ![...el.options].some((o) => o.value.toLowerCase() === v.toLowerCase())) { lists.size = []; paint("size", v); }
      else el.value = [...(el.options || [])].find((o) => o.value.toLowerCase() === v.toLowerCase())?.value || v;
      buzz();
    }));
  };
  // Always on a specific thing (and when editing outside the kind picker); otherwise only when it fits.
  const show = () => {
    const thing = !form.hasAttribute("data-pick") || form.dataset.kind === "thing";
    row.hidden = !(thing || SC_CATS.has(kindOf()) || lists.size.length || lists.color.length || valueOf("size") || valueOf("color") || more.length);
    paintMine();
    paintAdd();
  };
  paint("size", item.size || "");
  paint("color", item.color || "");
  for (const x of item.extras || []) more.push({ label: x.label, value: x.value, own: false });
  paintMore();
  show();
  form.elements.title.addEventListener("input", show);
  form.elements.category?.addEventListener("change", () => { if (!lists.size.length) paint("size", valueOf("size")); show(); });
  new MutationObserver(show).observe(form, { attributes: true, attributeFilter: ["data-kind"] });
  // From the autofill: the store's choices and what the link picked. force (the Fill button) replaces what's there.
  form.addEventListener("linkoptions", (e) => {
    const r = e.detail, force = e.force;
    for (const k of ["size", "color"]) {
      const offered = r[k === "size" ? "sizes" : "colors"] || [];
      const keep = valueOf(k);
      if (offered.length) lists[k] = offered;
      paint(k, force || !keep ? r[k] || keep : keep);
    }
    // The store's other choices (Storage, Scent...) become details with its list, keeping what's already picked.
    if (extras && r.more?.length) {
      readMore();
      for (const o of r.more) {
        const d = more.find((x) => x.label.toLowerCase() === o.name.toLowerCase());
        if (d) { d.opts = o.values; if (force || !d.value) d.value = o.value || d.value; d.own = false; d.label = o.name; }
        else if (more.length < EXTRAS_MAX) more.push({ label: o.name, value: o.value || "", opts: o.values, own: false });
      }
      paintMore();
    }
    const n = (r.sizes || []).length, m = (r.colors || []).length;
    const extra = extras ? (r.more || []).filter((o) => o.values.length > 1).map((o) => `${o.values.length} ${o.name.toLowerCase()} choices`) : [];
    const bits = [n ? `${n} size${n === 1 ? "" : "s"}` : "", m ? `${m} color${m === 1 ? "" : "s"}` : "", ...extra].filter(Boolean);
    const found = $("#scFound", form);
    found.textContent = bits.length ? `${bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits.at(-1)}` : bits[0]} from ${r.site}. Pick yours.` : "";
    found.hidden = !bits.length;
    show();
  });
  return {
    values: () => {
      const out = { size: valueOf("size"), color: valueOf("color") };
      if (extras) {
        out.extras = [...grid.querySelectorAll("[data-x]")].map((f) => ({ label: moreLabel(f), value: moreValue(f) })).filter((x) => x.label && x.value);
      }
      return out;
    },
    // For the preview card: every detail that has a value.
    details: () => [...grid.querySelectorAll("[data-x]")].map((f) => ({ label: moreLabel(f), value: moreValue(f) })).filter((x) => x.label && x.value),
  };
}

// A ballpark price and how picky someone is about a wish (items.price_range and items.flex, migration 0055).
export const PRICE_RANGES = [["u25", "Under $25"], ["25-50", "$25-50"], ["50-100", "$50-100"], ["100+", "$100+"]];
export const rangeLabel = (r) => PRICE_RANGES.find(([k]) => k === r)?.[1] || "";
const FLEX = [["exact", "Exactly this"], ["similar", "Similar is OK"], ["surprise", "Surprise me"]];
// How it reads on a card, for the people shopping.
export const FLEX_SAY = { exact: "Exactly this one", similar: "Something like it is fine", surprise: "Surprise me" };
// The four kinds of wish on a new wish's first screen. Gift cards open the gift card picker.
export const WISH_KINDS = [
  ["thing", "link", "A specific thing", "I have a link or photo"],
  ["idea", "thought", "An idea", "Something like... or a type of gift"],
  ["experience", "ticket", "An experience", "A class, tickets, a day out"],
  ["giftcard", "card", "Gift card", "A store or any amount"],
];
// The kind of an existing gift idea, for its edit sheet.
export function ideaKind(i) {
  if (/gift ?card/i.test(i.title || "")) return "giftcard";
  if (i.url) return "thing";
  if (i.category === "experiences") return "experience";
  if (i.price_range || i.category || i.price_cents == null) return "idea";
  return "thing";
}
// Gift ideas for someone: the name box's label and example, per kind.
export const IDEA_TITLE = { thing: ["What is it?", "Type what it is"], idea: ["Idea", "Cozy socks, a good book, anything"],
  experience: ["Experience", "A spa day, concert tickets, a class"], giftcard: ["Which store?", "Target, Amazon, a local cafe"] };
const KIND_PLACEHOLDER = { thing: "Type what it is", idea: "Cozy socks, a good book, anything", experience: "Concert tickets, a cooking class, a spa day" };
// The categories worth a chip on an idea (the rest stay in the Category list under More details).
export const IDEA_CATS = ["clothing", "home", "beauty", "kitchen", "books", "tech", "toys", "outdoors", "treats", "accessories", "shoes"];
// The kind of an existing wish, for its edit sheet: a link or your own photo is a specific thing, the Experiences
// category an experience, anything else (a price range, or just a name) an idea.
function wishKind(i) {
  // A color, size or other detail means it's one exact thing.
  if (i.url || i.own_photo || i.color || i.size || i.extras?.length) return "thing";
  if (i.category === "experiences") return "experience";
  if (i.price_range || i.flex === "similar" || i.flex === "surprise" || i.price_cents == null) return "idea";
  return "thing";
}
// Who sees a new wish, in one line: your circles (minus any you untick), or only you while it's in Maybe.
function seeSummary(form) {
  if (form.elements.keepPrivate?.checked) return "Only you (in Maybe)";
  if (!state.groups.length) return "Anyone you share your list with";
  const hidden = new Set(hiddenFromForm(form));
  const on = state.groups.filter((g) => !hidden.has(g.id)).map((g) => g.name);
  if (!on.length) return "No circles yet (hidden from all)";
  if (on.length === state.groups.length) return on.length > 3 ? `Everyone in your ${on.length} circles` : `Everyone in ${andList(on)}`;
  return `Only ${andList(on)}`;
}
// item: a wish to edit, or nothing for a new one. opts.title / opts.placeholder start a new one off (starter ideas).
// opts.as: someone you look after. Their wishes skip Maybe and go straight on their list.
export function editItem(item, opts = {}) {
  const isNew = !item?.id;
  const c = opts.carry;
  const asId = opts.as || null, asName = asId ? personName(asId) : "";
  // fix: whoever runs Hints tidying up someone else's wish. No Top pick, how many, Goes with or Remove.
  const fix = !!opts.fix && !!asId && !isNew;
  item ||= c ? { title: c.title, url: c.url, price_cents: toCents(c.price), price_auto: !!c.priceAuto, price_guess: c.priceAuto === "guess", notes: c.notes, size: c.size, color: c.color } : {};
  const draft = !asId && (isNew || !!item.draft);
  // pick: a new wish of your own starts by picking what kind it is (a specific thing, an idea, an experience, a gift
  // card). The form shows only what that kind needs (CSS on #itemForm[data-pick] and data-kind).
  // Editing your own wish uses the same layout, with the kind worked out from what the wish has.
  const pick = !fix;
  // quick: a new wish of your own starts with one box (paste a link or type what it is) instead of the four kinds.
  const quick = isNew && pick && !!opts.chooser;
  // card: a link or a photo shows as one small card, with the full form behind More details.
  const card = quick && !!(c?.card || opts.fill);
  const kind = !pick || (isNew && c?.quick) ? "" : !isNew ? wishKind(item) : opts.kind || c?.kind || (c?.url || opts.fill ? "thing" : c?.title || opts.title || opts.placeholder ? "idea" : "");
  // Maybe from Who sees this: a Maybe wish starts with it on. Held and received wishes can't go back to Maybe.
  const maybeOk = isNew || draft || (!item.held && !item.received_at);
  // Starts on Maybe for a Maybe wish, or a new one added while looking at your Maybe list.
  const startMaybe = maybeOk && (isNew ? !!opts.maybe || state.mineView === "maybe" : draft);
  // Price range and how picky: on every new wish of your own, and when editing a wish that has no exact price.
  const showRange = pick || (!fix && (item.price_range || item.price_cents == null));
  // The sheet is a lit-html template: names, links, notes and brands are escaped by it. Strings in raw() are the app's
  // own pieces (icons, seg(), linkField(), photoField(), sizeColorRow(), familySwitches(), lkCard()), built with esc().
  const rangeField = !showRange ? nothing : html`<div class=${`field${pick ? " k-vague" : ""}`}><span>About how much?</span><input type="hidden" name="priceRange" value=${item.price_range || ""}>
    <div class="chips wrap" data-range>${PRICE_RANGES.map(([k, l]) => html`<button class="chip" type="button" data-v=${k} aria-pressed=${String(item.price_range === k)}>${l}</button>`)}</div></div>`;
  // How picky is only ever what the person tapped: nothing is picked for them.
  const flexNow = item.flex || "";
  const flexField = fix ? nothing : html`<div class=${`field${pick ? " k-any" : ""}`} data-flex-field><span>How picky are you?</span><input type="hidden" name="flex" value=${flexNow}>
    ${raw(seg("How picky are you?", FLEX, flexNow, "flex-seg"))}</div>`;
  const catChips = !pick ? nothing : html`<div class="field k-idea"><span>What kind of thing?</span>
    <div class="chips" data-cats>${IDEA_CATS.map((k) => html`<button class="chip" type="button" data-v=${k} aria-pressed=${String(item.category === k)}>${raw(catIcon(k, 15))}${CAT[k].label}</button>`)}</div></div>`;
  // Your own published wish can go back to Maybe (Remove offers it too).
  const canMaybe = !asId && !isNew && !draft && !item.held && !item.received_at;
  // On a list you look after: "Got this already" sends a wish to their Received (your own list has it in the ••• menu).
  const canGot = !!asId && !isNew && !fix && !item.held && !item.received_at;
  // Price is in view on a specific thing, so only what's under More details counts here.
  const hasDetails = !!item.notes || !!item.category || !!item.brand || (item.quantity ?? 1) !== 1;
  const priceField = () => html`<label class="field"><span>Price</span><div class="input money-in"><span>$</span><input name="price" inputmode="decimal" value=${priceIn(item.price_cents)} placeholder=${isNew ? "Fills in from the link" : item.price_est ? `About ${money(item.price_est)} (a guess)` : "From the link"} aria-label="Price"></div><small class="price-sync" hidden>Synced with the store. Type your own price to stop syncing.</small></label>`;
  const catField = () => html`<label class=${`field${pick ? " cat-line k-thing" : ""}`}><span>Category</span>
    <select class="input" name="category"><option value="">${isNew ? "Pick for me" : "Auto"}${item.title ? ` (${CAT[catOf({ ...item, category: null })].label})` : ""}</option>
      ${CATS.map(([k, label]) => html`<option value=${k} ?selected=${item.category === k}>${label}</option>`)}</select></label>`;
  const brandField = () => html`<label class="field"><span>Brand</span><input class="input" name="brand" maxlength="40" value=${item.brand || ""} placeholder="Store or brand" autocomplete="off"></label>`;
  const notesField = () => html`<label class="field"><span>Notes</span><textarea class="input" name="notes" maxlength="1000" placeholder="Where to buy, fit, anything else" .value=${item.notes || ""}></textarea></label>`;
  // How many: 1 to 10, or 0 for "as many as I like" (books from a series, LEGO minifigures).
  const qtyNow = item.quantity ?? 1;
  const qtyField = () => html`<label class="field"><span>How many?</span><select class="input" name="quantity">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => html`<option value=${n} ?selected=${qtyNow === n}>${n}</option>`)}
    ${qtyNow > 10 ? html`<option value=${qtyNow} selected>${qtyNow}</option>` : nothing}
    <option value="0" ?selected=${qtyNow === 0}>As many as ${asId ? "they" : "I"} like</option></select></label>`;
  // Goes with: linking wishes was taken out to keep things simple (a note does the job). A wish linked before still
  // shows what it goes with here, so it can be changed or unlinked.
  const sibs = fix ? [] : ((asId ? opts.list : state.myItems) || []).filter((o) => o.id !== item.id && !o.received_at && !o.removed);
  const linkNow = (item.goesWith || []).find((x) => x.kind !== "pairs" && !x.removed) || null;
  const pairsNow = (item.goesWith || []).filter((x) => x.kind === "pairs");
  const goesSection = () => !linkNow && !pairsNow.length ? nothing : html`<section class="fsec" data-goes><h4 class="fsec-h">Goes with</h4>
    <input type="hidden" name="goesWith" value=${linkNow?.id || ""}><input type="hidden" name="goesKind" value=${linkNow?.kind === "needs" ? "needs" : "together"}>
    <div data-goes-now></div>
    <div class="goes-pick" data-goes-pick hidden>
      ${sibs.length > 6 ? html`<input class="input" type="search" data-goes-q placeholder="Search your wishes" aria-label="Search your wishes">` : nothing}
      <div class="goes-list">${raw(sibs.map((o) => lkCard(o, { sub: o.draft ? "In Maybe" : o.price_cents != null ? money(o.price_cents) : "", attrs: `data-pick="${esc(o.id)}" data-q="${esc(o.title.toLowerCase())}"`, extra: PLUS })).join(""))}</div>
    </div>
    <div class="goes-kind" data-goes-kind hidden>${raw(seg("How they go together", [["together", "Both or neither"], ["needs", "Only with it"]], linkNow?.kind === "needs" ? "needs" : "together", "two"))}<p class="hint" data-goes-why></p></div>
    ${pairsNow.length ? html`<p class="hint" style="margin:8px 0 0">${andList(pairsNow.map((x) => x.title))} ${pairsNow.length > 1 ? "are" : "is"} only wanted with this one.</p>` : nothing}
  </section>`;
  const chev = raw(CHEV_D.replace('class="chev-d"', ""));
  const photo = raw(photoField(true, item.own_photo ? item.image_url : ""));
  const keepPrivate = html`<input type="checkbox" name="keepPrivate" hidden ?checked=${startMaybe}>`;
  openSheet(html`
    <h3>${isNew ? (asId ? `What would ${asName} like?` : "What would you like?") : item.title || "Wish"}</h3>
    ${isNew && opts.chooser ? raw(whoChips(asId || state.me.id, { theirList: !!asId })) : nothing}
    ${opts.again ? html`<p class="hint again">Picked up where you left off. <button class="linkbtn" type="button" id="startOver">Start over</button></p>` : nothing}
    ${draft && !isNew ? raw(MAYBE_NOTE) : nothing}
    <form id="itemForm" autocomplete="off" ?data-pick=${pick} data-kind=${pick ? kind : nothing} ?data-quick=${quick} data-editing=${isNew ? nothing : "1"} data-had-photo=${item.own_photo ? "1" : nothing} data-price-auto=${item.price_auto ? priceIn(item.price_cents) : nothing} data-price-guess=${item.price_auto && item.price_guess ? "1" : nothing}>
      <div class="err" hidden></div>
      ${quick ? quickBox(c?.quick ? c.words : "", asId ? [["list", `Add to ${asName}'s list`, true]] : [["maybe", html`${raw(LOCK)} Save to Maybe`, startMaybe], ["list", html`${raw(PUBLISH_ICON)} Add to wish list`, !startMaybe]]) : nothing}
      ${quick ? addCard() : nothing}
      ${pick ? html`<div class=${`kinds${isNew && !asId ? "" : " three"}`} role="radiogroup" aria-label="What kind of wish is it?">${WISH_KINDS.filter(([k]) => (isNew && !asId) || k !== "giftcard").map(([k, icon, label, sub]) =>
        html`<button type="button" class="kind" role="radio" data-kind-pick=${k} aria-checked=${String(k === kind)}><i aria-hidden="true">${raw(DI(icon, "1.2em"))}</i><b>${label}</b><small>${sub}</small></button>`)}</div>` : nothing}
      ${isNew ? html`<div class="k-thing">${raw(linkField(item.url, true))}</div>` : nothing}
      <div class=${`name-row${pick ? " k-any" : ""}`} data-c-field><label class="field"><span class=${isNew ? "vh" : nothing}>What is it?</span><input class="input" name="title" maxlength="200" value=${item.title ?? opts.title ?? ""} placeholder=${opts.placeholder || (pick ? KIND_PLACEHOLDER[kind || "thing"] : isNew ? "Type what it is" : "What is it?")} required></label>
        ${(draft && !pick) || fix ? nothing : html`<button class="star-btn name-star" type="button" data-must aria-pressed=${String(item.priority === "must")} aria-label="Top pick" title="Top pick">${raw(STAR)}</button>
        <input type="hidden" name="must" value=${item.priority === "must" ? "1" : ""}>`}</div>
      ${isNew ? nothing : pick ? html`<div class="k-thing">${raw(linkField(item.url))}</div>` : raw(linkField(item.url))}
      ${isNew || pick ? nothing : brandField()}
      ${pick ? html`<div data-c-field data-c-price class=${item.price_cents != null ? "k-any" : "k-thing"}>${priceField()}</div>` : nothing}
      ${catChips}
      ${pick ? rangeField : nothing}
      ${pick ? html`<div class="k-any">${raw(sizeColorRow())}</div>` : raw(sizeColorRow())}
      ${pick && isNew ? html`<div class="k-thing">${photo}</div>`
        : pick ? html`<div class="k-thing field photo-slim"><span>Photo <em>(optional)</em></span>${photo}</div>`
        : photo}
      ${pick ? flexField : nothing}
      ${pick ? html`<details class="more k-any" ?open=${isNew && hasDetails}>
        <summary>${chev} <span class="more-t">More details<span class="more-sum" data-more-sum></span></span></summary>
        <div><div class="two pq">${brandField()}${qtyField()}</div>${catField()}${notesField()}${goesSection()}</div>
      </details>` : isNew ? html`<details class="more" ?open=${hasDetails}>
        <summary>${chev} Add details <span style="font-weight:500;color:var(--muted)">(brand, price, notes)</span></summary>
        <div>${brandField()}<div class="two pq">${priceField()}${qtyField()}</div>${catField()}${notesField()}${goesSection()}</div>
      </details>` : html`<section class="fsec"><h4 class="fsec-h">Details</h4>
        ${fix ? priceField() : html`<div class="two pq">${priceField()}${qtyField()}</div>`}${rangeField}${flexField}${catField()}${notesField()}</section>`}
      ${fix ? html`<p class="hint">${asName} can change it back anytime.</p>` : nothing}
      ${draft || asId || pick || !multi() ? nothing : html`<section class="fsec"><h4 class="fsec-h">On your list</h4>${raw(familySwitches(item.hiddenFrom))}</section>`}
      ${isNew || pick ? nothing : goesSection()}
      ${quick || (isNew && pick && !asId) ? keepPrivate : nothing}
      ${pick && !asId && maybeOk && !isNew ? html`<div class="field k-any goes-to"><span>Where should it go?</span>
        ${keepPrivate}
        <div class="goto" role="radiogroup" aria-label="Where should it go?">
          <button type="button" role="radio" data-goto="list" aria-checked=${String(!startMaybe)}>${raw(PUBLISH_ICON)}<b>Wish list</b><small>${multi() || state.groups.length ? "Your people can see it" : "Ready to share"}</small></button>
          <button type="button" role="radio" data-goto="maybe" aria-checked=${String(startMaybe)}>${raw(LOCK)}<b>Maybe</b><small>Only you, until you're sure</small></button>
        </div></div>` : nothing}
      ${pick ? html`${asId ? nothing : html`<section class="see k-any">
        <button type="button" class="see-row" aria-expanded="false" aria-controls="seePick"><span class="see-txt"><small>Who sees this</small><b data-see-sum></b></span><span class="see-chg">Change</span></button>
        <div class="see-pick" id="seePick" hidden>
          ${raw(familySwitches(item.hiddenFrom || [], false))}
        </div>
      </section>`}
      ${isNew && !asId && buyFor().length ? html`<p class="hint bought-hint"><button class="linkbtn" type="button" id="toPurchase">${raw(DI("gift", 16))} I bought a gift for someone</button></p>` : nothing}` : nothing}
      ${draft && !isNew && !pick ? html`<button class="btn quiet wide" type="button" id="publishItem">${raw(PUBLISH_ICON)} Publish to my wish list</button>` : nothing}
      ${canMaybe && !pick ? html`<button class="btn quiet wide" type="button" id="toMaybe">${raw(LOCK)} Move to Maybe</button>` : nothing}
      ${canGot ? html`<button class="btn quiet wide" type="button" id="gotSelf">${raw(CHECK)} ${asName} got this already</button>` : nothing}
      <div class="actions sticky">
        ${isNew || fix || pick ? nothing : html`<button class="btn danger" type="button" id="removeItem">Remove</button>`}
        ${isNew && asId ? html`<button class="btn primary wide k-any" type="submit" value="list">Add to ${asName}'s list</button>`
          : isNew
          ? html`<button class=${`btn${startMaybe ? " primary" : ""} wide${pick ? " k-any" : ""}`} type="submit" data-save="maybe">${raw(LOCK)} Save to Maybe</button>
             <button class=${`btn${startMaybe ? "" : " primary"} wide${pick ? " k-any" : ""}`} type="submit" id="addBtn" data-save="list">${raw(PUBLISH_ICON)} Add to wish list</button>`
          : html`<button class=${`btn primary${pick ? " wide" : ""}`} type="submit" id="itemSave">Save</button>`}
        ${quick ? cardMore() : nothing}
        ${!isNew && pick ? html`<p class="end-link"><button class="linkbtn" type="button" id="removeItem">Remove this wish</button></p>` : nothing}
      </div>
    </form>`, (el) => {
      const form = $("#itemForm", el);
      // type=url rejects links without https://, so let the server fix those up instead.
      form.noValidate = true;
      wireAutofill(form);
      const sc = wireSizeColor(form, item, undefined, { extras: true });
      wireWhoChips(el);
      wireCard(form);
      restoreImage(form, c);
      if (quick) keepDraft(form, asId || state.me.id);
      $("#startOver", el)?.addEventListener("click", () => addThing(asId || undefined));
      $("#asIdea", el)?.addEventListener("click", () => addThing(asId, { idea: true, carry: carryOf(form) }));
      // Top pick: the star beside the name.
      $("[data-must]", form)?.addEventListener("click", (e) => {
        const b = e.currentTarget, on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", on);
        form.elements.must.value = on ? "1" : "";
        b.classList.toggle("pop", on);
      });
      // Price range chips: one at a time, tap again to clear. Picking one clears an exact price (and the other way round).
      const rangeBox = $("[data-range]", form);
      const setRange = (v) => {
        form.elements.priceRange.value = v;
        rangeBox.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
      };
      rangeBox?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const v = form.elements.priceRange.value === b.dataset.v ? "" : b.dataset.v;
        setRange(v);
        if (v && form.elements.price) form.elements.price.value = "";
        buzz(); paintSums();
      });
      form.elements.price?.addEventListener("input", () => { if (form.elements.price.value.trim() && rangeBox) setRange(""); });
      const flexSeg = $(".flex-seg", form);
      // How picky sits under More details on a specific thing (Which one? already says what you want), and in view
      // for ideas and experiences, where "Similar is OK" matters most.
      const flexBox = $("[data-flex-field]", form), moreBox = $("details.more.k-any", form);
      const placeFlex = () => {
        if (!flexBox || !moreBox) return;
        if (form.dataset.kind === "thing") moreBox.querySelector(":scope > div").prepend(flexBox);
        else moreBox.before(flexBox);
        paintSums();
      };
      placeFlex();
      new MutationObserver(placeFlex).observe(form, { attributes: true, attributeFilter: ["data-kind"] });
      // Tap to pick, tap the picked one again to clear it.
      flexSeg?.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => {
        const v = form.elements.flex.value === b.dataset.v ? "" : b.dataset.v;
        form.elements.flex.value = v;
        flexSeg.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.v === v)));
        paintSums();
      }));
      // Category chips on an idea fill the Category list under More details.
      $("[data-cats]", form)?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const sel = form.elements.category, v = sel.value === b.dataset.v ? "" : b.dataset.v;
        sel.value = v;
        sel.dispatchEvent(new Event("change"));
        buzz(); paintSums();
      });
      form.elements.category?.addEventListener("change", () => {
        $("[data-cats]", form)?.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === form.elements.category.value)));
      });
      // Keeps the Who sees this line, the More details summary and the Save button in step with the form.
      function paintSums() {
        if (!pick) return;
        const f = form.elements, k = form.dataset.kind;
        const brand = (f.brand?.value || "").trim();
        const sum = $("[data-see-sum]", form);
        if (sum) sum.textContent = seeSummary(form);
        // More details: a one-line summary of what's set in there.
        const more = $("[data-more-sum]", form);
        if (more) {
          const thing = k === "thing";
          const bits = [thing && f.flex?.value ? FLEX.find(([v]) => v === f.flex.value)?.[1] : "", brand, Number(f.quantity?.value) !== 1 ? (f.quantity.value === "0" ? "As many as you like" : `${f.quantity.value} wanted`) : "",
            f.category.value && CAT[f.category.value] && k !== "idea" && k !== "experience" ? CAT[f.category.value].label : "",
            (f.notes?.value || "").trim() ? `"${(f.notes.value.trim().length > 24 ? f.notes.value.trim().slice(0, 24) + "..." : f.notes.value.trim())}"` : "",
            f.goesWith?.value ? `Goes with ${(sibs.find((o) => o.id === f.goesWith.value) || {}).title || "a wish"}` : ""].filter(Boolean);
          more.textContent = bits.length ? bits.join(" · ") : `${thing ? "How picky, brand" : "Brand"}, how many, notes`;
        }
        // The button says what will happen: publish a Maybe wish, or move a published one back to Maybe.
        const save = $("#itemSave", form);
        if (save) {
          const priv = !!f.keepPrivate?.checked;
          relabel(save, draft && !priv ? `${PUBLISH_ICON} Save and publish` : !draft && priv ? `${LOCK} Save and move to Maybe` : "Save");
        }
      }
      if (pick) {
        form.addEventListener("input", paintSums);
        form.addEventListener("change", paintSums);
        const seeBtn = $(".see-row", form), seePick = $("#seePick", form);
        seeBtn?.addEventListener("click", () => { seePick.hidden = !seePick.hidden; seeBtn.setAttribute("aria-expanded", String(!seePick.hidden)); });
        const syncPrivate = () => {
          const on = !!form.elements.keepPrivate?.checked;
          form.querySelectorAll("[data-fam]").forEach((x) => (x.disabled = on));
          form.toggleAttribute("data-maybe", on);
        };
        form.elements.keepPrivate?.addEventListener("change", syncPrivate);
        form.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = () => {
          const box = form.elements.keepPrivate, on = b.dataset.goto === "maybe";
          form.querySelectorAll("[data-goto]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
          if (box.checked === on) return;
          box.checked = on; buzz();
          box.dispatchEvent(new Event("change", { bubbles: true }));
        }));
        syncPrivate();
        // Picking a kind: gift cards go to the gift card picker; the rest show their own fields.
        // init: setting up an existing wish's kind, which never changes what it has.
        const pickKind = (k, focus = true, init = false) => {
          if (k === "giftcard") return api(asId ? `list?member=${encodeURIComponent(asId)}` : "list").catch(() => ({ giftCards: [] })).then((mine) => (asId ? pickGiftCards(mine.giftCards, asId, asName) : pickGiftCards(mine.giftCards)));
          form.dataset.kind = k;
          form.querySelectorAll("[data-kind-pick]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.kindPick === k)));
          form.elements.title.placeholder = opts.placeholder || KIND_PLACEHOLDER[k];
          if (!init && k === "experience") { form.elements.category.value = "experiences"; form.elements.category.dispatchEvent(new Event("change")); }
          else if (!init && form.elements.category.value === "experiences") { form.elements.category.value = ""; form.elements.category.dispatchEvent(new Event("change")); }
          paintSums();
          // On a phone the keyboard would cover the choices, so only a mouse gets focus.
          if (focus && matchMedia("(pointer: fine)").matches) (k === "thing" && !form.elements.title.value ? form.elements.url : form.elements.title).focus();
        };
        form.querySelectorAll("[data-kind-pick]").forEach((b) => b.addEventListener("click", () => { buzz(); pickKind(b.dataset.kindPick); }));
        if (kind) pickKind(kind, false, true);
        // Two save buttons on a new wish: the one you tap says where it goes.
        form.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", () => {
          const box = form.elements.keepPrivate;
          if (box) { box.checked = b.dataset.save === "maybe"; syncPrivate(); }
        }));
        wireQuick(form, pickKind, { saveLinks });
        if (card) form.showCard(true);
        paintSums();
        $("#toPurchase", el)?.addEventListener("click", () => editIdea(null, lastWho && others().some((p) => p.id === lastWho) ? lastWho : null, { purchase: true, ...(form.elements.title.value ? { carry: { title: form.elements.title.value } } : {}) }));
      }
      if (isNew && form.dataset.kind && !card) setTimeout(() => {
        // On a phone the keyboard would cover Paste and Add, so only a starter idea (something to type) opens it.
        if (!matchMedia("(pointer: fine)").matches && !opts.title && !opts.placeholder) return;
        // Link first, unless a starter idea or carried-over text already gave it a name.
        const t = opts.title || form.elements.title.value || form.elements.url.value ? form.elements.title : form.elements.url;
        t.focus(); t.setSelectionRange?.(t.value.length, t.value.length);
      }, 300);
      if (opts.fill) form.fillFromLink?.();
      if (opts.photo) form.takePhoto(opts.photo);
      $("#toGiftCards", el)?.addEventListener("click", async () => {
        const mine = await api("list").catch(() => ({ giftCards: [] }));
        pickGiftCards(mine.giftCards);
      });
      const goesSel = form.elements.goesWith;
      // Goes with picker: the linked wish as a card (Change, ×), or a dashed "Link another wish" button that opens
      // the list of your other wishes. Both or neither / Only with it shows once something is picked.
      const goes = $("[data-goes]", form);
      const paintGoes = () => {
        if (!goes) return;
        const p = sibs.find((o) => o.id === goesSel.value);
        const pick = $("[data-goes-pick]", goes), kindEl = $("[data-goes-kind]", goes);
        $("[data-goes-now]", goes).innerHTML = p
          ? lkCard(p, { tag: "Linked", sub: p.draft ? "In Maybe" : p.price_cents != null ? money(p.price_cents) : "", on: true, attrs: "data-goes-change",
            extra: `<button type="button" class="lk-x" data-goes-off aria-label="Unlink">×</button>` })
          : "";
        kindEl.hidden = !p;
        const k = form.elements.goesKind.value, name2 = p ? esc(p.title) : "";
        $("[data-goes-why]", goes).innerHTML = !p ? "" : k === "needs"
          ? `You only want this one if you get ${name2}. ${name2} is fine on its own.` : "Nobody gets one without the other.";
        pick.querySelectorAll("[data-pick]").forEach((c) => c.classList.toggle("on", c.dataset.pick === goesSel.value));
      };
      if (goes) {
        wireSeg($(".seg", goes), (v) => { form.elements.goesKind.value = v; paintGoes(); });
        goes.addEventListener("click", (e) => {
          const t = e.target;
          if (t.closest("[data-goes-off]")) { goesSel.value = ""; paintGoes(); return; }
          if (t.closest("[data-goes-change]")) { $("[data-goes-pick]", goes).hidden = false; goesSel.value && ($("[data-goes-now]", goes).innerHTML = ""); paintGoes(); $("[data-goes-q]", goes)?.focus(); return; }
          const c = t.closest("[data-pick]");
          if (c) { goesSel.value = c.dataset.pick; $("[data-goes-pick]", goes).hidden = true; paintGoes(); }
        });
        $("[data-goes-q]", goes)?.addEventListener("input", (e) => {
          const q = e.target.value.trim().toLowerCase();
          goes.querySelectorAll("[data-pick]").forEach((c) => (c.hidden = q && !c.dataset.q.includes(q)));
        });
        paintGoes();
      }
      // Save the link only when it changed.
      const saveLink = async (d, id) => {
        if (!goesSel) return;
        const w = d.goesWith || "", k = w ? d.goesKind || "together" : null;
        if (w === (linkNow?.id || "") && (!w || k === linkNow.kind)) return;
        await api("item/link", { id, with: w || null, kind: k, ...(asId ? { as: asId } : {}) });
      };
      // Several links pasted at once: each saves on its own, on your wish list (or in Maybe when you're looking at it).
      async function saveLinks(links) {
        added(await saveEach(links, (x) => api("item/save", asId ? { ...x, as: asId } : { ...x, publish: !startMaybe })), !!asId || !startMaybe);
      }
      // Where a new wish went. Adding never moves you off the page you're on: View goes there.
      const added = (ids, published) => {
        closeSheet();
        const many = ids.length > 1, name = asId ? `${asName}'s list` : published ? "your wish list" : "Maybe";
        const here = asId ? state.person === asId : state.tab === "mine" && !state.person && !state.household;
        const undo = () => Promise.all(ids.map((id) => api("item/remove", { id, as: asId || undefined }))).then(() => { state.stale = true; render(); }, (e) => oops(e));
        const view = () => {
          if (asId) return setTab("family", asId);
          state.mineView = published ? "list" : "maybe"; state.mineViewPinned = true;
          setTab("mine");
        };
        toast(many ? `${ids.length} added to ${name}` : asId || !here ? `Added to ${name}` : published ? "Hint dropped!" : "Saved to Maybe", undo, "Undo", false,
          here ? { label: "Add another", fn: () => addThing(asId || undefined) } : { label: "View", fn: view });
        state.stale = true;
        state.flash = ids[0];
        if (!asId && here) {
          if (published) state.burst = "pub:" + ids[0];
          state.mineView = published ? "list" : "maybe"; state.mineViewPinned = true; state.bumpCount = state.mineView;
        }
        render();
      };
      wireForm(form, async (d) => {
        if (!d.title.trim()) form.askName?.();
        if (!d.title.trim()) throw new Error(pick && form.dataset.kind !== "thing" ? "Give it a name, even a rough one, like \"cozy socks\"." : "Type what it is, then add it.");
        // A new wish of your own goes straight on your list (with its Top pick) unless you keep it in Maybe.
        const publishNow = pick && draft && !d.keepPrivate;
        const toMaybeNow = pick && !isNew && !draft && !!d.keepPrivate;
        const payload = { id: item.id, title: d.title, url: d.url, price: d.price, priceAuto: autoPrice(form), notes: d.notes, brand: (d.brand || "").trim(), category: d.category || null, priority: (!draft || publishNow) && d.must ? "must" : null, image: imageFor(form), photo: form.dataset.photo === undefined ? undefined : form.dataset.photo || null, quantity: Number(d.quantity ?? 1), ...sc.values(), unfilled: form.dataset.unfilled === "1", nameGuess: form.dataset.nameGuess === "1" };
        if (payload.unfilled) refreshSoon(form.lookupDone?.());
        if (multi() && (!draft || pick) && !asId) payload.hiddenFrom = hiddenFromForm(form);
        if (toMaybeNow) payload.priority = null;
        if (form.elements.priceRange) payload.priceRange = toCents(d.price) != null ? null : d.priceRange || null;
        if (form.elements.flex) payload.flex = d.flex || null;
        if (publishNow) payload.publish = true;
        // A specific thing never got the idea fields' answers.
        if (pick && form.dataset.kind === "thing") payload.priceRange = null;
        if (asId) {
          payload.as = asId;
          if (fix) { payload.fix = true; delete payload.priority; delete payload.quantity; }
          const { id } = await api("item/save", payload);
          await saveLink(d, id);
          if (isNew) return added([id], true);
          closeSheet();
          toast("Saved");
          if (state.person !== asId) return setTab("family", asId);
          return render();
        }
        const { id } = await api("item/save", payload);
        await saveLink(d, id);
        const published = publishNow;
        if (toMaybeNow) await api("item/unpublish", { id });
        if (isNew) return added([id], published);
        closeSheet();
        if (published || toMaybeNow) {
          toast(published ? "Published to your wish list" : "Moved to Maybe");
          state.stale = true;
          state.flash = id;
          if (published) state.burst = "pub:" + id;
          if (state.tab === "mine" && !state.person) { state.mineView = published ? "list" : "maybe"; state.mineViewPinned = true; state.bumpCount = state.mineView; }
          return render();
        }
        toast("Saved");
        state.stale = true;
        state.flash = null;
        render();
      });
      $("#publishItem", el)?.addEventListener("click", () => confirmPublish(item));
      // Back to Maybe: only you can see it again, and it's still there to publish later.
      const toMaybe = async () => {
        await api("item/unpublish", { id: item.id });
        closeSheet();
        toast("Moved to Maybe", () => api("item/publish", { id: item.id }).then(() => { state.stale = true; render(); }, (e) => oops(e)));
        state.stale = true;
        state.flash = item.id;
        if (state.tab === "mine" && !state.person) { state.mineView = "maybe"; state.mineViewPinned = true; state.bumpCount = "maybe"; }
        render();
      };
      $("#toMaybe", el)?.addEventListener("click", () => toMaybe().catch((e) => oops(e)));
      $("#gotSelf", el)?.addEventListener("click", () => { closeSheet(); gotSelf(item, asId); });
      $("#removeItem", el)?.addEventListener("click", async () => {
        const pick = await (canMaybe ? confirmRemoveOrMaybe() : confirmRemove());
        if (!pick) return;
        try {
          if (pick === "alt") return await toMaybe();
          await api("item/remove", { id: item.id, as: asId || undefined }); closeSheet(); toast("Removed"); state.stale = true;
          await poofOut(item.id); render();
        }
        catch (e) { oops(e); }
      });
    });
}
// Got it myself (or, for someone you look after, got it already): off everyone's list and into Received, with Undo.
export async function gotSelf(item, as = null) {
  try { await api("item/gotself", { id: item.id, as: as || undefined }); } catch (e) { return oops(e); }
  buzz();
  await poofOut(item.id);
  toast("Nice! It's in Received.", () => api("item/unreceive", { id: item.id, as: as || undefined }).then(() => { state.stale = true; render(); }, (e) => oops(e)), "Undo");
  state.stale = true;
  render();
}
// ---------- autofill from a link ----------
// first: the new-wish layout, where the link box leads and fills in everything else.
export function linkField(value, first) {
  return `<label class="field"><span${first ? ' class="vh"' : ""}>Link <em>(optional)</em></span>
    <div class="linkrow"><div class="inwrap"><input class="input" name="url" type="url" inputmode="url" value="${esc(value)}" placeholder="${first ? "Store link (optional)" : "Paste a link to fill in the rest"}">
    <button class="clearx" type="button" data-clear aria-label="Clear link"${value ? "" : " hidden"}>${CLEAR_I}</button></div>
    <button class="btn small${first ? " primary" : ""}" type="button" data-paste${value ? " hidden" : ""}>${PASTE_I} Paste</button>
    <a class="btn small open-link" data-open target="_blank" rel="noopener" href="${/^https?:\/\//i.test(value || "") ? esc(value) : "#"}"${/^https?:\/\//i.test(value || "") ? "" : " hidden"}>Open ${OPEN_I}</a></div>
    <small class="fillmsg" hidden></small></label>`;
}
// The photo button. Ideas: "Snap a photo" (we guess what it is and find it in stores; the photo isn't kept).
// Wishes (own): "Add a photo". It becomes the wish's picture, over the store's, and when the wish has no name yet we
// guess what it is too. ownSrc: the wish's own photo, already saved.
export function photoField(own, ownSrc) {
  // Two inputs: capture opens the camera straight away (Android's photo picker has no camera option); the other is the library.
  return `<div class="photo-box"${own ? " data-own" : ""}>
      <input type="file" accept="image/*" capture="environment" data-photo-cam hidden>
      <input type="file" accept="image/*" data-photo hidden>
      ${own ? `<div class="own-photo photo-row" data-own-row${ownSrc ? "" : " hidden"}>
        <button class="pic-tap" type="button" data-photo-tap aria-label="Change photo"><span class="own-thumb">${ownSrc ? `<img src="${esc(ownSrc)}" alt="Your photo">` : ""}</span><span class="pic-badge" aria-hidden="true">${CAMERA}</span></button>
        <div class="btns"><span class="pic-hint">Tap the picture to change it</span><button class="linkbtn pic-drop" type="button" data-photo-drop>Remove photo</button></div>
      </div>` : ""}
      <div class="photo-pick photo-row" data-photo-pick${ownSrc ? " hidden" : ""}>
        <button class="pic-tap empty" type="button" data-photo-tap aria-label="Add a photo"><span class="own-thumb pic-blank">${GALLERY_I}</span><span class="pic-badge" aria-hidden="true">${CAMERA}</span></button>
        <div class="btns"><span class="pic-hint">Tap to add a photo</span>
          <span class="photo-ways" data-photo-ways hidden><button class="btn small" type="button" data-photo-btn>${CAMERA} Camera</button><button class="btn small" type="button" data-photo-lib>${GALLERY_I} Library</button></span></div>
      </div>
      <div class="photo-status" hidden></div>
      <div class="picks" hidden></div>
    </div>`;
}
export const GALLERY_I = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/></svg>';

// Shrink the photo on the phone before sending (faster, cheaper). Returns a JPEG data URL.
function shrinkPhoto(file, maxSide = 1024, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ data: c.toDataURL("image/jpeg", quality), preview: c.toDataURL("image/jpeg", 0.6) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that photo. Try another one.")); };
    img.src = url;
  });
}

// Profile photo: opens the cropper so the person can move and zoom the photo in the frame, then saves a small
// square JPEG (about 10 to 20 KB). Resolves null if they cancel. tile: true for circles and households (rounded square).
// aspect: width / height of the frame (3 for a profile cover); side is then the output width.
export function squarePhoto(file, { tile = false, side = 256, aspect = 1 } = {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => cropPhoto(img, { tile, side, aspect }).then((r) => { URL.revokeObjectURL(url); resolve(r); });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that photo. Try another one.")); };
    img.src = url;
  });
}

// Full screen "Move and zoom" step. Drag to move, pinch, scroll or the slider to zoom. The photo always fills the frame.
function cropPhoto(img, { tile, side, aspect = 1 }) {
  const dlg = $("#crop");
  dlg.innerHTML = `<div class="crop-top"><button class="linkbtn" type="button" data-cancel>Cancel</button>
      <h2 id="cropTitle">Move and zoom</h2><span class="linkbtn" aria-hidden="true" style="visibility:hidden">Cancel</span></div>
    <div class="crop-stage" tabindex="0" aria-label="Photo. Drag or use arrow keys to move, plus and minus to zoom."><div class="crop-frame"><img alt="" src="${img.src}"><div class="crop-mask${aspect !== 1 ? " wide" : tile ? " tile" : ""}"></div></div></div>
    <div class="crop-bottom"><label class="crop-zoom"><span aria-hidden="true">&minus;</span><input type="range" min="1" max="4" step="0.01" value="1" aria-label="Zoom"><span aria-hidden="true">+</span></label>
      <button class="btn primary wide" type="button" data-use>Use photo</button></div>`;
  const stage = dlg.querySelector(".crop-stage"), frame = dlg.querySelector(".crop-frame"), pic = frame.querySelector("img");
  const slider = dlg.querySelector("input[type=range]");
  const W = img.naturalWidth, H = img.naturalHeight;
  // FW x FH: the frame on screen (FH = FW / aspect).
  let FW = 0, FH = 0, base = 1, z = 1, x = 0, y = 0;
  const scale = () => base * z;
  const clamp = () => {
    x = Math.min(0, Math.max(FW - W * scale(), x));
    y = Math.min(0, Math.max(FH - H * scale(), y));
  };
  const draw = () => { clamp(); pic.style.transform = `translate(${x}px, ${y}px) scale(${scale()})`; slider.value = z; };
  // Zoom to z2 keeping the point (px, py) in the frame still.
  const zoomTo = (z2, px = FW / 2, py = FH / 2) => {
    z2 = Math.min(4, Math.max(1, z2));
    const k = z2 / z;
    x = px - (px - x) * k; y = py - (py - y) * k; z = z2; draw();
  };
  // Frame size follows the screen; keep the same part of the photo centered when it changes (rotation, resize).
  const layout = () => {
    const r = stage.getBoundingClientRect();
    const W2 = Math.max(120, Math.min(r.width - 40, (r.height - 40) * aspect, aspect === 1 ? 420 : 720));
    const cx = FW ? (FW / 2 - x) / scale() : W / 2, cy = FW ? (FH / 2 - y) / scale() : H / 2;
    FW = W2; FH = W2 / aspect; base = Math.max(FW / W, FH / H);
    frame.style.width = FW + "px"; frame.style.height = FH + "px";
    pic.style.width = W + "px"; pic.style.height = H + "px";
    x = FW / 2 - cx * scale(); y = FH / 2 - cy * scale(); draw();
  };
  const local = (e) => { const r = frame.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  // Pointers: one finger moves, two fingers pinch.
  const pts = new Map();
  let last = null;
  const pinch = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.classList.add("dragging"); last = pts.size === 2 ? pinch() : null;
  });
  stage.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 1) { x += dx; y += dy; draw(); }
    else if (pts.size === 2) {
      const now = pinch();
      if (last) {
        const [lx, ly] = local({ clientX: now.cx, clientY: now.cy });
        x += now.cx - last.cx; y += now.cy - last.cy;
        zoomTo(z * now.d / last.d, lx, ly);
      }
      last = now;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); last = pts.size === 2 ? pinch() : null; if (!pts.size) stage.classList.remove("dragging"); };
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("wheel", (e) => { e.preventDefault(); const [px, py] = local(e); zoomTo(z * Math.exp(-e.deltaY / 400), px, py); }, { passive: false });
  slider.addEventListener("input", () => zoomTo(+slider.value));
  stage.addEventListener("keydown", (e) => {
    const step = 12, keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (keys[e.key]) { x += keys[e.key][0]; y += keys[e.key][1]; draw(); }
    else if (e.key === "+" || e.key === "=") zoomTo(z * 1.1);
    else if (e.key === "-") zoomTo(z / 1.1);
    else return;
    e.preventDefault();
  });

  return new Promise((resolve) => {
    let result = null;
    const ro = new ResizeObserver(layout);
    const finish = (r) => { result = r; dlg.close(); };
    dlg.querySelector("[data-cancel]").onclick = () => finish(null);
    dlg.querySelectorAll("[data-use]").forEach((b) => (b.onclick = () => {
      const sw = FW / scale(), sh = FH / scale(), out = Math.round(Math.min(side, sw));
      const c = document.createElement("canvas");
      c.width = out; c.height = Math.round(out / aspect);
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, -x / scale(), -y / scale(), sw, sh, 0, 0, c.width, c.height);
      finish(c.toDataURL("image/jpeg", 0.82));
    }));
    dlg.addEventListener("close", () => { ro.disconnect(); dlg.innerHTML = ""; resolve(result); }, { once: true });
    dlg.showModal();
    ro.observe(stage);
    layout();
    stage.focus({ preventScroll: true });
  });
}

export const range = (lo, hi) => (lo && hi && lo !== hi ? `Usually $${lo} to $${hi}` : lo || hi ? `Usually about $${lo || hi}` : "");
const where = (x) => (x.link === "product" ? `At ${x.store}${x.price ? ` for ${money(Math.round(x.price * 100))}` : ""}` : `Search ${x.store}`);

// Photo: Gemini suggests what it might be; tapping a suggestion fills the name, a store link, and the price when known.
function wirePhoto(form) {
  const box = form.querySelector(".photo-box"), own = box.hasAttribute("data-own");
  const input = box.querySelector("[data-photo]"), cam = box.querySelector("[data-photo-cam]");
  const btn = box.querySelector("[data-photo-pick]"), pickBtns = btn.querySelectorAll("button");
  const status = box.querySelector(".photo-status"), picks = box.querySelector(".picks"), row = box.querySelector("[data-own-row]");
  // Wishes: form.dataset.photo is the new photo to save, "" to remove the saved one; unset leaves it.
  const showOwn = (src) => {
    row.hidden = !src;
    btn.hidden = !!src;
    if (src) showTpl(row.querySelector(".own-thumb"), html`<img src=${src} alt="Your photo">`);
  };
  box.querySelector("[data-photo-btn]").addEventListener("click", () => cam.click());
  box.querySelector("[data-photo-lib]").addEventListener("click", () => input.click());
  // Tap the picture: the phone's own chooser (camera or library) where it has one. Android's photo picker has no
  // camera, so there the two choices show beside the picture instead.
  const ways = box.querySelector("[data-photo-ways]");
  box.querySelectorAll("[data-photo-tap]").forEach((t) => t.addEventListener("click", () => {
    if (!/Android/i.test(navigator.userAgent)) return input.click();
    btn.hidden = false;
    ways.hidden = !ways.hidden;
  }));
  box.querySelector("[data-photo-drop]")?.addEventListener("click", () => {
    if (form.dataset.hadPhoto) form.dataset.photo = "";
    else delete form.dataset.photo;
    showOwn("");
    status.hidden = picks.hidden = true;
  });
  form.showPhoto = (src) => { form.dataset.photo = src; if (own) showOwn(src); };
  // A photo from the camera, the library, or another app's Share button.
  form.takePhoto = async (file) => {
    form.photoStarted?.();
    picks.hidden = true;
    pickBtns.forEach((b) => (b.disabled = true));
    try {
      let photo;
      if (own) {
        photo = await shrinkPhoto(file, 800, 0.8);
        if (photo.data.length > 290_000) photo = await shrinkPhoto(file, 640, 0.7);
        form.dataset.photo = photo.data;
        showOwn(photo.preview);
        status.hidden = true;
        // It already has a name, so the photo is all they wanted. No name yet: guess what it is too.
        if (form.elements.title.value.trim()) return;
      } else photo = await shrinkPhoto(file);
      await offerMatches(form, { image: photo.data, preview: own ? "" : photo.preview });
    } catch (e) {
      showTpl(status, html`<span>${e.message}</span>`);
      status.hidden = false;
    } finally { pickBtns.forEach((b) => (b.disabled = false)); }
  };
  const onPick = (e) => { const file = e.target.files[0]; e.target.value = ""; if (file) form.takePhoto(file); };
  input.addEventListener("change", onPick);
  cam.addEventListener("change", onPick);
}

// "Is it one of these?": matches for a photo, or for the words someone typed ("Find it in a store"). Tapping one fills
// the name, a store link, and the price when known.
export async function offerMatches(form, { image, text = "", preview = "" }) {
  const status = form.querySelector(".photo-status"), picks = form.querySelector(".picks");
  // The wish's own picture is already showing, so the messages don't repeat it.
  const tell = (msg) => { showTpl(status, html`${preview ? html`<img src=${preview} alt="">` : nothing}<span>${msg}</span>`); status.hidden = false; };
  picks.hidden = true;
  tell(html`${raw(SPIN)}${text ? "Checking stores..." : "Looking at your photo and checking stores..."}`);
  const byHand = (t) => { tell(t); if (!text) form.askName?.(); };
  let suggestions;
  try { ({ suggestions } = await api("identify", text ? { text } : { image })); } catch (e) {
    if (e.detail) console.warn("Photo search:", e.detail);
    return byHand(e.message);
  }
  if (!form.isConnected) return;
  if (!suggestions.length) return byHand(text ? "Couldn't find it in a store. You can still add it." : "Couldn't tell what this is. Type what it is and add it.");
  tell(html`<strong>Is it one of these?</strong> Tap the closest match.`);
  // The matches come from the AI and store search, so they're drawn as text.
  showTpl(picks, html`${suggestions.map((x, i) => html`<button class=${`pick${x.image ? " has-pic" : ""}`} type="button" data-i=${i}>
      ${x.image ? html`<img src=${x.image} alt="" referrerpolicy="no-referrer" @error=${(e) => e.target.remove()}>` : nothing}<span class="pick-txt"><strong>${x.title}</strong>${x.detail ? html`<small>${x.detail}</small>` : nothing}${!x.price && range(x.price_low, x.price_high) ? html`<em>${range(x.price_low, x.price_high)}</em>` : nothing}<span class=${x.link === "product" ? "where found" : "where"}>${where(x)}</span></span>
    </button>`)}<button class="pick none" type="button" data-none>None of these</button>`);
  picks.hidden = false;
  // Remember what a tap filled in, so tapping a different match replaces it but never overwrites your typing.
  const filled = { url: "", price: "" };
  picks.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => {
    const x = suggestions[+b.dataset.i];
    const { url, price } = form.elements;
    form.elements.title.value = x.title;
    if (!url.value.trim() || url.value === filled.url) url.value = filled.url = x.url || "";
    if (price && (!price.value.trim() || price.value === filled.price)) { price.value = filled.price = x.price ? String(x.price) : ""; setAutoPrice(form, price.value); }
    form.linkKnown?.(url.value.trim()); // already read for this match, so saving doesn't look it up again
    if (x.image && x.link === "product" && url.value === x.url) { form.dataset.image = x.image; form.dataset.imageFor = url.value.trim(); }
    form.elements.title.dispatchEvent(new Event("input", { bubbles: true }));
    picks.querySelectorAll(".pick").forEach((p) => p.classList.toggle("on", p === b));
    buzz();
    tell(x.link === "product"
      ? html`<strong>Got it.</strong> The link goes to ${x.store}${x.price ? ", and the price is filled in" : ""}.`
      : html`<strong>Got the name.</strong> We couldn't confirm a product page, so the link searches ${x.store}.`);
  }));
  picks.querySelector("[data-none]").onclick = () => {
    picks.hidden = true;
    tell(text ? "No problem. It saves as you typed it." : "No problem. Type what it is and add it.");
    if (!text) { form.askName?.(); form.elements.title.focus(); }
  };
}

// Share buttons in store apps paste text plus a link ("Check out X! https://...").
// Split it into the link and the leftover words. Must match sharedUrl() in src/lib/members.js.
function splitShared(raw) {
  const s = String(raw || "").trim();
  if (/^https?:\/\/\S+$/i.test(s)) return { url: s, hint: "" };
  const m = s.match(/https?:\/\/[^\s<>"']+/i) || s.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']*/i);
  if (!m) return { url: s, hint: "" };
  const url = m[0].replace(/[).,!?;:'"\]]+$/, "");
  return { url, hint: shareHint(s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)) };
}

// Turn "Check out Lip Oil on Ulta Beauty!" into "Lip Oil". Only used when the page gives no name.
function shareHint(t) {
  t = t.replace(/\s+/g, " ").trim()
    .replace(/^(hey[,!]?\s*)?(check (this|it) out|check out( this( product| item)?)?|look (at )?(what|this)( i found)?|i found this|found this|shop( now)?|buy( now)?)\s*(on|at|from)?\s*[:!.-]*\s*/i, "")
    .replace(/(\s+(on|at|from|via)\s+|\s+[|\-–]\s+)[\w&'. ]{2,30}[!.]*$/i, (x) => (/\b(app|beauty|store|shop|amazon|target|walmart|sephora|ulta|etsy)\b/i.test(x) ? "" : x))
    .replace(/^[\w&'. ]{2,30}:\s*/, (x) => (/\b(app|beauty|store|shop|amazon|target|walmart|sephora|ulta|etsy)\b/i.test(x) ? "" : x))
    .replace(/^["'\s:!.\-([]+|["'\s:!.\-([]+$/g, "");
  return t.length >= 3 && t.length <= 150 && /[a-z]/i.test(t) ? t : "";
}

// A name from the link's own words ("/p/cozy-knit-throw/-/A-123" -> "Cozy knit throw"), for when the store can't be
// read at all. Same idea as titleFromPath() in src/lib/products.js.
const dropCodes = (t) => t.replace(/\b(?:[a-z]{1,3}\d{5,}|\d{6,})\b/gi, " ").replace(/\s+/g, " ").trim();
export function nameFromLink(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return ""; }
  const parts = u.pathname.split("/").filter((p) => p && !/^(dp|p|product|products|ip|gp|item|itm|s)$/i.test(p) && !/^(?=.*\d)[a-z0-9]{8,}$/i.test(p));
  const slug = parts.sort((a, b) => b.length - a.length)[0];
  let words = "";
  if (slug && slug.length >= 6 && !/^\d+$/.test(slug)) {
    try { words = decodeURIComponent(slug); } catch { words = slug; }
    words = dropCodes(words.replace(/\.\w+$/, "").replace(/[-_+]+/g, " "));
  }
  const site = u.hostname.replace(/^www\./, "");
  return (words ? words.charAt(0).toUpperCase() + words.slice(1) : `Something from ${site}`).slice(0, 200);
}
// Same link with tracking junk ignored, for spotting a wish that's already on your list.
export function linkKey(raw) {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const asin = /amazon\./i.test(u.hostname) && u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1];
    // Some stores put the product in the query (item?id=2), so those are part of which thing it is. Sizes and colors aren't.
    const id = [...u.searchParams].filter(([k]) => /^(id|pid|prod|product_?id|item_?id|itm|goods_?id|p)$/i.test(k)).map(([k, v]) => `${k}=${v}`).sort().join("&");
    return (u.hostname.replace(/^www\./, "") + (asin ? `/dp/${asin}` : u.pathname.replace(/\/+$/, "") + (id ? `?${id}` : ""))).toLowerCase();
  } catch { return ""; }
}

// The photo autofill found, if the link box still holds that link.
export const imageFor = (form) => (form.dataset.image && form.dataset.imageFor === form.elements.url.value.trim() ? form.dataset.image : undefined);

// A price filled in from the link stays in sync with the store (the server updates it on live checks) until
// you type over it. form.dataset.priceAuto holds the price the link gave us.
// form.dataset.priceGuess marks that price as an estimate (another currency, or not read from the page); autoPrice
// then returns "guess" and the form asks you to check it.
export const autoPrice = (form) => {
  const v = form.elements.price?.value.trim();
  return !!v && form.dataset.priceAuto === v ? (form.dataset.priceGuess ? "guess" : true) : false;
};
function setAutoPrice(form, v, guess = false) {
  if (v) form.dataset.priceAuto = v; else delete form.dataset.priceAuto;
  if (v && guess) form.dataset.priceGuess = "1"; else delete form.dataset.priceGuess;
  form.paintPriceSync?.();
}
const SYNC_NOTE = "Synced with the store. Type your own price to stop syncing.";
function wirePriceSync(form) {
  const price = form.elements.price, note = form.querySelector(".price-sync");
  if (!price || !note) return;
  form.paintPriceSync = () => {
    const a = autoPrice(form);
    note.hidden = !a;
    note.classList.toggle("guess", a === "guess");
    note.innerHTML = a === "guess"
      ? `${DI("warn", 16)} This is an estimate. The store's exact price couldn't be read. Check it and type the real price, or:<br>
        <button type="button" class="btn small quiet" data-price-ok>It's right</button><button type="button" class="btn small quiet" data-price-clear>Remove price</button>`
      : SYNC_NOTE;
  };
  // Buttons inside the note: "It's right" keeps the price as exact; "Remove price" clears it.
  note.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    e.preventDefault();
    if (b.matches("[data-price-ok]")) setAutoPrice(form, price.value.trim());
    else if (b.matches("[data-price-clear]")) { price.value = ""; setAutoPrice(form, ""); price.dispatchEvent(new Event("input", { bubbles: true })); }
  });
  // Typing the same price the estimate showed means you checked it: keep it as exact, like "It's right".
  price.addEventListener("input", (e) => {
    if (e.isTrusted && form.dataset.priceGuess && autoPrice(form) === "guess") setAutoPrice(form, price.value.trim());
    else form.paintPriceSync();
  });
  form.paintPriceSync();
}

// Pasting or typing a link looks up the product and fills in the name, brand, price and photo on its own.
// What a link filled in follows the link: a new link replaces it and clearing the link removes it.
// Anything you typed yourself is never overwritten.
export const looksLikeLink = (v) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+\/\S+/i.test(v) || /^https?:\/\/[\w-]+(\.[\w-]+)+\/?$/i.test(v);
// Add never waits for a slow store. A lookup that's nearly done gets this long to finish; after that the wish saves with
// a name from its link, shows "Getting the details", and the lookup's answer is filled in a moment later.
const LOOKUP_GRACE_MS = 800;
const LOOKUP_SPIN = '<span class="lookup-spin" aria-hidden="true"></span>';
// "Amazon", "Target": the store's name from a link, for "Getting the name from Amazon".
export function storeFromLink(raw) {
  try {
    const h = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^(www|m|smile)\./, "");
    if (/^(amzn\.|a\.co$|amazon\.)/i.test(h)) return "Amazon";
    const w = h.split(".").slice(-2)[0];
    return w && w.length >= 4 ? w.charAt(0).toUpperCase() + w.slice(1) : "the store";
  } catch { return "the store"; }
}
export function wireAutofill(form) {
  wirePhoto(form);
  wirePriceSync(form);
  const url = form.elements.url, paste = form.querySelector("[data-paste]"), clear = form.querySelector("[data-clear]"), msg = form.querySelector(".fillmsg");
  const title = form.elements.title, price = form.elements.price;
  // An AI tidy of a name the link filled in still counts as the link's, so clearing the link clears it too.
  const auto = { title: "", brand: "" };
  const name = wireName(form, (prev, next) => { if (prev && prev === auto.title) auto.title = next; });
  // While a lookup runs, the name box shimmers with a placeholder. The save buttons stay as they are.
  const namePh = document.createElement("span");
  namePh.className = "name-loading"; namePh.hidden = true;
  title.after(namePh);
  const looking = (on) => {
    form.classList.toggle("is-looking", on);
    const fillingName = on && (!title.value.trim() || title.value === auto.title);
    title.classList.toggle("filling", fillingName);
    namePh.textContent = fillingName ? "Getting the name..." : "";
    namePh.hidden = !fillingName || !!title.value.trim();
  };
  // Typing your own name mid-lookup: stop the shimmer on it (the lookup won't overwrite what you typed).
  title.addEventListener("input", () => {
    if (!title.classList.contains("filling")) return;
    namePh.hidden = !!title.value.trim();
    if (title.value.trim() && title.value !== auto.title) title.classList.remove("filling");
  });
  const sayLooking = (t) => {
    msg.classList.remove("ok", "has-img");
    msg.classList.add("looking");
    // The last word and the dots stay together, so the dots never sit alone on a line.
    const cut = t.lastIndexOf(" ");
    showTpl(msg, html`${raw(LOOKUP_SPIN)}<span>${t.slice(0, cut + 1)}<span style="white-space:nowrap">${t.slice(cut + 1)}<span class="lookup-dots" aria-hidden="true"><i></i><i></i><i></i></span></span></span><i class="lookup-bar" aria-hidden="true"></i>`);
    msg.setAttribute("role", "status");
    msg.hidden = false;
  };
  const say = (t, ok, img, action) => {
    // The card already shows what the link filled in, so only what needs a look is said there.
    if (form.hasAttribute("data-card")) { img = ""; if (ok && !action) t = ""; else if (ok && action?.label === "Use the full name") t = "We shortened the store's name."; }
    msg.classList.remove("looking");
    msg.textContent = t;
    if (img) { const el = document.createElement("img"); el.src = img; el.alt = ""; el.referrerPolicy = "no-referrer"; el.onerror = () => el.remove(); msg.prepend(el); }
    if (action) { const b = document.createElement("button"); b.type = "button"; b.className = "linkbtn"; b.textContent = action.label; b.onclick = action.fn; msg.append(" ", b); }
    msg.hidden = !t; msg.classList.toggle("ok", !!ok); msg.classList.toggle("has-img", !!img);
  };
  // seq: each lookup gets a number, and only the newest one may write to the form (a new link mid-lookup wins).
  // auto: what the current link put in each box, so the next link (or clearing) knows what's safe to replace.
  // guess: a name made up from the link's words (no real name from the store yet). Saved with nameGuess, so the
  // background refresh swaps in the store's name, unless it gets edited first.
  let seq = 0, hint = "", last = "", slow, typing, running = null, guess = "";
  // Saving while the lookup is still going doesn't make anyone wait for a slow store: it gets a moment to finish,
  // then the wish saves anyway (named from the link if nothing else did, so Add never fails with "give it a name")
  // and the background refresh fills in the photo, price and name a few seconds later.
  form.beforeSubmit = async () => {
    clearTimeout(typing);
    const v = url.value.trim();
    if (v && v !== last && looksLikeLink(v)) fill(false);
    if (running) {
      await Promise.race([running, new Promise((r) => setTimeout(r, LOOKUP_GRACE_MS))]);
      if (running) form.dataset.unfilled = "1";
    }
    if (!title.value.trim() && url.value.trim()) {
      const g = hint || nameFromLink(url.value.trim());
      if (g) { name.set(g); auto.title = g; form.dataset.unfilled = "1"; guess = hint ? "" : g; }
    }
    form.dataset.nameGuess = guess && title.value === guess && form.dataset.unfilled === "1" ? "1" : "";
  };
  form.lookupDone = () => running;
  form.linkKnown = (v) => { last = v; sync(); };
  const mineNow = (el, k) => !!el && !!el.value.trim() && el.value !== auto[k];
  // Keep just the link in the box; remember the shared words as a backup name.
  const tidy = (raw) => {
    const s = splitShared(raw);
    if (s.url !== url.value) url.value = s.url;
    if (s.hint) hint = s.hint;
    sync();
  };
  // Open: the link in a new tab, shown once the box holds a web link (so you can check the store page while editing).
  const open = form.querySelector("[data-open]");
  const sync = () => {
    const v = url.value.trim(), has = !!v, web = /^https?:\/\/\S+\.\S+/i.test(v);
    paste.hidden = has; clear.hidden = !has; name.sync();
    if (open) { open.hidden = !web; open.href = web ? v : "#"; }
  };
  function fill(force) {
    const p = lookup(force);
    running = p;
    p.finally(() => { if (running === p) running = null; });
    return p;
  }
  async function lookup(force) {
    clearTimeout(typing);
    tidy(url.value);
    const v = url.value.trim();
    if (!v) return;
    const mine = ++seq;
    delete form.dataset.unfilled;
    last = v;
    sync();
    const store = storeFromLink(v);
    sayLooking(`Getting the name, photo and price from ${store}`);
    looking(true);
    clearTimeout(slow);
    // Blocked stores get looked up through Google Search, which takes a few seconds. Say so instead of looking stuck.
    slow = setTimeout(() => { if (mine === seq) sayLooking(`Still looking. ${store === "the store" ? "Some stores" : store} can take a few seconds`); }, 3500);
    try {
      // A failed lookup (slow store, offline, too many links) still gives a name: the shared words or the link's own.
      // The wish is marked so the photo and price are fetched again later in the background.
      let failed = null;
      const r = await api("preview", { url: v, hint }).catch((e) => {
        failed = e;
        const g = hint || nameFromLink(v);
        return { site: "the store", title: g, guessed: !hint };
      });
      if (mine !== seq) return;
      if (failed || r.guessed || (!r.found && !r.many)) form.dataset.unfilled = "1";
      // Swap in the tidied link (no tracking junk) if the box still holds what we looked up.
      if (r.clean && r.clean !== v && url.value.trim() === v) { url.value = r.clean; last = r.clean; }
      // The store app's share text names the product better than words guessed from the link.
      if (hint && (!r.title || r.guessed)) { r.title = hint; r.guessed = false; }
      if (r.image) { form.dataset.image = r.image; form.dataset.imageFor = url.value.trim(); } else { delete form.dataset.image; }
      // Sizes and colors the store offers (only the wish form listens).
      if (r.sizes?.length || r.colors?.length || r.size || r.color || r.more?.length) form.dispatchEvent(Object.assign(new CustomEvent("linkoptions", { detail: r }), { force }));
      const filled = [], kept = [];
      if (r.title) { if (force || !mineNow(title, "title")) { name.set(r.title); auto.title = r.title; guess = r.guessed ? r.title : ""; filled.push("name"); } else kept.push("name"); }
      const brandEl = form.elements.brand;
      if (brandEl && r.brand) { if (force || !mineNow(brandEl, "brand")) { brandEl.value = auto.brand = r.brand; filled.push("brand"); } else kept.push("brand"); }
      // A price still showing what the link gave last time counts as empty, so it follows the new link.
      if (r.price != null) { if (force || !price.value.trim() || autoPrice(form)) { price.value = String(r.price); setAutoPrice(form, price.value, !!r.priceGuess); filled.push("price"); } else kept.push("price"); }
      if (filled.includes("price")) { const d = form.querySelector("details.more"); if (d) d.open = true; }
      if (r.image) filled.push("photo");
      const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0]);
      const replace = kept.length ? { label: `Use the link's ${and(kept)}`, fn: () => fill(true) } : null;
      // Already on your list? Say so (adding it again is still allowed, for a second size or color).
      const dupe = form.id === "itemForm" && !form.dataset.editing && (state.myItems || []).find((i) => i.url && linkKey(i.url) === linkKey(url.value.trim()));
      if (dupe) return say(`Heads up: "${dupe.title}" is already ${dupe.draft ? "in your Maybe list" : "on your wish list"} with this link.`, false, r.image);
      // A long store title was shortened: the full one is one tap away.
      const full = filled.includes("name") && r.fullTitle && r.fullTitle !== r.title
        ? { label: "Use the full name", fn: () => { name.set(r.fullTitle); auto.title = r.fullTitle; say(""); } } : null;
      const later = "The photo and price will fill in later.";
      if (r.many) return say(`That's a page of many things. Open the one you want at ${r.site} and paste that link.${filled.includes("name") ? " Or save this as an idea." : ""}`);
      say(failed ? (!filled.includes("name") ? `Couldn't look that up right now. ${later}`
          : failed.offline ? `You're offline, so we named it from the link. ${later}`
          : `Couldn't look that up right now, so we named it from the link. ${later}`)
        : r.guessed && filled.length ? `${r.site} wouldn't let us read that page, so the name is a guess from the link. Fix it up, or snap a photo instead.`
        : filled.length ? `Filled in the ${and(filled)} from ${r.site}.${kept.length ? ` Kept your ${and(kept)}.` : ""}${filled.includes("price") && r.priceGuess ? " The price is an estimate, so check it." : ""}`
        : kept.length ? `Kept what you typed.`
        : `Couldn't read details from ${r.site}. Type them in instead.`, filled.length > 0, r.image, replace || full);
    } catch (e) { if (mine === seq) say(e.message); }
    finally { if (mine === seq) { clearTimeout(slow); looking(false); } }
  }
  // Clear the link and everything it filled in. What you typed yourself stays.
  clear.addEventListener("click", () => {
    seq++; clearTimeout(slow); clearTimeout(typing); looking(false);
    url.value = ""; hint = ""; last = ""; guess = "";
    if (title.value && title.value === auto.title) name.set("");
    const brandEl = form.elements.brand;
    if (brandEl && brandEl.value && brandEl.value === auto.brand) brandEl.value = "";
    if (price && autoPrice(form)) { price.value = ""; setAutoPrice(form, ""); }
    auto.title = auto.brand = "";
    delete form.dataset.image;
    delete form.dataset.unfilled;
    say("");
    sync();
    url.focus();
  });
  // Empty box: the button pastes from the clipboard.
  paste.addEventListener("click", async () => {
    let raw = "";
    try { raw = await navigator.clipboard.readText(); } catch {}
    if (!raw.trim()) { url.focus(); return say("Nothing to paste yet. Copy a link (Share, then Copy link), or long-press this box and tap Paste."); }
    hint = ""; tidy(raw); fill(false);
  });
  form.fillFromLink = () => { sync(); return fill(false); };
  // A link pasted into the name box belongs in the link box.
  title.addEventListener("paste", (e) => {
    const raw = e.clipboardData?.getData("text") || "";
    if (!/https?:\/\/\S+/i.test(raw) || url.value.trim()) return;
    e.preventDefault(); hint = ""; tidy(raw); fill(false);
  });
  // Read the raw clipboard: a type=url box drops line breaks, which would glue the words onto the link.
  url.addEventListener("paste", (e) => {
    const raw = e.clipboardData?.getData("text");
    if (raw && splitShared(raw).url !== raw.trim()) { e.preventDefault(); hint = ""; tidy(raw); }
    else hint = "";
    setTimeout(() => fill(false), 0);
  });
  // Typing (or editing) a link: look it up once you pause. Deleting it all works like the clear button.
  url.addEventListener("input", () => {
    sync();
    clearTimeout(typing);
    const v = url.value.trim();
    if (!v && last) return clear.click();
    if (v && v !== last && looksLikeLink(v)) typing = setTimeout(() => { if (url.value.trim() !== last) fill(false); }, 900);
  });
  url.addEventListener("change", () => {
    tidy(url.value);
    const v = url.value.trim();
    if (v && v !== last && looksLikeLink(v)) fill(false);
  });
  url.addEventListener("blur", () => tidy(url.value));
  url.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); fill(false); } });
  sync();
}

// The ✨ button on the name box: Gemini suggests a short, clear name (store titles are often long and messy).
// Tap again for a different one; Undo puts back what was there before.
function wireName(form, onRename = () => {}) {
  const title = form.elements.title, url = form.elements.url;
  const row = document.createElement("div");
  row.className = "inwrap";
  title.replaceWith(row);
  row.append(title);
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "namefix"; btn.innerHTML = SPARK_I;
  btn.setAttribute("aria-label", "Clean up the name with AI"); btn.title = "Clean up the name";
  row.append(btn);
  const note = document.createElement("small");
  note.className = "fillmsg"; note.hidden = true;
  row.after(note);
  let tried = [], before = null, quiet = false;
  const sync = () => {
    const show = title.value.trim().length >= 3 || !!url.value.trim();
    btn.hidden = !show; title.classList.toggle("has-btn", show);
  };
  const reset = () => { tried = []; before = null; note.hidden = true; };
  // Set the name from code. Fires input so the rest of the form (size row, category) updates.
  const set = (v) => { quiet = true; title.value = v; title.dispatchEvent(new Event("input", { bubbles: true })); quiet = false; };
  title.addEventListener("input", () => { if (!quiet) reset(); sync(); });
  const say = (t, undo) => {
    note.textContent = t;
    if (undo) { const b = document.createElement("button"); b.type = "button"; b.className = "linkbtn"; b.textContent = "Undo"; b.onclick = () => { onRename(title.value, before); set(before); reset(); title.focus(); }; note.append(" ", b); }
    note.hidden = !t;
  };
  btn.addEventListener("click", async () => {
    const cur = title.value.trim();
    btn.disabled = true; btn.classList.add("busy");
    try {
      const r = await api("name", { title: cur, url: url.value.trim(), brand: form.elements.brand?.value.trim() || "", avoid: tried.slice(-5) });
      if (cur && !tried.includes(cur)) tried.push(cur);
      if (r.title && r.title !== cur) {
        if (before == null) before = cur;
        tried.push(r.title);
        onRename(title.value, r.title);
        set(r.title);
        say("New name. Tap the sparkle again for another.", before !== "");
        buzz();
      } else say("That name already looks good.");
    } catch (e) { say(e.message); }
    finally { btn.disabled = false; btn.classList.remove("busy"); }
  });
  sync();
  return { sync, set };
}

export const confirmRemove = () => ask("Remove this from your list?", { yes: "Remove", danger: true });
// A published wish of your own: Remove, or keep it in Maybe instead. Resolves true (remove), "alt" (Maybe) or false.
const confirmRemoveOrMaybe = () => ask("Remove this from your list? Or move it back to Maybe, where only you can see it.", { yes: "Remove", danger: true, alt: `${LOCK} Move to Maybe` });

