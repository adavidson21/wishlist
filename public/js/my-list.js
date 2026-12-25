// The My list tab: your wishes (cards, list and simple views, reorder, filters) and "Ideas for you".
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- my list ----------
// Two sides behind a switch: Wish list (published, what your circles see; opens by default) and Maybe
// (drafts only you can see; new wishes start here). A published wish can go back with Move to Maybe.
import { $, DI, LOCK } from "./base.js";
import { CAT, CATS, CONFETTI, GIFTBOX, ICON_PATHS, PENCIL, PLUS, PUBLISH_ICON, SPARKS, STAR, api, buzz, catIcon, catOf, closeSheet, createPasskey, esc, estFound, everyone, fetchImages, groupName, guessTip, hash, helpQ, heroTitle, host, iconFor, isGuess, load, money, multi, oops, openSheet, passkeyOk, photoTile, plural, priceIn, reduceMotion, render, renderLive, setHero, setTab, sidePrice, state, tile, tip, toast, wireForm } from "./core.js";
import { BDAY_NUDGE_KEY, DOTS, STALE_NUDGE_KEY, STARTER_IDEAS, giftBox, oneNudge, openTour, paintInstallCard, party, quickBirthday, readStarter, showBdayNudge, showStaleNudge, wireGiftBox, writeStarter } from "./welcome.js";
import { EXT_I, addThing, brandOf, confirmRemove, gotSelf, detailChips, editItem, linkBadge, lkCard, nameBlock, range, rangeLabel } from "./add.js";
import { SHARE_IC, startCircleSheet } from "./circles.js";
import { PRICE_BUCKETS, inBucket } from "./person.js";
import { CHECK_I } from "./profile.js";
import { wireFolds } from "./budget.js";
import { GC, heldCard, myGiftCards, openedCard, pickGiftCards, receivedSection, shareOutside, wireOpened, wireReceived } from "./sharing.js";
import { circleInviteCards, hhInviteCards, paintPushNudge, seg, wireCircleInvites, wireHhInvites, wireSeg } from "./settings.js";
import { frag, html, nothing, raw, show } from "./view.js";
export const LINK_I = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';
export const MAYBE_NOTE = `<p class="maybe-note">${LOCK}<span><strong>Only you can see this.</strong></span></p>`;

// Filters, sort and layout for My list. Shared by both sides; layout and sort are remembered per device.
const SIMPLE_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
const MINE_PREFS_KEY = "wishlist-mine-view";
const MINE_SORTS = [["mine", "My order"], ["top", "Top picks first"], ["new", "Newest"], ["low", "Lowest price"], ["high", "Highest price"], ["az", "A to Z"], ["store", "By store"]];
const MINE_LAYOUTS = [
  ["list", "List", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><rect x="3" y="4.5" width="3" height="3" rx="1"/><rect x="3" y="10.5" width="3" height="3" rx="1"/><rect x="3" y="16.5" width="3" height="3" rx="1"/></svg>'],
  ["grid", "Gallery", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>'],
  ["shelves", "Shelves", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h18M3 20h18"/><rect x="5" y="3" width="4" height="6" rx="1"/><rect x="11" y="5" width="3" height="4" rx="1"/><rect x="6" y="13" width="5" height="7" rx="1"/><rect x="14" y="14" width="4" height="6" rx="1"/></svg>'],
  ["compact", "Simple", SIMPLE_I],
];
// The small "Simple list" switch: one icon button that swaps pictures for plain text rows (name, store, price).
// pressed: the simple list is showing. Used on My list and on other people's lists.
// Share your list (the same sheet as before): an icon on My list's toolbar.
const shareBtn = () => html`<button class="iconbtn vtoggle" type="button" id="mShare" aria-label="Share your list" title=${state.me.shareToken ? "Your share link is on" : "Share your list"}>${raw(SHARE_IC)}</button>`;
export const simpleBtn = (id, pressed) => `<button class="iconbtn vtoggle" type="button" id="${id}" aria-pressed="${pressed}" aria-label="Simple list" title="${pressed ? "Show pictures" : "Show as a simple list"}">${SIMPLE_I}</button>`;
export const CLOSE_I = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
export const SEARCH_I = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>';
function mineFilter() {
  if (!state.mineF) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(MINE_PREFS_KEY) || "{}"); } catch {}
    state.mineF = {
      q: "", cat: "all", price: "all", top: false,
      // My order by default (what everyone else sees first). Kept as sortV3 so a sort saved before this became the
      // default doesn't stick. Until you drag, My order is top picks first, then newest.
      sort: MINE_SORTS.some(([k]) => k === saved.sortV3) ? saved.sortV3 : "mine",
      layout: MINE_LAYOUTS.some(([k]) => k === saved[layoutPref()]) ? saved[layoutPref()] : picDefault(),
      // The picture layout the Simple list switch goes back to.
      pics: MINE_LAYOUTS.some(([k]) => k !== "compact" && k === saved[layoutPref() + "Pics"]) ? saved[layoutPref() + "Pics"] : picDefault(),
    };
  }
  return state.mineF;
}
// Phones and tablets start on Gallery, computers on List. Each remembers its own choice; phones use a new key
// so everyone's phone starts on Gallery once, whatever it was set to before.
export const onPhone = () => !matchMedia("(min-width: 1024px)").matches;
const layoutPref = () => (onPhone() ? "layoutPhone" : "layout");
const picDefault = () => (onPhone() ? "grid" : "list");
function saveMinePrefs() {
  const f = mineFilter();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(MINE_PREFS_KEY) || "{}"); } catch {}
  try { localStorage.setItem(MINE_PREFS_KEY, JSON.stringify({ ...saved, sortV3: f.sort, [layoutPref()]: f.layout, [layoutPref() + "Pics"]: f.pics })); } catch {}
}
// The owner's own order (drag to reorder). Wishes not placed yet come first: top picks, then newest.
// Others see the same order by default (Their order).
export const ownOrder = (a, b) => (a.pos != null) - (b.pos != null) || (a.pos ?? 0) - (b.pos ?? 0)
  || (b.priority === "must") - (a.priority === "must") || String(b.created_at).localeCompare(String(a.created_at));
// Reorder mode (the Reorder button on the Wish list): every wish, in your order, as slim rows with a grip, whatever
// the layout, sort or filters are. Done goes back to the layout you had, sorted by My order.
const mineCanReorder = (all) => !!state.mineReordering && all.length > 1 && !all[0].draft;
const reorderBtn = () => html`<button class="mfilter" type="button" id="mReorder" title="Drag your wishes into the order you like">${raw(GRIP_I)}<span>Reorder</span></button>`;
function reorderRow(i) {
  return html`<div class="row rorow" data-id=${i.id}>${raw(tile(i, "item"))}${simpleText(i)}${gripBtn(i)}</div>`;
}
const GRIP_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
const gripBtn = (i) => state.mineReorder ? html`<button class="grip" type="button" data-grip=${i.id} aria-label=${`Move ${i.title}. Up and down arrows move it.`} title="Drag to reorder">${raw(GRIP_I)}</button>` : nothing;
function mineVisible(items) {
  const f = mineFilter();
  const q = f.q.trim().toLowerCase();
  const byPrice = (dir) => (a, b) => (a.price_cents == null) - (b.price_cents == null) || dir * ((a.price_cents ?? 0) - (b.price_cents ?? 0));
  const newest = (a, b) => String(b.created_at).localeCompare(String(a.created_at));
  const sorter = {
    mine: ownOrder,
    new: newest,
    top: (a, b) => (b.priority === "must") - (a.priority === "must") || newest(a, b),
    low: byPrice(1),
    high: byPrice(-1),
    az: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    store: (a, b) => (!a.url) - (!b.url) || host(a.url || "").localeCompare(host(b.url || "")) || newest(a, b),
  }[f.sort] || newest;
  return items
    .filter((i) => f.cat === "all" || catOf(i) === f.cat)
    .filter((i) => f.price === "all" || inBucket(i.price_cents, f.price))
    .filter((i) => !f.top || i.priority === "must")
    .filter((i) => !q || [i.title, i.brand, i.notes, i.size, i.color, i.url && host(i.url), CAT[catOf(i)].label].some((s) => s && String(s).toLowerCase().includes(q)))
    .slice().sort(sorter);
}

// Toolbar: one quiet row (how many, search behind an icon, and a Filter button). Sort, layout, Top picks, categories
// and price all live in the Filter sheet; filters that are on show as small chips under the row, each with an X.
export const MINE_TOOLS_AT = 8;
export const FILTER_I = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>';
// What this side offers to filter by (only what's on it).
function mineFacets(items, side) {
  const f = mineFilter();
  const catCount = {};
  for (const i of items) { const k = catOf(i); catCount[k] = (catCount[k] || 0) + 1; }
  const cats = CATS.filter(([k]) => catCount[k]);
  const buckets = PRICE_BUCKETS.filter(([k]) => items.some((i) => inBucket(i.price_cents, k)));
  if (f.cat !== "all" && !catCount[f.cat]) f.cat = "all";
  if (f.price !== "all" && !buckets.some(([k]) => k === f.price)) f.price = "all";
  const topN = side === "list" ? items.filter((i) => i.priority === "must").length : 0;
  if (!topN) f.top = false;
  return { catCount, cats, buckets, topN };
}
// A lit-html template (search text, counts and labels are escaped by it).
function mineToolbar(items, side) {
  const f = mineFilter();
  // Short lists don't need search, sort or filters (and a leftover filter would hide wishes with no way to clear it).
  // They still get the Simple list switch, with how many.
  if (side === "list" && mineCanReorder(items)) return html`<div class="mtools"><div class="mtools-row ro-on"><span class="mcount">Drag to put your favorites first</span>
    <button class="btn small primary" type="button" id="mRoDone">${raw(CHECK_SM)} Done</button></div></div>`;
  const ro = side === "list" && items.length > 1 ? reorderBtn() : nothing;
  if (items.length < MINE_TOOLS_AT) {
    Object.assign(f, { q: "", cat: "all", price: "all", top: false });
    return html`<div class="mtools"><div class="mtools-row"><span class="mcount" id="mCount">${plural(items.length, side === "maybe" ? "maybe" : "wish", side === "maybe" ? "maybes" : "wishes")}</span>${side === "list" ? shareBtn() : nothing}${raw(simpleBtn("mSimple", f.layout === "compact"))}${ro}</div></div>`;
  }
  const what = side === "maybe" ? "maybes" : "wishes";
  const searching = !!f.q;
  const { cats, topN, catCount } = mineFacets(items, side);
  const on = f.price !== "all" ? 1 : 0;
  const shown = mineVisible(items).length;
  const count = shown === items.length ? plural(items.length, side === "maybe" ? "maybe" : "wish", what) : `${shown} of ${items.length} ${what}`;
  const x = raw('<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>');
  // One scrolling row of quick filters (All, Top picks, categories); a price picked in the sheet leads it, with an X.
  const chip = (attr, k, label, on, count, icon = "") =>
    html`<button class="chip" type="button" data-mcat=${attr === "mcat" ? k : nothing} data-mtop=${attr === "mtop" ? k : nothing} aria-pressed=${String(on)}>${raw(icon)}${label}${count != null ? html`<span class="chip-n">${count}</span>` : nothing}</button>`;
  const priceChip = f.price !== "all" ? html`<button class="chip on-chip" type="button" data-moff="price">${PRICE_BUCKETS.find(([k]) => k === f.price)[1]}${x}</button>` : nothing;
  const quick = topN || cats.length > 1 ? [
    priceChip,
    chip("mcat", "all", "All", f.cat === "all" && !f.top, items.length),
    topN ? chip("mtop", "1", "Top picks", f.top, topN, STAR) : nothing,
    ...(cats.length > 1 ? cats.map(([k, label]) => chip("mcat", k, label, f.cat === k, catCount[k], catIcon(k))) : []),
  ] : f.price !== "all" ? priceChip : null;
  return html`<div class="mtools">
    <div class=${`mtools-row${searching ? " searching" : ""}`}>
      <span class="mcount" id="mCount">${count}</span>
      <label class="msearch">${raw(SEARCH_I)}<span class="vh">Search your ${what}</span>
        <input type="search" id="mSearch" placeholder=${`Search ${items.length} ${what}`} value=${f.q} autocomplete="off" enterkeyhint="search"></label>
      ${side === "list" ? shareBtn() : nothing}
      <button class="iconbtn stoggle" type="button" id="mStoggle" aria-label=${searching ? "Close search" : `Search your ${what}`} aria-expanded=${String(searching)}>${raw(searching ? CLOSE_I : SEARCH_I)}</button>
      ${ro}
      <button class="mfilter" type="button" id="mFilter" aria-haspopup="dialog" aria-label="Sort and view">${raw(FILTER_I)}${on ? html`<span class="chip-n">${on}</span>` : nothing}</button>
    </div>
    ${quick ? html`<div class="chips mchips" role="group" aria-label="Filter">${quick}</div>` : nothing}
  </div>`;
}

// The Filter sheet: sort, layout, then what to show. Every tap applies right away (the cards behind it update).
function openMineFilter(items, side, apply) {
  const f = mineFilter();
  const { buckets } = mineFacets(items, side);
  const opt = (attr, k, label, on, extra = "") => `<button class="chip" type="button" data-${attr}="${k}" aria-pressed="${on}">${extra}${esc(label)}</button>`;
  const body = () => `<h3>Sort and view</h3>
    <div class="chips mf-chips mf-grid first" role="group" aria-label="Sort by">${MINE_SORTS.map(([k, l]) => opt("fsort", k, l, f.sort === k)).join("")}</div>
    <p class="mf-h">Show as</p>
    <div class="seg mf-layout" role="radiogroup" aria-label="Show as">${MINE_LAYOUTS.map(([k, label, icon]) => `<button type="button" role="radio" data-flayout="${k}" aria-checked="${f.layout === k}">${icon}<span>${label}</span></button>`).join("")}</div>
    ${buckets.length > 1 ? `<p class="mf-h">Price</p>
    <div class="chips mf-chips mf-grid" style="--cols:${buckets.length === 3 ? 3 : 2}">${buckets.map(([k, label]) => opt("fprice", k, label, f.price === k)).join("")}</div>` : ""}
    <div class="actions"><button class="btn quiet" type="button" id="mfReset">Reset</button><button class="btn primary" type="button" id="mfDone">Show ${side === "maybe" ? plural(mineVisible(items).length, "maybe", "maybes") : plural(mineVisible(items).length, "wish", "wishes")}</button></div>`;
  const wire = (el) => {
    const redo = () => { apply(); $("#sheetBody").querySelectorAll(":scope > :not(.grab):not(.sheet-close)").forEach((n) => n.remove()); $("#sheetBody").insertAdjacentHTML("beforeend", body()); wire($("#sheetBody")); };
    el.querySelectorAll("[data-fsort]").forEach((b) => (b.onclick = () => { f.sort = b.dataset.fsort; saveMinePrefs(); redo(); }));
    el.querySelectorAll("[data-flayout]").forEach((b) => (b.onclick = () => { f.layout = b.dataset.flayout; if (f.layout !== "compact") f.pics = f.layout; saveMinePrefs(); redo(); }));
    el.querySelectorAll("[data-fprice]").forEach((b) => (b.onclick = () => { f.price = f.price === b.dataset.fprice ? "all" : b.dataset.fprice; redo(); }));
    $("#mfReset", el).onclick = () => { Object.assign(f, { price: "all", sort: "mine" }); saveMinePrefs(); redo(); };
    $("#mfDone", el).onclick = closeSheet;
  };
  openSheet(body(), wire);
}

// The cards for one side in the chosen layout (a lit-html template).
function mineItems(items, all, anim) {
  const f = mineFilter();
  state.mineReorder = mineCanReorder(all);
  if (state.mineReorder) return html`<div class="stack mlist rolist">${[...all].sort(ownOrder).map(reorderRow)}</div>`;
  if (!items.length) return html`<div class="nomatch"><strong>Nothing matches</strong><p>Try another filter or search.</p><button class="btn small" type="button" data-mclear>Show everything</button></div>`;
  if (f.layout === "grid") return html`<div class="mgrid">${items.map((i, k) => galleryCard(i, anim ? k : -1))}</div>`;
  if (f.layout === "shelves") {
    const groups = new Map();
    for (const i of items) { const k = catOf(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const order = CATS.map(([k]) => k).filter((k) => groups.has(k)).sort((a, b) => groups.get(b).length - groups.get(a).length);
    let n = 0;
    return order.map((k) => {
      const g = groups.get(k);
      const total = g.reduce((s, i) => s + (i.price_cents || 0), 0);
      return html`<section class="shelf"><h3 class="shelf-h">${raw(catIcon(k, 17))}<span>${CAT[k].label}</span><small>${g.length}${total ? ` · ${money(total)}` : ""}</small></h3>
        <div class="shelf-row">${g.map((i) => galleryCard(i, anim ? n++ : -1))}</div></section>`;
    });
  }
  if (f.layout === "compact") return html`<div class="clist">${items.map((i, k) => simpleRow(i, anim ? k : -1))}</div>`;
  return html`<div class="stack mlist">${items.map((i, k) => itemRow(i, anim ? k : -1))}</div>`;
}

export async function renderMine() {
  const isLive = renderLive();
  const data = await load("list");
  if (!isLive()) return;
  state.myItems = data.items;
  state.mineReordering = false;
  const drafts = data.items.filter((i) => i.draft);
  // Held: an occasion passed with these marked, waiting on "Did you get these?" (shown in their own card).
  const held = data.items.filter((i) => !i.draft && i.held);
  const live = data.items.filter((i) => !i.draft && !i.held);
  const view = data.items.length && state.mineView === "maybe" ? "maybe" : "list";
  setHero(helpQ("mineHelp") + heroTitle(`Hi ${state.me.name}`, view === "maybe" ? "Your maybes" : "Your wishlist"));
  $("#mineHelp").onclick = () => { state.welcome = null; openTour(); };
  const v = $("#view");
  // Getting started counts published wishes (what your family can see): an empty wish list turns the "add 3" guide on;
  // reaching 3 celebrates and turns it off. Publishing counts as adding.
  const n = live.length;
  if (!n) writeStarter(true);
  let starter = nothing, celebrate = false;
  const learning = n < 3 && readStarter();
  if (n && readStarter()) {
    if (n < 3) starter = html`<div class="starter slide"><strong>${n} of 3 on your wish list</strong><p>${n === 1 ? "Two more" : "One more"} and everyone has plenty of ideas.</p>
      <div class="segs">${[0, 1, 2].map((k) => html`<i class=${`${k < n ? "on" : ""}${k === n - 1 && state.flash ? " new" : ""}`}></i>`)}</div></div>`;
    else {
      writeStarter(false);
      if (state.flash) {
        celebrate = true;
        starter = html`<div class="starter done drop"><strong>Your list is off to a great start!</strong><p style="margin:4px 0 0">Add more anytime with the + button.</p></div>`;
      }
    }
  }
  const bump = state.bumpCount;
  state.bumpCount = null;
  const switcher = html`<div class="mswitch" role="tablist" aria-label="My list" data-on=${view}><span class="mind" aria-hidden="true"></span>
    <button type="button" role="tab" id="msList" data-mview="list" aria-selected=${String(view === "list")} aria-controls="mPanel">Wish list<span class=${`chip-n${bump === "list" ? " bump" : ""}`}>${n}</span></button>
    <button type="button" role="tab" id="msMaybe" data-mview="maybe" aria-selected=${String(view === "maybe")} aria-controls="mPanel">${raw(LOCK)} Maybe<span class=${`chip-n${bump === "maybe" ? " bump" : ""}`}>${drafts.length}</span></button>
  </div>`;
  state.lastMineView = view;
  const sideItems = view === "maybe" ? drafts : live;
  const anim = true;
  const itemsBlock = html`<div id="mItems">${mineItems(mineVisible(sideItems), sideItems, anim)}</div>`;
  // A quiet "Only you can see these" line, always there, so Maybe reads the same as the Wish list but private.
  const maybeSection = html`<div class="maybe-zone slide">
    <div class="maybe-head"><span class="lockdot">${raw(LOCK)}</span><strong>Only you can see these</strong></div>
    ${drafts.length ? html`${mineToolbar(drafts, "maybe")}${itemsBlock}` : html`<div class="maybe-empty">
      <strong>No maybes right now</strong>
      <button class="add" type="button" id="maybeAdd">${raw(PLUS)} Add a maybe</button></div>`}
  </div>
  ${raw(ideasCard(data.items))}`;
  // Gift cards sit below the wishes, so the list starts with what you'd love. With none yet, a quiet "Add gift cards" shows there instead.
  // Strings in raw() are the app's own cards, built with esc() on every typed value.
  const hasGc = (data.giftCards || []).some((c) => GC[c.brand]);
  const gcTop = hasGc ? raw(myGiftCards(data.giftCards)) : nothing;
  const liveSection = n ? html`
    ${raw(openedCard(data.askOpened))}${raw(heldCard(held))}
    ${starter}
    ${showStaleNudge(live) ? html`<div class="starter slide" id="staleNudge" style="margin:0 0 14px"><strong>Your list hasn't changed since last year</strong>
      <p>Everyone's starting to shop. Tap a wish to update or remove it, and add anything new you'd love.</p>
      <div class="actions" style="margin:0"><button class="btn quiet" type="button" id="staleOk">Looks good</button><button class="btn primary" type="button" id="staleAdd">${raw(PLUS)} Drop a hint</button></div></div>` : nothing}
    ${mineToolbar(live, "list")}
    ${itemsBlock}
    ${gcTop}
    ${showBdayNudge() ? html`<div class="starter slide" id="bdayNudge" style="margin:18px 0 0"><strong>When's your birthday?</strong>
      <p>Add it so everyone can plan for it too, not just Christmas.</p>
      <div class="actions" style="margin:0"><button class="btn quiet" type="button" id="bdayLater">Not now</button><button class="btn primary" type="button" id="bdayAdd">Add birthday</button></div></div>` : nothing}
    ${learning ? html`<p class="footnote">Surprises stay hidden from you.</p>` : nothing}` : html`
    ${raw(openedCard(data.askOpened))}${raw(heldCard(held))}
    <div class="maybe-empty slide">
      ${raw(giftBox("Drop a hint"))}
      <strong>Nothing on your wish list yet</strong>
      <p>${drafts.length ? `You have ${plural(drafts.length, "maybe", "maybes")}. Publish one when you're ready ${state.groups.length ? "for your circles to see it" : "to share it"}.` : "Drop a hint about something you'd love."}</p>
      ${drafts.length ? html`<button class="add" type="button" data-mview="maybe">${raw(LOCK)} See my maybes</button>` : html`<button class="add" type="button" id="listAdd">${raw(PLUS)} Drop a hint</button>`}
    </div>
    ${gcTop}`;
  const nameTwin = !state.me.lastName && everyone().some((x) => x.id !== state.me.id && x.name.toLowerCase() === state.me.name.toLowerCase());
  const lastNotice = !nameTwin ? nothing : html`<form class="starter slide" id="lastNotice" style="margin:0 0 14px" autocomplete="off"><strong>Add your last name</strong>
      <p>So your people can tell you apart from anyone else named ${state.me.name}.</p><div class="err" hidden></div>
      <label class="field"><span>Last name</span><input class="input" name="lastName" maxlength="40" required></label>
      <div class="actions" style="margin:0"><button class="btn primary" type="submit">Save</button></div></form>`;
  show(v, html`${raw(circleInviteCards())}${raw(hhInviteCards())}<div id="installSlot"></div><div id="pushSlot"></div>${lastNotice}${data.items.length
    ? html`${switcher}<div id="mPanel" role="tabpanel" aria-labelledby=${view === "maybe" ? "msMaybe" : "msList"}>${view === "maybe" ? maybeSection
      : html`${liveSection}${hasGc ? nothing : raw(myGiftCards([]))}${raw(receivedSection(data.received, null, data.gotSelfShared ?? null))}${raw(shareRow())}`}</div>`
    : html`<div class="empty">
      ${raw(giftBox("Drop your first hint"))}
      <strong>Let's start your list</strong>
      <p>A name is all you need.${raw(tip("New wishes start in Maybe, where only you see them, until you publish."))}</p>
      <div class="idea-chips">${STARTER_IDEAS.map(([e, l], k) => html`<button class="chip" type="button" data-idea=${k} style=${`animation-delay:${0.2 + k * 0.07}s`}>${raw(DI(e, 18))} ${l}</button>`)}</div>
      <button class="add big shine" type="button" id="addFirst">${raw(PLUS)} Drop your first hint</button>
      <p class="footnote">Surprises stay hidden from you.</p>
    </div>
    ${data.giftCards?.length ? raw(myGiftCards(data.giftCards)) : nothing}
    ${raw(receivedSection(data.received, null, data.gotSelfShared ?? null))}`}`);
  paintInstallCard();
  paintPushNudge();
  oneNudge();
  wireHhInvites(v);
  wireCircleInvites(v);
  $("#addFirst")?.addEventListener("click", () => addThing());
  $("#listAdd")?.addEventListener("click", () => addThing());
  $("#maybeAdd")?.addEventListener("click", () => addThing());
  v.querySelectorAll("[data-mview]").forEach((b) => (b.onclick = () => setMineView(b.dataset.mview)));
  $(".mswitch", v)?.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setMineView(view === "list" ? "maybe" : "list");
    $(`[data-mview="${state.mineView}"]`, v)?.focus();
  });
  $("#bdayAdd")?.addEventListener("click", quickBirthday);
  if ($("#lastNotice")) wireForm($("#lastNotice"), async ({ lastName }) => {
    await api("profile", { lastName });
    state.me.lastName = lastName.trim();
    $("#lastNotice")?.remove();
    oneNudge();
    toast("Last name saved");
  });
  $("#staleAdd")?.addEventListener("click", () => addThing());
  $("#staleOk")?.addEventListener("click", () => {
    try { localStorage.setItem(STALE_NUDGE_KEY, `${state.me.id}:${Math.floor((state.today || 0) / 10000)}`); } catch {}
    state.me.staleOk = Math.floor((state.today || 0) / 10000);
    api("stale/ok", {}).catch(() => {});
    $("#staleNudge")?.remove();
    oneNudge();
    toast("Great. Your list is all set.");
  });
  $("#bdayLater")?.addEventListener("click", () => { try { localStorage.setItem(BDAY_NUDGE_KEY, state.me.id); } catch {} $("#bdayNudge")?.remove(); oneNudge(); });
  v.querySelectorAll("[data-idea]").forEach((b) => (b.onclick = () => {
    const opts = STARTER_IDEAS[b.dataset.idea][2];
    opts.giftCards ? pickGiftCards(data.giftCards) : addThing(undefined, opts);
  }));
  v.querySelectorAll("[data-gc-edit]").forEach((b) => (b.onclick = () => pickGiftCards(data.giftCards)));
  wireFolds(v);
  if (celebrate) setTimeout(() => { const r = $(".starter", v)?.getBoundingClientRect(); if (r) party(r.left + r.width / 2, r.top + r.height / 2, 30); }, 250);
  wireGiftBox(v, () => addThing());
  wireMineItems(v, data.items);
  wireMineTools(v, sideItems, data.items);
  wireIdeas(v, data.items);
  wireOpened(v, data.askOpened);
  wireReceived(v);
  $("#shareOut", v)?.addEventListener("click", () => shareOutside(state.me.shareToken || null));
  $("#soloCircle", v)?.addEventListener("click", () => startCircleSheet());
  wirePasskeyNudge(v);
}
// ---------- "Ideas for you" on My list ----------
// Gemini suggests new wishes from the names and brands already on your list (POST recommend). Loads when tapped,
// to keep AI use low, and the last batch is kept on this device for a few days. Tapping a row opens the store;
// the + saves it to Maybe. Off in Settings (members.ideas_off) hides the card everywhere.
const IDEAS_KEY = "wishlist-ideas";
const IDEAS_KEEP_MS = 3 * 86_400_000;
const IDEAS_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const ideaKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function ideasState() {
  if (!state.ideas || state.ideas.who !== state.me.id) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(IDEAS_KEY) || "null"); } catch {}
    const fresh = saved && saved.who === state.me.id && Date.now() - saved.at < IDEAS_KEEP_MS;
    state.ideas = fresh ? { ...saved, status: saved.list.length ? "shown" : "idle" } : { who: state.me.id, at: 0, list: [], seen: [], status: "idle" };
  }
  return state.ideas;
}
function saveIdeas() {
  const s = state.ideas;
  try { localStorage.setItem(IDEAS_KEY, JSON.stringify({ who: s.who, at: s.at, list: s.list, seen: s.seen.slice(-24) })); } catch {}
}
const ideasOn = (items) => !state.me.ideasOff && items.length >= 2;
function ideasCard(items) {
  if (!ideasOn(items)) return "";
  return `<section class="ideas slide" id="ideasCard" aria-labelledby="ideasH">${ideasInner(items)}</section>`;
}
function ideasInner(items) {
  const s = ideasState();
  const have = new Set(items.map((i) => ideaKey(i.title)));
  const head = `<div class="ideas-h"><span class="ideas-ic">${IDEAS_I}</span>
    <span class="ideas-t"><strong id="ideasH">Ideas for you</strong><small>Based on your list</small></span>
    ${s.status === "shown" ? `<button class="btn small quiet" type="button" data-ideas-more>More ideas</button>` : ""}</div>`;
  if (s.status === "loading") return head + `<div class="ideas-load">
      <div class="ideas-stage" aria-hidden="true"><span class="ideas-box">${GIFTBOX}</span>
        ${IDEAS_POPS.map((ic, k) => `<i class="pop t${k % 4}" style="--k:${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON_PATHS[ic]}"/></svg></i>`).join("")}</div>
      <p class="ideas-say" role="status" aria-live="polite">${IDEAS_SAYS[0]}</p>
      <div class="ideas-bar" aria-hidden="true"><i></i></div>
    </div>
    <div class="ideas-grid" aria-hidden="true">${"<div class=\"itile ghost\"><span class=\"itile-pic\"></span><span class=\"itile-txt\"><b></b><b></b></span></div>".repeat(3)}</div>`;
  if (s.status === "error") return head + `<p class="ideas-msg">${esc(s.error)}</p><button class="btn wide" type="button" data-ideas-go>Try again</button>`;
  if (s.status === "shown" && s.list.length) {
    // Compact rows: a small photo of the product (looked up after the ideas show when it came back without one), the
    // name and why it fits, price and store. Tap opens the store; + saves it to Maybe; × hides it.
    return head + `<div class="ideas-grid">${s.list.map((x, i) => {
      const got = have.has(ideaKey(x.title));
      const price = x.price ? money(Math.round(x.price * 100)) : range(x.price_low, x.price_high).replace("Usually ", "").replace(" to ", "-");
      const looking = !x.image && !x.looked;
      const meta = [price, x.link === "product" ? x.store : `Search ${x.store}`].filter(Boolean).join(" · ");
      return `<div class="itile${got ? " got" : ""}">
        <div class="itile-pic${looking ? " looking" : ""}">${x.image ? `<img class="ipic" src="${esc(x.image)}" alt="" loading="lazy" data-t="${esc(x.title)}">` : ideaTile({ ...x, image: null })}</div>
        <a class="itile-txt" href="${esc(x.url)}" target="_blank" rel="noopener"><strong>${esc(x.title)}</strong>${x.detail ? `<small>${esc(x.detail)}</small>` : ""}<span class="where">${esc(meta)}</span></a>
        ${got ? `<span class="idea-got">${CHECK_SM} Added</span>`
          : `<button class="idea-add" type="button" data-idea-add="${i}" aria-label="Add to Maybe: ${esc(x.title)}" title="Add to Maybe">${PLUS}</button>
             <button class="idea-x" type="button" data-idea-x="${i}" aria-label="Not for me: ${esc(x.title)}" title="Not for me">×</button>`}
      </div>`;
    }).join("")}</div>`;
  }
  const none = s.status === "shown" ? `<p class="ideas-msg">No new ideas right now. Add a few more wishes, then try again.</p>` : "";
  return head + none + `<button class="btn wide" type="button" data-ideas-go>${IDEAS_I} Show ideas</button>`;
}
// The wait can be 10 to 30 seconds (Gemini plus checking stores), so it gets a little show: the gift box hops and
// ideas pop out, a line of chatter changes every couple of seconds, and a bar creeps along.
// The small picture on an idea: its photo (falls back to the drawing if it won't load, like wishes), or the drawing
// for its name, or for the category Gemini picked when the name doesn't say.
export function ideaTile(x) {
  if (x.image) return photoTile(x.image, x.title, x.title);
  const byName = iconFor(x.title);
  const icon = byName !== "gift" ? byName : CAT[x.category]?.icon || "gift";
  return `<span class="tile t${hash(x.title) % 4}" data-tile-title="${esc(x.title)}" data-tile-id="${esc(x.title)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON_PATHS[icon]}"/></svg></span>`;
}
const IDEAS_POPS = ["toy", "book", "headphones", "shirt", "candle", "mug", "gem", "treat"]; // drawings from ICON_PATHS
const IDEAS_SAYS = ["Peeking at your list...", "Figuring out your vibe...", "Asking the elves for ideas...", "Skipping anything you already have...",
  "Checking store shelves...", "Comparing prices...", "Finding the photos...", "Wrapping them up...", "Almost there, tying the bows..."];
export const CHECK_SM = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function wireIdeas(v, items) {
  const card = $("#ideasCard", v);
  if (!card) return;
  const paint = () => { card.innerHTML = ideasInner(items); wire(); };
  async function fetchIdeas(more) {
    const s = ideasState();
    s.status = "loading";
    paint();
    let say = 0;
    const talk = setInterval(() => {
      const el = $(".ideas-say", card);
      if (!el) return clearInterval(talk);
      say = Math.min(say + 1, IDEAS_SAYS.length - 1);
      el.classList.remove("in");
      void el.offsetWidth;
      el.textContent = IDEAS_SAYS[say];
      el.classList.add("in");
    }, 2600);
    try {
      const avoid = more ? s.seen : [];
      const { suggestions } = await api("recommend", { avoid });
      s.list = suggestions;
      s.seen = [...new Set([...(more ? s.seen : []), ...suggestions.map((x) => x.title)])];
      s.at = Date.now();
      s.status = "shown";
      saveIdeas();
    } catch (e) {
      if (e.detail) console.warn("Ideas:", e.detail);
      if (e.status === 403) { clearInterval(talk); state.me.ideasOff = true; card.remove(); return; }
      s.status = "error";
      s.error = e.message;
    }
    clearInterval(talk);
    if (card.isConnected) paint();
  }
  // Ideas that came back without a photo: look each one up once (it can also turn a store search into the product page).
  function findPhotos() {
    const s = ideasState();
    if (s.status !== "shown") return;
    for (const x of s.list) {
      if (x.image || x.looked) continue;
      x.looked = true;
      api("recommend/photo", { title: x.title, url: x.url, link: x.link }).then((r) => {
        if (r?.image) x.image = r.image;
        if (r?.link === "product" && x.link !== "product") Object.assign(x, { url: r.url, store: r.store, link: "product", ...(r.price ? { price: r.price } : {}) });
      }, () => {}).finally(() => { saveIdeas(); if (card.isConnected && ideasState() === s) paint(); });
    }
  }
  function wire() {
    findPhotos();
    card.querySelectorAll("[data-ideas-go]").forEach((b) => (b.onclick = () => fetchIdeas(false)));
    card.querySelector("[data-ideas-more]")?.addEventListener("click", () => fetchIdeas(true));
    card.querySelectorAll("[data-idea-x]").forEach((b) => (b.onclick = () => {
      const s = ideasState();
      s.list.splice(+b.dataset.ideaX, 1);
      saveIdeas();
      paint();
    }));
    card.querySelectorAll("[data-idea-add]").forEach((b) => (b.onclick = async () => {
      const x = ideasState().list[+b.dataset.ideaAdd];
      if (!x) return;
      b.disabled = true;
      try {
        const product = x.link === "product";
        // Saved to Maybe (a new wish of your own starts there). A store link fills its photo in the background.
        const { id } = await api("item/save", { title: x.title, url: x.url || "", image: x.image || undefined, price: product && x.price ? String(x.price) : "",
          priceAuto: product && x.price ? true : undefined, unfilled: product || undefined });
        items.push({ id, title: x.title, draft: 1 });
        // Ideas live on the Maybe side, so the new maybe shows up right above them.
        if (state.mineView === "maybe") { state.stale = true; state.flash = id; state.bumpCount = "maybe"; buzz(); render(); toast("Saved to Maybe", () => api("item/remove", { id }).then(() => { state.stale = true; render(); }, (e) => oops(e.message))); return; }
        state.myItems = items;
        const chip = $("#msMaybe .chip-n", v);
        if (chip) chip.textContent = String(items.filter((i) => i.draft).length);
        buzz();
        paint();
        toast("Saved to Maybe", () => api("item/remove", { id }).then(() => {
          const k = items.findIndex((i) => i.id === id);
          if (k >= 0) items.splice(k, 1);
          if (chip) chip.textContent = String(items.filter((i) => i.draft).length);
          if (card.isConnected) paint();
        }, (e) => oops(e.message)));
      } catch (e) {
        b.disabled = false;
        oops(e.message);
      }
    }));
  }
  wire();
}
// The small "share outside your circles" link at the end of My list.
// Solo, signed in on just this device for a week, no passkey: one card to save one, until it's done or dismissed.
const PK_NUDGE = "wishlist-pk-nudge";
function passkeyNudge() {
  try { if (localStorage.getItem(PK_NUDGE)) return ""; } catch { return ""; }
  const me = state.me;
  if (state.groups.length || !passkeyOk() || me.passkeys?.length || me.devices > 1 || !me.since || Date.now() - Date.parse(me.since) < 7 * 86_400_000) return "";
  return `<div class="starter slide" id="pkNudge" style="margin:22px 0 6px"><strong>Don't get locked out</strong>
    <p>You're only signed in here. Save a passkey to get back in with Face ID or your fingerprint if you lose this phone.</p>
    <div class="actions" style="margin:0"><button class="btn primary" type="button" id="pkNudgeGo">Save a passkey</button>
    <button class="btn quiet" type="button" id="pkNudgeNo">Not now</button></div></div>`;
}
function wirePasskeyNudge(root) {
  const card = $("#pkNudge", root);
  if (!card) return;
  const hide = () => { try { localStorage.setItem(PK_NUDGE, "1"); } catch {} card.remove(); };
  $("#pkNudgeNo", card).onclick = hide;
  $("#pkNudgeGo", card).onclick = async () => {
    try { if (await createPasskey()) { toast("Passkey saved"); hide(); } } catch (e) { toast(e.message); }
  };
}
const shareRow = () => !state.groups.length ? `${passkeyNudge()}<div class="starter slide" style="margin:22px 0 6px"><strong>Share your list</strong>
    <p>Send one link to anyone. They can see your wishes without signing up.</p>
    <div class="actions" style="margin:0"><button class="btn primary" type="button" id="shareOut">${state.me.shareToken ? "Your link · Manage" : "Share my list"}</button></div>
    <p class="hint" style="margin:12px 0 0">Want people to quietly mark what they're getting, so nobody doubles up? <button class="linkbtn" type="button" id="soloCircle" style="padding:0">Start a circle</button></p></div>`
  : "";

// Clicks on cards: open to edit, Top pick, Publish.
function wireMineItems(root, all) {
  root.querySelectorAll(".row[data-id]:not(.rorow)").forEach((el) => {
    const item = all.find((i) => i.id === el.dataset.id);
    el.onclick = (e) => { if (!e.target.closest("a, button") && Date.now() - dragDoneAt > 400) editItem(item); };
    el.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); editItem(item); } };
  });
  wireLinkDrag(root, all);
  wireReorder(root, all);
  root.querySelectorAll("[data-star]").forEach((b) => (b.onclick = () => toggleTopPick(all.find((i) => i.id === b.dataset.star), b)));
  root.querySelectorAll("[data-publish]").forEach((b) => (b.onclick = () => confirmPublish(all.find((i) => i.id === b.dataset.publish))));
  root.querySelectorAll("[data-more]").forEach((b) => (b.onclick = () => wishMenu(all.find((i) => i.id === b.dataset.more), all)));
}

// Drag to reorder: grab the grip and drag (touch or mouse), or focus it and use the up and down arrows.
// The row itself moves through the list as you drag; the new order saves when you let go.
function wireReorder(root, all) {
  root.querySelectorAll("[data-grip]").forEach((grip) => {
    const row = grip.closest(".row[data-id]");
    const box = row?.parentElement;
    if (!box) return;
    grip.onclick = (e) => e.stopPropagation();
    grip.addEventListener("contextmenu", (e) => e.preventDefault());
    grip.onkeydown = (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const to = e.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling?.nextElementSibling;
      if (e.key === "ArrowUp" && !to) return;
      if (e.key === "ArrowDown" && !row.nextElementSibling) return;
      box.insertBefore(row, to || null);
      grip.focus();
      saveOrder(box, all);
    };
    grip.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragRow(grip, row, box, e, all);
    });
  });
}
function dragRow(grip, row, box, e, all) {
  const before = [...box.children].map((r) => r.dataset.id).join();
  const r = row.getBoundingClientRect();
  // The lifted copy sits in a wrapper with the list's own class, so it keeps the list's look.
  const ghost = document.createElement("div");
  ghost.className = box.className + " ro-ghost";
  const copy = row.cloneNode(true);
  copy.classList.remove("slide", "drop");
  copy.style.animation = "none";
  ghost.append(copy);
  Object.assign(ghost.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px" });
  document.body.append(ghost);
  row.classList.add("ro-hole");
  document.body.classList.add("lk-dragging");
  buzz();
  const y0 = e.clientY, top0 = r.top;
  let y = y0, raf = 0;
  // Slide the rows that make room (FLIP), so the list doesn't jump.
  const shift = (move) => {
    const rows = [...box.children];
    const was = new Map(rows.map((n) => [n, n.getBoundingClientRect().top]));
    move();
    for (const n of rows) {
      const d = was.get(n) - n.getBoundingClientRect().top;
      if (!d || n === row) continue;
      n.style.transition = "none";
      n.style.transform = `translateY(${d}px)`;
      requestAnimationFrame(() => { n.style.transition = "transform .16s ease"; n.style.transform = ""; });
    }
  };
  const place = () => {
    ghost.style.translate = `0 ${y - y0}px`;
    const mid = top0 + (y - y0) + r.height / 2;
    const others = [...box.children].filter((n) => n !== row);
    const next = others.find((n) => { const b = n.getBoundingClientRect(); return mid < b.top + b.height / 2; }) || null;
    if (next !== row.nextElementSibling) { shift(() => box.insertBefore(row, next)); buzz(); }
  };
  // Scroll the page when the row is held near the top or bottom.
  const edge = () => {
    const d = y < 90 ? -10 : y > innerHeight - 110 ? 10 : 0;
    if (d) { const s = scrollY; scrollBy(0, d); if (scrollY !== s) place(); }
    raf = requestAnimationFrame(edge);
  };
  raf = requestAnimationFrame(edge);
  // On the window, not the grip: moving the row through the list drops the grip's pointer capture.
  const onMove = (ev) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
  const noScroll = (ev) => ev.preventDefault();
  const done = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    cancelAnimationFrame(raf);
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", done);
    removeEventListener("pointercancel", done);
    removeEventListener("touchmove", noScroll);
    ghost.remove();
    row.classList.remove("ro-hole");
    document.body.classList.remove("lk-dragging");
    dragDoneAt = Date.now();
    if ([...box.children].map((n) => n.dataset.id).join() !== before) saveOrder(box, all);
  };
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", done);
  addEventListener("pointercancel", done);
  addEventListener("touchmove", noScroll, { passive: false });
}
// Saves the order on screen (the whole Wish list, since nothing is filtered while the grips show).
let orderSave = 0;
function saveOrder(box, all) {
  const ids = [...box.children].map((n) => n.dataset.id).filter(Boolean);
  ids.forEach((id, k) => { const i = all.find((x) => x.id === id); if (i) i.pos = k; });
  clearTimeout(orderSave);
  orderSave = setTimeout(() => api("item/order", { ids }).catch((e) => { oops(e.message); state.stale = true; render(); }), 300);
}

// Drag to link: press and hold a wish on My list, drag it onto another, and drop to link them (Goes with).
// Works with touch and a mouse. Scrolling is blocked only while something is lifted.
let dragDoneAt = 0;
function wireLinkDrag(root, all) {
  const cards = [...root.querySelectorAll(".row.mrow[data-id]")];
  if (cards.length < 2) return;
  cards.forEach((card) => {
    card.addEventListener("contextmenu", (e) => { if (card.dataset.pressing) e.preventDefault(); });
    card.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || e.target.closest("a, button")) return;
      const x0 = e.clientX, y0 = e.clientY;
      card.dataset.pressing = "1";
      const stop = () => { clearTimeout(t); delete card.dataset.pressing; card.removeEventListener("pointermove", far); };
      const far = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) stop(); };
      const t = setTimeout(() => { stop(); liftCard(card, x0, y0, all); }, 380);
      card.addEventListener("pointermove", far);
      card.addEventListener("pointerup", stop, { once: true });
      card.addEventListener("pointercancel", stop, { once: true });
    });
  });
}
function liftCard(card, x0, y0, all) {
  const r = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.className += " lk-ghost";
  Object.assign(ghost.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px", animation: "none" });
  document.body.append(ghost);
  card.classList.add("lk-lifted");
  document.body.classList.add("lk-dragging");
  buzz();
  let over = null, x = x0, y = y0, raf = 0;
  const at = (cx, cy) => {
    x = cx; y = cy;
    ghost.style.translate = `${x - x0}px ${y - y0}px`;
    const hit = document.elementFromPoint(x, y)?.closest(".row.mrow[data-id]");
    const next = hit && hit !== card ? hit : null;
    if (next !== over) { over?.classList.remove("lk-over"); next?.classList.add("lk-over"); if (next) buzz(); over = next; }
  };
  // Scroll the page when the card is held near the top or bottom.
  const edge = () => {
    const d = y < 90 ? -10 : y > innerHeight - 110 ? 10 : 0;
    if (d) { scrollBy(0, d); at(x, y); }
    raf = requestAnimationFrame(edge);
  };
  raf = requestAnimationFrame(edge);
  const onPointer = (e) => at(e.clientX, e.clientY);
  const onTouch = (e) => { e.preventDefault(); const t = e.touches[0]; if (t) at(t.clientX, t.clientY); };
  const done = () => {
    cancelAnimationFrame(raf);
    removeEventListener("pointermove", onPointer);
    removeEventListener("touchmove", onTouch);
    removeEventListener("pointerup", done);
    removeEventListener("touchend", done);
    removeEventListener("pointercancel", onCancel);
    ghost.remove();
    card.classList.remove("lk-lifted");
    over?.classList.remove("lk-over");
    document.body.classList.remove("lk-dragging");
    dragDoneAt = Date.now();
    const a = all.find((i) => i.id === card.dataset.id), b = over && all.find((i) => i.id === over.dataset.id);
    if (a && b) linkSheet(a, b);
  };
  // A touch drag can't scroll the page (touchmove is cancelled), so pointercancel only comes from the system.
  const onCancel = (e) => { if (e.pointerType !== "touch") done(); };
  addEventListener("pointermove", onPointer);
  addEventListener("touchmove", onTouch, { passive: false });
  addEventListener("pointerup", done);
  addEventListener("touchend", done);
  addEventListener("pointercancel", onCancel);
}
// After a drop: pick how the two go together, then link them.
function linkSheet(a, b) {
  const sub = (o) => (o.draft ? "In Maybe" : o.price_cents != null ? money(o.price_cents) : "");
  const why = (k) => (k === "needs" ? `You only want ${a.title} if you get ${b.title}. ${b.title} is fine on its own.` : "Nobody gets one without the other.");
  // lkCard and seg are the app's own markup (lkCard escapes the titles it draws).
  openSheet(html`
    <h3>Link these?</h3>
    <div class="lk-pair">${raw(lkCard(a, { sub: sub(a), extra: " " }))}<span class="lk-join">${raw(LINK_I.replace('width="13" height="13"', 'width="18" height="18"'))}</span>${raw(lkCard(b, { sub: sub(b), extra: " " }))}</div>
    <div class="goes-kind">${raw(seg("How they go together", [["together", "Both or neither"], ["needs", "Only with it"]], "together", "two"))}<p class="hint" data-why>${why("together")}</p></div>
    <button class="btn primary wide" type="button" id="lkGo">${raw(LINK_I)} Link them</button>`, (el) => {
    let kind = "together";
    wireSeg($(".seg", el), (v) => { kind = v; $("[data-why]", el).textContent = why(v); });
    $("#lkGo", el).onclick = async () => {
      try {
        await api("item/link", { id: a.id, with: b.id, kind });
        closeSheet();
        buzz();
        toast(kind === "needs" ? `Linked. ${a.title} only comes with ${b.title}.` : "Linked. Both or neither.", () => api("item/link", { id: a.id, kind: null }).then(() => { state.stale = true; render(); }, (e) => oops(e.message)));
        state.stale = true;
        render();
      } catch (e) { oops(e.message); }
    };
  });
}

// Filters repaint just the cards (no refetch, no re-animating the page), so typing in search keeps focus.
function wireMineTools(v, sideItems, all) {
  const f = mineFilter();
  const box = $("#mItems", v);
  if (!box) return;
  const side = state.mineView === "maybe" ? "maybe" : "list";
  const what = side === "maybe" ? "maybes" : "wishes";
  const paintCards = () => {
    show(box, mineItems(mineVisible(sideItems), sideItems, false));
    wireMineItems(box, all);
    fetchImages(box);
    $("[data-mclear]", box)?.addEventListener("click", clear);
  };
  // Redraws the toolbar too (count, Filter badge, chips of filters that are on), keeping search open as it was.
  const repaint = () => {
    paintCards();
    const bar = $(".mtools", v);
    if (bar) { bar.replaceWith(frag(mineToolbar(sideItems, side))); wireBar(); }
  };
  const clear = () => { Object.assign(f, { q: "", cat: "all", price: "all", top: false }); repaint(); };
  const wireBar = () => {
    $("#mFilter", v)?.addEventListener("click", () => openMineFilter(sideItems, side, repaint));
    $("#mShare", v)?.addEventListener("click", () => shareOutside(state.me.shareToken || null));
    $("#mReorder", v)?.addEventListener("click", () => {
      state.mineReordering = true;
      repaint();
      $(".mtools", v)?.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
    });
    $("#mRoDone", v)?.addEventListener("click", () => {
      state.mineReordering = false;
      if (f.sort !== "mine") { f.sort = "mine"; saveMinePrefs(); }
      repaint();
    });
    $("#mSimple", v)?.addEventListener("click", () => {
      f.layout = f.layout === "compact" ? f.pics || picDefault() : "compact";
      saveMinePrefs();
      repaint();
    });
    v.querySelectorAll("[data-mcat]").forEach((b) => (b.onclick = () => { f.cat = b.dataset.mcat; if (f.cat === "all") f.top = false; repaint(); }));
    v.querySelectorAll("[data-mtop]").forEach((b) => (b.onclick = () => { f.top = !f.top; repaint(); }));
    v.querySelectorAll("[data-moff]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.moff;
      if (k === "top") f.top = false; else if (k === "cat") f.cat = "all"; else f.price = "all";
      repaint();
    }));
    const s = $("#mSearch", v);
    s?.addEventListener("input", () => {
      f.q = s.value;
      paintCards();
      const n = mineVisible(sideItems).length;
      $("#mCount", v).textContent = n === sideItems.length ? plural(n, side === "maybe" ? "maybe" : "wish", what) : `${n} of ${sideItems.length} ${what}`;
    });
    const stoggle = $("#mStoggle", v);
    if (stoggle) stoggle.onclick = () => {
      const row = stoggle.parentElement, open = !row.classList.contains("searching");
      row.classList.toggle("searching", open);
      stoggle.setAttribute("aria-expanded", String(open));
      stoggle.setAttribute("aria-label", open ? "Close search" : `Search your ${what}`);
      stoggle.innerHTML = open ? CLOSE_I : SEARCH_I;
      if (open) s.focus();
      else if (f.q) { f.q = ""; repaint(); }
    };
  };
  $("[data-mclear]", box)?.addEventListener("click", clear);
  wireBar();
}

// Switch sides on My list without refetching (the list is cached by load()).
function setMineView(view) {
  if (state.mineView === view) return;
  state.mineView = view;
  if (state.mineF) state.mineF.q = "";
  window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
  render();
}

// A removed wish shrinks and fades where it sat before the list closes the gap (skipped with Reduce Motion).
export function poofOut(id) {
  const card = document.querySelector(`#view .row[data-id="${CSS.escape(id)}"]`);
  if (!card || reduceMotion()) return Promise.resolve();
  card.classList.add("poof");
  return new Promise((ok) => setTimeout(ok, 300));
}

// Publish animation: a ghost of the card shrinks into the Wish list side of the switch.
function flyToList(id) {
  return new Promise((done) => {
    const card = document.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
    const target = $("#msList");
    if (!card || !target || reduceMotion()) return done();
    const a = card.getBoundingClientRect(), b = target.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add("fly");
    ghost.classList.remove("slide", "drop");
    Object.assign(ghost.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px", margin: 0, animation: "none" });
    document.body.appendChild(ghost);
    card.style.visibility = "hidden";
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      ghost.style.transform = `translate(${dx}px, ${dy}px) scale(.12)`;
      ghost.style.opacity = "0.2";
    }));
    setTimeout(() => { ghost.remove(); done(); }, 560);
  });
}

// Compact card for My list: photo, name, one line of details, and a small action on the right.
// n < 0 skips the entrance animation (repaints from filters).
// Wish cards are lit-html templates: titles, notes and ids are escaped by it. Strings in raw() come from shared
// helpers that build with esc() (tile, sidePrice, detailChips, linkBadge).
const publishBtn = (i) => html`<button class="publish-btn sm" type="button" data-publish=${i.id}>${raw(PUBLISH_ICON)}<span>Publish</span></button>`;
// How a card comes in: drops in when it's the one you just added, else slides in, one after another.
const cardAnim = (i, n) => state.flash === i.id ? " drop" : n < 0 ? "" : " slide";
const cardDelay = (anim, n, step) => anim === " slide" ? `animation-delay:${Math.min(n, 12) * step}s` : "";
function itemRow(i, n = 0) {
  const top = i.priority === "must";
  const anim = cardAnim(i, n);
  return html`<div class=${`row mrow${i.draft ? " draft" : ""}${top && !i.draft ? " is-top" : ""}${anim}`} style=${cardDelay(anim, n, 0.035)} role="button" tabindex="0" data-id=${i.id} aria-label=${`Edit ${i.title}`}>
    <div class="side">${raw(tile(i, "item"))}${raw(sidePrice(i, "item"))}</div>
    <div class="row-main">
      ${nameBlock(i)}
      ${raw(detailChips(i, { store: true }))}
      ${i.notes ? html`<span class="row-notes clamp">${i.notes}</span>` : nothing}
      ${i.draft ? nothing : hiddenTag(i)}
    </div>
    <div class="mrow-act">${i.draft ? publishBtn(i) : starBtn(i)}${moreBtn(i)}</div>
    ${state.burst === "pub:" + i.id && !reduceMotion() ? html`<span class="burst" aria-hidden="true">${raw(CONFETTI)}</span>` : nothing}
  </div>`;
}
// Simple list row for My list: no picture, just the name, store and details on one quiet line, the price, and the
// same small action as the card (Top pick star, or Publish in Maybe). Tapping it edits, like a card.
function simpleRow(i, n = 0) {
  const anim = cardAnim(i, n);
  return html`<div class=${`row crow${i.draft ? " draft" : ""}${anim}`} style=${cardDelay(anim, n, 0.02)} role="button" tabindex="0" data-id=${i.id} aria-label=${`Edit ${i.title}`}>
    ${simpleText(i)}
    ${raw(sidePrice(i, "item"))}
    <span class="crow-act">${i.draft ? publishBtn(i) : starBtn(i)}${moreBtn(i)}</span>
  </div>`;
}
// Name (with the brand in front, once) and one line of store, size and color, plus any small badges.
// A lit-html template (badges are templates too).
export function simpleText(i, badges = []) {
  const brand = brandOf(i);
  let title = i.title;
  if (brand && title.toLowerCase().startsWith(brand.toLowerCase() + " ")) title = title.slice(brand.length + 1).replace(/^[-|:,]\s*/, "");
  const sub = [i.url ? host(i.url) : "", i.size ? `Size ${i.size}` : "", i.color || ""].filter(Boolean).join(" · ");
  return html`<span class="crow-main"><span class="crow-title">${brand ? html`<b>${brand}</b> ` : nothing}${title}</span>
    ${badges.length || sub ? html`<span class="crow-sub">${badges}${sub ? html`<span class="crow-meta">${sub}</span>` : nothing}</span>` : nothing}</span>`;
}
const starBtn = (i) => {
  const top = i.priority === "must";
  return html`<button class=${`star-btn icon${state.pop === i.id ? " pop" : ""}`} type="button" data-star=${i.id} aria-pressed=${String(top)} aria-label="Top pick" title="Top pick">${raw(STAR)}${state.pop === i.id && top ? raw(SPARKS) : nothing}</button>`;
};
// ••• on every wish on My list: the things you'd otherwise open Edit and scroll for.
const moreBtn = (i) => html`<button class="iconbtn more-btn" type="button" data-more=${i.id} aria-label=${`More for ${i.title}`} title="More">${raw(DOTS)}</button>`;
const TRASH_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const TOP_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14M12 20V9M7 13l5-5 5 5"/></svg>';
function wishMenu(item, all) {
  if (!item) return;
  const live = all.filter((i) => !i.draft && !i.held);
  const top = item.priority === "must";
  const first = !item.draft && live.length > 1 && [...live].sort(ownOrder)[0].id !== item.id;
  const meta = [item.price_cents != null ? money(item.price_cents) : item.price_range ? rangeLabel(item.price_range) : "", item.url ? host(item.url) : "", [item.size, item.color].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  const row = (k, icon, label, sub = "", cls = "") => html`<button class=${`wm-row${cls}`} type="button" data-wm=${k}>${raw(icon)}<span>${label}${sub ? html`<small>${sub}</small>` : nothing}</span></button>`;
  openSheet(html`<div class="wm-head">${raw(tile(item, "item"))}<span><h3>${item.title}</h3>${meta ? html`<p class="what">${meta}</p>` : nothing}</span></div>
    <div class="wm-list">
      ${row("edit", PENCIL, "Edit details")}
      ${item.draft ? row("publish", PUBLISH_ICON, "Put it on your wish list", "Your people can see it")
        : row("top", STAR, top ? "Not a top pick" : "Make it a top pick", top ? "It's a top pick now" : "It shows first for everyone", top ? " on" : "")}
      ${first ? row("first", TOP_I, "Move to the top", "First on your list, for everyone") : nothing}
      ${item.draft ? nothing : row("maybe", LOCK, "Move to Maybe", "Hide it from everyone for now")}
      ${item.held ? nothing : row("got", CHECK_I, "I got this myself", "Off everyone's list, into Received")}
    </div>
    <div class="wm-list">${row("remove", TRASH_I, "Remove", "", " danger")}</div>`, (el) => {
    const go = {
      edit: () => editItem(item),
      publish: () => confirmPublish(item),
      top: () => {
        const btn = document.querySelector(`#view [data-star="${CSS.escape(item.id)}"]`);
        if (btn) return toggleTopPick(item, btn);
        state.stale = true;
        api("item/save", { id: item.id, title: item.title, url: item.url, price: priceIn(item.price_cents), priceAuto: item.price_auto && item.price_guess ? "guess" : item.price_auto, notes: item.notes, priority: top ? null : "must" })
          .then(render, (e) => oops(e.message));
      },
      first: async () => {
        const ids = [item.id, ...[...live].sort(ownOrder).map((i) => i.id).filter((id) => id !== item.id)];
        ids.forEach((id, k) => { const i = all.find((x) => x.id === id); if (i) i.pos = k; });
        try { await api("item/order", { ids }); } catch (e) { return oops(e.message); }
        const f = mineFilter();
        toast(f.sort === "mine" ? "Moved to the top" : "Moved to the top of My order");
        state.flash = item.id;
        render();
      },
      maybe: async () => {
        try { await api("item/unpublish", { id: item.id }); } catch (e) { return oops(e.message); }
        await poofOut(item.id);
        toast("Moved to Maybe. Only you can see it.", () => api("item/publish", { id: item.id }).then(() => { state.stale = true; render(); }, (e) => oops(e.message)), "Undo");
        state.stale = true;
        state.bumpCount = "maybe";
        render();
      },
      got: () => gotSelf(item),
      remove: async () => {
        if (!(await confirmRemove())) return;
        try { await api("item/remove", { id: item.id }); } catch (e) { return oops(e.message); }
        await poofOut(item.id);
        toast("Removed");
        state.stale = true;
        render();
      },
    };
    el.querySelectorAll("[data-wm]").forEach((b) => (b.onclick = () => { closeSheet(); setTimeout(go[b.dataset.wm], 200); }));
  });
}
// Gallery and shelf card: the photo leads, like a storefront.
function galleryCard(i, n = 0) {
  const top = i.priority === "must";
  const anim = cardAnim(i, n);
  const brand = brandOf(i);
  let title = i.title;
  if (brand && title.toLowerCase().startsWith(brand.toLowerCase() + " ")) title = title.slice(brand.length + 1).replace(/^[-|:,]\s*/, "");
  // One quiet line under the name, like the Simple list: the store (a link that opens it without opening Edit), size, color.
  const dot = html`<span class="gdot" aria-hidden="true"> · </span>`;
  const sub = [i.url ? html`<a class="gshop" href=${i.url} target="_blank" rel="noopener" aria-label=${`Open at ${host(i.url)}`}>${host(i.url)}${raw(EXT_I)}</a>` : "", i.size || "", i.color || ""]
    .filter(Boolean).flatMap((x, k) => (k ? [dot, x] : [x]));
  const est = i.price_est || estFound.get(`item:${i.id}`);
  return html`<div class=${`row gcard${i.draft ? " draft" : ""}${top && !i.draft ? " is-top" : ""}${anim}`} style=${cardDelay(anim, n, 0.03)} role="button" tabindex="0" data-id=${i.id} aria-label=${`Edit ${i.title}`}>
    <div class="gimg">${raw(tile(i, "item"))}
      ${i.price_cents != null ? (isGuess(i) ? raw(`<span class="gprice guess"${guessTip}>~${money(i.price_cents)}</span>`) : html`<span class="gprice">${money(i.price_cents)}</span>`)
        : i.price_range ? html`<span class="gprice">${rangeLabel(i.price_range)}</span>`
        : est ? html`<span class="gprice est" title="Estimated price">~${money(Math.max(100, Math.round(est / 100) * 100))}</span>` : nothing}
      ${i.draft ? nothing : starBtn(i)}
      ${raw(linkBadge(i))}
    </div>
    <div class="gbody">
      ${moreBtn(i)}
      <span class="gtitle">${brand ? html`<b>${brand}</b> ` : nothing}${title}</span>
      ${sub.length ? html`<span class="gsub">${sub}</span>` : nothing}
      ${i.draft ? publishBtn(i) : nothing}
    </div>
  </div>`;
}

// Publish a Maybe wish right away, with Undo in the toast (the same as Save and publish in its edit sheet).
export async function confirmPublish(item) {
  if (!item) return;
  try {
    await api("item/publish", { id: item.id });
    const onMine = state.tab === "mine" && !state.person;
    if (onMine) await flyToList(item.id);
    toast("Hint dropped! It's on your wish list", () => api("item/unpublish", { id: item.id }).then(() => { state.stale = true; render(); }, (e) => oops(e.message)), "Undo");
    state.stale = true;
    state.flash = item.id;
    state.burst = "pub:" + item.id;
    state.mineView = "list";
    state.mineViewPinned = true;
    state.bumpCount = "list";
    if (!onMine) return setTab("mine");
    render();
  } catch (err) { oops(err.message); }
}

// Only shown when you're in more than one family.
function hiddenTag(i) {
  const ids = (i.hiddenFrom || []).filter((id) => state.groups.some((g) => g.id === id));
  if (!multi() || !ids.length) return nothing;
  const text = ids.length === state.groups.length ? "Hidden from everyone" : `Hidden from ${ids.map(groupName).join(", ")}`;
  return html`<span class="hid-tag">${raw(LOCK)} ${text}</span>`;
}

// One switch per family: on = that family can see this wish. Everything else is the same for every family.
export function familySwitches(hiddenFrom = [], heading = true) {
  if (!multi()) return "";
  return `${heading ? '<p style="font-weight:700;color:var(--ink);margin:4px 0 8px">Who can see this</p>' : ""}
    ${state.groups.map((g) => `<label class="check"><span>${esc(g.name)}</span><input type="checkbox" data-fam="${esc(g.id)}" ${hiddenFrom.includes(g.id) ? "" : "checked"}></label>`).join("")}`;
}
export const hiddenFromForm = (form) => [...form.querySelectorAll("[data-fam]")].filter((x) => !x.checked).map((x) => x.dataset.fam);

// Top pick is the old "must have": one tap on the card, saved right away.
async function toggleTopPick(item, btn) {
  const next = item.priority === "must" ? null : "must";
  item.priority = next;
  btn.setAttribute("aria-pressed", String(!!next));
  btn.closest(".row")?.classList.toggle("is-top", !!next && !item.draft);
  btn.classList.remove("pop");
  void btn.offsetWidth;
  btn.classList.add("pop");
  btn.querySelectorAll(".spark").forEach((s) => s.remove());
  if (next) btn.insertAdjacentHTML("beforeend", SPARKS);
  try {
    await api("item/save", { id: item.id, title: item.title, url: item.url, price: priceIn(item.price_cents), priceAuto: item.price_auto && item.price_guess ? "guess" : item.price_auto, notes: item.notes, priority: next });
  } catch (e) {
    item.priority = next ? null : "must";
    btn.setAttribute("aria-pressed", String(!next));
    oops(e.message);
  }
}

