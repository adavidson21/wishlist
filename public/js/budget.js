// The Gifts tab: budgets, purchases and their progress, private gift ideas, gift history and the budget guide.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- budget: per person budgets, purchases, ideas (private) ----------
// Four tabs: People (everyone as one checklist, Christmas or Birthdays), Bought (every gift you've bought for an
// upcoming occasion and how it's coming along), Ideas (your open ideas by person), and History.
import { $, DI, LOCK } from "./base.js";
import { CAMERA, CAT, CHECK, CHEV, CHEV_D, CLEAR_I, GIFT_SM, PENCIL, PLUS, SPIN, api, ask, avatar, buyFor, buzz, canManageId, catIcon, closeSheet, daysUntil, dupeHtml, esc, everyone, groupName, guessTip, helpQ, householdLabel, imageFound, inDays, isGuess, justMePeople, load, lockTip, money, notePhotos, occDay, occName, occParts, occPicker, occTag, occTitle, occasionsOf, offAppTag, oops, openSheet, others, personName, plural, priceIn, reduceMotion, relabel, refreshMe, refreshSoon, render, sayError, renderLive, setHero, sidePrice, setTab, sheet, state, tile, tileAvatar, tip, toast, wireForm, wireOccPicker, xmasOnly } from "./core.js";
import { LOCK_BIG, finishTour, giftBox, guidedThisVisit, markGuided, tourEl, tourSlides, wireGiftBox } from "./welcome.js";
import { CHECK_SM } from "./my-list.js";
import { addCard, cardMore, quickBox, saveEach, wireCard, wireQuick } from "./add-card.js";
import { IDEA_CATS, IDEA_TITLE, PRICE_RANGES, WISH_KINDS, addThing, autoPrice, cardSub, carryOf, editItem, ideaKind, imageFor, keepDraft, linkField, photoField, restoreImage, sizeColorRow, toCents, whoChips, wireAutofill, wireSizeColor, wireWhoChips } from "./add.js";
import { budgetPrivacy, dedupeBuys, doneLabel, forWho, hhOf, openDoneShare, peopleNames, setDoneTap, sharedNames, toggleDone, wireDone } from "./circles.js";
import { addManaged, askTakeBack, getThis, openThinking, takenBack } from "./person.js";
import { gcChips } from "./sharing.js";
import { CHECK_I, CHEV_R, GIFT_I, NOPE_I, andList } from "./profile.js";
import { hhAsks, seg, swRow, wireSeg } from "./settings.js";
import { html, nothing, raw, show } from "./view.js";
const BUDGET_VIEW_KEY = "wishlist-budget-view";
const BUDGET_TAB_KEY = "wishlist-budget-tab";
// The Gifts view: "christmas", "birthday" or another holiday's kind ("mothers", "custom:<id>", ...). With the tracker
// (t), one it has (budgetViews), else its first. Until you pick one: Christmas when it's close, else what's next.
const XMAS_FROM = 60; // days before Christmas
function budgetView(t = null) {
  let v = "";
  try { v = localStorage.getItem(BUDGET_VIEW_KEY) || ""; } catch {}
  if (!t) return v || "christmas";
  const views = budgetViews(t);
  if (views.includes(v)) return v;
  const next = t.people.filter((p) => !p.skipped).map(nextOcc).filter(Boolean).sort((a, b) => a.code - b.code);
  const xmas = next.length && t.people.map((p) => viewOcc(p, "christmas")).find(Boolean);
  if (!next.length || (xmas && daysUntil(xmas) <= XMAS_FROM)) return views[0];
  return views.includes(viewOf(next[0])) ? viewOf(next[0]) : views[0];
}
function setBudgetView(v) { try { localStorage.setItem(BUDGET_VIEW_KEY, v); } catch {} }
function budgetTab() { try { const v = localStorage.getItem(BUDGET_TAB_KEY); return v === "gifts" ? "bought" : ["bought", "history"].includes(v) ? v : "people"; } catch { return "people"; } }
// Folded (collapsed) Budget sections, remembered on this device: { key: true (folded) | false (open) }.
// A section with no entry uses its default (Done starts folded, everything else open).
const BUDGET_FOLD_KEY = "wishlist-budget-folded";
function budgetFolds() { try { return JSON.parse(localStorage.getItem(BUDGET_FOLD_KEY) || "{}") || {}; } catch { return {}; } }
const isFolded = (key, def = false) => budgetFolds()[key] ?? def;
function setFolded(key, on) { const f = budgetFolds(); f[key] = on; try { localStorage.setItem(BUDGET_FOLD_KEY, JSON.stringify(f)); } catch {} }
// A section heading that folds its section: the title (and count) is the toggle; `extra` (like + Add) sits beside it.
export const foldHead = (key, title, { n, small = "", extra = "", def = false, cls = "" } = {}) => {
  const open = !isFolded(key, def);
  return `<div class="label occ-label fold-head${cls ? ` ${cls}` : ""}"><button class="fold-tog" type="button" data-fold="${esc(key)}" data-fold-def="${def ? 1 : 0}" aria-expanded="${open}">
    <span class="fold-t">${title}</span>${n ? `<span class="chip-n">${n}</span>` : ""}${CHEV_D}</button>${small ? `<small>${small}</small>` : ""}${extra}</div>`;
};
export const foldBody = (key, html, def = false) => `<div class="fold-body" data-fold-body="${esc(key)}"${isFolded(key, def) ? " hidden" : ""}>${html}</div>`;
// The same two as lit-html templates (title and extra are the app's own markup).
const foldHeadTpl = (key, title, { n, extra = "", def = false, cls = "" } = {}) => html`<div class=${`label occ-label fold-head${cls ? ` ${cls}` : ""}`}><button class="fold-tog" type="button" data-fold=${key} data-fold-def=${def ? 1 : 0} aria-expanded=${String(!isFolded(key, def))}>
    <span class="fold-t">${title}</span>${n ? html`<span class="chip-n">${n}</span>` : nothing}${raw(CHEV_D)}</button>${raw(extra)}</div>`;
const foldBodyTpl = (key, content, def = false) => html`<div class="fold-body" data-fold-body=${key} ?hidden=${isFolded(key, def)}>${content}</div>`;
// Toggles in place (no redraw), and remembers it.
export function wireFolds(v) {
  v.querySelectorAll("[data-fold]").forEach((b) => (b.onclick = () => {
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", open);
    const body = [...v.querySelectorAll("[data-fold-body]")].find((x) => x.dataset.foldBody === b.dataset.fold);
    if (body) foldAnimate(body, open);
    setFolded(b.dataset.fold, !open);
  }));
}
// Show or hide a fold's body, with a soft drop open and a quick fade closed.
function foldAnimate(body, open) {
  clearTimeout(body._fold);
  body.classList.remove("unfold", "refold");
  if (reduceMotion()) { body.hidden = !open; return; }
  if (open) { body.hidden = false; void body.offsetWidth; body.classList.add("unfold"); body._fold = setTimeout(() => body.classList.remove("unfold"), 320); }
  else { body.classList.add("refold"); body._fold = setTimeout(() => { body.hidden = true; body.classList.remove("refold"); }, 160); }
}
export function setBudgetTab(v) { try { v === "people" ? localStorage.removeItem(BUDGET_TAB_KEY) : localStorage.setItem(BUDGET_TAB_KEY, v); } catch {} }
// The occasion a person's card shows in a view (null: no birthday yet).
// People's own life dates (kinds "date:<id>" and "us:<id>": a graduation, an anniversary) share one view, "dates".
export const isLifeKind = (k) => /^(date|us):/.test(k);
// Views where each person has their own date (sorted by date, the date on each row).
const perPerson = (view) => view === "birthday" || view === "dates";
// A life date occasion's name ("Graduation"), without their birthday if it falls the same day.
const lifeName = (o) => (o.birthday ? (o.name || "").replace(/^Birthday & /, "") : o.name || "Special day");
export const viewOcc = (p, view) => p.occasions.find((o) => (view === "birthday" ? o.birthday : view === "dates" ? o.kinds.some(isLifeKind) : !o.justBecause && o.kinds.includes(view))) || null;
// The year of a holiday view (its soonest date), "" when nobody has it.
export const viewYear = (t, view = "christmas") => {
  const o = t.people.map((p) => viewOcc(p, view)).filter(Boolean).sort((a, b) => a.code - b.code)[0];
  return o ? occParts(o)[0] : "";
};
export const xmasYear = (t) => viewYear(t, "christmas");
// A holiday kind's name: the tracker names every holiday its people have (t.holidays), else the built-ins.
export const holidayName = (t, kind) => t?.holidays?.[kind] || { christmas: "Christmas", birthday: "Birthdays" }[kind] || "Holiday";
// "Christmas 2026", "Mother's Day 2027", "Birthdays".
export const viewLabel = (t, view) => (view === "birthday" ? "Birthdays" : view === "dates" ? "Special days" : `${holidayName(t, view)} ${viewYear(t, view)}`.trim());
// The views the Gifts picker offers: Christmas when anyone has it, then other holidays soonest first, then Birthdays.
export function budgetViews(t) {
  const next = new Map();
  for (const p of t.people) for (const o of p.occasions) {
    if (o.justBecause) continue;
    for (const k of o.kinds) if (k !== "birthday" && !isLifeKind(k) && (!next.has(k) || o.code < next.get(k))) next.set(k, o.code);
  }
  const rest = [...next].filter(([k]) => k !== "christmas").sort((a, b) => a[1] - b[1]).map(([k]) => k);
  const dates = t.people.some((p) => p.occasions.some((o) => o.kinds.some(isLifeKind)));
  return [...(next.has("christmas") ? ["christmas"] : []), ...rest, "birthday", ...(dates ? ["dates"] : [])];
}
// The view an occasion belongs to: Christmas, else a birthday, else its holiday, else Special days.
export const viewOf = (o) => (o.christmas ? "christmas" : o.birthday ? "birthday"
  : o.kinds.find((k) => k !== "justbecause" && !isLifeKind(k)) || (o.kinds.some(isLifeKind) ? "dates" : "christmas"));

// How a gift you're getting is coming along, in order: [status, name]. "tobuy" = marked, not bought yet; null =
// ordered; "home" = arrived. One name per step everywhere in the app. Must match PURCHASE_ORDER in src/lib/core.js.
export const STAGES = [["tobuy", "To buy"], [null, "Ordered"], ["shipped", "Shipped"], ["home", "Arrived"], ["wrapped", "Wrapped"], ["given", "Given"]];
// The steps by number, as stageAt() gives them.
const TO_BUY = 0, ORDERED = 1, SHIPPED = 2, HERE = 3, WRAPPED = 4, GIVEN = 5;
export const stageAt = (status) => { const n = STAGES.findIndex((s) => s[0] === (status || null)); return n < 0 ? ORDERED : n; };
// Bought and on its way, but not in your hands.
const onTheWay = (n) => n === ORDERED || n === SHIPPED;
const PIN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
// Every purchase for an upcoming occasion, with who it's for and the occasion, soonest occasion first.
// A purchase with no price counts the low end of its range; "~" says it is a guess.
const estMoney = (x, cents) => `${x.estimate ? "~" : ""}${money(cents)}`;
export const allBuys = (t) => dedupeBuys(t.people.flatMap((p) => p.occasions.flatMap((o) => o.purchases.map((x) => ({ x: x.total_cents != null ? { ...x, spent_cents: x.total_cents } : x, p, o })))))
  .sort((a, b) => a.o.code - b.o.code || String(a.x.date).localeCompare(String(b.x.date)));
const occLabel = (p, o) => occTitle(p.name, o);
// Gift cards (a wished-for card, or an idea named "... gift card") use the same steps under different names:
// "home" is Bought (it's in your hands) and "wrapped" is In a card. A card bought at the store starts at Bought.
const isCardBuy = (x) => x.kind === "giftcard" || /gift ?card/i.test(x.title || "");
const CARD_STEPS = ["To buy", "Ordered", "Shipped", "Bought", "In a card", "Given"];
const stageName = (x, n = stageAt(x.status)) => (isCardBuy(x) ? CARD_STEPS[n] : STAGES[n][1]);
// Planned gift cards: your open gift card ideas (and your household's), not bought yet. Each one counts toward the
// person's next occasion, as planned money on their budget, and shows on To do under Gift cards to buy.
const isCardIdea = (i) => /gift ?card/i.test(i.title || "");
const storeOf = (title) => String(title || "").replace(/\s*e?-?gift ?card\s*/i, " ").trim() || "Gift card";
const nextOcc = (p) => p.occasions.reduce((a, o) => (o.justBecause || (a && a.code <= o.code) ? a : o), null);
const plannedCards = (p, o) => (o && nextOcc(p)?.code === o.code ? p.ideas.filter(isCardIdea) : []);
const plannedCents = (p, o) => plannedCards(p, o).reduce((n, i) => n + (i.price_cents || 0), 0);
// Bought a planned card (or any idea) at the store: it starts at Bought, with Undo. Refreshes the tab after.
async function buyPlanned(i, p, o) {
  try { await api("idea/claim", { ideaId: i.id, on: true, price: i.price_cents != null ? priceIn(i.price_cents) : "", occasion: o.code, status: "home" }); }
  catch (e) { oops(e); return false; }
  buzz();
  toast(`${i.title} for ${p.name}: Bought`, async () => { try { await api("idea/claim", { ideaId: i.id, on: false }); } catch (e) { oops(e); } renderTracker().catch(() => {}); });
  await renderTracker().catch(() => {});
  return true;
}

export async function renderTracker() {
  const isLive = renderLive();
  const t = await load("tracker");
  if (!isLive()) return;
  notePhotos(t.people);
  state.tracker = t;
  const v = $("#view");
  if (!t.people.length) {
    setHero(budgetTitle());
    show(v, html`<div class="empty">${raw(giftBox("Invite your people"))}<strong>No one to plan for yet</strong><p>Budgets and gifts show up once people join your circle. Or add someone who doesn't need Hints.</p></div>
      <button class="add soft c-add" type="button" id="bEmptyAdd">${raw(PLUS)} Add a person</button>`);
    wireGiftBox(v, () => setTab("family"));
    $("#bEmptyAdd", v).onclick = () => addJustMe();
    return;
  }
  renderBudgetTab(t);
}

const budgetTitle = () => {
  const names = sharedNames();
  const tipText = names.length
    ? `Budgets and purchases for people outside your household are shared with ${peopleNames(names)}. The people they're for never see them. Ideas, and budgets for your own household, are just for you.`
    : "Just for you. Nobody else can see your budgets, ideas, or purchases.";
  // Same header as every other tab (heroTitle: kicker, title, squiggle), with How it works as the top-right pill.
  // The kicker says who else sees it. The lock explains who sees what.
  const kicker = names.length ? `Shared with ${esc(peopleNames(names))}` : "Just for you";
  return `${helpQ("budgetHelp")}
    <p class="kicker b-kicker">${kicker}${lockTip(tipText, true)}</p><h1>Gifts</h1>`;
};

// Draws the tab strip and the chosen tab, from the tracker already loaded (switching tabs doesn't refetch).
// People (everyone as one checklist, with each person's idea photos), To do (what you bought, by what it needs next) and History. Ideas live on each person's
// page (their Ideas tab) and in their Budget sheet, so Budget has no Ideas tab of its own.
function renderBudgetTab(t) {
  const tab = budgetTab();
  const buys = allBuys(t);
  // To do counts what still needs something from you (not wrapped or given yet).
  const tabs = [["people", "People", ""], ["bought", "To do", todoCount(t)], ["history", "History", ""]];
  const v = $("#view");
  show(v, html`<div class="ptabs" role="tablist" aria-label="Gifts sections">${tabs.map(([k, l, n]) =>
    html`<button type="button" role="tab" data-btab=${k} aria-selected=${String(k === tab)}>${l}${n ? html`<span class="chip-n">${n}</span>` : nothing}</button>`)}</div>
    <div id="btabBody" role="tabpanel"></div>`);
  v.querySelectorAll("[data-btab]").forEach((b) => (b.onclick = () => {
    if (b.dataset.btab === tab) return;
    const was = v.querySelector('.ptabs [aria-selected="true"]');
    const from = was && { x: was.offsetLeft, w: was.offsetWidth };
    setBudgetTab(b.dataset.btab);
    state.lastLeft = null;
    v.classList.remove("still");
    renderBudgetTab(t);
    glideTabInk(v.querySelector(".ptabs"), from);
  }));
  const body = $("#btabBody");
  if (tab === "bought") renderBoughtTab(t, body, buys);
  else if (tab === "history") renderHistoryTab(body);
  else renderPeopleTab(t, body);
}

// Slide the Budget tabs' underline from the tab you left to the one you picked, then hand back to the plain border.
function glideTabInk(bar, from) {
  const on = bar?.querySelector('[aria-selected="true"]');
  if (!on || !from || reduceMotion()) return;
  const ink = document.createElement("i");
  ink.className = "ink";
  ink.style.transition = "none";
  ink.style.width = `${from.w}px`;
  ink.style.transform = `translateX(${from.x}px)`;
  bar.appendChild(ink);
  bar.classList.add("inking");
  void ink.offsetWidth;
  ink.style.transition = "";
  ink.style.width = `${on.offsetWidth}px`;
  ink.style.transform = `translateX(${on.offsetLeft}px)`;
  setTimeout(() => { ink.remove(); bar.classList.remove("inking"); }, 420);
}

// The cards on the People tab for a view: one per person, and at Christmas one per household you plan for as a whole
// ({ h, o, members: [{ p, o }] }). Skipped people stay off.
export function budgetCards(t, view) {
  const rows = t.people.filter((p) => !p.skipped).map((p) => ({ p, o: viewOcc(p, view) })).filter((r) => r.o);
  if (perPerson(view)) rows.sort((a, b) => a.o.code - b.o.code);
  const cards = [];
  for (const r of rows) {
    const h = view === "christmas" ? hhOf(r.o) : null;
    if (!h) { cards.push(r); continue; }
    let c = cards.find((x) => x.h === h);
    if (!c) cards.push((c = { h, o: r.o, members: [] }));
    c.members.push(r);
  }
  return cards;
}
const cardDone = (c) => (c.h ? c.members.every((m) => m.o.done) : !!c.o.done);
const cardBuys = (c) => (c.h ? dedupeBuys(c.members.flatMap((m) => m.o.purchases.map((x) => ({ x, m })))).map((b) => b.x) : c.o.purchases);
const cardKey = (c) => (c.h ? `h:${c.h.id}` : c.p.id);

export function renderPeopleTab(t, v) {
  const view = budgetView(t);
  const skippedN = t.people.filter((p) => p.skipped).length;
  const cards = budgetCards(t, view);
  const noBday = view === "birthday" ? t.people.filter((p) => !p.skipped && !viewOcc(p, view)) : [];
  // In a household, the big number is only what you plan together (your own gifts for each other and people only
  // you know stay on their rows).
  const together = sharedNames().length > 0;
  const ours = together ? cards.filter((c) => c.o.shared) : cards;
  const sum = (list, f) => list.reduce((n, c) => n + (f(c) || 0), 0);
  const totalBudget = sum(ours, (c) => c.o.budget_cents);
  const totalSpent = sum(ours, (c) => c.o.spent_cents);
  // Gift cards you plan to buy count as planned money, so what's left is honest before you get to the store.
  const plannedOf = (c) => (c.h ? sum(c.members, (m) => plannedCents(m.p, m.o)) : plannedCents(c.p, c.o));
  const totalPlanned = sum(ours, plannedOf);
  // How much of what's spent is a guess (a price range with no price yet).
  const guessed = sum(ours, (c) => cardBuys(c).filter((x) => x.estimate).reduce((n, x) => n + x.spent_cents, 0));
  const left = totalBudget - totalSpent - totalPlanned;
  const hasBudget = totalBudget > 0;
  const shown = hasBudget ? Math.abs(left) : totalSpent;
  // The header is the same compact one as every other tab. Under the picker: how many people are covered (they have
  // a gift, a gift card you plan to buy, or you checked them off), then the money in one line.
  setHero(budgetTitle());
  // One flat list of people (someone in a household gets their own row with their share). Still needs a gift comes
  // first, then Covered, then Done folded at the bottom. Christmas is by name, birthdays soonest first.
  const rows = cards.flatMap((c) => (c.h ? c.members.map((m) => ({ p: m.p, o: m.o, hh: c })) : [c]));
  if (!perPerson(view)) rows.sort((a, b) => a.p.name.localeCompare(b.p.name, undefined, { sensitivity: "base" }));
  const coveredN = rows.filter(isCovered).length;
  const needN = rows.length - coveredN;
  const money1 = hasBudget ? `${money(shown)} ${left < 0 ? "over" : "left"} of ${money(totalBudget)}` : totalSpent ? `${money(totalSpent)} spent` : "";
  const extra = [needN ? `${needN} still ${needN === 1 ? "needs" : "need"} a gift` : "", money1, totalPlanned ? `${money(totalPlanned)} planned` : "", guessed ? `~${money(guessed)} estimated` : ""].filter(Boolean).join(" · ");
  const cpct = rows.length ? Math.round((coveredN / rows.length) * 100) : 0;
  // The tab is a lit-html template: names and gift titles are escaped by it. Strings in raw() are the app's own
  // icons and helpers built with esc() (avatar, tile, tip, offAppTag).
  const sumHtml = cards.length ? html`<div class="b-sum b-cov">
      <div class="b-sum-top"><span><b>${needN ? `${coveredN} of ${rows.length} covered` : "Everyone's covered"}</b></span>
        <button class="iconbtn b-sum-edit" type="button" id="setBudgets" aria-label="Set budgets" title="Set budgets">${raw(PENCIL)}</button></div>
      <span class=${`meter b-sum-meter cov-meter${needN ? "" : " all"}`}><i style=${`width:${cpct}%`}></i></span>
      ${extra ? html`<small class=${left < 0 ? "over" : nothing}>${extra}</small>` : nothing}</div>` : nothing;
  const groups = [["need", "Still needs a gift"], ["covered", "Covered"], ["done", "Done"]].map(([k, l]) => ({ k, l,
    list: rows.filter((c) => (k === "done" ? !!c.o.done : !c.o.done && (k === "covered") === isCovered(c))) }));
  const doneKey = `p:${view}:done`;
  let n = 0;
  const groupHtml = (g) => {
    if (!g.list.length) return nothing;
    if (g.k !== "done") {
      const head = html`<div class="label occ-label b-group b-ghead"><span>${g.l}<span class="chip-n">${g.list.length}</span></span></div>`;
      return html`${head}<div class="blist b-flat">${g.list.map((c) => budgetRow(c, view, n++))}</div>`;
    }
    // Folded by default, the same heading as every other foldable group on Budget.
    return html`${foldHeadTpl(doneKey, "Done", { n: g.list.length, cls: "b-group", def: true })}
      ${foldBodyTpl(doneKey, html`<div class="blist is-done">${g.list.map((c) => budgetRow(c, view, n++))}</div>
        ${sharedNames().length ? html`<button class="linkbtn done-share" type="button" id="doneShare">${t.doneShared ? "Your household sees your checks" : "Only you see your checks"}</button>` : nothing}`, true)}`;
  };
  show(v, html`<div class="b-people">
    <div class="b-bar">
      <label class="occ-pick"><select id="occPick" aria-label="Which budget">
        ${budgetViews(t).map((k) => html`<option value=${k} ?selected=${view === k}>${viewLabel(t, k)}</option>`)}</select>${raw(CHEV_D)}</label>
      <button class="linkbtn who-link" type="button" id="whoIn">Buying for ${t.people.length - skippedN} of ${t.people.length}</button>
    </div>
    ${sumHtml}
    ${partnerCardDue() ? html`<div class="starter slide partner-card" id="partnerCard" style="margin:12px 0 0"><strong>Shop with a partner?</strong>
      <p>Add them to your household and you'll share one budget per family and see what each other bought.</p>
      <div class="actions" style="margin:0"><button class="btn quiet" type="button" id="partnerLater">Not now</button><button class="btn primary" type="button" id="partnerAdd">Add someone</button></div></div>` : nothing}
    ${cards.length ? groups.map(groupHtml)
      : html`<div class="empty" style="margin-top:18px"><strong>${view === "birthday" ? "No birthdays yet" : "Nobody to shop for"}</strong><p>${view === "birthday" ? "They show up once people add them in Profile." : "Tap Buying for to turn people back on."}</p></div>`}
    ${noBday.length ? html`${foldHeadTpl("p:nobday", "No birthday added yet", { n: noBday.length, extra: tip("They can add it in Profile."), cls: "b-group" })}
      ${foldBodyTpl("p:nobday", html`<div class="blist">${noBday.map((p) => html`<button class="brow" type="button" data-open=${p.id}><span class="brow-check-sp"></span>${raw(avatar(p.name, p.id))}<span class="brow-who"><strong>${p.name}</strong><small>See their list</small></span>${raw(CHEV)}</button>`)}</div>`)}` : nothing}
    <div class="b-actions">
      <button class="add soft bought-bottom" type="button" id="addPurchase">${raw(GIFT_I)} I bought a gift</button>
      <div class="b-quiet"><button class="linkbtn" type="button" id="addIdea">${raw(PLUS)} Gift idea</button><button class="linkbtn" type="button" id="addJustMe">${raw(PLUS)} Someone who isn't on Hints</button></div>
    </div></div>`);
  $("#whoIn").addEventListener("click", () => openBudgetWho(t));
  $("#doneShare")?.addEventListener("click", () => openDoneShare(t));
  wireFolds(v);
  $("#setBudgets")?.addEventListener("click", () => openSetBudgets(t, view));
  $("#partnerLater")?.addEventListener("click", () => { try { localStorage.setItem(PARTNER_KEY, "1"); } catch {} $("#partnerCard")?.remove(); });
  $("#partnerAdd")?.addEventListener("click", () => {
    state.setSec = "household";
    location.hash = "#settings/household";
    setTimeout(() => $("#hhAdd")?.click(), 500);
  });
  $("#occPick").addEventListener("change", (e) => { setBudgetView(e.target.value); state.lastLeft = null; renderPeopleTab(t, v); });
  $("#addPurchase").addEventListener("click", () => editIdea(null, null, { purchase: true, view }));
  $("#addIdea").addEventListener("click", () => addThing(null, { idea: true }));
  $("#addJustMe").addEventListener("click", () => addJustMe());
  // First visit with people to plan for: walk through it once.
  if (cards.length && !budgetTourSeen()) setTimeout(() => { if ($("#occPick")) budgetTour(); }, 700);
  v.querySelectorAll(".brow[data-open]").forEach((b) => (b.onclick = () => setTab("family", b.dataset.open)));
  v.querySelectorAll(".brow[data-card]").forEach((el) => wireBudgetRow(el, rows.find((c) => cardKey(c) === el.dataset.card), t, view, v));
}

// What one row counts: someone in a household with one Christmas budget gets their own amount when it's split, else
// an even share against only the gifts for them (like their list's budget bar).
function rowShare(c) {
  if (!c.hh) return { budget: c.o.budget_cents ?? null, spent: c.o.spent_cents || 0 };
  const ho = c.hh.o;
  const per = ho.split ? ho.people?.[c.p.id] : null;
  if (per) return { budget: per.budget_cents ?? null, spent: per.spent_cents || 0 };
  return { budget: ho.budget_cents == null ? null : Math.round(ho.budget_cents / c.hh.members.length), spent: c.o.own_spent_cents ?? 0 };
}
// Covered: they have a gift for this occasion, a gift card you plan to buy, or you checked them off as done.
const isCovered = (c) => !!c.o.done || c.o.purchases.length > 0 || plannedCards(c.p, c.o).length > 0;
// One status for a row, from the step furthest behind: Late, cards still to buy, then the slowest gift's step.
// [class, label], or null when there's nothing to say.
function rowStatus(p, o) {
  const buys = o.purchases;
  const plan = plannedCards(p, o);
  if (!buys.length) return plan.length ? ["plan", plan.length > 1 ? `${plan.length} cards to buy` : "Card to buy"] : null;
  if (buys.some(isLate)) return ["late", "Late"];
  if (plan.length) return ["plan", plan.length > 1 ? `${plan.length} cards to buy` : "Card to buy"];
  const x = buys.reduce((a, y) => (stageAt(y.status) < stageAt(a.status) ? y : a));
  const k = stageAt(x.status);
  return [`s${k}`, buys.length > 1 && k < GIVEN ? `${stageName(x, k)}${buys.every((y) => stageAt(y.status) === k) ? "" : " +"}` : stageName(x, k)];
}
// Which row is open on the People tab (its gifts showing underneath), kept while the tab redraws.
let openRowKey = null;
// One row on the People tab: the Done check, who and a status chip, what's going on, a thin meter (spent, then
// planned gift cards striped) and what's left. Tap the row to see their gifts right there; tap their name or face
// for their page. Someone who still needs a gift gets a + Gift button instead of the amount.
function budgetRow(c, view, n = 0) {
  const share = rowShare(c);
  const o = { ...c.o, budget_cents: share.budget, spent_cents: share.spent };
  const budget = o.budget_cents;
  const planned = c.h ? 0 : plannedCents(c.p, c.o);
  const used = o.spent_cents + planned;
  const over = budget != null && used > budget;
  const pct = budget ? Math.min(100, Math.round((o.spent_cents / budget) * 100)) : o.spent_cents ? 100 : 0;
  const ppct = budget ? Math.max(0, Math.min(100 - pct, Math.round((planned / budget) * 100))) : 0;
  const done = cardDone(c);
  const buys = cardBuys(c);
  const covered = c.h || isCovered(c);
  // "~" when part of the spending is a guess (a price range with no price yet).
  const g = buys.some((x) => x.estimate) ? "~" : "";
  const amount = budget != null ? (over ? html`<span class="brow-amt over">${g}${money(used - budget)}<small>over</small></span>`
    : html`<span class="brow-amt">${g}${money(budget - used)}<small>left</small></span>`)
    : o.spent_cents ? html`<span class="brow-amt quiet">${g}${money(o.spent_cents)}<small>spent</small></span>` : nothing;
  const ideaList = c.h ? [...new Map(c.members.flatMap((m) => m.p.ideas).map((i) => [i.id, i])).values()] : c.p.ideas;
  const ideas = ideaList.length;
  const open = ideaList.filter((i) => !i.claim && !isCardIdea(i));
  // Pictures: what you got them, or your ideas while they still need a gift.
  const pics = buys.length ? buys.map((x) => tile(x)) : covered ? [] : open.map((i) => tile(i, "idea"));
  const thumbs = pics.length ? html`<span class="bthumbs" aria-hidden="true">${pics.slice(0, 3).map(raw)}${pics.length > 3 ? html`<span class="more">+${pics.length - 3}</span>` : nothing}</span>` : nothing;
  const what = buys.length ? buys.slice(0, 2).map((x) => x.title).join(", ") + (buys.length > 2 ? ` and ${buys.length - 2} more` : "")
    : planned ? plannedCards(c.p, c.o).map((i) => i.title).join(", ")
    : [budget != null ? `${money(budget)} to spend` : "", ideas ? plural(ideas, "idea", "ideas") : !budget ? "Nothing yet" : ""].filter(Boolean).join(" · ");
  const when = perPerson(view) && !c.h ? `${view === "dates" ? `${lifeName(o)}, ` : ""}${occDay(o)}, ${inDays(o)} · ` : "";
  const st = c.h ? null : rowStatus(c.p, c.o);
  const chip = st && !done ? html`<span class=${`stage b-st ${st[0]}`}>${st[1]}</span>` : nothing;
  const name = c.h ? c.h.label : html`<span class="b-nm" data-list role="link" tabindex="0" aria-label=${`${c.p.name}'s list`}>${c.p.name}</span>${raw(offAppTag(everyone().find((m) => m.id === c.p.id)))}${c.p.justMe ? html`<span class="jm-tag">${raw(LOCK)} ${c.p.justMeShared ? "Household" : "Just you"}</span>` : nothing}`;
  const face = c.h ? raw(tileAvatar(c.h.label, `h:${c.h.id}`)) : html`<span class="b-face" data-list aria-hidden="true">${raw(avatar(c.p.name, c.p.id))}</span>`;
  const check = c.h ? html`<span class=${`done-tog brow-check${done ? " on" : ""}`} aria-hidden="true">${raw(CHECK)}</span>`
    : html`<span class=${`done-tog brow-check${done ? " on" : ""}`} role="button" tabindex="0" data-done aria-pressed=${String(done)} aria-label=${`Done shopping for ${c.p.name}`}>${raw(CHECK)}</span>`;
  const per = c.h && o.split ? o.people || {} : null;
  const kids = c.h ? html`<span class="brow-kids">${c.members.map((m) => {
    const pp = per?.[m.p.id];
    const sub = pp?.budget_cents != null ? `${money(pp.spent_cents || 0)} of ${money(pp.budget_cents)}` : m.o.purchases.length ? "Has a gift" : "";
    return html`<span class=${`kid${m.o.done ? " on" : ""}`} role="button" tabindex="0" data-done-m=${m.p.id} aria-pressed=${String(!!m.o.done)} aria-label=${`Done shopping for ${m.p.name}`}><span class="kid-check">${raw(CHECK_SM)}</span><span class="kid-name">${m.p.name}</span>${sub ? html`<small>${sub}</small>` : nothing}</span>`;
  })}</span>` : nothing;
  const key = cardKey(c);
  const isOpen = !c.h && openRowKey === key;
  const meter = budget != null ? html`<span class=${`meter brow-meter${over ? " over" : ""}${planned ? " plan-meter" : ""}`}><i style=${`width:${over && !planned ? 100 : pct}%`}></i>${ppct ? html`<b style=${`width:${ppct}%`}></b>` : nothing}</span>` : nothing;
  const right = !c.h && !covered ? html`<button class="sbtn b-add" type="button" data-add aria-label=${`Add a gift for ${c.p.name}`}>${raw(PLUS)} Gift</button>` : amount;
  return html`<div class=${`brow${done ? " is-done" : ""}${isOpen ? " is-open" : ""} slide`} style=${`animation-delay:${Math.min(n, 10) * 0.035}s`} role="button" tabindex="0" data-card=${key} aria-expanded=${c.h ? nothing : String(isOpen)} aria-label=${c.h ? `${c.h.label}: budget` : `${c.p.name}: show gifts`}>
    ${check}${face}
    <span class="brow-who"><span class="b-line"><strong>${name}</strong>${chip}</span><small>${when}${done && !c.h ? html`<span class="done-txt">${doneLabel(o)}</span> · ` : nothing}${what}</small>
      ${done ? nothing : thumbs}${kids}${meter}</span>
    ${right}</div>${c.h ? nothing : html`<div class="brow-more" data-more=${key} ?hidden=${!isOpen}></div>`}`;
}
// Under an open row: the same gift rows as To do (without the name, it's their row), gift cards still to buy with
// Bought, and links to add a gift or see their list. Returns { html, gifts, plans } for wireGiftCards.
function rowGifts(c) {
  const { p, o } = c;
  const gifts = [], plans = [];
  const g = o.purchases.map((x) => boughtRow(gifts, { x, p, o }, { forWho: false }));
  const pl = plannedCards(p, o).map((i) => planCard(plans, { i, p, o }, { forWho: false }));
  const empty = !g.length && !pl.length ? html`<p class="subtle bm-empty">Nothing yet for ${p.name}${xmasOnly(o) ? " this Christmas" : ""}.</p>` : nothing;
  return { gifts, plans, tpl: html`${g}${pl}${empty}<div class="bm-foot"><button class="linkbtn" type="button" data-gadd>${raw(PLUS)} Add a gift</button><button class="linkbtn" type="button" data-glist>${p.name}'s list ›</button></div>` };
}

function wireBudgetRow(el, c, t, view, v) {
  if (!el || !c) return;
  // A household's row opens the household's budget sheet, with each person's list linked at the top.
  // A person's row opens their gifts underneath (one row at a time); their name or face opens their page.
  const more = el.nextElementSibling?.matches?.(".brow-more") ? el.nextElementSibling : null;
  const toList = () => setTab("family", c.p.id);
  const open = () => {
    if (c.h) return openHhSheet(c);
    const on = openRowKey !== cardKey(c);
    v?.querySelectorAll(".brow.is-open").forEach((r) => { if (r !== el) { r.classList.remove("is-open"); r.setAttribute("aria-expanded", "false"); const m = r.nextElementSibling; if (m?.matches(".brow-more")) foldAnimate(m, false); } });
    openRowKey = on ? cardKey(c) : null;
    el.classList.toggle("is-open", on);
    el.setAttribute("aria-expanded", String(on));
    if (more) foldAnimate(more, on);
    buzz();
  };
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-done], [data-done-m], a, [data-add]")) return;
    if (e.target.closest("[data-list]")) return toList();
    open();
  });
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.matches("[data-list]")) { e.preventDefault(); return toList(); }
    if (e.target === el) { e.preventDefault(); open(); }
  });
  el.querySelector("[data-add]")?.addEventListener("click", (e) => { e.stopPropagation(); editIdea(null, c.p.id, { purchase: true, view }); });
  if (!c.h) wireDone(el, () => toggleDone(t, [{ p: c.p, o: c.o }], c.p.name));
  el.querySelectorAll("[data-done-m]").forEach((k) => {
    const m = c.members.find((x) => x.p.id === k.dataset.doneM);
    const go = (e) => { e.preventDefault(); e.stopPropagation(); setDoneTap(k); toggleDone(t, [m], m.p.name); };
    k.addEventListener("click", go);
    k.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") go(e); });
  });
  if (!more) return;
  const redraw = () => { $("#view").classList.add("still"); renderPeopleTab(t, v); };
  const rg = rowGifts(c);
  show(more, rg.tpl);
  wireGiftCards(more, rg.gifts, rg.plans, redraw);
  $("[data-gadd]", more).onclick = () => editIdea(null, c.p.id, { purchase: true, view });
  $("[data-glist]", more).onclick = toList;
}

// The money block at the top of someone's sheet: what's left (or spent), "$40 of $100 · Christmas 2026", a meter,
// and one Edit button for the budget (a household's sheet has its Split per person switch in there too).
// The budget's edit button: just a pencil (a plus when there's no budget yet), named for screen readers.
// Budget sheets are lit-html templates: names and labels are escaped by them.
const budgetBtn = (has) => { const l = has ? "Edit budget" : "Add budget"; return html`<button class="iconbtn bs-edit" type="button" id="bsEdit" aria-label=${l} title=${l}>${raw(has ? PENCIL : PLUS)}</button>`; };
// A sheet's Bought and Ideas sections, each with a quiet "+ Add" beside its heading. extra: a template or nothing.
const sheetLists = (nBuys, ideas, extra = nothing, ideaFor = null) => html`
    <div class="label occ-label bs-label"><span>Bought${nBuys ? html`<span class="chip-n">${nBuys}</span>` : nothing}</span><button class="linkbtn" type="button" id="bsBought" aria-label="I bought a gift">${raw(PLUS)} Add</button></div>
    ${nBuys ? bsGifts : extra !== nothing ? nothing : html`<p class="subtle">Nothing yet.</p>`}${extra}
    <div class="label occ-label bs-label"><span>Ideas${ideas.length ? html`<span class="chip-n">${ideas.length}</span>` : nothing}</span><button class="linkbtn" type="button" id="bsIdea" aria-label="Add a gift idea">${raw(PLUS)} Add</button></div>
    ${ideas.length ? html`<div class="stack">${ideas.map((i) => ideaRow(i, ideaFor?.(i)))}</div>` : html`<p class="subtle">No ideas yet.</p>`}`;
// A small "See full profile" link in a sheet's top right, next to the close button (one person), or avatar chips
// for everyone in a household. Hidden when you're already on that person's page.
const sheetPeople = (people, label) => {
  if (people.length === 1) {
    const p = people[0];
    if (p.id === state.person && !p.justMe) return nothing;
    return html`<button class="linkbtn bs-profile" type="button" data-open=${p.id}>${label ? label(p) : "See full profile"}${raw(CHEV)}</button>`;
  }
  return html`<div class="still-need bs-people">${people.map((p) =>
    html`<button class="chip" type="button" data-open=${p.id}>${raw(avatar(p.name, p.id, "sm"))}${label ? label(p) : p.name}${raw(CHEV)}</button>`)}</div>`;
};
function sheetMoney(o, label) {
  const budget = o.budget_cents;
  const over = budget != null && o.spent_cents > budget;
  const pct = budget ? Math.min(100, Math.round((o.spent_cents / budget) * 100)) : 100;
  const big = budget == null ? `${money(o.spent_cents)} spent` : over ? `${money(o.spent_cents - budget)} over` : `${money(budget - o.spent_cents)} left`;
  return html`<div class="bs-money"><div class="bs-money-top"><span class="bs-money-t"><b class=${over ? "over" : ""}>${big}</b>
      <small>${budget != null ? `${money(o.spent_cents)} of ${money(budget)} · ` : "No budget · "}${label}</small></span>
      ${budgetBtn(budget != null)}</div>
    ${budget != null ? html`<span class=${`meter${over ? " over" : ""}`}><i style=${`width:${over ? 100 : pct}%`}></i></span>` : nothing}</div>`;
}
// The Bought list on a budget sheet: the same gift rows as To do and People. rows: [{ x, p, o, forLine }].
// Painted into the sheet's #bsGifts box and redrawn there after a one-tap step.
function sheetGifts(el, rows) {
  const box = $("#bsGifts", el);
  if (!box) return;
  const gifts = [];
  show(box, rows.map((r) => boughtRow(gifts, r, { forWho: !!r.forLine, forLine: r.forLine ? html`<span class="td-for">${r.forLine}</span>` : "" })));
  wireGiftCards(box, gifts, [], () => sheetGifts(el, rows));
}
// Past gifts (History) sit in a stack like the Ideas section.
const bsGifts = html`<div class="bs-gifts" id="bsGifts"></div>`;

// Someone's details from Budget: what you got them, your ideas, and the budget.
// Someone's budget sheet from their page: their household's sheet (picked to them) when the household shares one
// Christmas budget, else their own.
export function openBudgetFor(t, p, o) {
  const view = viewOf(o);
  const c = view === "christmas" && hhOf(o) ? budgetCards(t, view).find((x) => x.h && x.members.some((m) => m.p.id === p.id)) : null;
  if (c) openHhSheet(c, p.id); else openPersonSheet(p, o, view);
}
function openPersonSheet(p, o, view) {
  const forWhat = xmasOnly(o) ? `Christmas ${occParts(o)[0]}` : `${occName(o)} · ${occDay(o)}`;
  openSheet(html`<h3>${p.name}${raw(lockTip(budgetPrivacy(p)))}</h3>
    ${sheetPeople([p], p.justMe ? () => "Who sees them" : undefined)}
    ${sheetMoney(o, forWhat)}
    ${sheetLists(o.purchases.length, p.ideas)}
    <div id="bsHist"></div>`, (el) => {
    paintSheetHistory($("#bsHist", el), [p]);
    sheetGifts(el, o.purchases.map((x) => ({ x, p, o })));
    wireIdeaRows(el, p.ideas);
    $("#bsBought", el).onclick = () => editIdea(null, p.id, { purchase: true, view });
    $("#bsIdea", el).onclick = () => addThing(p.id, { idea: true });
    $("[data-open]", el)?.addEventListener("click", () => { if (p.justMe) openJustMe(p); else { closeSheet(); setTab("family", p.id); } });
    $("#bsEdit", el).onclick = () => editBudget(p, o);
  });
}

// A household's Christmas from Budget: c = { h, o, members: [{ p, o }] }. A picker in the heading switches between
// everyone together (the household's budget, every gift labeled by who it's for) and each person on their own (the
// same sheet as a single person: their share of the budget, what you got them, their ideas).
export function openHhSheet(c, who = "all") {
  const { h, o, members } = c;
  const ids = members.map((m) => m.p.id);
  const year = `Christmas ${occParts(o)[0]}`;
  const one = members.find((m) => m.p.id === who);
  const per = o.split ? o.people || {} : null;
  const pick = html`<label class="hh-pick"><span class="hh-pick-t" aria-hidden="true">${one ? one.p.name : members.length === 2 ? "Both" : "Everyone"}</span><select id="hhPick" aria-label="Whose budget">
      <option value="all" ?selected=${!one}>${members.length === 2 ? "Both" : "Everyone"}</option>
      ${members.map((m) => html`<option value=${m.p.id} ?selected=${one === m}>${m.p.name}</option>`)}</select>${raw(CHEV_D)}</label>`;
  const wire = (el, buys, ideas, after) => {
    $("#hhPick", el).onchange = (e) => { buzz(); openHhSheet(c, e.target.value); };
    sheetGifts(el, buys.map(({ x, m, forLine }) => ({ x, p: m.p, o: m.o, forLine })));
    wireIdeaRows(el, ideas);
    $("#bsEdit", el).onclick = () => editBudget(members[0].p, o, members);
    after();
  };
  if (one) {
    // One person: their own amount when split, else an even share of the household's budget against only their gifts.
    const { p, o: mo } = one;
    const pp = per?.[p.id];
    const share = per ? { budget_cents: pp?.budget_cents ?? null, spent_cents: pp?.spent_cents || 0 }
      : { budget_cents: o.budget_cents == null ? null : Math.round(o.budget_cents / members.length), spent_cents: mo.own_spent_cents ?? 0 };
    const buys = mo.purchases.map((x) => ({ x, m: one, forLine: forWho(x, ids) ? `For ${forWho(x, ids)}` : "" }));
    const note = !per && o.budget_cents != null ? html`<p class="subtle bs-split">Even share of ${money(o.budget_cents)} for ${h.label}</p>` : nothing;
    openSheet(html`<h3>${pick}${raw(lockTip(budgetPrivacy(p)))}</h3>
      ${sheetPeople([p])}
      ${sheetMoney(share, year)}${note}
      ${sheetLists(buys.length, p.ideas)}
      <div id="bsHist"></div>`, (el) => wire(el, buys, p.ideas, () => {
      paintSheetHistory($("#bsHist", el), [p]);
      $("#bsBought", el).onclick = () => editIdea(null, p.id, { purchase: true, view: "christmas" });
      $("#bsIdea", el).onclick = () => addThing(p.id, { idea: true });
      $("[data-open]", el)?.addEventListener("click", () => { closeSheet(); setTab("family", p.id); });
    }));
    return;
  }
  const buys = dedupeBuys(members.flatMap((m) => m.o.purchases.map((x) => ({ x, m })))).map((b) => ({ ...b, forLine: `For ${forWho(b.x, ids) || b.m.p.name}` }));
  const ideas = [...new Map(members.flatMap((m) => m.p.ideas).map((i) => [i.id, i])).values()];
  const ideaFor = (i) => members.find((m) => m.p.id === i.subject_id)?.p.name;
  openSheet(html`<h3>${pick}${raw(lockTip(budgetPrivacy(members[0].p).replace(` ${members[0].p.name} never sees it.`, " They never see it.")))}</h3>
    ${sheetPeople(members.map((m) => m.p))}
    ${sheetMoney(o, `${h.label} · ${year}`)}
    ${per ? html`<p class="subtle bs-split">${members.map((m) => `${m.p.name} ${money(per[m.p.id]?.spent_cents || 0)}${per[m.p.id]?.budget_cents != null ? ` of ${money(per[m.p.id].budget_cents)}` : ""}`).join(" · ")}</p>` : nothing}
    ${sheetLists(buys.length, ideas,
      o.unseen ? html`<p class="subtle unseen-line">${plural(o.unseen.count, "gift", "gifts")} for someone in their household you're not in a circle with · ${money(o.unseen.cents)}</p>` : nothing, ideaFor)}
    <div id="bsHist"></div>`, (el) => wire(el, buys, ideas, () => {
    paintSheetHistory($("#bsHist", el), members.map((m) => m.p));
    $("#bsBought", el).onclick = () => editIdea(null, null, { purchase: true, view: "christmas" });
    el.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { closeSheet(); setTab("family", b.dataset.open); }));
    $("#bsIdea", el).onclick = () => addThing(null, { idea: true });
  }));
}

// Set budgets: everyone in this view on one sheet, with last year's budget and what you gave them as a hint.
// Only what you change is saved. Never required: Budget works fine with no budgets at all.
// The x on a row means you're not shopping for them (the same switch as "Who I'm buying for": they come off the
// totals, "Still to shop" and the gift reminders until you add them back). They wait in "Not shopping for" at the
// bottom. `draft` keeps amounts typed but not saved yet when the sheet repaints after an x or Add back.
async function openSetBudgets(t, view, draft = new Map(), changed = { any: false }) {
  const cards = budgetCards(t, view).filter((c) => !cardDone(c) || c.o.budget_cents != null);
  // One line per amount: a person, a household with one budget, or each person in a split household.
  const lines = cards.flatMap((c) => {
    if (c.h && c.o.split) return c.members.map((m) => ({ id: m.p.id, name: m.p.name, face: avatar(m.p.name, m.p.id, "sm"), sub: c.h.label, code: c.o.code, target: `m:${m.p.id}`,
      was: c.o.people?.[m.p.id]?.budget_cents ?? null, last: c.o.people?.[m.p.id]?.last_budget_cents ?? null, gaveIds: [m.p.id] }));
    if (c.h) return [{ id: c.members[0].p.id, name: c.h.label, face: tileAvatar(c.h.label, `h:${c.h.id}`, "sm"), sub: "One budget for all of them", code: c.o.code, target: `h:${c.h.id}`,
      was: c.o.budget_cents ?? null, last: c.o.last_budget_cents ?? null, gaveIds: c.members.map((m) => m.p.id) }];
    return [{ id: c.p.id, name: c.p.name, face: avatar(c.p.name, c.p.id, "sm"), sub: perPerson(view) ? `${view === "dates" ? `${lifeName(c.o)}, ` : ""}${occDay(c.o)}, ${inDays(c.o)}` : "", code: c.o.code, target: `m:${c.p.id}`,
      was: c.o.budget_cents ?? null, last: c.o.last_budget_cents ?? null, gaveIds: [c.p.id] }];
  });
  // Not shopping for: a whole household you left out as one row, everyone else on their own.
  const skips = new Set(t.skips || []);
  const off = [];
  for (const p of t.people.filter((x) => x.skipped)) {
    const hh = p.householdId && skips.has(`h:${p.householdId}`) ? p.householdId : null;
    if (hh && off.some((o) => o.target === `h:${hh}`)) continue;
    off.push(hh ? { target: `h:${hh}`, name: householdLabel(hh), face: tileAvatar(householdLabel(hh), `h:${hh}`, "sm") }
      : { target: `m:${p.id}`, name: p.name, face: avatar(p.name, p.id, "sm") });
  }
  if (!lines.length && !off.length) return toast("Nobody to set a budget for yet");
  const anyLast = lines.some((l) => l.last != null);
  const toC = (s) => (String(s).trim() === "" ? null : Math.round(parseFloat(String(s).replace(/[$,\s]/g, "")) * 100));
  const shared = sharedNames();
  const dkey = (l) => `${l.target}:${l.code}`;
  // l.face / o.face: the app's own avatar markup (avatar() escapes the name).
  openSheet(html`<h3>Set budgets${raw(lockTip(shared.length ? `Shared with ${peopleNames(shared)}. The people they're for never see them.` : "Only you see these."))}</h3>
    <p class="sheet-note">${view === "birthday" ? "Upcoming birthdays" : view === "dates" ? "Upcoming special days" : viewLabel(t, view)}. Fill in any you like and leave the rest blank.${anyLast ? " Last year's are in grey." : ""}</p>
    ${anyLast ? html`<p class="hint sb-last"><button class="linkbtn" type="button" id="sbLast">Use last year's budgets</button></p>` : nothing}
    <form id="sbForm" autocomplete="off"><div class="err" hidden></div>
      ${lines.map((l, k) => html`<div class="sb-row">${raw(l.face)}<label class="sb-who" for=${`sbIn${k}`}><strong>${l.name}</strong><small data-hint=${k}>${[l.sub, l.last != null ? `Last year ${money(l.last)}` : ""].filter(Boolean).join(" · ")}</small></label>
        <span class="input money-in"><span>$</span><input id=${`sbIn${k}`} data-k=${k} inputmode="decimal" .value=${String(draft.has(dkey(l)) ? draft.get(dkey(l)) : priceIn(l.was))} placeholder=${l.last != null ? priceIn(l.last) : ""} aria-label=${`Budget for ${l.name}`}></span>
        <button class="iconbtn sb-x" type="button" data-x=${k} aria-label=${`Not shopping for ${l.name}`} title="Not shopping for them">${raw(CLEAR_I)}</button></div>`)}
      ${lines.length ? html`<p class="split-total">Total <b id="sbSum">${money(0)}</b></p>` : nothing}
      ${off.length ? html`<div class="sb-off"><div class="label">Not shopping for</div>
        ${off.map((o, k) => html`<div class="sb-row is-off">${raw(o.face)}<span class="sb-who"><strong>${o.name}</strong></span>
          <button class="btn small" type="button" data-back=${k}>Add back</button></div>`)}</div>` : nothing}
      ${lines.length ? html`<div class="actions sticky"><button class="btn primary wide" type="submit">Save</button></div>` : nothing}
    </form>`, (el) => {
    const inputs = [...el.querySelectorAll("[data-k]")];
    const upd = () => { const sum = $("#sbSum", el); if (sum) sum.textContent = money(inputs.reduce((n, i) => n + (toC(i.value) || 0), 0)); };
    inputs.forEach((i) => (i.oninput = upd));
    upd();
    if (!changed.wired) {
      changed.wired = true;
      sheet.addEventListener("close", () => { if (changed.any) { state.lastLeft = null; render().catch(() => {}); } }, { once: true });
    }
    // Leave someone out (x) or add them back, then repaint the sheet with what you'd typed so far.
    const keep = () => { for (const i of inputs) { const l = lines[+i.dataset.k]; if (toC(i.value) !== l.was) draft.set(dkey(l), i.value); } };
    const setSkip = async (target, skip) => {
      const own = target === `h:${state.me.household?.id}` || (state.me.household?.members || []).some((m) => target === `m:${m.id}`);
      await api("budget/skip", { target, skip, both: (t.sharedWith || []).length > 0 && !own });
      skip ? skips.add(target) : skips.delete(target);
      t.skips = [...skips];
      for (const p of t.people) p.skipped = skips.has(`m:${p.id}`) || (!!p.householdId && skips.has(`h:${p.householdId}`));
      changed.any = true;
      buzz();
      keep();
      openSetBudgets(t, view, draft, changed);
    };
    el.querySelectorAll("[data-x]").forEach((b) => (b.onclick = async () => {
      const l = lines[+b.dataset.x];
      const mates = (t.sharedWith || []).map((x) => x.name);
      if (!(await ask(`Not shopping for ${l.name}? They come off your budget totals and gift reminders${mates.length ? ` for you and ${peopleNames(mates)}` : ""}. Gifts and ideas you already have stay, and you can add them back here anytime.`, { yes: "Not shopping", danger: true }))) return;
      b.disabled = true;
      try { await setSkip(l.target, true); } catch (e) { b.disabled = false; oops(e); }
    }));
    el.querySelectorAll("[data-back]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await setSkip(off[+b.dataset.back].target, false); } catch (e) { b.disabled = false; oops(e); }
    }));
    $("#sbLast", el)?.addEventListener("click", () => {
      let n = 0;
      for (const i of inputs) { const l = lines[+i.dataset.k]; if (i.value.trim() === "" && l.last != null) { i.value = priceIn(l.last); n++; } }
      upd(); buzz();
      if (!n) toast("Those all have a budget already");
    });
    // What you gave each of them last year, from gift history, once it loads.
    const lastCode = (code) => code - 10000;
    api("history").then(({ gifts }) => {
      if (!el.isConnected) return;
      lines.forEach((l, k) => {
        const gave = gifts.filter((g) => g.season === lastCode(l.code) && l.gaveIds.includes(g.subjectId)).reduce((n, g) => n + (g.spent_cents || 0), 0);
        const hint = $(`[data-hint="${k}"]`, el);
        if (gave && hint) hint.textContent = [l.sub, l.last != null ? `Last year ${money(l.last)}` : "", `gave ${money(gave)}`].filter(Boolean).join(" · ");
      });
    }).catch(() => {});
    wireForm($("#sbForm", el), async () => {
      let saved = 0;
      for (const i of inputs) {
        const l = lines[+i.dataset.k];
        if (toC(i.value) === l.was) continue;
        if (i.value.trim() !== "" && !(toC(i.value) >= 0)) throw new Error(`Check the amount for ${l.name}.`);
        if (!(await saveBudget(l.id, i.value.trim(), l.code, l.was))) { render(); return; }
        saved++;
      }
      closeSheet();
      if (saved) { toast(saved === 1 ? "Budget saved" : `${saved} budgets saved`); state.lastLeft = null; render(); }
    });
  });
}

// People only you shop for (Budget > People): a name, and whether your household sees them too.
export const afterJustMe = async (msg) => { closeSheet(); toast(msg); await refreshMe(); state.lastLeft = null; render().catch(() => {}); };
export const addJustMe = () => addManaged("", { see: "me" });
export function openJustMe(p) {
  const jm = justMePeople().find((x) => x.id === p.id) || { mine: p.justMeMine, shared: p.justMeShared };
  const hh = state.me?.household;
  openSheet(html`<h3>${p.name}</h3>
    <p class="subtle">${jm.shared ? "Only your household sees them. Nobody in your circles does." : "Only you see them. Nobody in your circles or household does."}</p>
    ${jm.mine ? html`${hh ? raw(swRow("jmShare", "Share with my household", "They can budget and buy for them too", !!jm.shared)) : nothing}
      ${state.groups.length ? html`<button class="btn wide" type="button" id="jmCircle" style="margin-top:14px">Put ${p.name} in a circle</button>
        <p class="subtle" style="margin-top:4px">Everyone there would see their list and could buy for them. Their budget, ideas and purchases stay.</p>` : nothing}
      <button class="btn wide quiet danger" type="button" id="jmDel" style="margin-top:14px">Remove ${p.name}</button>`
      : html`<p class="subtle">Someone in your household added them, so only they can change this.</p>`}`, (el) => {
    $("#jmShare", el)?.addEventListener("click", async (e) => {
      const btn = e.currentTarget, on = btn.getAttribute("aria-checked") !== "true";
      btn.disabled = true;
      try { await api("justme/share", { memberId: p.id, on }); await afterJustMe(on ? `Your household can see ${p.name} now` : `${p.name} is just yours now`); }
      catch (err) { oops(err); btn.disabled = false; }
    });
    $("#jmCircle", el)?.addEventListener("click", () => {
      const one = state.groups.length === 1;
      openSheet(html`<h3>Put ${p.name} in a circle</h3>
        <p class="subtle">Everyone in the circles you pick sees ${p.name}'s list and can buy for them. You'll add their wishes, and can invite them later.</p>
        <form id="jmCForm" autocomplete="off"><div class="err" hidden></div>
          ${state.groups.map((g) => html`<label class="check"><span>${g.name}</span><input type="checkbox" name=${`g:${g.id}`} ?checked=${one}></label>`)}
          <button class="btn primary wide" type="submit" style="margin-top:12px">Put them in</button></form>`, (el2) => {
        wireForm($("#jmCForm", el2), async (d) => {
          const groupIds = state.groups.filter((g) => d[`g:${g.id}`]).map((g) => g.id);
          if (!groupIds.length) throw new Error("Pick at least one circle.");
          await api("justme/circles", { memberId: p.id, groupIds });
          closeSheet();
          toast(`${p.name} is in ${groupIds.map(groupName).join(" and ")} now`);
          await refreshMe();
          state.stale = true;
          setTab("family", p.id);
        });
      });
    });
    $("#jmDel", el)?.addEventListener("click", async () => {
      if (!(await ask(`Remove ${p.name}? Their budget, ideas and purchases go too.`, { yes: "Remove", danger: true }))) return;
      try { await api("justme/remove", { memberId: p.id }); await afterJustMe(`${p.name} is removed`); }
      catch (err) { oops(err); }
    });
  });
}

// "Shop with a partner?" on Budget: once, for someone with no household and nobody asked yet, with people to plan for.
const PARTNER_KEY = "hints-partner-card";
function partnerCardDue() {
  if (state.me?.household || hhAsks(null).length || (state.me?.householdInvites || []).length) return false;
  if (!others().some((m) => !m.managedBy)) return false;
  try { return !localStorage.getItem(PARTNER_KEY); } catch { return false; }
}

// Who's in your budget: switch off a household or one person you've agreed not to exchange gifts with. Only for
// you; they drop off the People tab, the totals and the gift reminders. Purchases and ideas for them stay.
// `after` runs when the sheet closes with changes (Budget re-renders itself; Circles passes its own).
export function openBudgetWho(t, after = () => { state.lastLeft = null; renderTracker().catch(() => {}); }) {
  const skips = new Set(t.skips || []);
  const byHh = new Map(), loose = [];
  for (const p of t.people) p.householdId ? byHh.set(p.householdId, [...(byHh.get(p.householdId) || []), p]) : loose.push(p);
  // A switch row. `style` is null, "in" (indented under its household) or "off" (indented, greyed out).
  const sw = (target, label, on, style = null, inHh = "") => html`<label class="check" style=${style ? `margin-left:18px${style === "off" ? ";opacity:.5" : ""}` : nothing}><span>${label}</span><input type="checkbox" data-skip=${target} data-hh=${inHh || nothing} ?checked=${on} ?disabled=${style === "off"}></label>`;
  // Name with avatar. Inside a household section the header already says which household, so no tag there.
  const who = (p, tag) => html`<span style="display:flex;align-items:center;gap:10px">${raw(avatar(p.name, p.id, "sm"))}<span>${p.name}${tag ? raw(dupeHtml(everyone().find((x) => x.id === p.id))) : nothing}</span></span>`;
  const person = (p, hhOff) => sw(`m:${p.id}`, who(p), !hhOff && !skips.has(`m:${p.id}`), hhOff ? "off" : "in", p.householdId);
  // In a household, a change applies to all of you by default (so you agree who you're buying for).
  const mates = t.sharedWith || [];
  let both = mates.length > 0;
  openSheet(html`<h3>Who I'm buying for</h3>
    <p class="subtle">Turn off anyone you've agreed not to exchange gifts with. They come off the budget and gift reminders.${mates.length ? "" : " Only you see this."}</p>
    ${mates.length ? html`<div id="whoFor" style="margin:4px 0 6px">${raw(seg("Changes are for", [["both", mates.length > 1 ? "All of us" : `Me and ${esc(mates[0].name)}`], ["me", "Just me"]], "both", "two"))}</div>` : nothing}
    <div id="whoList">${[...byHh].map(([hh, ppl]) => {
      const off = skips.has(`h:${hh}`);
      return html`<div class="label" style="margin-top:14px">${householdLabel(hh)}</div>
        ${ppl.length > 1 ? sw(`h:${hh}`, "Whole household", !off) : nothing}
        ${ppl.map((p) => (ppl.length > 1 ? person(p, off) : sw(`m:${p.id}`, who(p), !off && !skips.has(`m:${p.id}`))))}`;
    })}
    ${loose.length ? html`<div class="label" style="margin-top:14px">${byHh.size ? "Not in a household" : "People"}</div>
      ${loose.map((p) => sw(`m:${p.id}`, who(p, true), !skips.has(`m:${p.id}`)))}` : nothing}</div>
    <button class="btn primary wide" type="button" id="whoDone" style="margin-top:8px">Done</button>`, (el) => {
    let changed = false;
    $("#whoDone", el).onclick = () => closeSheet();
    if ($("#whoFor .seg", el)) wireSeg($("#whoFor .seg", el), (v) => { both = v === "both"; buzz(); });
    // Turning a household off greys out its people (they're all off); turning it back on restores their own switches.
    const syncHh = (hh) => el.querySelectorAll(`[data-hh="${CSS.escape(hh)}"]`).forEach((x) => {
      const off = skips.has(`h:${hh}`);
      x.checked = !off && !skips.has(x.dataset.skip);
      x.disabled = off;
      x.closest(".check").style.opacity = off ? ".5" : "";
    });
    sheet.addEventListener("close", () => { if (changed) after(); }, { once: true });
    el.querySelectorAll("[data-skip]").forEach((box) => (box.onchange = async () => {
      const target = box.dataset.skip;
      const skip = !box.checked;
      box.disabled = true;
      try {
        // Someone in your own household: that's only ever about you.
        const own = target === `h:${state.me.household?.id}` || (state.me.household?.members || []).some((m) => target === `m:${m.id}`);
        await api("budget/skip", { target, skip, both: both && !own });
        skip ? skips.add(target) : skips.delete(target);
        t.skips = [...skips];
        changed = true;
        buzz();
      } catch (e) { box.checked = !box.checked; oops(e); }
      box.disabled = false;
      if (target.startsWith("h:")) syncHh(target.slice(2));
    }));
  });
}

// ---------- one gift row, everywhere ----------
// A bought gift looks the same wherever it shows (To do, a person's open row on People, the budget sheets): its photo
// (or the day it's due), its name, then who it's for, where it is, what it cost, where it's hidden and who got it;
// on the right, its next step (or the wrapping tick on To do's checklist). Tapping it opens the gift's own card
// (editPurchase), the one place to change it. A gift card you still have to buy is the same row with Planned and
// a Bought button; tapping it opens the idea.
// b: { x, p, o }. opts: tick (wrapping checklist), forWho (show who it's for; off where the person is obvious),
// occ (the occasion, when gifts for more than one are listed), by (who bought it, in a household), still (no slide).
// A lit-html template: gift titles, names and where it's hidden are escaped by it.
function boughtRow(list, b, { tick = false, forWho = true, occ = "", by = false, still = true, forLine = "" } = {}) {
  const k = list.push(b) - 1;
  const { x, p } = b;
  const n = stageAt(x.status), lateX = isLate(x);
  const dateBadge = onTheWay(n) && x.arrivesOn && !lateX ? (() => { const [y, m, d] = x.arrivesOn.split("-").map(Number); const dt = new Date(y, m - 1, d);
    return html`<span class="td-date" aria-hidden="true"><small>${dt.toLocaleDateString(undefined, { weekday: "short" })}</small><b>${d}</b></span>`; })() : raw(tile(x));
  const cost = x.total_cents ?? x.spent_cents;
  const sub = [
    forLine || (forWho ? html`<span class="td-for">${raw(avatar(p.name, p.id, "xs"))}${p.name}</span>` : ""),
    occ || "",
    lateX ? html`<span class="td-late">${arriveLine(x)}</span>` : html`<span class=${`stage s${n}`}>${stageName(x, n)}</span>`,
    cost ? html`<span class="td-cost">${estMoney(x, cost)}</span>` : "",
    n >= HERE && x.stash ? html`<span class="td-spot">${raw(PIN)} ${x.stash}</span>` : "",
    by ? html`<span class="td-by">by ${x.mine === false ? x.buyerName : "you"}</span>` : x.mine === false ? html`<span class="td-by">${x.buyerName} got it</span>` : "",
  ].filter(Boolean);
  const done = n >= WRAPPED;
  const nb = tick ? html`<button class=${`td-tick${done ? " on" : ""}`} type="button" data-wrap=${k} aria-pressed=${String(done)} aria-label=${`${x.title} ${isCardBuy(x) ? "in a card" : "wrapped"}`}>${raw(CHECK)}</button>`
    : lateX && x.trackUrl ? html`<a class="td-go" href=${x.trackUrl} target="_blank" rel="noopener" data-stop>Track</a>`
    : nextBtn(x, n) ? html`<button class="td-go" type="button" data-next=${k} aria-label=${`${x.title}: mark ${stageName(x, nextStep(x, n)).toLowerCase()}`}>${raw(CHECK)} ${nextBtn(x, n)}</button>` : nothing;
  return html`<div class=${`td-card${still ? "" : " slide"}${tick && done ? " is-wrapped" : ""}`} role="button" tabindex="0" data-tcard=${k} aria-label=${`${x.title} for ${p.name}, ${lateX ? "late" : stageName(x, n)}. Open`}>
    ${dateBadge}<span class="td-main"><span class="td-t">${x.title}${x.qty > 1 ? html` <small>×${x.qty}</small>` : nothing}</span><span class="td-s">${sub}</span></span>${nb}</div>`;
}
// A gift card you plan to buy, as the same row: Planned, its amount, and Bought.
function planCard(list, pl, { forWho = true, by = false } = {}) {
  const k = list.push(pl) - 1;
  const { i, p } = pl;
  const sub = [
    forWho ? html`<span class="td-for">${raw(avatar(p.name, p.id, "xs"))}${p.name}</span>` : "",
    html`<span class="stage plan">Planned</span>`,
    i.price_cents ? html`<span class="td-cost">${money(i.price_cents)}</span>` : "",
    by && !i.mine ? html`<span class="td-by">${i.author_name || "Your household"}'s plan</span>` : "",
  ].filter(Boolean);
  return html`<div class="td-card plan-card" role="button" tabindex="0" data-plan-open=${k} aria-label=${`${i.title} for ${p.name}, planned. Edit`}>
    ${raw(tile(i, "idea"))}<span class="td-main"><span class="td-t">${i.title}</span><span class="td-s">${sub}</span></span>
    <button class="td-go" type="button" data-plan-buy=${k} aria-label=${`Bought ${i.title} for ${p.name}`}>${raw(CHECK)} Bought</button></div>`;
}
// A wish you're thinking about, as the same row. I'll get this marks it; tapping it opens their list. When someone
// else got it first it says who, and OK clears it; when it's a group gift now, See it opens their list to chip in.
function thinkCard(i, p) {
  const note = i.taken ? `${i.taken.name} got this one` : i.group ? `${i.group} started a group gift` : "";
  const btn = i.taken ? html`<button class="td-go" type="button" data-think-clear=${i.id} aria-label=${`OK, clear ${i.title}`}>OK</button>`
    : i.group ? html`<button class="td-go" type="button" data-think-see=${i.id} aria-label=${`See ${i.title} on ${p.name}'s list`}>See it</button>`
    : html`<button class="td-go" type="button" data-think-get=${i.id} aria-label=${`I'll get this: ${i.title} for ${p.name}`}>I'll get this</button>`;
  return html`<div class=${`td-card${i.taken ? " is-wrapped" : ""}`} role="button" tabindex="0" data-think-open=${i.id} aria-label=${`${i.title} for ${p.name}, ${note || "thinking about it"}. Open their list`}>
    ${raw(tile(i))}<span class="td-main"><span class="td-t">${i.title}</span><span class="td-s"><span class="td-for">${raw(avatar(p.name, p.id, "xs"))}${p.name}</span>${note ? html`<span class="td-by">${note}</span>` : i.price_cents ? html`<span class="td-cost">${money(i.price_cents)}</span>` : nothing}</span></span>
    ${btn}</div>`;
}
function wireThinking(root, thinking) {
  const find = (id) => thinking.find(({ i }) => i.id === id);
  // Just the ones you're thinking about, or the whole list for one that's taken or a group gift now.
  const see = ({ i, p }) => (i.taken || i.group ? setTab("family", p.id) : openThinking(p.id));
  root.querySelectorAll("[data-think-open]").forEach((el) => {
    const go = () => see(find(el.dataset.thinkOpen));
    el.addEventListener("click", (e) => { if (!e.target.closest(".td-go")) go(); });
    el.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); go(); } });
  });
  root.querySelectorAll("[data-think-see]").forEach((el) => (el.onclick = () => see(find(el.dataset.thinkSee))));
  root.querySelectorAll("[data-think-clear]").forEach((el) => (el.onclick = async () => {
    el.disabled = true;
    try { await api("claim/thinking", { itemId: el.dataset.thinkClear, on: false }); buzz(); await render(); }
    catch (e) { el.disabled = false; oops(e.message); }
  }));
  root.querySelectorAll("[data-think-get]").forEach((el) => (el.onclick = async () => {
    const { i, p } = find(el.dataset.thinkGet);
    // Several wanted: how many is picked on their list.
    if (i.gift.quantity !== 1) return openThinking(p.id);
    el.disabled = true;
    await getThis("item", i, p.name, p.id);
    el.disabled = false;
  }));
}
// Wires the rows boughtRow and planCard drew into root: open, next step, wrapping tick, Bought, open the plan.
function wireGiftCards(root, gifts, plans, redraw) {
  root.querySelectorAll("[data-tcard]").forEach((el) => {
    const b = gifts[+el.dataset.tcard];
    const go = (e) => { if (e.target.closest("[data-next], [data-stop], [data-wrap]")) return; editPurchase(b.x, b.p, b.o); };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); go(e); } });
  });
  root.querySelectorAll("[data-next]").forEach((el) => (el.onclick = (e) => {
    e.stopPropagation();
    const b = gifts[+el.dataset.next];
    el.disabled = true;
    moveBuy(b.x, b.p, b.o, nextStep(b.x), { redraw }).then((ok) => { if (!ok) el.disabled = false; });
  }));
  root.querySelectorAll("[data-wrap]").forEach((el) => (el.onclick = (e) => {
    e.stopPropagation();
    const b = gifts[+el.dataset.wrap];
    el.disabled = true;
    moveBuy(b.x, b.p, b.o, stageAt(b.x.status) === WRAPPED ? HERE : WRAPPED, { redraw }).then((ok) => { if (!ok) el.disabled = false; });
  }));
  root.querySelectorAll("[data-plan-open]").forEach((el) => {
    const pl = plans[+el.dataset.planOpen];
    const go = (e) => { if (e.target.closest("[data-plan-buy]")) return; editIdea(pl.i, pl.p.id); };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); go(e); } });
  });
  root.querySelectorAll("[data-plan-buy]").forEach((el) => (el.onclick = (e) => {
    e.stopPropagation();
    const pl = plans[+el.dataset.planBuy];
    el.disabled = true;
    buyPlanned(pl.i, pl.p, pl.o).then((ok) => { if (!ok) el.disabled = false; });
  }));
}
// The gift's own card for a purchase found by kind and id in the loaded tracker (from someone's page, where the
// gift is a wish or idea rather than a purchase). Returns false when it isn't one of the loaded purchases.
function findPurchase(kind, id) {
  for (const p of state.tracker?.people || []) for (const o of p.occasions) {
    const x = o.purchases.find((y) => y.kind === kind && y.id === id && y.mine !== false);
    if (x) return { x, p, o };
  }
  return null;
}
export function openPurchase(kind, id) {
  const f = findPurchase(kind, id);
  if (f) editPurchase(f.x, f.p, f.o);
  return !!f;
}
// The step a gift you're getting is at, as the same pill To do shows ("Ordered", "Arrived"), for wish and idea cards.
export function stepPill(kind, id) {
  const f = findPurchase(kind, id);
  if (!f) return "";
  const n = stageAt(f.x.status);
  return isLate(f.x) ? `<span class="stage late">Late</span>` : `<span class="stage s${n}">${stageName(f.x, n)}</span>`;
}

const isLate = (x) => onTheWay(stageAt(x.status)) && !!x.arrivesOn && x.arrivesOn < localDay();
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// "2026-12-10" -> "Thu, Dec 10" (date-only strings read as local days, not UTC).
const dayLabel = (s, wd = true) => { if (!s) return ""; const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { ...(wd ? { weekday: "short" } : {}), month: "short", day: "numeric" }); };
const isoDay = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const arriveLine = (x) => {
  if (!x.arrivesOn) return "";
  if (isLate(x)) return `Was due ${dayLabel(x.arrivesOn, false)}`;
  const t = localDay();
  const tm = new Date(); tm.setDate(tm.getDate() + 1);
  return x.arrivesOn === t ? "Arrives today" : x.arrivesOn === isoDay(tm.toISOString()) ? "Arrives tomorrow" : `Arrives ${dayLabel(x.arrivesOn)}`;
};
// The button that moves a gift to its next step, by where it is now.
const NEXT_BTN = ["Bought", "Here", "Here", "Wrapped", "Given", ""];
const CARD_NEXT = ["Bought", "Got it", "Got it", "In a card", "Given", ""];
const nextBtn = (x, n) => (isCardBuy(x) ? CARD_NEXT : NEXT_BTN)[n];
// The step that button goes to. Bought is Ordered (a gift card is in your hands right away), then straight to here.
const nextStep = (x, n = stageAt(x.status)) => (n === TO_BUY && !isCardBuy(x) ? ORDERED : Math.max(n + 1, HERE));
// Every copy of one purchase in the loaded tracker (a gift for several people sits under each of them).
const sameBuy = (t, x) => t.people.flatMap((p) => p.occasions.flatMap((o) => o.purchases)).filter((y) => y.kind === x.kind && y.id === x.id && y.buyerId === x.buyerId && (x.kind !== "giftcard" || y.subject_id === x.subject_id));
// Move a purchase to a step: saves, updates the loaded tracker in place, redraws, and offers Undo.
async function moveBuy(x, p, o, n, { redraw, undoable = true } = {}) {
  const was = x.status || null;
  const status = STAGES[n][0];
  const justBought = was === "tobuy" && n === ORDERED;
  try {
    await api("purchase/progress", { kind: x.kind, id: x.id, subjectId: p.id, occasion: o.code, status: status || "", buyerId: x.mine === false ? x.buyerId : undefined });
  } catch (e) { oops(e); return false; }
  const t = state.tracker;
  const stamp = new Date().toISOString();
  for (const y of t ? sameBuy(t, x) : [x]) { y.status = status; y.stageAt = { ...(y.stageAt || {}), ...(status ? { [status]: stamp } : justBought ? { ordered: stamp } : {}) }; }
  x.status = status;
  buzz();
  redraw?.();
  // Bought in a store, it's here already: one more tap says so.
  if (undoable) toast(`${x.title}: ${justBought ? "Bought" : stageName(x, n)}`, async () => { await moveBuy(x, p, o, stageAt(was), { redraw, undoable: false }); }, "Undo", false,
    justBought ? { label: "I have it", fn: () => moveBuy(x, p, o, HERE, { redraw }) } : null);
  return true;
}

// To do: everything you (and your household, for a shared budget) bought for upcoming occasions, built around
// wrapping, plus the gift cards you plan to pick up at a store. The card up top is how many are wrapped. Then To buy
// (you said you'd get it; tap Bought), Gift cards to buy, Thinking about (I'll get this) (planned cards by store, with each store's total; Bought at the register), To wrap (it's here, tick
// it when it's wrapped or in its card), Not here yet (late first, tap Here when it shows up), and Wrapped and Given
// folded. Every gift is one tap from its next step (with Undo); tapping a card opens it. Hiding spots show on the
// cards but aren't a view of their own (Alexis: wrapping comes first). In a household, Mine / Everyone picks whose
// gifts show, and each gift says who bought it.
const TODO_MINE_KEY = "wishlist-todo-mine";
const todoMine = () => { try { return localStorage.getItem(TODO_MINE_KEY) === "1"; } catch { return false; } };
// Planned gift cards for To do: { i, p, o } for everyone you're buying for, each for their next occasion.
const plannedAll = (t, mineOnly = false) => t.people.filter((p) => !p.skipped).flatMap((p) => {
  const o = nextOcc(p);
  return o ? p.ideas.filter((i) => isCardIdea(i) && (!mineOnly || i.mine)).map((i) => ({ i, p, o })) : [];
});
function renderBoughtTab(t, v, allOf, still = false) {
  setHero(budgetTitle());
  const pair = (t.sharedWith || []).length > 0;
  const mineOnly = pair && todoMine();
  const buys = mineOnly ? allOf.filter((b) => b.x.mine !== false) : allOf;
  const planned = plannedAll(t, mineOnly);
  // Keep the tab's count in step after a one-tap move (the tab strip isn't redrawn).
  const tabN = document.querySelector('.ptabs [data-btab="bought"]');
  if (tabN) { const n = todoCount(t); show(tabN, html`To do${n ? html`<span class="chip-n">${n}</span>` : nothing}`); }
  const redraw = () => renderBoughtTab(t, v, allBuys(t), true);
  const at = (b) => stageAt(b.x.status);
  const late = buys.filter((b) => isLate(b.x));
  const buying = buys.filter((b) => at(b) === TO_BUY);
  const coming = buys.filter((b) => onTheWay(at(b)) && !isLate(b.x)).sort((a, b) => (a.x.arrivesOn || "9").localeCompare(b.x.arrivesOn || "9"));
  const thinking = (t.thinking || []).map((i) => ({ i, p: t.people.find((p) => p.id === i.subject_id) })).filter(({ p }) => p)
    .sort((a, b) => Number(!!a.i.taken) - Number(!!b.i.taken)); // open ones first
  const wrap = buys.filter((b) => at(b) === HERE);
  const ready = buys.filter((b) => at(b) === WRAPPED);
  const given = buys.filter((b) => at(b) === GIVEN);
  // Name the occasion on a card only when gifts for more than one are on the list.
  const occKeys = new Set(buys.map((b) => (xmasOnly(b.o) ? "x" : `${b.o.code}:${b.p.id}`)));
  const occOf = (b) => (occKeys.size > 1 ? (xmasOnly(b.o) ? "Christmas" : `${b.p.name}'s birthday`) : "");
  // The countdown is to the soonest occasion that still has a gift on its way to being given.
  const open = buys.filter((b) => at(b) < GIVEN);
  const next = (open.length ? open : buys).slice().sort((a, b) => a.o.code - b.o.code)[0];
  const gifts = [], plans = [];
  const by = pair && !mineOnly;
  const card = (b, opts = {}) => boughtRow(gifts, b, { ...opts, occ: occOf(b), by, still });
  const sec = (title, list, opts = {}) => list.length ? html`<div class="label occ-label td-sec"><span>${title}<span class="chip-n">${list.length}</span></span>${opts.small ? html`<small>${opts.small}</small>` : nothing}</div>
    ${list.map((b) => card(b, opts))}` : nothing;
  const fold = (key, title, list, opts = {}) => list.length ? html`${foldHeadTpl(`td:${key}`, title, { n: list.length, def: true })}${foldBodyTpl(`td:${key}`, list.map((b) => card(b, opts)), true)}` : nothing;
  // Gift cards to buy: grouped by store (each with its total), the same rows as every gift, with Bought.
  const stores = new Map();
  for (const pl of planned) { const k = storeOf(pl.i.title); stores.set(k, [...(stores.get(k) || []), pl]); }
  const plannedTotal = planned.reduce((n, pl) => n + (pl.i.price_cents || 0), 0);
  const toBuy = planned.length ? html`<div class="label occ-label td-sec"><span>Gift cards to buy<span class="chip-n">${planned.length}</span></span>${plannedTotal ? html`<small>${money(plannedTotal)} in all</small>` : nothing}</div>
    ${[...stores].map(([store, list]) => {
      const sum = list.reduce((n, pl) => n + (pl.i.price_cents || 0), 0);
      return html`<div class="gc-store"><b>${store}</b>${sum ? html`<span>${money(sum)}</span>` : nothing}</div>${list.map((pl) => planCard(plans, pl, { by }))}`;
    })}` : nothing;
  // Wrapped counts given too (a given gift was wrapped). Of everything you bought for what's coming up.
  const wrappedN = ready.length + given.length;
  const top = buys.length ? (() => {
    const d = daysUntil(next.o);
    const to = xmasOnly(next.o) ? "Christmas" : `${next.p.name}'s birthday`;
    const when = d <= 0 ? `${to} is today` : d === 1 ? `1 day to ${to}` : `${d} days to ${to}`;
    const pct = Math.round((wrappedN / buys.length) * 100);
    const all = wrappedN === buys.length;
    const rest = [buying.length ? `${buying.length} to buy` : "", planned.length ? `${plural(planned.length, "card", "cards")} to buy` : "", wrap.length ? `${wrap.length} to wrap` : "", late.length + coming.length ? `${late.length + coming.length} not here yet` : "", late.length ? `${late.length} late` : ""].filter(Boolean);
    return html`<div class=${`td-count${all ? " all" : ""}`}><div class="td-count-top"><b>${all ? "All wrapped" : `${wrappedN} of ${buys.length} wrapped`}</b><span>${when}</span></div>
      <span class="meter td-meter"><i style=${`width:${pct}%`}></i></span>
      ${rest.length ? html`<small class="td-rest">${rest.join(" · ")}</small>` : nothing}</div>`;
  })() : nothing;
  const whose = pair ? html`<div class="td-whose">${raw(seg("Whose gifts", [["all", "Everyone"], ["mine", "Mine"]], mineOnly ? "mine" : "all", "two"))}</div>` : nothing;
  const body = !buys.length && !planned.length && !thinking.length
    ? html`<p class="subtle g-empty">${mineOnly ? "Nothing of yours yet. Switch to Everyone to see your household's gifts." : "Nothing bought yet. When you get something, it shows up here, and you can follow it from to buy to wrapped. Gift cards you plan to buy show up here too."}</p>`
    : [
      sec("To buy", buying, { small: "Tap Bought when you've got it" }),
      toBuy,
      thinking.length ? html`<div class="label occ-label td-sec"><span>Thinking about<span class="chip-n">${thinking.length}</span></span></div>${thinking.map(({ i, p }) => thinkCard(i, p))}` : nothing,
      sec("To wrap", wrap, { tick: true, small: wrap.length ? "Tick it when it's wrapped" : "" }),
      sec("Not here yet", [...late, ...coming], { small: "Tap Here when it shows up" }),
      fold("wrapped", "Wrapped", ready),
      fold("given", "Given", given),
    ];
  show(v, html`
    ${top}
    ${whose}
    ${body}
    <button class="add soft bought-bottom" type="button" id="addPurchase">${raw(GIFT_I)} I bought a gift</button>`);
  $("#addPurchase").addEventListener("click", () => editIdea(null, null, { purchase: true, view: budgetView(t) }));
  wireFolds(v);
  const whoseSeg = $(".td-whose .seg", v);
  if (whoseSeg) wireSeg(whoseSeg, (w) => { try { w === "mine" ? localStorage.setItem(TODO_MINE_KEY, "1") : localStorage.removeItem(TODO_MINE_KEY); } catch {} buzz(); redraw(); });
  wireGiftCards(v, gifts, plans, redraw);
  wireThinking(v, thinking);
}
// The To do tab's count: gifts not wrapped or given yet, plus gift cards still to buy.
const todoCount = (t) => allBuys(t).filter((b) => stageAt(b.x.status) < WRAPPED).length + plannedAll(t).length;

// A purchase's own card: its photo, name, size and color, who it counts for and what you paid up top, then a
// timeline of where it is (tap a step to jump there, or the big button for the next one), when it should arrive,
// its tracking link and where it's hidden. Your own idea's name, size, color, note and who it's for can be changed
// right here (Change moves it to someone else, or shares it across one household); Link, photo and more opens the
// full edit sheet. Everything saves as you go.
// A housemate's purchase (shared budget): you can move it along and fill in the rest; the price, the details and
// taking it back stay with whoever bought it.
function editPurchase(x, p, o) {
  const theirs = x.mine === false;
  const own = x.kind === "idea" && x.editable && !theirs;
  // A gift card you already have (bought at a store) skips To buy, Ordered and Shipped: Bought, In a card, Given.
  const short = isCardBuy(x) && stageAt(x.status) >= HERE;
  const first = short ? HERE : TO_BUY;
  let dirty = false;
  const t0 = state.tracker;
  const forIds = x.for_ids?.length ? x.for_ids : [p.id];
  const nameOf = (id) => t0?.people.find((q) => q.id === id)?.name || personName(id) || "Someone";
  const paint = () => {
    const n = stageAt(x.status);
    const lateX = isLate(x);
    // The step it started at has the day it was marked: Ordered, unless it began as To buy or in your hands.
    const start = short ? HERE : n === TO_BUY || x.stageAt?.tobuy ? TO_BUY : ORDERED;
    const when = (k) => {
      const at = x.stageAt?.[STAGES[k][0] || "ordered"] || (k === start ? x.date : "");
      return k <= n && at ? dayLabel(isoDay(at)) : "";
    };
    const rows = STAGES.map((s, k) => {
      if (k < first) return "";
      const done = k <= n;
      const bits = [when(k)];
      if (k === SHIPPED && x.trackUrl) bits.push(`<a href="${esc(x.trackUrl)}" target="_blank" rel="noopener">Track package ›</a>`);
      if (k === HERE && onTheWay(n) && x.arrivesOn) bits.push(lateX ? `<span class="td-late">Was due ${esc(dayLabel(x.arrivesOn, false))}</span>` : `Expected ${esc(dayLabel(x.arrivesOn))}`);
      const big = k === nextStep(x, n);
      return `<div class="tl-r${done ? " done" : ""}${k === n ? " now" : ""}">
        <button class="tl-dot" type="button" data-step="${k}" aria-label="${stageName(x, k)}" aria-pressed="${done}">${done ? CHECK : ""}</button>
        <span class="tl-main"><button class="tl-name" type="button" data-step="${k}">${stageName(x, k)}</button>${bits.filter(Boolean).length ? `<small>${bits.filter(Boolean).join(" · ")}</small>` : ""}</span>
        ${big ? `<button class="td-go solid" type="button" data-step="${k}">${CHECK} ${n === TO_BUY ? "Bought" : k === HERE ? (isCardBuy(x) ? "Got it" : "It's here") : stageName(x, k)}</button>` : ""}</div>`;
    }).join("");
    $("#tlBox").innerHTML = rows;
    $("#tlBox").querySelectorAll("[data-step]").forEach((b) => (b.onclick = async () => {
      let k = +b.dataset.step;
      if (k === stageAt(x.status)) k = Math.max(first, k - 1); // tapping the current step's check takes it back one
      if (k === stageAt(x.status)) return;
      if (await moveBuy(x, p, o, k, { undoable: false })) { dirty = true; paint(); }
    }));
  };
  const chips = () => [x.size ? `Size ${x.size}` : "", x.color || ""].filter(Boolean).map((c) => html`<span class="gp-chip">${c}</span>`);
  const money0 = x.total_cents ?? x.spent_cents;
  // Which occasion it counts toward (Christmas or their birthday), for someone with both coming up. A group gift
  // goes with the occasion it was started for, and a wished gift card stays where it was given.
  // Just because is here too, with the day you'll give it.
  const occOk = !theirs && !x.chipIn && x.kind !== "giftcard";
  // tile, lockTip, avatar, occPicker and estMoney are the app's own markup (they escape what they draw).
  openSheet(html`
    <div class="gp-head">${raw(tile(x, x.kind === "idea" ? "idea" : "item"))}
      <div class="gp-ht"><h3><span id="gpTitle">${x.title}</span>${raw(lockTip(p.shared && sharedNames().length ? `Your household sees this. ${p.name} never will.` : `Only you see this. ${p.name} never will.`))}</h3>
        <span class="gp-chips" id="gpChips"></span>
        <small class="gp-from">${occLabel(p, o)} · ${theirs ? `${x.buyerName} got it` : x.from}${theirs && money0 ? ` · ${estMoney(x, money0)}` : ""}</small></div></div>
    <div class="gp-for"><span class="gp-lbl">For</span><span class="gp-whos">${forIds.map((id) => html`<span class="gp-who">${raw(avatar(nameOf(id), id, "xs"))}${nameOf(id)}</span>`)}</span>${own ? html`<button class="linkbtn" type="button" id="gpForChg">Change</button>` : nothing}</div>
    ${own ? html`<div class="gp-pick" id="gpPick" hidden></div>` : nothing}
    ${occOk ? html`<div class="gp-occ">${raw(occPicker(p.id, o.code, { justBecause: true }))}</div>` : nothing}
    <form id="buyForm" autocomplete="off" class="tl-form">
      <div class="err" hidden></div>
      ${theirs ? nothing : html`<label class="field gp-paid"><span>${isCardBuy(x) ? "Amount" : x.status === "tobuy" ? "Price" : "Price you paid"}${x.for_ids?.length > 1 ? html` <em>(split ${x.for_ids.length} ways)</em>` : nothing}</span>
        <div class="input money-in"><span>$</span><input name="paid" inputmode="decimal" value=${priceIn(x.paid_cents ?? x.list_cents)} aria-label="Price you paid"></div></label>`}
      <div class="tl" id="tlBox"></div>
      ${own ? html`<div class="gp-sec">Details</div>
        <label class="field"><span>Name</span><input class="input" name="title" maxlength="200" value=${x.title}></label>
        <div class="tl-grid"><label class="field"><span>Size</span><input class="input" name="size" maxlength="30" value=${x.size || ""} placeholder="M, 10, 32x30"></label>
          <label class="field"><span>Color</span><input class="input" name="color" maxlength="40" value=${x.color || ""} placeholder="Forest green"></label></div>
        <label class="field"><span>Note</span><textarea class="input" name="note" maxlength="1000" rows="2" placeholder="Gift receipt, where you got it" .value=${x.note || ""}></textarea></label>
        <button class="linkbtn gp-more" type="button" id="gpMore">Link, photo and more ›</button>` : x.kind === "item" ? html`<p class="subtle gp-note">From ${p.name}'s wish list, so its name, size and color are theirs.</p>` : nothing}
      <div class="gp-sec">Tracking</div>
      <div class="tl-grid">
        ${short ? nothing : html`<label class="field"><span>Arrives by</span><input class="input" type="date" name="arrivesOn" value=${x.arrivesOn || ""}></label>`}
        <label class="field"><span>Where it's hidden</span><input class="input" name="stash" maxlength="80" value=${x.stash || ""} placeholder="Hall closet"></label>
      </div>
      ${short ? nothing : html`<label class="field"><span>Tracking link</span><input class="input" type="url" inputmode="url" name="trackUrl" maxlength="2000" value=${x.trackUrl || ""} placeholder="Paste the link from your shipping email"></label>`}
      ${theirs ? html`<p class="subtle">Only ${x.buyerName} can change the price, the details or take it back.</p>` : nothing}
      <p class="tl-saved" aria-live="polite"><span hidden>${raw(CHECK)} Saved</span><small>Saves as you go</small></p>
      ${theirs ? nothing : html`<button class="add soft copy-buy" type="button" id="copyBuy">${raw(PLUS)} Got one for someone else too</button>`}
      <div class="actions sticky"><button class="btn primary wide" type="button" id="gpDone">Done</button>
        ${theirs ? nothing : html`<p class="end-link"><button class="linkbtn" type="button" id="unbuy">I'm not getting it after all</button></p>`}</div>
    </form>`, (el) => {
      // Empty when it has no size or color, so the row hides (.gp-chips:empty).
      const paintChips = () => { const box = $("#gpChips", el), c = chips(); c.length ? show(box, c) : box.replaceChildren(); };
      paintChips();
      paint();
      const form = $("#buyForm", el);
      const saved = $(".tl-saved span", el);
      const flash = () => { saved.hidden = false; clearTimeout(saved._t); saved._t = setTimeout(() => (saved.hidden = true), 1600); };
      const errEl = $(".err", form);
      const fail = (e) => { errEl.textContent = sayError(e); errEl.hidden = false; errEl.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
      const everyCopy = (apply) => { const t = state.tracker; for (const y of t ? sameBuy(t, x) : [x]) apply(y); apply(x); };
      const save = async (field, value, apply) => {
        errEl.hidden = true;
        try {
          if (field === "paid") await setPurchase(x, p, o, true, value);
          else await api("purchase/progress", { kind: x.kind, id: x.id, subjectId: p.id, occasion: o.code, [field]: value, buyerId: theirs ? x.buyerId : undefined });
          everyCopy(apply);
          dirty = true;
          flash();
          if (field === "arrivesOn") paint();
        } catch (e) { fail(e); }
      };
      // Your own idea's details: only the field you changed is sent.
      const saveDetail = async (field, value) => {
        errEl.hidden = true;
        try {
          await api("idea/details", { id: x.id, [field]: value });
          everyCopy((y) => (y[field] = value || null));
          if (field === "title") $("#gpTitle", el).textContent = value;
          paintChips();
          dirty = true;
          flash();
        } catch (e) { fail(e); }
      };
      form.addEventListener("submit", (e) => e.preventDefault());
      const on = (name, fn) => {
        const i = form.elements[name];
        if (!i) return;
        let last = i.value;
        i.addEventListener("change", () => {
          if (i.value.trim() === last.trim()) return;
          if (name === "title" && !i.value.trim()) { i.value = last; return; } // a gift always has a name
          last = i.value;
          fn(i.value.trim());
        });
      };
      on("arrivesOn", (v) => save("arrivesOn", v, (y) => (y.arrivesOn = v || null)));
      on("trackUrl", (v) => save("trackUrl", v, (y) => (y.trackUrl = v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : null)));
      on("stash", (v) => save("stash", v, (y) => (y.stash = v || null)));
      on("paid", (v) => save("paid", v, () => {}));
      for (const f of ["title", "size", "color", "note"]) on(f, (v) => saveDetail(f, v));
      // Moving it to the other occasion: the same claim, with the price you paid kept.
      const occBox = $(".gp-occ", el);
      const occMove = async () => {
        const code = String(occVal() || "");
        if (!code || code === String(o.code)) return;
        errEl.hidden = true;
        const same = (y) => String(y.code) === code;
        const to = state.tracker?.people.find((q) => q.id === p.id)?.occasions.find(same) || occasionsOf(p.id).find(same)
          || { code: Number(code), date: `${code.slice(0, 4)}-${code.slice(4, 6)}-${code.slice(6)}`, justBecause: true, kinds: ["justbecause"], name: "Just because", purchases: [] };
        if (!to) return;
        try {
          await setPurchase(x, p, to, true, form.elements.paid?.value ?? priceIn(x.paid_cents));
          o = to;
          $(".gp-from", el).textContent = `${occLabel(p, o)} · ${x.from}`;
          dirty = true;
          flash();
        } catch (e) { fail(e); }
      };
      // One at a time: tapping Just because saves its usual day, and picking another day follows it.
      let moving = Promise.resolve();
      const occVal = occBox && wireOccPicker(occBox, () => { moving = moving.then(occMove); });
      // Who it counts for: tap people to add or take them off (more than one person shares it, within one household).
      const pickBox = $("#gpPick", el);
      $("#gpForChg", el)?.addEventListener("click", () => {
        if (!pickBox.hidden) { pickBox.hidden = true; return; }
        const picked = new Set(forIds);
        const people = (state.tracker?.people || []).filter((q) => !q.skipped || picked.has(q.id));
        show(pickBox, html`<p class="subtle">Who's it for? Pick one person, or a few in one household to share it.</p>
          <div class="chips wrap">${people.map((q) => html`<button class="chip" type="button" data-for=${q.id} aria-pressed=${String(picked.has(q.id))}>${raw(avatar(q.name, q.id, "xs"))}${q.name}</button>`)}</div>
          <button class="btn primary wide" type="button" id="gpForSave">Save</button>`);
        pickBox.hidden = false;
        pickBox.querySelectorAll("[data-for]").forEach((b) => (b.onclick = () => {
          picked.has(b.dataset.for) ? picked.delete(b.dataset.for) : picked.add(b.dataset.for);
          b.setAttribute("aria-pressed", String(picked.has(b.dataset.for)));
          buzz();
        }));
        $("#gpForSave", pickBox).onclick = async (e) => {
          errEl.hidden = true;
          const btn = e.currentTarget;
          const ids = [...picked];
          if (!ids.length) return fail(new Error("Pick who it's for."));
          btn.disabled = true;
          try {
            await api("idea/details", { id: x.id, forIds: ids.includes(p.id) ? [p.id, ...ids.filter((i) => i !== p.id)] : ids });
            buzz();
            toast(`${x.title}: now for ${andList(ids.map(nameOf))}`);
            closeSheet();
            render();
          } catch (err) { btn.disabled = false; fail(err); }
        };
      });
      // The full edit sheet (link, photo, category and the rest), for your own idea.
      $("#gpMore", el)?.addEventListener("click", async () => {
        try {
          const { ideas } = await api(`ideas?subject=${encodeURIComponent(p.id)}`);
          const idea = ideas.find((i) => i.id === x.id);
          if (!idea) throw new Error("Couldn't find that gift. Try again.");
          editIdea(idea, idea.subject_id);
        } catch (e) { fail(e); }
      });
      const done = () => { sheet.removeEventListener("close", done); if (dirty) render(); };
      sheet.addEventListener("close", done);
      $("#copyBuy", el)?.addEventListener("click", () => copyPurchase(x, p, o));
      $("#gpDone", el).onclick = () => closeSheet();
      $("#unbuy", el)?.addEventListener("click", async () => {
        if (!(await askTakeBack(x.title))) return;
        try { const r = await setPurchase(x, p, o, false); closeSheet(); toast(takenBack(r)); render(); } catch (e) { oops(e); }
      });
    });
}

// The same gift for more people: pick who else you got it for, and each gets it recorded as your purchase too
// (same price, progress and hiding spot), for their Christmas if this one's for Christmas, else their next occasion.
function copyPurchase(x, p, o) {
  const skip = new Set([p.id, ...(x.for_ids || [])]);
  const people = (state.tracker?.people || []).filter((q) => !skip.has(q.id));
  openSheet(html`
    <h3>Got ${x.title} for someone else too?${raw(lockTip("Only you see this. The people you pick never will."))}</h3>
    <p class="what">Each person you pick gets it as your purchase too, with the same price${x.status || x.stash ? ", progress and hiding spot" : ""}.${o.christmas ? " It goes under their Christmas." : " It goes under their next occasion."}</p>
    <form id="copyForm" autocomplete="off">
      <div class="err" hidden></div>
      ${people.length ? html`<fieldset style="border:0;padding:0;margin:0" aria-label="Who else">
        ${people.map((q) => html`<label class="check"><span>${q.name}</span><input type="checkbox" data-copy=${q.id}></label>`)}</fieldset>`
        : html`<p class="subtle">There's nobody else in your circles to add it for.</p>`}
      <div class="actions">
        <button class="btn" type="button" id="copyBack">Back</button>
        <button class="btn primary" type="submit" ?disabled=${!people.length}>Add</button>
      </div>
    </form>`, (el) => {
      $("#copyBack", el).onclick = () => editPurchase(x, p, o);
      wireForm($("#copyForm", el), async () => {
        const toIds = [...el.querySelectorAll("[data-copy]:checked")].map((b) => b.dataset.copy);
        if (!toIds.length) throw new Error("Pick who else you got it for.");
        await api("purchase/copy", { kind: x.kind, id: x.id, subjectId: p.id, occasion: o.code, toIds });
        closeSheet();
        buzz();
        toast(toIds.length === 1 ? `Added for ${people.find((q) => q.id === toIds[0])?.name || "them"}` : `Added for ${toIds.length} more people`);
        render();
      });
    });
}

// Mark (on) with a price, or unmark, through the endpoint for that kind of purchase.
function setPurchase(x, p, o, on, price) {
  if (x.kind === "item") return api("claim", { itemId: x.id, on, price, occasion: o.code });
  if (x.kind === "idea") return api("idea/claim", { ideaId: x.id, on, price, occasion: o.code });
  return api("giftcard/give", { memberId: p.id, brand: x.brand, on, amount: price, occasion: o.code });
}

// Ideas: every open idea you have, by person, plus a quick way to add one for people with none.
// ---------- gift history ----------
// "Christmas 2025" or "Sam's birthday 2025" for a past occasion.
// History's one-line summary above the list (the header stays the compact Budget title, like People and Gifts).
const histSumLine = (n, total, years) => `<p class="b-sum-line">${plural(n, "gift", "gifts")} given · ${money(total)} across ${years === 1 ? "one year" : `${years} years`}</p>`;
// Budget > History: everything given for occasions that have passed (including years imported from spreadsheets,
// scripts/import-history.mjs), like Bought: by year, then Christmas and Birthdays, one card per person you gave to.
// Tapping one slides up what you gave them that year. Filter by year, search by name or gift.
const histYear = (s) => Math.floor(s / 10000);
const histKey = (x) => x.subjectId || `n:${x.subjectName.toLowerCase()}`;
// One entry per person per occasion (per giver, for your household's): their gifts, budget and total spent.
function histEntries(gifts, totals) {
  const map = new Map();
  const get = (x) => {
    const k = `${x.season}|${histKey(x)}|${x.by || ""}`;
    if (!map.has(k)) map.set(k, { season: x.season, key: histKey(x), name: x.subjectName, by: x.by, gifts: [], budget: null, spent: null });
    return map.get(k);
  };
  for (const g of gifts) get(g).gifts.push(g);
  for (const t of totals || []) Object.assign(get(t), { budget: t.budget_cents, spent: t.spent_cents });
  for (const e of map.values()) if (e.spent == null) e.spent = e.gifts.reduce((n, g) => n + (g.spent_cents || 0), 0);
  return [...map.values()].sort((a, b) => b.season - a.season || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
// One card per person per occasion (gifts from you and your household together).
function histPeople(entries) {
  const by = new Map();
  for (const e of entries) {
    const k = `${e.season}|${e.key}`;
    if (!by.has(k)) by.set(k, { season: e.season, key: e.key, name: e.name, gifts: [], budget: null, spent: 0, by: [] });
    const r = by.get(k);
    r.gifts.push(...e.gifts);
    r.spent += e.spent || 0;
    if (e.budget != null) r.budget = (r.budget || 0) + e.budget;
    if (e.by && !r.by.includes(e.by)) r.by.push(e.by);
  }
  return [...by.values()];
}
// What an occasion in History was for: the server sends occasion (christmas, birthday, justbecause or a holiday's
// kind, with occasionName) on each gift.
const histKind = (season, kind) => kind || (season % 10000 === 1225 ? "christmas" : "birthday");
const HIST_KINDS = ["christmas", "birthday", "justbecause"];
const histDay = (season) => occDay({ date: `${histYear(season)}-${Math.floor(season / 100) % 100}-${season % 100}` });
const histOccName = (season, kind, whose = "", name = "") => {
  const k = histKind(season, kind);
  if (!HIST_KINDS.includes(k)) return `${name || "Holiday"} ${histYear(season)}`;
  return k === "christmas" ? `Christmas ${histYear(season)}` : k === "justbecause" ? `Just because · ${histDay(season)}, ${histYear(season)}` : `${whose ? `${whose} birthday` : "Birthday"} ${histYear(season)}`;
};
// History is drawn with lit-html templates: names, gift titles and notes are escaped by them.
function histPersonRow(r, n) {
  const id = r.gifts.find((g) => g.subjectId)?.subjectId || r.key;
  const titles = r.gifts.map((g) => g.title);
  return html`<button type="button" class="row buy-person" data-hperson=${n} aria-label=${`${r.name}: ${plural(r.gifts.length, "gift", "gifts")}. Open`}>
    <span class="row-top">${raw(avatar(r.name, id))}
      <span class="row-main">
        <span class="row-head"><span class="row-title">${r.name}</span>${r.spent ? html`<span class="row-price">${money(r.spent)}</span>` : nothing}</span>
        <span class="from">${titles.slice(0, 2).join(", ") + (titles.length > 2 ? ` and ${titles.length - 2} more` : "") || "No gifts listed"}</span>
        ${r.budget ? html`<span class="from">${r.spent > r.budget ? `${money(r.spent - r.budget)} over` : `${money(r.spent)} of ${money(r.budget)}`} budget</span>` : nothing}
      </span>${raw(CHEV_R)}</span></button>`;
}
// A past gift as a card like Bought's: photo or drawing, name (a link when there is one), price, who gave it.
// lead: "For Sofia" where gifts for several people are listed together.
function histCard(g, lead = "") {
  const sub = [lead, g.by ? `From ${g.by}` : "", g.note || "", g.chipIn ? "Group gift share" : ""].filter(Boolean).map((t) => html`<span>${t}</span>`);
  return html`<div class="td-card hist-card">${raw(tile({ ...g, id: g.id || g.title }))}
    <span class="td-main"><span class="td-t">${g.url ? html`<a href=${g.url} target="_blank" rel="noopener">${g.title}</a>` : g.title}${g.qty > 1 ? html` <small>×${g.qty}</small>` : nothing}</span>
      <span class="td-s">${g.spent_cents ? html`<span class="td-cost">${estMoney(g, g.spent_cents)}</span>` : nothing}${sub}</span></span></div>`;
}
const histList = (cards) => html`<div class="stack buy-stack">${cards}</div>`;
// What you gave someone for one past occasion: the same sheet as Budget's, with gift cards and no editing.
function openHistorySheet(r) {
  const id = r.gifts.find((g) => g.subjectId)?.subjectId;
  const who = id && everyone().find((m) => m.id === id);
  const over = r.budget != null && r.spent > r.budget;
  openSheet(html`<h3>${r.name}</h3>
    ${who ? sheetPeople([who]) : nothing}
    <div class="bs-money"><div class="bs-money-top"><span class="bs-money-t"><b class=${over ? "over" : ""}>${money(r.spent)} given</b>
      <small>${r.budget != null ? `${over ? `${money(r.spent - r.budget)} over` : `${money(r.budget - r.spent)} under`} a ${money(r.budget)} budget · ` : ""}${histOccName(r.season, r.gifts[0]?.occasion, "", r.gifts[0]?.occasionName)}</small></span></div></div>
    <div class="label occ-label bs-label"><span>Gave<span class="chip-n">${r.gifts.length}</span></span></div>
    ${r.gifts.length ? histList(r.gifts.map((g) => histCard(g))) : html`<p class="subtle">No gifts listed.</p>`}`, (el) => {
    el.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { closeSheet(); setTab("family", b.dataset.open); }));
  });
}
async function renderHistoryTab(v) {
  setHero(budgetTitle());
  show(v, html`<p class="subtle" style="margin:0 0 10px">${raw(SPIN)}Loading...</p>`);
  let gifts, totals;
  try { ({ gifts, totals } = await api("history")); } catch (e) { show(v, html`<p class="subtle">${e.message}</p>`); return; }
  if (budgetTab() !== "history" || !v.isConnected) return;
  const all = histEntries(gifts, totals);
  const years = [...new Set(all.map((e) => histYear(e.season)))];
  const total = all.reduce((n, e) => n + (e.spent || 0), 0);
  if (!all.length) {
    show(v, html`<div class="empty"><strong>Nothing here yet</strong><p>After each Christmas and birthday, what you gave shows up here, so you never repeat a gift.</p></div>`);
    return;
  }
  if (!years.includes(state.histYear)) state.histYear = null;
  show(v, html`${raw(histSumLine(gifts.length, total, years.length))}
    ${years.length > 1 ? html`<div class="chips mchips" role="group" aria-label="Year"><button type="button" class="chip" data-hyear="" aria-pressed=${String(!state.histYear)}>All years</button>${years.map((y) =>
      html`<button type="button" class="chip" data-hyear=${y} aria-pressed=${String(state.histYear === y)}>${y}</button>`)}</div>` : nothing}
    <input class="input" type="search" id="histQ" placeholder="Search by name or gift" aria-label="Search gift history" value=${state.histQ || ""} style="margin-bottom:4px"><div id="histList"></div>`);
  let rows = [];
  const paint = () => {
    const q = (state.histQ || "").trim().toLowerCase();
    // A name match shows all their gifts; otherwise only the gifts that match.
    const shown = histPeople(all.filter((e) => !state.histYear || histYear(e.season) === state.histYear)).map((r) => {
      if (!q || `${r.name} ${r.by.join(" ")}`.toLowerCase().includes(q)) return r;
      const g = r.gifts.filter((x) => `${x.title} ${x.note || ""}`.toLowerCase().includes(q));
      return g.length ? { ...r, gifts: g } : null;
    }).filter(Boolean);
    rows = [];
    const out = [];
    for (const y of [...new Set(shown.map((r) => histYear(r.season)))]) {
      const inYear = shown.filter((r) => histYear(r.season) === y);
      const yt = inYear.reduce((n, r) => n + (r.spent || 0), 0);
      const yb = inYear.reduce((n, r) => n + (r.budget || 0), 0);
      out.push(html`<div class="hist-year"><h3>${y}</h3><span>${yt ? money(yt) : ""}${yb ? html`<small> of ${money(yb)}</small>` : nothing}</span></div>`);
      const ofKind = (k) => inYear.filter((r) => histKind(r.season, r.gifts[0]?.occasion) === k);
      // Holidays besides Christmas each get their own group, by name, between Birthdays and Just because.
      // People's own life dates (a graduation, an anniversary) share one group, Special days.
      const others = [...new Set(inYear.map((r) => r.gifts[0]?.occasion).filter((k) => k && !HIST_KINDS.includes(k) && !isLifeKind(k)))];
      const otherGroups = others.map((k) => [inYear.find((r) => r.gifts[0]?.occasion === k).gifts[0].occasionName || "Holiday", ofKind(k)]);
      const special = inYear.filter((r) => isLifeKind(r.gifts[0]?.occasion || ""));
      for (const [label, list] of [["Christmas", ofKind("christmas")], ["Birthdays", ofKind("birthday")], ...otherGroups, ["Special days", special], ["Just because", ofKind("justbecause")]]) {
        if (!list.length) continue;
        out.push(html`<div class="hist-occ">${label}</div><div class="stack">${list.map((r) => histPersonRow(r, rows.push(r) - 1))}</div>`);
      }
    }
    show($("#histList", v), out.length ? out : html`<p class="subtle" style="margin-top:14px">No gifts match.</p>`);
    v.querySelectorAll("[data-hperson]").forEach((b) => (b.onclick = () => openHistorySheet(rows[+b.dataset.hperson])));
  };
  paint();
  $("#histQ", v).oninput = (e) => { state.histQ = e.target.value; paint(); };
  v.querySelectorAll("[data-hyear]").forEach((b) => (b.onclick = () => {
    state.histYear = b.dataset.hyear ? +b.dataset.hyear : null;
    v.querySelectorAll("[data-hyear]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    paint();
  }));
}
// On someone's page: what you (and your household) gave them before. Painted after the page loads.
export async function paintGivenCard(slot, id, name) {
  if (!slot) return;
  let gifts = [];
  try { ({ gifts } = await api(`history?member=${encodeURIComponent(id)}`)); } catch { return; }
  if (!gifts.length || !slot.isConnected) return;
  const recent = gifts.slice(0, 5);
  show(slot, html`<div class="label">You've given ${name}${raw(tip("Gifts for past Christmases and birthdays. Only you (and your household) see this."))}</div>
    ${histList(recent.map((g) => histCard(g, histOccName(g.season, g.occasion, "", g.occasionName))))}
    ${gifts.length > recent.length ? html`<button class="linkbtn given-all" type="button" id="givenAll">See all ${gifts.length}</button>` : nothing}`);
  $("#givenAll", slot)?.addEventListener("click", () => { state.histQ = name; setBudgetTab("history"); setTab("notes"); });
}

// A Budget sheet's "Past years": what you (and your household) gave these people before, newest first, under a
// label per occasion. Several people (a household's Both view) get "For Sofia" on each gift. Nothing shows without history.
async function paintSheetHistory(slot, people) {
  if (!slot) return;
  let gifts = [];
  try { gifts = (await Promise.all(people.map((p) => api(`history?member=${encodeURIComponent(p.id)}`).then((r) => r.gifts || [])))).flat(); } catch { return; }
  if (!gifts.length || !slot.isConnected) return;
  const many = people.length > 1;
  // A gift for several of them shows once, for all of them, at what it cost in all.
  const byKey = new Map();
  for (const g of gifts) {
    const k = g.kind === "past" ? `past:${g.id}` : `${g.kind}:${g.id}:${g.season}:${g.by || ""}`;
    const had = byKey.get(k);
    if (!had) byKey.set(k, { ...g, names: [g.subjectName] });
    else { if (!had.names.includes(g.subjectName)) had.names.push(g.subjectName); had.spent_cents = (had.spent_cents || 0) + (g.spent_cents || 0); }
  }
  gifts = [...byKey.values()].sort((a, b) => b.season - a.season);
  const occ = (g) => histOccName(g.season, g.occasion, many ? `${g.subjectName}'s` : "", g.occasionName);
  const total = gifts.reduce((n, g) => n + (g.spent_cents || 0), 0);
  const MAX = 8;
  const shown = gifts.slice(0, MAX);
  // Grouped under a label per occasion, in the order they came.
  const groups = [];
  for (const g of shown) {
    const o = occ(g);
    if (groups.at(-1)?.o !== o) groups.push({ o, list: [] });
    groups.at(-1).list.push(g);
  }
  show(slot, html`<div class="label occ-label bs-label"><span>Past years<span class="chip-n">${gifts.length}</span></span>${total ? html`<small class="bs-hist-t">${money(total)} given</small>` : nothing}</div>
    <div class="bs-hist-list">${groups.map(({ o, list }) => html`<div class="hist-occ">${o}</div><div class="stack">${list.map((g) => histCard(g, many ? `For ${peopleNames(g.names)}` : ""))}</div>`)}</div>
    ${gifts.length > MAX ? html`<button class="linkbtn bs-hist-all" type="button" id="bsHistAll">See all ${gifts.length} in History</button>` : nothing}`);
  $("#bsHistAll", slot)?.addEventListener("click", () => {
    state.histQ = many ? "" : people[0].name;
    closeSheet(); setBudgetTab("history"); setTab("notes");
  });
}

// ---------- budget walkthrough ----------
// A few spotlight steps the first time someone opens Budget (People tab with people in it), replayable from
// "How it works" in the hero. Seen state is per device (wishlist-budget-tour).
const BUDGET_TOUR_KEY = "wishlist-budget-tour";
function budgetTourSeen() { try { return !!localStorage.getItem(BUDGET_TOUR_KEY); } catch { return true; } }
function budgetTour(force = false) {
  if ($(".coach") || (!force && (budgetTourSeen() || guidedThisVisit))) return;
  try { localStorage.setItem(BUDGET_TOUR_KEY, "1"); } catch {}
  const names = sharedNames();
  const hasHh = !!$('.brow[data-card^="h:"]');
  const steps = [
    { sel: ".b-sum", title: "Is everyone covered?",
      text: `This counts who has a gift (or a gift card you plan to buy) and who still needs one, then what's left to spend. ${names.length ? `${peopleNames(names)} ${names.length > 1 ? "see" : "sees"} the same numbers, so you plan together.` : "Only you see it."} The people you're shopping for never do.` },
    { sel: ".brow", title: "Everyone you're shopping for",
      text: `Tap someone to see what you got them and move each gift along right here. Tap their name to open their list.${hasHh ? " People in a household each get their own row, with their share of the household's Christmas budget." : ""}` },
    { sel: ".brow-check", title: "Done shopping for someone?", text: "Tap the circle next to their name. They move down to Done and off your reminders, and it starts fresh next time. They never see it." },
    { sel: "#occPick", title: "Christmas and birthdays", text: "Switch here to plan birthdays. Each birthday gets its own budget." },
    { sel: "#setBudgets", title: "Budgets are optional", text: "Set budgets for everyone in one place whenever you like, with last year's as a starting point. Or skip them." },
    { sel: "#whoIn", title: "Not doing gifts with someone?", text: "Tap here to turn people off. They come off your budget and gift reminders. Only you see this." },
    { sel: "#addPurchase", title: "Bought something?", text: "Add it here. Have it already, like a gift card from the store? Pick Have it now and it skips the shipping steps. It comes out of their budget, and you can follow it in To do." },
  ];
  coachTour(steps, "How Gifts works", !force);
}

// ---------- budget guide ----------
// The "?" on Budget: a few swipeable cards in the same full-screen style as My list's welcome tour (tourEl), one per
// part of the page. The last card can hand off to the spotlight walkthrough (budgetTour) when its spots are on screen.
const bgRow = (name, id, note, pct, right, done = false) => `<div class="bg-row${done ? " done" : ""}">${avatar(name, id)}
    <span class="bg-who"><b>${esc(name)}</b><small>${esc(note)}</small>${pct == null ? "" : `<span class="meter"><i style="width:${pct}%"></i></span>`}</span>
    <span class="bg-right">${right}</span></div>`;
const bgCheck = (on, cls = "") => `<span class="bg-chk${on ? " on" : ""} ${cls}">${on ? CHECK : ""}</span>`;
const budgetScenes = {
  money: (shared) => `<div class="scene"><span class="blob"></span><div class="note bg-money">
      <span class="lockbadge">${LOCK_BIG}</span>
      <small class="bg-k">${shared ? "Planning together" : "Just for you"}</small>
      <strong class="bg-big">$240 left</strong>
      <div class="meter"><i style="width:40%"></i></div><small class="bg-k">$160 of $400 spent</small>
    </div></div>`,
  people: () => `<div class="scene"><span class="blob"></span><div class="mock bg-list">
      <div class="bg-occ"><span class="on">Christmas</span><span>Birthdays</span></div>
      ${bgRow("Grandma", "bg-g", "1 gift", 70, "$18 left")}${bgRow("Richie", "bg-r", "2 ideas", 25, "$75 left")}${bgRow("Emily", "bg-e", "No budget", null, "")}
    </div></div>`,
  budgets: (hh) => `<div class="scene"><span class="blob"></span><div class="pair bg-pair">
      <div class="mini-card"><small>${hh ? "Per person" : "Maria"}</small><span class="bg-avs">${avatar("Maria", "bg-m")}</span><b>$60</b><small>${hh ? "Just Maria" : "Christmas"}</small></div>
      ${!hh ? `<div class="mini-card"><small>Richie</small><span class="bg-avs">${avatar("Richie", "bg-r")}</span><b>$40</b><small>Birthday</small></div>` : `<div class="mini-card"><small>Household</small><span class="bg-avs">${avatar("Kendall", "bg-k1")}${avatar("Sofia", "bg-s")}${avatar("Vinny", "bg-v")}</span><b>$100</b><small>All three</small></div>`}
    </div></div>`,
  bought: () => `<div class="scene"><span class="blob"></span><div class="mock bg-bought">
      <div class="meter"><i style="width:40%"></i></div>
      <span class="bg-btn">${GIFT_I} I bought a gift</span>
      <div class="res">${tile("Wool scarf", "scarf")}<span><strong>Wool scarf</strong><small class="bg-k">For Grandma · $32</small></span></div>
    </div></div>`,
  done: () => `<div class="scene"><span class="blob"></span><div class="mock bg-list bg-done">
      <div class="bg-line">${bgCheck(false)}${bgRow("Nolan", "bg-n", "Still to shop", 10, "$54 left")}</div>
      <div class="bg-line">${bgCheck(true, "pop")}${bgRow("Olivia", "bg-o", "All set", 100, "$0 left", true)}</div>
      <div class="bg-line">${bgCheck(true)}${bgRow("Mrs. Lee", "bg-l", "All set", 75, "$5 left", true)}</div>
    </div></div>`,
  tabs: () => `<div class="scene"><span class="blob"></span><div class="mock bg-tabs">
      <div class="bg-strip"><span>People</span><span>To do</span><span>History</span><i></i></div>
      <div class="note-lines"><span class="l" style="width:88%"></span><span class="l" style="width:64%"></span><span class="l" style="width:76%"></span></div>
    </div></div>`,
};
function budgetGuide() {
  if (tourEl.open || $(".coach")) return;
  markGuided();
  const names = sharedNames();
  const spots = !!$("#occPick") && !!$(".brow");
  // Only talk about households when you shop for one; on your own, it reads as just you and your people.
  const hh = Object.keys(state.tracker?.households || {}).length > 0;
  const slides = [
    { scene: budgetScenes.money(names.length), title: "Plan your gift money",
      text: `The card up top adds up what you plan to spend and what's left. ${names.length ? `${peopleNames(names)} ${names.length > 1 ? "see" : "sees"} the same numbers, so you plan together.` : "Only you see it."} The people you're shopping for never do.` },
    { scene: budgetScenes.people(), title: "Everyone you're shopping for",
      text: "People starts with who still needs a gift, then everyone who's covered, each with where their gifts are at and what's left in their budget. Tap someone to see their gifts right there, or their name to open their list. Switch between Christmas and Birthdays at the top, and tap Buying for to turn off anyone you don't swap gifts with." },
    { scene: budgetScenes.budgets(hh), title: "Set budgets, if you want",
      text: `Tap the pencil on the money card to set everyone at once, with last year's as a starting point. ${hh ? "A household shares one Christmas budget. Want a separate amount for each person? Open someone in it, tap the budget bar, then Edit and turn on Split per person." : "Or open someone's list and tap the pencil to set just theirs. Budgets are optional, so skip them if you like."}` },
    { scene: budgetScenes.bought(), title: "Bought something?",
      text: "Tap I bought a gift under the list. Pick who it's for and what you paid, and whether you ordered it or have it now (like a gift card from the store). Planning a gift card? Save it as Just an idea: it counts as planned money and waits in To do under Gift cards to buy." },
    { scene: budgetScenes.done(), title: "Done shopping for someone?",
      text: `Tap the circle next to their name. They move down to Done and off your gift reminders, and it starts fresh next time. They never see it.` },
    { scene: budgetScenes.tabs(), title: "Three tabs",
      text: `To do is your wrapping checklist: how many gifts are wrapped, gift cards to buy (grouped by store, tap Bought at the register), what's here and still to wrap (tick it when it's wrapped or in its card), and what hasn't arrived yet.${sharedNames().length ? " Mine shows only the gifts you're handling." : ""} Tap Here when a package shows up, or tap a gift to add its tracking link, when it should arrive and where it's hidden. History is what you gave in past years, by person or by year. Your gift ideas show as little photos on the row of anyone who still needs a gift${ideaMates().length ? " (your household sees them unless you pick Just me)" : ""}, and on their list's Ideas tab.`,
      extra: spots ? '<button class="linkbtn" type="button" id="bgSpots" style="margin-top:18px">Show me on the page</button>' : "" },
  ];
  tourEl.dataset.kind = "budget";
  show(tourEl, tourSlides(slides, "Close"));
  tourEl.showModal();
  const track = $("#track", tourEl), next = $("#tourNext", tourEl), cards = [...tourEl.querySelectorAll(".slide-card")], dots = [...tourEl.querySelectorAll(".dots i")];
  let idx = -1;
  const show = (i) => {
    if (i === idx) return;
    idx = i;
    cards.forEach((c, n) => c.classList.toggle("on", n === i));
    dots.forEach((d, n) => d.classList.toggle("on", n === i));
    next.textContent = idx === slides.length - 1 ? "Got it" : "Next";
    $("#tourSkip", tourEl).style.visibility = idx === slides.length - 1 ? "hidden" : "visible";
  };
  track.addEventListener("scroll", () => show(Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / track.clientWidth)))), { passive: true });
  show(0);
  next.onclick = () => (idx === slides.length - 1 ? finishTour() : track.scrollTo({ left: (idx + 1) * track.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" }));
  $("#tourSkip", tourEl).onclick = finishTour;
  $("#bgSpots", tourEl)?.addEventListener("click", () => { finishTour(); setTimeout(() => budgetTour(true), 250); });
}
// Budget's header is drawn by every tab (and the empty state), so its "?" is wired once here.
document.addEventListener("click", (e) => { if (e.target.closest?.("#budgetHelp")) budgetGuide(); });

// Spotlight walkthrough shared by Budget and someone's list: dims the page, cuts a hole around each step's element
// and shows a little card next to it. Steps whose element isn't on the page are dropped.
// brief: started on its own (not from "How it works"), so show the first tip only, with "Show me around" for the rest.
export function coachTour(allSteps, label, brief = false) {
  const steps = allSteps.filter((x) => $(x.sel));
  if (!steps.length || $(".coach")) return;
  markGuided();
  let more = brief && steps.length > 1;
  const wrap = document.createElement("div");
  wrap.className = "coach";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-label", label);
  wrap.innerHTML = `<div class="coach-hole"></div><div class="coach-pop" aria-live="polite"></div>`;
  document.body.append(wrap);
  const hole = $(".coach-hole", wrap), pop = $(".coach-pop", wrap);
  pop.addEventListener("click", (e) => e.stopPropagation());
  let i = 0;
  const done = () => { wrap.remove(); removeEventListener("resize", place); removeEventListener("scroll", place, true); document.removeEventListener("keydown", onKey); };
  wrap._done = done; // closed on Back too (popstate), so it never floats over another screen
  function place() {
    const target = $(steps[i].sel);
    if (!target) return;
    const r = target.getBoundingClientRect(), pad = 8;
    Object.assign(hole.style, { top: `${r.top - pad}px`, left: `${r.left - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const below = r.bottom + pad + 14, h = pop.offsetHeight;
    pop.style.top = `${below + h < innerHeight - 16 ? below : Math.max(16, r.top - pad - 14 - h)}px`;
  }
  function show() {
    const st = steps[i], last = more || i === steps.length - 1;
    pop.innerHTML = `<h4>${esc(st.title)}</h4><p>${esc(st.text)}</p>
      <div class="coach-foot">${more ? '<button class="coach-skip" type="button" data-more>Show me around</button>'
        : `<span class="coach-dots" aria-label="Step ${i + 1} of ${steps.length}">${steps.map((_, n) => `<i class="${n === i ? "on" : ""}"></i>`).join("")}</span>
        ${last ? "" : '<button class="coach-skip" type="button" data-skip>Skip</button>'}`}
        <button class="btn primary small" type="button" data-next>${last ? "Got it" : "Next"}</button></div>`;
    $("[data-next]", pop).onclick = () => { if (last) done(); else { i++; show(); } };
    $("[data-more]", pop)?.addEventListener("click", () => { more = false; i++; show(); });
    $("[data-skip]", pop)?.addEventListener("click", done);
    $(steps[i].sel).scrollIntoView({ block: "center", behavior: document.documentElement.dataset.motion === "off" ? "auto" : "smooth" });
    place();
    setTimeout(place, 350);
    setTimeout(place, 900);
    $("[data-next]", pop).focus({ preventScroll: true });
  }
  function onKey(e) { if (e.key === "Escape") done(); }
  addEventListener("resize", place);
  addEventListener("scroll", place, { capture: true, passive: true });
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", () => { if (more || i === steps.length - 1) done(); else { i++; show(); } });
  show();
}


// One plain sentence under the budget sheet's title: what the budget covers and who sees it.
function budgetNote(p, o) {
  const h = hhOf(o);
  const names = p.shared ? sharedNames() : [];
  const covers = h ? `One budget for everyone in ${h.label}. ` : "";
  const who = names.length ? `${peopleNames(names)} ${names.length > 1 ? "see" : "sees"} it too, so you can plan together.` : "Only you see it.";
  return `${covers}${who} ${h ? "They never see it." : `${p.name} never sees it.`}`;
}

// p: a tracker person, o: the occasion the budget is for (for a household's Christmas, any one of them).
// Ask before replacing a change someone else in your household just made (409 from POST budget). Resolves true
// once saved, false when you keep theirs.
async function saveBudget(subjectId, amount, occasion, was, closeFirst = true) {
  try { await api("budget", { subjectId, amount, occasion, was }); return true; }
  catch (e) {
    const c = e.status === 409 && e.detail?.conflict;
    if (!c) throw e;
    const theirs = c.amount_cents == null ? "no budget" : money(c.amount_cents);
    const mineNow = amount === "" ? "no budget" : money(Math.round(parseFloat(String(amount).replace(/[$,\s]/g, "")) * 100) || 0);
    if (closeFirst) closeSheet();
    if (await ask(`${c.by} just changed this to ${theirs}. Use ${mineNow} instead?`, { yes: amount === "" ? "Clear it" : `Use ${mineNow}`, no: `Keep ${theirs}` })) {
      await api("budget", { subjectId, amount, occasion, was: c.amount_cents });
      return true;
    }
    return false;
  }
}

// Split per person (a household's Christmas, shared): each person gets their own amount and the total is their
// sum. members: [{ p, o }] from the household card.
function editSplitBudget(p, o, members) {
  const h = hhOf(o);
  const per = o.people || {};
  const sum = () => [...document.querySelectorAll("#splitForm [data-per]")].reduce((n, i) => n + (Math.round(parseFloat(i.value.replace(/[$,\s]/g, "")) * 100) || 0), 0);
  openSheet(html`
    <h3>Budget for ${h.label}${raw(lockTip(`${budgetPrivacy(p).replace(` ${p.name} never sees it.`, " They never see it.")} Resets after Christmas.`))}</h3>
    ${raw(swRow("splitSw", "Split per person", "Each person gets their own amount", true))}
    <form id="splitForm" autocomplete="off">
      <div class="err" hidden></div>
      ${members.map((m) => { const pp = per[m.p.id] || {};
        return html`<label class="field split-row"><span>${raw(avatar(m.p.name, m.p.id, "xs"))} ${m.p.name}${pp.budget_by ? html`<small>${pp.budget_by} set this</small>` : nothing}</span>
          <div class="input money-in"><span>$</span><input data-per=${m.p.id} inputmode="decimal" value=${priceIn(pp.budget_cents)} placeholder="0" aria-label=${`Amount for ${m.p.name}`}></div></label>`; })}
      <p class="split-total">Total <b id="splitSum">${money(o.budget_cents || 0)}</b></p>
      <div class="actions"><button class="btn primary" type="submit">Save</button></div>
    </form>`, (el) => {
    const upd = () => { $("#splitSum", el).textContent = money(sum()); };
    el.querySelectorAll("[data-per]").forEach((i) => (i.oninput = upd));
    $("#splitSw", el).onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await api("budget/split", { subjectId: p.id, occasion: o.code, on: false }); closeSheet(); toast(`One budget for ${h.label} again`); render(); }
      catch (err) { oops(err); btn.disabled = false; }
    };
    wireForm($("#splitForm", el), async () => {
      // Only the amounts you changed are sent, each checked against what this sheet showed.
      for (const i of el.querySelectorAll("[data-per]")) {
        const was = per[i.dataset.per]?.budget_cents ?? null;
        const now = i.value.trim() === "" ? null : Math.round(parseFloat(i.value.replace(/[$,\s]/g, "")) * 100);
        if (now === was) continue;
        if (!(await saveBudget(i.dataset.per, i.value.trim(), o.code, was))) { render(); return; }
      }
      closeSheet(); toast("Budget saved"); render();
    });
  });
}

// Turn on "Split per person" for a household's Christmas and open the per-person sheet.
async function startSplit(p, o, members) {
  await api("budget/split", { subjectId: p.id, occasion: o.code, on: true });
  const t = await load("tracker");
  state.tracker = t;
  const rows = members.map((m) => { const q = t.people.find((x) => x.id === m.p.id); return { p: q, o: q.occasions.find((x) => x.code === o.code) }; });
  editSplitBudget(rows[0].p, rows[0].o, rows);
  render();
}
function editBudget(p, o, members = null, perPerson = false) {
  const h = hhOf(o);
  // A household's Christmas you plan together can be split per person.
  const canSplit = !!(h && o.shared && members?.length > 1);
  if (canSplit && o.split) return editSplitBudget(p, o, members);
  if (canSplit && perPerson) return startSplit(p, o, members).catch((e) => oops(e));
  const forWhat = xmasOnly(o) ? `Christmas ${occParts(o)[0]}` : `${p.name}'s ${occName(o)} (${occDay(o)})`;
  openSheet(html`
    <h3>Budget for ${h ? h.label : p.name}${raw(lockTip(`${budgetPrivacy(p).replace(` ${p.name} never sees it.`, h ? " They never see it." : ` ${p.name} never sees it.`)} Resets after ${xmasOnly(o) ? "Christmas" : "the big day"}.`))}</h3>
    <form id="budgetForm" autocomplete="off">
      <div class="err" hidden></div>
      <p class="sheet-note">${budgetNote(p, o)}</p>
      ${canSplit ? raw(swRow("splitSw", "Split per person", "Give each person their own amount", false)) : nothing}
      ${o.budget_by ? html`<p class="set-by">${o.budget_by} set this${o.budget_at ? ` · ${new Date(o.budget_at).toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}</p>` : nothing}
      <label class="field"><span>How much for ${forWhat}?</span>
        <div class="input money-in"><span>$</span><input name="amount" inputmode="decimal" value=${priceIn(o.budget_cents)} placeholder="100" aria-label="Budget amount"></div></label>
      <div class="amt-chips" role="group" aria-label="Quick amounts">${[25, 50, 100, 200, 500].map((n) => html`<button class="chip" type="button" data-amt=${n}>$${n}</button>`)}</div>
      <button class="btn primary wide" type="submit">Save</button>
      ${o.budget_cents != null ? html`<p class="hint remove-hint"><button class="linkbtn" type="button" id="clearBudget">Clear this budget</button></p>` : nothing}
    </form>`, (el) => {
      el.querySelectorAll("[data-amt]").forEach((b) => (b.onclick = () => { const i = $("[name=amount]", el); i.value = b.dataset.amt; i.focus(); }));
      // Splitting divides the current total evenly; then the sheet shows each person.
      $("#splitSw", el)?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try { await startSplit(p, o, members); } catch (err) { oops(err); btn.disabled = false; }
      });
      // was: what this sheet showed. If someone else in your household changed it meanwhile, ask before replacing it.
      const save = async (amount) => { const ok = await saveBudget(p.id, amount, o.code, o.budget_cents ?? null); if (!ok) render(); return ok; };
      wireForm($("#budgetForm", el), async ({ amount }) => { if (await save(amount)) { closeSheet(); toast("Budget saved"); render(); } });
      $("#clearBudget", el)?.addEventListener("click", async () => {
        try { if (await save("")) { closeSheet(); toast("Budget cleared"); render(); } } catch (e) { oops(e); }
      });
    });
}

// People in your household who use the app (they see your gift ideas unless you keep one to yourself).
export const ideaMates = () => (state.me?.household?.members || []).filter((m) => m.id !== state.me.id && m.usesApp);
// Who sees an idea: "all" (everyone shopping for them), "household" (the default) or "me".
const ideaSee = (i) => (i.shared ? "all" : i.household !== false && ideaMates().length ? "household" : "me");
// forName: "For Mike · " in front of the status, where ideas for several people are listed together.
export function ideaRow(i, forName = "") {
  const bought = !!i.claim;
  const see = ideaSee(i);
  const status = !bought ? (i.mine === false ? `Idea from ${i.author_name}` : see === "all" ? "Shared with others" : see === "household" ? "Your household sees this" : "Just for you")
    : i.claim.mine ? `You're getting this${occTag(i.subject_id, i.claim.occasion) || ""}` : `${i.claim.buyerName} is getting this${occTag(i.subject_id, i.claim.occasion)}`;
  // The same row as To do and People (tile, name, one line under it), with an Idea or Planned pill.
  const guess = isGuess(i);
  return html`<div class=${`td-card idea-row${bought ? "" : " plan-card"}`} role="button" tabindex="0" data-idea=${i.id} aria-label=${`${bought && i.claim.mine ? "Open" : "Edit idea"} ${i.title}`}>
    ${raw(tile(i, "idea"))}<span class="td-main"><span class="td-t">${i.title}</span><span class="td-s">${forName ? html`<span class="td-for">For ${forName}</span>` : nothing}${bought && i.claim.mine ? raw(stepPill("idea", i.id)) : html`<span class="stage plan">${isCardIdea(i) ? "Planned" : "Idea"}</span>`}${i.price_cents != null ? (guess ? raw(`<span class="td-cost guess"${guessTip}>~${money(i.price_cents)}</span>`) : html`<span class="td-cost">${money(i.price_cents)}</span>`) : nothing}<span>${status}</span></span>${i.note ? html`<span class="td-note">${i.note}</span>` : nothing}</span></div>`;
}

export function wireIdeaRows(root, ideas) {
  root.querySelectorAll("[data-idea]").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest("a")) return;
      const i = ideas.find((x) => x.id === el.dataset.idea);
      // Someone else in your household's idea: open it on that person's page, where you can get it.
      if (i && i.mine === false) { closeSheet(); setTab("family", i.subject_id); return; }
      if (i?.claim?.mine && openPurchase("idea", i.id)) return;
      editIdea(i);
    };
  });
}

// Your own gift idea as a picture tile on that person's page (like My list's gallery). The picture is your photo, the
// store's, or a drawing with Add a photo. Get it on the picture marks it as something you're getting.
// from: who added it, for someone else's idea (shared with you). Its card opens the read-only details, and Get it
// claims it like a wish (data-mark); the hidden foot gives the details sheet its buttons.
export function ideaCard(i, n = 0, from = null) {
  const c = i.claim;
  const price = c?.mine && c.price_cents != null ? c.price_cents : i.price_cents;
  const band = !c ? nothing : c.mine ? html`<span class="iband">${raw(CHECK)}You're getting this</span>` : html`<span class="iband other">${c.buyerName} is getting this</span>`;
  // One quiet line under the name, like My list's cards. No store, size or color: the note.
  const sub = i.url || i.size || i.color ? cardSub(i) : i.note ? html`<span class="gsub">${i.note}</span>` : nothing;
  const get = html`${raw(GIFT_SM)} I'll get this`;
  const pic = i.image_url || imageFound.get(`idea:${i.id}`);
  const key = `idea:${i.id}`;
  const label = `${i.title}${from ? `, from ${from}` : ""}${c ? `, ${c.mine ? "you're getting this" : `${c.buyerName} is getting this`}` : ""}. ${from ? "Details" : "Edit idea"}`;
  return html`<div class=${`row gcard${c ? " has-band" : ""} slide`} style=${`animation-delay:${Math.min(n, 12) * 0.03}s`} role="button" tabindex="0" data-oidea=${from ? i.id : nothing} data-idea-card=${from ? nothing : i.id} aria-label=${label}>
    <div class="gimg">${raw(tile(i, "idea"))}${raw(sidePrice(i, "idea", price))}${band}
      ${!from && !pic && !c && ideaKind(i) !== "giftcard" ? html`<button class="iphoto" type="button" data-iphoto=${i.id}>${raw(CAMERA)}Add a photo</button>` : nothing}
    </div>
    <div class="gbody">
      <span class="gtitle">${i.title}</span>
      ${sub}
      ${from ? html`<span class="gfrom">From ${from}</span>` : nothing}
      ${from ? html`<div class="row-foot">${c && !c.mine ? nothing : html`<button class=${`btn small${c?.mine ? "" : " soft"}`} type="button" data-mark=${key}>${c?.mine ? "Edit" : get}</button>`}</div>`
        : c ? nothing : html`<div class="row-foot"><button class="btn small soft" type="button" data-iget=${i.id}>${get}</button></div>`}
    </div>
  </div>`;
}
export function wireIdeaCards(root, ideas, name, personId) {
  const find = (id) => ideas.find((x) => x.id === id);
  root.querySelectorAll("[data-idea-card]").forEach((el) => {
    // A gift you're getting opens its own card (the same one as on Gifts); an idea opens its edit sheet.
    const open = (e) => {
      if (e.target.closest("a, button")) return;
      const i = find(el.dataset.ideaCard);
      if (i?.claim?.mine && openPurchase("idea", i.id)) return;
      editIdea(i);
    };
    el.onclick = open;
    el.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); open(e); } };
  });
  root.querySelectorAll("[data-iget]").forEach((b) => (b.onclick = () => getThis("idea", find(b.dataset.iget), name, personId)));
  // Add a photo: the edit sheet, scrolled to the photo buttons.
  root.querySelectorAll("[data-iphoto]").forEach((b) => (b.onclick = () => {
    editIdea(find(b.dataset.iphoto));
    setTimeout(() => $("#ideaForm .photo-box")?.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
  }));
}

// Nopes: someone's "rather not get" list (from their profile). An idea matches a nope when its name or note
// has the nope's words in order, singular or plural ("fuzzy sock set" matches "Fuzzy socks"; "steak" doesn't match "Tea").
const nopesOf = (id, key = "nopes") => { for (const g of state.groups || []) { const m = g.members.find((x) => x.id === id); if (m) return m[key] || []; } return []; };
// One word, singular or plural: candy/candies, tie/ties, box/boxes, sock/socks.
function nopeWord(w) {
  const q = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (/[^aeiou]ies$/.test(w) && w.length > 4) return `${q(w.slice(0, -3))}(?:y|ies)`;
  if (/[^aeiou]y$/.test(w) && w.length > 2) return `${q(w.slice(0, -1))}(?:y|ies)`;
  if (/(ss|sh|ch|x|z)es$/.test(w)) return `${q(w.slice(0, -2))}(?:es)?`;
  if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) return `${q(w.slice(0, -1))}(?:s|es)?`;
  return `${q(w)}(?:s|es)?`;
}
function nopeHits(id, text, key = "nopes") {
  const plain = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""); // Pokemon = Pokémon
  const s = plain(text);
  if (!id || !s.trim()) return [];
  return nopesOf(id, key).filter((n) => {
    const words = plain(n).match(/[\p{L}\p{N}']+/gu);
    if (!words) return false;
    const re = words.map(nopeWord).join("[\\s-]+");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${re}(?=$|[^\\p{L}\\p{N}])`, "u").test(s);
  });
}

// A gift idea for someone, or a gift you're getting them. A new one starts with the same four kinds as your own
// wishes (a specific thing, an idea, an experience, a gift card) and "Where are you at?": Just an idea, or I'm
// getting it (the occasion and price you paid). { purchase: true } ("I bought a gift for someone", Budget's
// "Add a purchase") opens the same sheet with I'm getting it already on.
export function editIdea(idea, subjectId, opts = {}) {
  if (!state.me) return; // signed out while a button was still on screen
  const isNew = !idea;
  const c = opts.carry;
  const purchase = isNew && (opts.purchase || c?.status === "getting");
  idea ||= { subject_id: subjectId, ...(c ? { title: c.title, url: c.url, price_cents: toCents(c.price), price_auto: !!c.priceAuto, price_guess: c.priceAuto === "guess", note: c.notes, size: c.size, color: c.color } : {}) };
  const people = buyFor();
  const chips = isNew && (opts.chooser || purchase) && people.length ? whoChips(subjectId, { self: !purchase }) : "";
  const boughtByOther = idea.claim && !idea.claim.mine;
  const getting = !boughtByOther && (!!idea.claim?.mine || purchase);
  // Not bought yet: Ordered it, or Have it now (bought in a store, so it skips Ordered and Shipped). A gift card
  // starts on Have it now. Once bought, it's just idea or gift (the steps live on the gift's own sheet).
  const fresh = !idea.claim;
  const startKind = !isNew ? ideaKind(idea) : opts.kind || c?.kind || "";
  const gotVal = !getting ? "" : fresh ? (startKind === "giftcard" ? "2" : "1") : "1";
  // Editing uses the same layout, with the kind worked out from what the idea has.
  const pick = true;
  // Logging a gift you bought starts on a specific thing (its name and price), the usual one.
  const kind = !isNew ? ideaKind(idea) : opts.kind || c?.kind || (purchase ? "thing" : c?.quick ? "" : c?.url || opts.fill ? "thing" : c?.title ? "idea" : "");
  // quick: a new idea starts with the same one box as a wish of your own.
  const quick = isNew && !purchase && !!opts.chooser && kind !== "giftcard";
  const card = quick && !!(c?.card || opts.fill);
  const name = subjectId ? personName(subjectId) : "";
  // The sheet is a lit-html template: names, links and notes are escaped by it. Strings in raw() are the app's own
  // pieces (icons, seg(), linkField(), photoField(), sizeColorRow(), whoChips(), gcChips(), lockTip()), built with esc().
  const rangeField = html`<div class=${`field${pick ? " k-vague" : ""}`}><span>About how much?</span><input type="hidden" name="priceRange" value=${idea.price_range || ""}>
    <div class="chips wrap" data-range>${PRICE_RANGES.map(([k, l]) => html`<button class="chip" type="button" data-v=${k} aria-pressed=${String(idea.price_range === k)}>${l}</button>`)}</div></div>`;
  const catChips = !pick ? nothing : html`<div class="field k-idea"><span>What kind of thing?</span><input type="hidden" name="category" value=${idea.category || ""}>
    <div class="chips" data-cats>${IDEA_CATS.map((k) => html`<button class="chip" type="button" data-v=${k} aria-pressed=${String(idea.category === k)}>${raw(catIcon(k, 15))}${CAT[k].label}</button>`)}</div></div>`;
  const seeNow = isNew ? (ideaMates().length ? "household" : "me") : ideaSee(idea);
  openSheet(html`
    <h3>${isNew ? (opts.chooser && !purchase ? (subjectId ? `What would ${name} like?` : "What would they like?") : "What did you get?") : idea.title}${isNew ? nothing : raw(lockTip(`${personName(idea.subject_id) || "They"} never sees this.`))}</h3>
    ${raw(chips)}
    ${opts.again ? html`<p class="hint again">Picked up where you left off. <button class="linkbtn" type="button" id="startOver">Start over</button></p>` : nothing}
    ${isNew && subjectId && canManageId(subjectId) ? html`<p class="hint" style="margin-top:0">You look after ${name}'s list. <button class="linkbtn" type="button" id="toTheirList">Put it on their wish list instead</button></p>` : nothing}
    <form id="ideaForm" autocomplete="off" ?data-pick=${pick} data-kind=${pick ? kind : nothing} ?data-quick=${quick} data-idea=${opts.idea ? "1" : nothing} data-had-photo=${idea.own_photo ? "1" : nothing} ?data-getting=${getting} data-price-auto=${idea.price_auto ? priceIn(idea.price_cents) : nothing} data-price-guess=${idea.price_auto && idea.price_guess ? "1" : nothing}>
      <div class="err" hidden></div>
      ${chips ? nothing : isNew && !subjectId ? html`<label class="field"><span>Who's it for?</span><select class="input" name="subjectId" required>
          <option value="">Choose someone</option>${people.map((p) => html`<option value=${p.id}>${p.name}</option>`)}</select></label>`
        : html`<p class="what">For ${personName(idea.subject_id)}</p>`}
      ${quick ? quickBox(c?.quick ? c.words : "", [["idea", "Save idea", true]]) : nothing}
      ${quick ? addCard() : nothing}
      ${pick ? html`<div class="kinds" role="radiogroup" aria-label="What kind of gift is it?">${WISH_KINDS.map(([k, icon, label, sub]) =>
        html`<button type="button" class="kind" role="radio" data-kind-pick=${k} aria-checked=${String(k === kind)}><i aria-hidden="true">${raw(DI(icon, "1.2em"))}</i><b>${label}</b><small>${k === "giftcard" ? "A store and an amount" : sub}</small></button>`)}</div>` : nothing}
      ${isNew ? html`<div class="k-thing">${raw(linkField(idea.url, true))}</div>` : nothing}
      <label class=${`field${pick ? " k-any" : ""}`} data-c-field><span data-title-label>${pick ? IDEA_TITLE[kind || "thing"][0] : "Idea"}</span><input class="input" name="title" maxlength="200" value=${idea.title || ""} placeholder=${pick ? IDEA_TITLE[kind || "thing"][1] : "Something they mentioned"} required></label>
      ${pick ? html`<div class="chips wrap gc-quick k-gc" data-gc aria-live="polite">${raw(gcChips(kind === "giftcard" ? idea.title : ""))}</div>` : nothing}
      <div class="nope-warn" id="nopeWarn" role="status" hidden></div>
      ${catChips}
      ${pick || idea.price_range || idea.price_cents == null ? rangeField : nothing}
      <div class=${pick ? "k-any" : nothing} id="alsoFor"></div>
      ${isNew ? nothing : html`<div class="k-thing">${raw(linkField(idea.url))}</div>`}
      <div class="k-photo">${raw(photoField(true, idea.own_photo ? idea.image_url : ""))}</div>
      <label class=${`field${pick ? " k-any" : ""}`} data-c-field><span data-price-label>${pick && (kind === "idea" || kind === "experience") ? html`Price <em>(optional)</em>` : kind === "giftcard" ? "Amount" : "Price"}</span><div class="input money-in"><span>$</span><input name="price" inputmode="decimal" value=${priceIn(idea.price_cents)} placeholder=${kind === "thing" || !pick ? "Fills in from the link" : ""} aria-label="Price"></div><small class="price-sync" hidden>Synced with the store. Type your own price to stop syncing.</small></label>
      <div class="k-any">${raw(sizeColorRow())}</div>
      <label class=${`field${pick ? " k-any" : ""}`}><span>Note</span><textarea class="input" name="note" maxlength="1000" placeholder="Where to buy, anything else" .value=${idea.note || ""}></textarea></label>
      ${boughtByOther ? html`<p class="hint">${idea.claim.buyerName} is getting this.</p>` : html`
      ${isNew && !purchase ? html`<input type="hidden" name="bought" value="">` : html`<div class=${`field${pick ? " k-any" : ""}`}><span>Where are you at?</span><input type="hidden" name="bought" value=${gotVal}>
        ${raw(fresh ? seg("Where are you at?", [["", "Just an idea"], ["1", "Ordered it"], ["2", "Have it now"]], gotVal, "three status-seg")
          : seg("Where are you at?", [["", "Just an idea"], ["1", "I'm getting it"]], gotVal, "two status-seg"))}</div>`}
      <div id="occField" class="k-got"></div>
      <label class="field k-got" id="paidField"><span>Price you paid</span><div class="input money-in"><span>$</span><input name="paid" inputmode="decimal" value=${priceIn(idea.claim?.price_cents ?? idea.price_cents)} aria-label="Price you paid"></div></label>`}
      <section class=${`see${pick ? " k-any" : ""}`}>
        <button type="button" class="see-row" aria-expanded="false" aria-controls="ideaSee"><span class="see-txt"><small>Who sees this</small><b data-see-sum></b></span><span class="see-chg">Change</span></button>
        <div class="see-pick" id="ideaSee" hidden>
          <input type="hidden" name="see" value=${seeNow}>
          ${raw(seg("Who sees this", [["me", "Just me"], ...(ideaMates().length ? [["household", "My household"]] : []), ["all", "Everyone"]], seeNow, "see-seg"))}
          <small class="hint" id="shareHint" style="display:block;margin-top:8px"></small>
        </div>
      </section>
      <div class=${`actions sticky${pick ? " k-any" : ""}`}>
        <button class="btn primary wide" type="submit" id="ideaSave">Save</button>
        ${quick ? cardMore() : nothing}
        ${isNew ? nothing : html`<p class="end-link"><button class="linkbtn" type="button" id="removeIdea">Delete this ${getting ? "gift" : "idea"}</button></p>`}
      </div>
    </form>`, (el) => {
      const form = $("#ideaForm", el);
      form.noValidate = true;
      wireAutofill(form);
      wireWhoChips(el);
      wireCard(form);
      restoreImage(form, c);
      if (quick) keepDraft(form, subjectId, opts);
      $("#startOver", el)?.addEventListener("click", () => addThing(subjectId, { idea: !!opts.idea }));
      // Size and color, with the person's own saved sizes (from their profile, once you've opened their page) one tap away.
      const sc = wireSizeColor(form, idea, () => { const id = form.subjectId?.value || idea.subject_id; return { sizes: state.profileSizes?.[id], who: `${personName(id)}'s` }; });
      $("#toTheirList", el)?.addEventListener("click", () => {
        editItem(null, { as: subjectId, chooser: true, carry: carryOf(form) });
      });
      const who = () => form.subjectId?.value || idea.subject_id || "";
      const isGetting = () => !!form.elements.bought?.value;
      // Where are you at: Just an idea, or I'm getting it (shows the occasion and the price you paid).
      const statusSeg = $(".status-seg", form);
      let statusTouched = false;
      if (statusSeg) wireSeg(statusSeg, (v) => { statusTouched = true; form.elements.bought.value = v; form.toggleAttribute("data-getting", !!v); buzz(); sync(); });
      // Price range chips: one at a time, tap again to clear. An exact price clears the range.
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
        if (v) form.elements.price.value = "";
        buzz();
      });
      form.elements.price.addEventListener("input", () => { if (form.elements.price.value.trim() && rangeBox) setRange(""); });
      const catBox = $("[data-cats]", form);
      catBox?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const v = form.elements.category.value === b.dataset.v ? "" : b.dataset.v;
        form.elements.category.value = v;
        catBox.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === v)));
        buzz();
      });
      const seeBtn = $(".see-row", form), seePick = $("#ideaSee", form);
      seeBtn.addEventListener("click", () => { seePick.hidden = !seePick.hidden; seeBtn.setAttribute("aria-expanded", String(!seePick.hidden)); });
      wireSeg($(".see-seg", form), (v) => { form.elements.see.value = v; buzz(); sync(); });
      // Gift card: tap a popular store, or type any store. The chips under the box turn into matching stores as you type.
      const gcBox = $("[data-gc]", form);
      gcBox?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]"); if (!b) return;
        form.elements.title.value = b.dataset.v;
        gcBox.innerHTML = gcChips(b.dataset.v);
        buzz();
        form.elements.price.focus();
      });
      form.elements.title.addEventListener("input", () => { if (gcBox && form.dataset.kind === "giftcard") gcBox.innerHTML = gcChips(form.elements.title.value); });
      // Picking a kind shows that kind's fields and words.
      // init: setting up an existing idea's kind, which never changes what it has.
      const pickKind = (k, focus = true, init = false) => {
        form.dataset.kind = k;
        form.querySelectorAll("[data-kind-pick]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.kindPick === k)));
        const [label, ph] = IDEA_TITLE[k];
        $("[data-title-label]", form).textContent = label;
        form.elements.title.placeholder = ph;
        $("[data-price-label]", form).innerHTML = k === "idea" || k === "experience" ? "Price <em>(optional)</em>" : k === "giftcard" ? "Amount" : "Price";
        form.elements.price.placeholder = k === "thing" ? "Fills in from the link" : "";
        if (k === "giftcard" && gcBox) gcBox.innerHTML = gcChips(form.elements.title.value);
        // Logging a new gift: a gift card is usually in your hands already, anything else usually ordered.
        if (!init && purchase && !statusTouched && statusSeg && fresh) {
          const v = k === "giftcard" ? "2" : "1";
          form.elements.bought.value = v;
          statusSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v)));
        }
        if (form.elements.category && !init) {
          if (k === "experience") form.elements.category.value = "experiences";
          else if (form.elements.category.value === "experiences" || k !== "idea") form.elements.category.value = "";
          catBox?.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === form.elements.category.value)));
        }
        if (!init && k !== "idea" && k !== "experience" && rangeBox) setRange("");
        sync();
        // On a phone the keyboard would cover the choices, so only a mouse gets focus. Not while the people picker is open.
        if (focus && who() && matchMedia("(pointer: fine)").matches) (k === "thing" && !form.elements.title.value ? form.elements.url : form.elements.title).focus();
      };
      form.querySelectorAll("[data-kind-pick]").forEach((b) => b.addEventListener("click", () => { buzz(); pickKind(b.dataset.kindPick); }));
      if (opts.fill) form.fillFromLink?.();
      // Which occasion it's for: shown when you're getting it and the person has a birthday too.
      let occSubject = null, occasion = () => undefined;
      const syncOcc = () => {
        const box = $("#occField", el);
        if (!box) return;
        const who = form.subjectId?.value || idea.subject_id;
        if (who === occSubject) return;
        occSubject = who;
        const occ = occasionsOf(who);
        const want = idea.claim?.occasion ?? (opts.view === "birthday" ? occ.find((o) => o.birthday)?.code : opts.view === "dates" ? occ.find((o) => o.kinds.some(isLifeKind))?.code : occ.find((o) => !o.justBecause && o.kinds.includes(opts.view || "christmas"))?.code);
        box.innerHTML = who ? occPicker(who, want, { justBecause: true }) : "";
        occasion = wireOccPicker(box);
      };
      // Heads up when the idea matches one of their Nopes. Never blocks: the button just says Save anyway.
      const saveBtns = form.querySelectorAll('[type="submit"]');
      const checkNopes = () => {
        const who = form.subjectId?.value || idea.subject_id;
        const nopes = nopeHits(who, `${form.title.value} ${form.note.value}`);
        const owned = nopeHits(who, `${form.title.value} ${form.note.value}`, "owns");
        const hits = [...nopes, ...owned];
        const box = $("#nopeWarn", el);
        box.hidden = !hits.length;
        // "<b>a</b>, <b>b</b> and <b>c</b>": the words are typed by people, so drawn as text.
        const bold = (a) => a.map((h, k) => html`${k ? (k === a.length - 1 ? " and " : ", ") : ""}<b>${h}</b>`);
        if (hits.length) show(box, html`${raw(nopes.length ? NOPE_I : CHECK_I)}<span><strong>Heads up:</strong>
          ${nopes.length ? html`${personName(who)} put ${bold(nopes)} in their nopes.` : nothing}
          ${owned.length ? html`${personName(who)} already has ${bold(owned)}.` : nothing}</span>`);
        if (hits.length) saveBtns.forEach((b) => relabel(b, "Save anyway"));
        const was = form.dataset.nopeShown === "1";
        form.dataset.nopeShown = hits.length ? "1" : "";
        if (hits.length && !was) buzz();
        return { hits, was };
      };
      // Also for others in their household (a board game for the whole family): its price counts evenly against each.
      let alsoSubject = null;
      const also = new Set(idea.for_ids ? idea.for_ids.slice(1) : opts.alsoFor || []);
      const syncAlso = () => {
        const box = $("#alsoFor", el);
        const who = form.subjectId?.value || idea.subject_id;
        if (who === alsoSubject) return;
        alsoSubject = who;
        const them = everyone().find((m) => m.id === who);
        const mates = them?.householdId && them.householdId !== state.me.household?.id
          ? everyone().filter((m) => m.householdId === them.householdId && m.id !== who && m.id !== state.me.id) : [];
        if (who !== idea.subject_id) also.clear();
        if (!mates.length) { box.replaceChildren(); return; }
        show(box, html`<div class="field"><span>Also for</span><div class="chips also-chips">${mates.map((m) =>
          html`<button class="chip" type="button" data-also=${m.id} aria-pressed=${String(also.has(m.id))}>${raw(avatar(m.name, m.id, "xs"))}${m.name}</button>`)}</div>
          <small class="hint" id="alsoHint"></small></div>`);
        const hint = () => { $("#alsoHint", box).textContent = also.size ? `For ${also.size + 1} people. It counts evenly against each of them.` : "For the whole family? Tap the others it's for."; };
        box.querySelectorAll("[data-also]").forEach((b) => (b.onclick = () => {
          also.has(b.dataset.also) ? also.delete(b.dataset.also) : also.add(b.dataset.also);
          b.setAttribute("aria-pressed", String(also.has(b.dataset.also)));
          buzz(); hint();
        }));
        hint();
      };
      const sync = () => {
        checkNopes();
        syncOcc();
        syncAlso();
        const see = form.elements.see.value, them = who() ? personName(who()) : "";
        const mates = andList(ideaMates().map((m) => m.name));
        const also = isGetting() ? " and that you're getting it" : " and get it";
        $("#shareHint", el).textContent = see === "all" ? `Everyone in your circles except ${them || "them"} can see it${also}.`
          : see === "household" ? `${mates} can see it${also}. ${them || "They"} never will.`
          : "Only you can see it.";
        $("[data-see-sum]", form).textContent = see === "all" ? `You and others shopping for ${them || "them"}` : see === "household" ? `You and ${mates}` : "Only you";
        const label = $("#nopeWarn", el).hidden ? `${isGetting() ? "Save gift" : "Save idea"}${them ? ` for ${them}` : ""}` : "Save anyway";
        saveBtns.forEach((b) => relabel(b, label));
        // When adding a gift you're getting, the price you type is what you paid.
        if (isNew && isGetting() && form.paid && document.activeElement === form.price) form.paid.value = form.price.value;
      };
      form.addEventListener("change", sync);
      form.addEventListener("input", sync);
      // Several links pasted at once: an idea each.
      const saveLinks = async (links) => {
        const to = who();
        if (!to) throw new Error("Choose who it's for.");
        await saveEach(links, (x) => api("idea/save", { ...x, subjectId: to, shared: false, household: form.elements.see.value !== "me" }));
        closeSheet();
        toast(`${links.length} ideas saved for ${personName(to)}`);
        render();
      };
      wireQuick(form, pickKind, { saveLinks });
      sync();
      if (pick && kind) pickKind(kind, false, !isNew);
      if (card) form.showCard(true);
      if (opts.photo) form.takePhoto(opts.photo);
      wireForm(form, async (d) => {
        if (pick && !form.dataset.kind && !quick) throw new Error("Pick what kind of gift it is.");
        if (!d.title.trim()) form.askName?.();
        // Filled in by a link without typing: show the heads up first, save on the next tap.
        const { hits, was } = checkNopes();
        if (hits.length && !was) return $("#nopeWarn", el).scrollIntoView({ block: "center", behavior: "smooth" });
        const payload = { id: idea.id, subjectId: d.subjectId || idea.subject_id, title: d.title, url: d.url, price: d.price, priceAuto: autoPrice(form), note: d.note, shared: d.see === "all", household: d.see !== "me", image: imageFor(form), photo: form.dataset.photo === undefined ? undefined : form.dataset.photo || null, ...sc.values(), unfilled: form.dataset.unfilled === "1", nameGuess: form.dataset.nameGuess === "1" };
        if ($("#alsoFor [data-also]", el) || idea.for_ids) payload.alsoFor = [...also];
        if (payload.unfilled) refreshSoon(form.lookupDone?.());
        if (!boughtByOther) {
          payload.bought = !!d.bought; payload.paid = d.paid;
          if (payload.bought) payload.occasion = occasion();
          if (d.bought === "2") payload.status = "home";
        }
        if (form.elements.priceRange) payload.priceRange = toCents(d.price) != null ? null : d.priceRange || null;
        if (form.elements.category) payload.category = d.category || null;
        // A gift card idea reads as one ("Target" becomes "Target gift card").
        if (pick && form.dataset.kind === "giftcard" && !/gift ?card/i.test(payload.title)) payload.title = `${payload.title.trim()} gift card`;
        if (!payload.subjectId) throw new Error("Choose who it's for.");
        await api("idea/save", payload);
        closeSheet();
        // Saved for someone whose page you're not on: offer a shortcut there.
        const more = isNew ? { label: "Add another", fn: () => addThing(payload.subjectId, { idea: true }) } : null;
        if (isNew && !payload.bought && state.person !== payload.subjectId && state.tab !== "notes") toast(`Saved for ${personName(payload.subjectId)}`, () => setTab("family", payload.subjectId), "View", false, more);
        else toast(isNew && payload.bought ? `Gift for ${personName(payload.subjectId)} added` : "Saved", null, "Undo", false, more);
        if (isNew && payload.bought && payload.subjectId) state.openPeople.add(payload.subjectId);
        render();
      });
      $("#removeIdea", el)?.addEventListener("click", async () => {
        if (!(await ask("Delete this idea?", { yes: "Delete", danger: true }))) return;
        try { await api("idea/remove", { id: idea.id }); closeSheet(); toast("Deleted"); render(); }
        catch (e) { oops(e); }
      });
    });
}

