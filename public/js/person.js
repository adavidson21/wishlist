// Someone else's list, pet and household pages, the chat about a person, and people you look after.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- someone else's list ----------
// Filters and sort for someone's list. Reset when you open a different person.
import { $, DI, LOCK } from "./base.js";
import { BACK, CATS, CHECK, CHEV, CONFETTI, GIFT_SM, HELP_Q, MSG, OUT, PENCIL, PHOTOS, PLUS, SPIN, STAR, addedOn, api, ask, avatar, buzz, catIcon, catOf, closeSheet, dupeTag, esc, estFound, everyone, group, groupName, heroTitle, host, householdAuto, householdLabel, iconTile, imageFound, isGuess, justMePeople, keeperName, liveSeen, load, loadTracker, lockTip, money, multi, myHouseholdId, nameFields, notePhotos, occName, occPicker, occTag, offApp, oops, openSheet, paintLive, personName, photoRowHtml, photoUrl, picTap, plural, priceIn, reduceMotion, refreshMe, render, renderLive, setHero, setTab, sheet, sidePrice, state, tile, tileAvatar, tip, toast, wireForm, wireOccPicker, wirePhotoRow, xmasOnly } from "./core.js";
import { DOTS, giftBox, guidedThisVisit, party, tourEl, wireGiftBox } from "./welcome.js";
import { CHECK_SM, FILTER_I, LINK_I, MINE_TOOLS_AT, ownOrder, simpleBtn, simpleText } from "./my-list.js";
import { EXT_I, FLEX_SAY, LINK_TAGS, addThing, brandOf, detailChips, editItem, lkCard, lkStatus, nameBlock, rangeLabel, squarePhoto } from "./add.js";
import { HANDOFF_I, MY_PEOPLE, SEND, forWho, markSeen, personBudget, pickedCircle, sendPersonalInvite, shareInvite } from "./circles.js";
import { afterJustMe, budgetCards, coachTour, editIdea, ideaCard, ideaMates, ideaRow, openBudgetFor, openHhSheet, openJustMe, openPurchase, paintGivenCard, stepPill, viewOcc, wireIdeaCards, wireIdeaRows, xmasYear } from "./budget.js";
import { giveGiftCard, heldCard, pickGiftCards, gotSelfSection, openedCard, receivedSection, shareOutside, theirGiftCards, wireOpened, wireReceived } from "./sharing.js";
import { SIZES_STALE_DAYS, SIZE_ALL, andList, bdayIn, bdayPick, bdayText, birthdayPill, daysSince, heroCover, hintsCard, knowCard, monthsAgo, openBdPick, sizeFieldsHtml, tagList } from "./profile.js";
import { swRow } from "./settings.js";
import { html, nothing, raw, show } from "./view.js";
export const PRICE_BUCKETS = [["u25", "Under $25", 0, 2500], ["25-50", "$25 to $50", 2500, 5000], ["50-100", "$50 to $100", 5000, 10000], ["100", "$100+", 10000, Infinity]];
// Simple list on other people's lists, remembered on this device (separately from My list's layout).
const PEOPLE_SIMPLE_KEY = "wishlist-people-simple";
function peopleSimple(set) {
  if (set !== undefined) { try { set ? localStorage.setItem(PEOPLE_SIMPLE_KEY, "1") : localStorage.removeItem(PEOPLE_SIMPLE_KEY); } catch {} state.peopleSimple = set; }
  if (state.peopleSimple === undefined) { try { state.peopleSimple = localStorage.getItem(PEOPLE_SIMPLE_KEY) === "1"; } catch { state.peopleSimple = false; } }
  return state.peopleSimple;
}
const SORTS = [["top", "Their order"], ["must", "Top picks first"], ["low", "Lowest price"], ["high", "Highest price"], ["new", "Newest"]];
const freshView = () => ({ cat: "all", price: "all", sort: "top", open: false, mine: false, top: false, bought: false });
export const inBucket = (c, k) => { const b = PRICE_BUCKETS.find((x) => x[0] === k); return c != null && c >= b[2] && c < b[3]; };

// "Holiday Crew · Fam Squad", one short line under their name, when you're in 2+ circles.
function sharedLine(id) {
  if (!multi()) return "";
  const gs = state.groups.filter((g) => g.members.some((m) => m.id === id)).map((g) => g.name);
  return gs.length ? `<span class="realname shared" title="In ${esc(andList(gs))} with you">${esc(gs.join(" · "))}</span>` : "";
}

// Someone's list: the Filter sheet (sort and price), the same look as My list's. Every tap applies right away.
function openPersonFilter(view, buckets, apply) {
  const opt = (attr, k, label, on) => `<button class="chip" type="button" data-${attr}="${k}" aria-pressed="${on}">${esc(label)}</button>`;
  const body = () => `<h3>Sort and filter</h3>
    <div class="chips mf-chips mf-grid first" style="--cols:2" role="group" aria-label="Sort by">${SORTS.map(([k, l]) => opt("fsort", k, l, view.sort === k)).join("")}</div>
    ${buckets.length > 1 ? `<p class="mf-h">Price</p>
    <div class="chips mf-chips mf-grid" style="--cols:${buckets.length === 3 ? 3 : 2}">${buckets.map(([k, label]) => opt("fprice", k, label, view.price === k)).join("")}</div>` : ""}
    <div class="actions"><button class="btn quiet" type="button" id="pfReset">Reset</button><button class="btn primary" type="button" id="pfDone">Done</button></div>`;
  const wire = (el) => {
    const redo = () => { apply(); $("#sheetBody").querySelectorAll(":scope > :not(.grab):not(.sheet-close)").forEach((n) => n.remove()); $("#sheetBody").insertAdjacentHTML("beforeend", body()); wire($("#sheetBody")); };
    el.querySelectorAll("[data-fsort]").forEach((b) => (b.onclick = () => { view.sort = b.dataset.fsort; redo(); }));
    el.querySelectorAll("[data-fprice]").forEach((b) => (b.onclick = () => { view.price = view.price === b.dataset.fprice ? "all" : b.dataset.fprice; redo(); }));
    $("#pfReset", el).onclick = () => { Object.assign(view, { price: "all", sort: "top" }); redo(); };
    $("#pfDone", el).onclick = closeSheet;
  };
  openSheet(body(), wire);
}

export async function renderPerson(id) {
  const isLive = renderLive();
  const [list, t] = await Promise.all([load(`list?member=${encodeURIComponent(id)}`), loadTracker()]);
  if (!isLive()) return;
  state.tracker = t;
  notePhotos([list.member]);
  state.view ||= freshView();
  const view = state.view;
  const name = list.member.name;
  const plan = t?.people.find((p) => p.id === id);
  const sugg = list.suggestions || [];
  const mine = list.myIdeas || [];
   const all = list.items;
  state.personItems = all; // set before the cards render so linked wishes can show their partner's photo
  // Someone you look after: you add and edit their wishes and profile here.
  const manage = !!list.canManage;
  state.manageList = manage;
  // Whoever runs Hints can tidy up anyone's wishes (name, photo, link, details), but not add or remove them.
  state.fixList = !manage && !!state.me.owner?.you;
  state.chatCounts = list.chatCounts || {};

  // Summary numbers.
  const open = all.filter((i) => !i.claim && !i.removed);
  const gettingN = all.filter((i) => i.claim?.mine).length;
  // Already bought: anyone in your circles is getting it (you included). They never see this.
  const boughtN = all.filter((i) => i.claim).length;
  const topN = all.filter((i) => i.priority === "must" && !i.removed).length;
  markSeen(id, all.filter((i) => !i.removed).length);

  // Filter options: only categories and price ranges that are actually on the list.
  const catCount = {};
  for (const i of all) { const k = catOf(i); catCount[k] = (catCount[k] || 0) + 1; }
  const cats = CATS.filter(([k]) => catCount[k]);
  const buckets = PRICE_BUCKETS.filter(([k]) => all.some((i) => inBucket(i.price_cents, k)));
  if (view.cat !== "all" && !catCount[view.cat]) view.cat = "all";
  if (view.price !== "all" && !buckets.some(([k]) => k === view.price)) view.price = "all";

  const rank = (i) => (!i.claim ? 0 : i.claim.mine ? 1 : 2);
  const byPrice = (dir) => (a, b) => (a.price_cents == null) - (b.price_cents == null) || dir * ((a.price_cents ?? 0) - (b.price_cents ?? 0));
  const sorter = {
    top: (a, b) => rank(a) - rank(b) || ownOrder(a, b),
    must: (a, b) => rank(a) - rank(b) || (b.priority === "must") - (a.priority === "must") || ownOrder(a, b),
    low: byPrice(1),
    high: byPrice(-1),
    new: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
  }[view.sort] || (() => 0);
  const items = all
    .filter((i) => view.cat === "all" || catOf(i) === view.cat)
    .filter((i) => view.price === "all" || inBucket(i.price_cents, view.price))
    .filter((i) => !view.open || (!i.claim && !i.removed))
    .filter((i) => !view.mine || i.claim?.mine)
    .filter((i) => !view.bought || i.claim)
    .filter((i) => !view.top || (i.priority === "must" && !i.removed))
    .slice().sort(sorter);
  const filtering = view.cat !== "all" || view.price !== "all" || view.open || view.mine || view.top || view.bought;

  // Budget for their next occasion (Christmas or their birthday, whichever comes first), preferring one with a budget.
  let meter = "";
  const occs = plan?.occasions.filter((o) => !o.justBecause) || [];
  const next = occs.find((o) => personBudget(plan, o).budget != null) || occs[0];
  const share = next && personBudget(plan, next);
  // Tapping it opens their budget sheet (what you got them, ideas, past years), the same one Budget used to open.
  const forWhat = next && (xmasOnly(next) ? `${esc(name)} this Christmas` : `${esc(name)}'s ${occName(next)}`);
  if (share && share.budget != null) {
    const over = share.spent > share.budget;
    const pct = share.budget ? Math.min(100, Math.round((share.spent / share.budget) * 100)) : 100;
    meter = `<button class="hero-meter" type="button" id="heroBudget" aria-label="Budget for ${esc(name)}"><span class="bar"><i style="width:${over ? 100 : pct}%"></i></span>
      <span><b>${money(share.spent)}</b> of ${money(share.budget)} for ${forWhat}${share.ofHousehold ? `<small class="hero-meter-of">Even share of ${money(next.budget_cents)} for ${esc(share.ofHousehold.label)}</small>` : ""}</span>${CHEV}</button>`;
  } else if (share) {
    meter = `<button class="hero-meter quiet" type="button" id="heroBudget" aria-label="Budget for ${esc(name)}"><span>${share.spent ? `<b>${money(share.spent)}</b> spent for ${forWhat}` : `Budget and gifts for ${forWhat}`}</span>${CHEV}</button>`;
  }
  // Their household (tap for its page) and birthday sit in the header instead of cards of their own.
  const who = everyone().find((m) => m.id === id);
  const hhLabel = who?.householdId ? householdLabel(who.householdId) : "";
  const tag = dupeTag(who);
  const hhPets = who?.householdId ? petsOf(`h:${who.householdId}`) : [];
  const bday = list.member.profile?.birthday ? birthdayPill(list.member.profile) : "";
  const heroMeta = hhLabel || bday ? `<div class="hero-meta">${hhLabel ? `<button class="hero-hh" type="button" data-open-hh="${esc(who.householdId)}" aria-label="Household: ${esc(hhLabel)}">${tileAvatar(hhLabel, `h:${who.householdId}`)}<span>${esc(hhLabel)}${hhPets.length ? `<small> · ${petNames(hhPets)}</small>` : ""}</span>${CHEV}</button>` : ""}${bday}</div>` : "";
  const helpBtn = !manage && all.length ? `<button class="hero-help hero-q" type="button" id="personHelp" aria-label="How it works" title="How it works">${HELP_Q}</button>` : "";
  setHero(`${helpBtn ? `<div class="hero-top"><button class="back" type="button" id="backBtn">${BACK} Circles</button>${helpBtn}</div>` : `<button class="back" type="button" id="backBtn">${BACK} Circles</button>`}
    <div class="hero-row p-head">${avatar(name, id, true)}
      <div class="who-name"><h1>${esc(name)}'s list</h1>${list.member.fullName && list.member.fullName !== name ? `<span class="realname">${esc(list.member.fullName)}</span>` : ""}${tag && tag !== hhLabel ? `<span class="realname">${esc(tag)}</span>` : ""}${sharedLine(id)}</div>
      <button class="hero-edit" type="button" id="editBtn" aria-label="Nickname for ${esc(name)}" title="Nickname">${PENCIL}</button></div>${heroMeta}${meter}`, heroCover(list.member));

  // One quiet row like My list (how many, Simple list, Filter), then quick chips: All, Still available, You're getting,
  // Top picks and categories. Sort and price live in the Filter sheet. Categories and the sheet show from 8 wishes.
  const tools = all.length >= MINE_TOOLS_AT;
  if (!tools) { view.cat = "all"; view.price = "all"; }
  const xI = raw('<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>');
  const qchip = (attr, k, label, on, count, icon = "") =>
    html`<button class="chip" type="button" data-pq=${attr === "pq" ? k : nothing} data-cat=${attr === "cat" ? k : nothing} aria-pressed=${String(on)}>${raw(icon)}${label}${count != null ? html`<span class="chip-n">${count}</span>` : nothing}</button>`;
  const quick = [
    view.price !== "all" ? html`<button class="chip on-chip" type="button" data-poff="price">${PRICE_BUCKETS.find(([k]) => k === view.price)[1]}${xI}</button>` : null,
    qchip("pq", "all", "All", !filtering || (view.price !== "all" && view.cat === "all" && !view.open && !view.mine && !view.top && !view.bought), all.length),
    open.length && open.length < all.length ? qchip("pq", "open", "Still available", view.open, open.length) : null,
    boughtN ? qchip("pq", "bought", "Already bought", view.bought, boughtN, CHECK) : null,
    gettingN && gettingN < boughtN ? qchip("pq", "mine", "You're getting", view.mine, gettingN) : null,
    topN ? qchip("pq", "top", "Top picks", view.top, topN, STAR) : null,
    ...(tools && cats.length > 1 ? cats.map(([k, label]) => qchip("cat", k, label, view.cat === k, catCount[k], catIcon(k))) : []),
  ].filter(Boolean);
  const countLine = filtering ? `${items.length} of ${plural(all.length, "wish", "wishes")}` : plural(all.length, "wish", "wishes");
  const toolbar = html`<div class="mtools"><div class="mtools-row"><span class="mcount">${countLine}</span>${raw(simpleBtn("pSimple", peopleSimple()))}
      ${tools ? html`<button class="mfilter" type="button" id="pFilter" aria-haspopup="dialog">${raw(FILTER_I)}<span>Filter</span>${view.price !== "all" ? html`<span class="chip-n">1</span>` : nothing}</button>` : nothing}</div>
    ${quick.length > 1 ? html`<div class="chips mchips" role="group" aria-label="Filter">${quick}</div>` : nothing}</div>`;

  const offline = !manage && offApp(everyone().find((m) => m.id === id));
  const simple = peopleSimple();
  const keeper = offline ? keeperName(everyone().find((m) => m.id === id)) : "";
  // Wish list | Ideas, like My list's Wish list | Maybe. Ideas (yours and others') are never shown to this person.
  if (state.personTab?.id !== id) state.personTab = { id, tab: "list" };
  const ptab = state.personTab.tab;
  const ideaN = sugg.length + mine.length;
  const pswitch = html`<div class="mswitch pswitch" role="tablist" aria-label=${`${name}'s list`} data-on=${ptab}><span class="mind"></span>
    <button type="button" role="tab" id="psList" data-ptab="list" aria-selected=${String(ptab === "list")} aria-controls="pPanel">Wish list<span class="chip-n">${all.length}</span></button>
    <button type="button" role="tab" id="psIdeas" data-ptab="ideas" aria-selected=${String(ptab === "ideas")} aria-controls="pPanel">${raw(LOCK)} Ideas<span class="chip-n">${ideaN}</span></button></div>`;
  // Ideas: one photo grid, yours first. When others added some too, chips pick All, Added by me or Added by others.
  let iwho = state.personTab.who || "all";
  if (!sugg.length || !mine.length) iwho = "all";
  const shownIdeas = iwho === "me" ? mine : iwho === "others" ? sugg : [...mine, ...sugg];
  const ideaChips = sugg.length && mine.length ? html`<div class="chips mchips ichips" role="group" aria-label="Whose ideas">${[["all", "All", ideaN], ["me", "Added by me", mine.length], ["others", "Added by others", sugg.length]]
    .map(([k, l, c]) => html`<button class="chip" type="button" data-iwho=${k} aria-pressed=${String(iwho === k)}>${l}<span class="chip-n">${c}</span></button>`)}</div>` : nothing;
  const v = $("#view");
  (state.profileSizes ||= {})[id] = list.member.profile?.sizes || null;
  // Strings in raw() are the app's own cards (manage, chat bar, home, hints, gift cards, ideas), built with esc().
  const empty = html`<div class="empty">
        ${raw(giftBox(`Add your own idea for ${name}`))}
        <strong>${name} ${manage || offline ? "doesn't have any wishes yet" : "hasn't added any wishes yet"}</strong>
        <p>${manage ? (justMePeople().some((x) => x.id === id) ? `Add what ${name} would love, so it's here when you shop.` : `Add what ${name} would love, so everyone can see it.`)
          : offline ? `${name} isn't on Hints, so ${keeper} adds wishes for ${name}. Ask for a few, or jot down your own idea.`
          : `Give ${name} a little nudge, or jot down your own idea. ${name} will never see your ideas.`}</p>
        <div class="stack">${manage ? html`<button class="add" type="button" id="firstWish">${raw(PLUS)} Add the first wish for ${name}</button>`
          : offline ? html`<button class="add" type="button" data-ask-keeper>${raw(MSG)} ${keeper.startsWith("Someone") ? "Ask for wishes" : `Ask ${keeper} for wishes`}</button>`
          : html`<button class="add" type="button" id="nudge">${raw(MSG)} Send ${name} a reminder</button>`}</div>
      </div>`;
  const listPanel = html`${all.length ? html`${toolbar}
    <div class=${simple && items.length ? "clist" : "stack"}>${items.length ? items.map((i, n) => personRow(i, "item", n, simple))
      : html`<div class="nomatch"><strong>Nothing matches</strong><p>Try another category or price.</p><button class="btn small" type="button" id="clearFilters2">Show everything</button></div>`}</div>` : empty}
    ${raw(theirGiftCards(list.giftCards, name, id))}
    ${manage ? raw(receivedSection(list.received, id)) : nothing}
    ${gotSelfSection(list.gotSelf, name)}
    <div id="givenSlot"></div>`;
  const ideasPanel = html`<div class="maybe-head"><span class="lockdot">${raw(LOCK)}</span><strong>${name} never sees these</strong>${raw(tip(ideaMates().length ? "Your household sees yours unless you pick Just me." : "Only you see yours, unless you share one."))}</div>
    ${ideaChips}
    ${shownIdeas.length ? html`<div class="mgrid igrid">${shownIdeas.map((i, n) => ideaCard(i, n, i.mine ? null : i.author_name))}</div>` : nothing}
    <div class="stack">
      <button class="add soft" type="button" id="addIdea">${raw(PLUS)} Add your own idea for ${name}</button>
    </div>`;
  show(v, html`<div class="person-layout"><div class="person-side">
    ${manage ? html`${manageCard(list, name)}${raw(openedCard(list.askOpened, id, name))}${raw(heldCard(list.held, id, name))}` : nothing}
    ${offline ? html`<p class="offapp-note">${name} isn't on Hints. ${keeper} looks after ${name}'s list.${all.length && all.length < 3 ? html` <button class="linkbtn" type="button" data-ask-keeper>Ask for more wishes</button>` : nothing}</p>` : nothing}
    ${chatBar(id, name)}
    ${who?.householdId ? nothing : homeCard(who, manage)}
    ${hintsCard(list.member.profile)}
    ${knowCard(list.member.profile, { noBirthday: true })}</div><div class="person-main">
    ${pswitch}<div id="pPanel" role="tabpanel" aria-labelledby=${ptab === "ideas" ? "psIdeas" : "psList"}>
    ${ptab === "ideas" ? ideasPanel : listPanel}</div></div></div>`);
  $("#backBtn").onclick = () => setTab("family");
  $("#editBtn").onclick = () => editPerson(list.member);
  $("#heroBudget")?.addEventListener("click", () => openBudgetFor(t, plan, next));
  $("#addIdea")?.addEventListener("click", () => addThing(id));
  v.querySelectorAll("[data-iwho]").forEach((b) => (b.onclick = () => { state.personTab.who = b.dataset.iwho; render(); }));
  v.querySelectorAll("[data-oidea]").forEach((el) => {
    const open = () => { const x = sugg.find((r) => r.id === el.dataset.oidea); if (x) wishDetails(el, "idea", x, name); };
    el.onclick = (e) => { if (!e.target.closest("a, button")) open(); };
    el.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); open(); } };
  });
  v.querySelectorAll("[data-ptab]").forEach((b) => (b.onclick = () => {
    if (state.personTab.tab === b.dataset.ptab) return;
    state.personTab.tab = b.dataset.ptab;
    render();
  }));
  $("#chatBar")?.addEventListener("click", () => openChat(id));
  wireHomeCard(v, everyone().find((m) => m.id === id), manage);
  if (state.chatOnLoad) { const gid = state.chatOnLoad; state.chatOnLoad = null; openChat(id, typeof gid === "string" ? { group: gid } : {}); }
  v.querySelectorAll("[data-ask]").forEach((b) => (b.onclick = () => {
    const [kind, itemId] = b.dataset.ask.split(":");
    const x = (kind === "item" ? all : sugg).find((r) => r.id === itemId);
    if (x) openChat(id, { tag: { kind, id: itemId, title: x.title } });
  }));
  $("#nudge")?.addEventListener("click", () => shareInvite(group(), name));
  $("#askChat")?.addEventListener("click", () => openChat(id));
  // Someone not on Hints with an empty or short list: nudge whoever looks after it (once a week per person).
  document.querySelectorAll("[data-ask-keeper]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { const r = await api("managed/ask", { memberId: id }); buzz(); toast(`We let ${r.keeper} know`); b.textContent = "Asked"; }
    catch (e) { oops(e.message); b.disabled = false; }
  }));
  if (manage) { wireManageCard(v, list, name, id); wireOpened(v, list.askOpened, id); wireReceived(v, id); }
  else if (state.fixList) v.querySelectorAll("[data-edit-wish]").forEach((b) => (b.onclick = () => {
    const item = all.find((x) => x.id === b.dataset.editWish);
    if (item) editItem(item, { as: id, fix: true });
  }));
  paintGivenCard($("#givenSlot", v), id, name);
  wireGiftBox(v, () => { state.personTab.tab = "ideas"; addThing(id); });
  const redo = () => render();
  $("#pSimple", v)?.addEventListener("click", () => { peopleSimple(!simple); redo(); });
  $("#hero").querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => openHousehold(b.dataset.openHh)));
  v.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => { view.cat = view.cat === b.dataset.cat ? "all" : b.dataset.cat; redo(); }));
  v.querySelectorAll("[data-poff]").forEach((b) => (b.onclick = () => { view.price = "all"; redo(); }));
  // All clears every filter; the others switch one on (or off again), one at a time.
  v.querySelectorAll("[data-pq]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.pq, was = k !== "all" && view[k];
    view.open = view.mine = view.top = view.bought = false;
    if (k === "all") { view.cat = "all"; view.price = "all"; }
    else if (!was) view[k] = true;
    redo();
  }));
  $("#pFilter", v)?.addEventListener("click", () => openPersonFilter(view, buckets, redo));
  for (const b of v.querySelectorAll("#clearFilters, #clearFilters2")) b.onclick = () => { Object.assign(view, freshView(), { sort: view.sort }); redo(); };
  // Keep the chosen chip in view when the row scrolls sideways.
  v.querySelectorAll('.chip[aria-pressed="true"]').forEach((c) => c.scrollIntoView({ block: "nearest", inline: "nearest" }));
  wireIdeaCards(v, mine, name, id);
  v.querySelectorAll("[data-give]").forEach((b) => (b.onclick = () => giveGiftCard(list.giftCards.find((c) => c.brand === b.dataset.give), list.member, name, id)));
  const byKind = { item: all, idea: sugg };
  state.personItems = all;
  // Tapping a card (not one of its buttons or links) opens the full details, read only.
  v.querySelectorAll("article.wish[data-key]").forEach((el) => {
    const open = () => {
      const [kind, itemId] = el.dataset.key.split(":");
      const x = byKind[kind]?.find((r) => r.id === itemId);
      if (x) wishDetails(el, kind, x, name);
    };
    el.onclick = (e) => { if (!e.target.closest("a, button, input, label, .tip")) open(); };
    el.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); open(); } };
  });
  v.querySelectorAll("[data-mark]").forEach((b) => (b.onclick = () => {
    const [kind, itemId] = b.dataset.mark.split(":");
    const x = byKind[kind].find((r) => r.id === itemId);
    if (kind === "item" && x.claim?.mine && x.claim.chipIn && x.gift?.group) return groupSheet(x, name, id);
    // A gift you're getting opens its own card, the same one as on Gifts (price, occasion, steps, tracking).
    // A wish that wants several keeps the short sheet, which has How many.
    if (x.claim?.mine && !x.claim.chipIn && (kind === "idea" || (x.gift?.quantity ?? 1) === 1) && openPurchase(kind, x.id)) return;
    markPurchased(kind, x, name, id, { list: all });
  }));
  v.querySelectorAll("[data-also-got]").forEach((b) => (b.onclick = () => boughtToo(all.find((x) => x.id === b.dataset.alsoGot))));
  v.querySelectorAll("[data-also-back]").forEach((b) => (b.onclick = () => notMineToo(all.find((x) => x.id === b.dataset.alsoBack))));
  v.querySelectorAll("[data-chip]").forEach((b) => (b.onclick = () => {
    const itemId = b.dataset.chip.split(":")[1];
    markPurchased("item", all.find((x) => x.id === itemId), name, id, { chip: true });
  }));
  $("#personHelp")?.addEventListener("click", () => personTour(name, true));
  // First time on someone's list with something still to get: walk through getting and splitting a gift.
  if (!manage && open.length && !personTourSeen()) setTimeout(() => {
    if ($("#personHelp") && !tourEl.open && !sheet.open) personTour(name);
  }, 700);
}

// ---------- pets and household pages ----------
// Pets aren't people (no list or login): a name, what kind, one line of notes and a photo, so gift-givers
// know about them. They live on a household, or on someone who isn't in one (src/lib/households.js and src/api/households.js, migration 0037).
// state.pets: { "h:<householdId>": [...], "m:<memberId>": [...] }.
const PET_KINDS = [["dog", "Dog", "dog"], ["cat", "Cat", "cat"], ["bird", "Bird", "bird"], ["fish", "Fish", "fish"], ["bunny", "Bunny", "bunny"], ["reptile", "Reptile", "turtle"], ["horse", "Horse", "horse"], ["other", "Other", "paw"]];
export const PET_KIND = Object.fromEntries(PET_KINDS.map(([k, label, icon]) => [k, { label, icon }]));
const petIcon = (pet, size = 16) => DI((PET_KIND[pet.kind] || PET_KIND.other).icon, size);
export const petsOf = (key) => state.pets?.[key] || [];
export function petAvatar(pet, size) {
  const key = `p:${pet.id}`;
  const pic = PHOTOS.has(key) ? `<img src="${esc(photoUrl(key))}" alt="" loading="lazy" data-gone="remove">` : "";
  return `<span class="avatar pet-av${size ? ` ${size}` : ""}" aria-hidden="true">${petIcon(pet, "1.05em")}${pic}</span>`;
}
// Days until a pet's birthday, or null when it has none. Just for fun: never an occasion, budget or reminder.
const petBdayIn = (pet) => (pet?.birthday ? bdayIn(pet.birthday) : null);
// A pet's favorite things, one line split on commas: "squeaky ducks, peanut butter" -> two chips.
export const petFavs = (pet) => String(pet?.favorites || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8);
// "(dog) Biscuit · (cat) Max", with a cake in the week before a birthday and a party popper on the day.
const petBday = (p) => { const n = petBdayIn(p); return n === 0 ? ` ${DI("party", 15)}` : n != null && n <= 7 ? ` ${DI("cake", 15)}` : ""; };
const petNames = (pets) => pets.map((p) => `${petIcon(p, 15)} ${esc(p.name)}${petBday(p)}`).join(" · ");
// Short form for busy lists: a paw and "3 pets" (the name when there's just one), plus any birthday mark.
export const petCount = (pets) => `<span class="pet-count">${pets.length === 1 ? petIcon(pets[0], 15) : DI("paw", 15)} ${pets.length === 1 ? esc(pets[0].name) : `${pets.length} pets`}${pets.map(petBday).find(Boolean) || ""}</span>`;
// "(cake) March 14 · in 5 days", gold in the month before.
export function petBdayPill(pet) {
  if (!pet.birthday) return "";
  const n = bdayIn(pet.birthday);
  const soon = n === 0 ? "today!" : n === 1 ? "tomorrow" : n <= 30 ? `in ${n} days` : "";
  return `<span class="pf-pill${soon ? " gold" : ""}">${DI("cake", 15)}${esc(bdayText(pet.birthday))}${soon ? ` · ${soon}` : ""}</span>`;
}
// Who can change a household: the people in it, and the admin of a circle someone in it is in (the API checks too).
const canEditHousehold = (id) => !!id && (id === myHouseholdId()
  || state.groups.some((g) => g.createdBy === state.me.id && g.members.some((m) => m.householdId === id)));
export function openHousehold(id) {
  state.tab = "family"; state.person = null; state.household = id; state.view = null;
  const h = `#household/${id}`;
  if (location.hash !== h) history.pushState(null, "", h);
  window.scrollTo(0, 0);
  render();
}

// The Pets card. owner: what pet/save needs for a new pet ({ householdId } or { as }); edit: you can change them.
// petAvatar, petBdayPill, petNames and tagList return escaped strings, so they go in raw().
export function petsCard(pets, { edit, title = "Pets", empty = "" } = {}) {
  if (!pets.length && !edit) return nothing;
  return html`<section class="hcard" data-pets>
    <h3 class="hcard-h"><span class="ico" style="background:var(--gold-soft);color:var(--gold-ink)">${raw(DI("paw", 20))}</span>${title}${pets.length ? html` <small>${pets.length}</small>` : nothing}</h3>
    ${pets.length ? html`<div class="pets">${pets.map((p) => html`<div class="pet">${petBdayIn(p) === 0
          ? html`<button class="pet-bday" type="button" data-pet-party aria-label=${`It's ${p.name}'s birthday!`}>${raw(petAvatar(p))}<span class="pb-party">${raw(DI("party", 22))}</span></button>` : raw(petAvatar(p))}<div class="pet-txt"><strong>${p.name}</strong>
        <small>${(PET_KIND[p.kind] || PET_KIND.other).label}</small>${p.birthday ? html`<div class="pet-meta">${raw(petBdayPill(p))}</div>` : nothing}
        ${p.notes ? html`<p>${p.notes}</p>` : nothing}${petFavs(p).length ? html`<div class="pet-favs">${raw(tagList(petFavs(p), "love"))}</div>` : nothing}</div>
        ${edit ? html`<button class="btn small quiet" type="button" data-pet-edit=${p.id}>Edit</button>` : nothing}</div>`)}</div>
      ${edit ? html`<button class="btn small" type="button" data-pet-add style="margin-top:14px">${raw(PLUS)} Add a pet</button>` : nothing}`
    : html`<div class="hcard-empty">${empty || "Got pets? Add them so your people can spoil them too."}
      <br><button class="btn small" type="button" data-pet-add>${raw(PLUS)} Add a pet</button></div>`}
  </section>`;
}
export function wirePetsCard(root, pets, owner) {
  const card = root.querySelector("[data-pets]");
  if (!card) return;
  card.querySelectorAll("[data-pet-add]").forEach((b) => (b.onclick = () => editPet(null, owner)));
  card.querySelectorAll("[data-pet-party]").forEach((b) => (b.onclick = () => {
    const r = b.getBoundingClientRect();
    party(r.left + r.width / 2, r.top + r.height / 2, 28); buzz();
  }));
  card.querySelectorAll("[data-pet-edit]").forEach((b) => (b.onclick = () => editPet(pets.find((p) => p.id === b.dataset.petEdit), owner)));
}

// Add or change a pet. The photo is kept until Save, so a new pet can have one from the start.
export function editPet(pet, owner) {
  let kind = pet?.kind || "dog";
  const [pbm, pbd] = pet?.birthday ? pet.birthday.split("-").map(Number) : [0, 0];
  let photo; // undefined: unchanged, "": remove, data URL: new
  const preview = () => {
    const had = pet && PHOTOS.has(`p:${pet.id}`) && photo === undefined;
    const src = photo || (had ? photoUrl(`p:${pet.id}`) : "");
    // picTap() takes and returns markup: the icon is the app's own and the photo address is escaped here.
    return raw(picTap(`<span class="avatar huge pet-av" aria-hidden="true">${DI(PET_KIND[kind].icon, "1.05em")}${src ? `<img src="${esc(src)}" alt="">` : ""}</span>`, !!src, "data-pick-photo"));
  };
  openSheet(html`<h3>${pet ? pet.name : "Add a pet"}</h3>
    <form id="petForm" autocomplete="off"><div class="err" hidden></div>
      <div class="photo-row" id="petPhoto"></div>
      <input type="file" accept="image/*" id="petFile" hidden>
      <label class="field"><span>Name</span><input class="input" name="name" maxlength="40" required value=${pet?.name || ""} placeholder="Biscuit"></label>
      <div class="kind-field"><span>What kind?</span><div class="kind-pick" role="group" aria-label="What kind of pet">
        ${PET_KINDS.map(([k, label, icon]) => html`<button class="chip" type="button" data-kind=${k} aria-pressed=${String(k === kind)}>${raw(DI(icon, 18))} ${label}</button>`)}</div></div>
      <div class="field pet-bday-field"><span>Birthday <em>(optional)</em></span>${raw(bdayPick("bm", "bd", pbm, pbd))}</div>
      <label class="field"><span>Favorite things <em>(optional)</em></span><input class="input" name="favorites" maxlength="120" value=${pet?.favorites || ""} placeholder="Squeaky ducks, peanut butter, belly rubs"></label>
      <label class="field"><span>Good to know <em>(optional)</em></span><input class="input" name="notes" maxlength="200" value=${pet?.notes || ""} placeholder="Size L harness, destroys plush toys"></label>
      <button class="btn primary wide" type="submit">${pet ? "Save" : "Add pet"}</button>
      ${pet ? html`<button class="btn wide quiet danger" type="button" id="petDel" style="margin-top:8px">Remove pet</button>` : nothing}
    </form>`, (el) => {
    const row = $("#petPhoto", el), file = $("#petFile", el);
    const wireRow = () => {
      show(row, preview());
      row.querySelector("[data-pick-photo]").onclick = () => file.click();
      row.querySelector("[data-drop-photo]")?.addEventListener("click", () => { photo = ""; wireRow(); });
    };
    wireRow();
    file.onchange = async () => {
      const f = file.files[0];
      if (!f) return;
      file.value = "";
      try { const picked = await squarePhoto(f); if (picked) { photo = picked; wireRow(); } } catch (e) { oops(e.message); }
    };
    el.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => {
      kind = b.dataset.kind;
      el.querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      wireRow();
    }));
    if (!pet) setTimeout(() => $("#petForm", el).elements.name.focus(), 300);
    const done = (msg) => { closeSheet(); toast(msg); state.stale = true; render(); };
    wireForm($("#petForm", el), async ({ name, notes, favorites, bm, bd }) => {
      if (!!bm !== !!bd) throw new Error("Pick a month and a day, or leave both empty.");
      const birthday = bm ? `${String(bm).padStart(2, "0")}-${String(bd).padStart(2, "0")}` : "";
      await api("pet/save", { ...(pet ? { id: pet.id } : owner), name, notes, favorites, birthday, kind, ...(photo === undefined ? {} : { photo }) });
      buzz();
      done(pet ? "Saved" : `${name.trim()} added`);
    });
    $("#petDel", el)?.addEventListener("click", async () => {
      if (!(await ask(`Remove ${pet.name}?`, { yes: "Remove", danger: true }))) return;
      try { await api("pet/delete", { id: pet.id }); done(`${pet.name} removed`); } catch (e) { oops(e.message); }
    });
  });
}

// On someone's page: their household (tap for its page) and its pets. Someone not in a household: their own pets.
export function homeCard(m, manage) {
  if (!m) return nothing;
  if (m.householdId) {
    const pets = petsOf(`h:${m.householdId}`);
    const label = householdLabel(m.householdId);
    return html`<button class="hh-link" type="button" data-open-hh=${m.householdId}>${raw(tileAvatar(label, `h:${m.householdId}`))}
      <span class="mg-txt">Household: <strong>${label}</strong>${pets.length ? html`<small>Lives with ${raw(petNames(pets))}</small>` : nothing}</span>${raw(CHEV)}</button>`;
  }
  return petsCard(petsOf(`m:${m.id}`), { edit: manage || m.id === state.me.id, title: `${m.name}'s pets` });
}
function wireHomeCard(root, m, manage) {
  root.querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => openHousehold(b.dataset.openHh)));
  if (m && !m.householdId) wirePetsCard(root, petsOf(`m:${m.id}`), { as: m.id });
}

// A household's page: its picture and name, this Christmas's budget for them, its people (with how shopping for each is
// going), gift ideas for them, key dates, and its pets.
// Each person's line under their name: wishes, then where you are with their gift (Christmas, else their next occasion).
// p: their Budget entry (null: not someone you shop for). Not shopping for them (Budget's x / Who I'm buying for) says so.
function hhStatus(p) {
  if (!p) return nothing;
  if (p.skipped) return html`<span class="cbadge">Not shopping for</span>`;
  const o = viewOcc(p, "christmas") || p.occasions[0];
  if (!o) return nothing;
  if (o.done) return html`<span class="cbadge ok">${raw(CHECK_SM)} Done</span>`;
  if (o.purchases.length) {
    const { spent } = personBudget(p, o);
    return html`<span class="cbadge ok">Gift bought${spent ? ` · ${money(spent)}` : ""}</span>`;
  }
  return html`<span class="cbadge gold">Still need a gift</span>`;
}
// Key dates: everyone's birthday, the anniversary and the pets' birthdays, soonest first.
function hhDates(h, people, pets) {
  const list = [
    ...people.map((m) => ({ ...m, b: m.birthday || (m.occasions || []).find((o) => o.birthday)?.date?.slice(5) })).filter((m) => m.b).map((m) => ({ b: m.b, what: `${m.id === state.me.id ? "Your" : `${m.name}'s`} birthday`, face: raw(avatar(m.name, m.id, "sm")) })),
    ...(h.anniversary ? [{ b: h.anniversary, what: "Anniversary", face: html`<span class="hh-date-ico">${raw(DI("heart", 18))}</span>` }] : []),
    ...pets.filter((p) => p.birthday).map((p) => ({ b: p.birthday, what: `${p.name}'s birthday`, face: html`<span class="hh-date-ico">${raw(DI((PET_KIND[p.kind] || PET_KIND.other).icon, 18))}</span>` })),
  ].map((d) => ({ ...d, n: bdayIn(d.b) })).sort((a, b) => a.n - b.n);
  return list.map((d) => {
    const soon = d.n === 0 ? "Today!" : d.n === 1 ? "Tomorrow" : `In ${d.n} days`;
    return html`<div class="hh-date">${d.face}<span class="hh-date-t"><strong>${d.what}</strong><small>${bdayText(d.b)}</small></span><span class=${`hh-date-n${d.n <= 30 ? " soon" : ""}`}>${soon}</span></div>`;
  });
}
export async function renderHousehold(id) {
  const h = state.households[id];
  if (!h) {
    setHero(`<button class="back" type="button" id="backBtn">${BACK} Circles</button>${heroTitle("", "Household not found")}`);
    show($("#view"), html`<div class="empty"><p>You can only see households you share a circle with.</p></div>`);
    $("#backBtn").onclick = () => setTab("family");
    return;
  }
  const label = householdLabel(id);
  const mine = id === myHouseholdId();
  const edit = canEditHousehold(id);
  const pets = petsOf(`h:${id}`);
  const known = new Map(everyone().map((m) => [m.id, m]));
  const people = h.memberIds.map((pid) => known.get(pid) || (pid === state.me.id ? { id: pid, name: state.me.name, birthday: state.me.birthday } : null)).filter(Boolean);
  setHero(`<button class="back" type="button" id="backBtn">${BACK} Circles</button>
    <div class="hero-row">${tileAvatar(label, `h:${id}`, true)}
      <div class="who-name"><h1>${esc(mine ? "Your household" : label)}</h1>${mine && h.name ? `<span class="realname">${esc(label)}</span>` : ""}</div>
      ${edit ? `<button class="hero-edit" type="button" id="hhEdit" aria-label="Edit household name, photo and anniversary">${PENCIL}<span>Edit</span></button>` : ""}</div>`);
  $("#backBtn").onclick = () => setTab("family");
  const v = $("#view");
  const draw = (t) => {
    const plan = new Map((t?.people || []).map((p) => [p.id, p]));
    const others = people.filter((m) => m.id !== state.me.id);
    // This Christmas's budget for them: the household's own card when you plan for them together, else their cards added up.
    const cards = t && !mine ? budgetCards(t, "christmas") : [];
    const hc = cards.find((c) => c.h?.id === id);
    const mc = hc ? [] : cards.filter((c) => !c.h && others.some((m) => m.id === c.p.id));
    const o = hc ? hc.o : mc.length ? { budget_cents: mc.some((c) => c.o.budget_cents != null) ? mc.reduce((n, c) => n + (c.o.budget_cents || 0), 0) : null, spent_cents: mc.reduce((n, c) => n + (c.o.spent_cents || 0), 0) } : null;
    const allOff = !mine && others.length && others.every((m) => plan.get(m.id)?.skipped);
    let budgetHtml = nothing;
    if (o) {
      const budget = o.budget_cents, spent = o.spent_cents || 0;
      const over = budget != null && spent > budget;
      const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
      const big = budget == null ? `${money(spent)} spent` : over ? `${money(spent - budget)} over` : `${money(budget - spent)} left`;
      const small = budget == null ? `No budget yet · Christmas ${xmasYear(t)}` : `${money(spent)} of ${money(budget)} · Christmas ${xmasYear(t)}`;
      budgetHtml = html`<button class="b-sum hh-budget" type="button" id="hhBudget" aria-label=${`Budget for ${label}: ${big}`}>
        <span class="b-sum-top"><span><b class=${over ? "over" : ""}>${big}</b> <small>${small}</small></span>${raw(CHEV)}</span>
        ${budget != null ? html`<span class=${`meter b-sum-meter${over ? " over" : ""}`}><i style=${`width:${over ? 100 : pct}%`}></i></span>` : nothing}</button>`;
    } else if (allOff) budgetHtml = html`<p class="subtle hh-off">You're not shopping for ${label} this year. Add them back in Gifts.</p>`;
    // Gift ideas for anyone here (one for several of them shows once, "For everyone"). Not on your own household's page.
    const ids = others.map((m) => m.id);
    const ideas = mine || !t ? [] : [...new Map(others.flatMap((m) => plan.get(m.id)?.ideas || []).map((i) => [i.id, i])).values()];
    const ideaFor = (i) => { const w = forWho(i, ids); return w === "everyone" ? "everyone" : w || personName(i.subject_id); };
    const ideasHtml = mine || !t || !ids.some((pid) => plan.has(pid)) ? nothing : html`<div class="label occ-label bs-label hh-label"><span>Gift ideas${ideas.length ? html`<span class="chip-n">${ideas.length}</span>` : nothing}</span>
        <button class="linkbtn" type="button" id="hhIdea" aria-label=${`Add a gift idea for ${label}`}>${raw(PLUS)} Add</button></div>
      ${ideas.length ? html`<div class="stack">${ideas.map((i) => ideaRow(i, others.length > 1 ? ideaFor(i) : ""))}</div>`
        : html`<p class="subtle">${others.length > 1 ? "No ideas yet. Add one for one of them, or something for the whole house." : "No ideas yet."}</p>`}`;
    const dates = hhDates(h, people, pets);
    const datesHtml = dates.length || edit ? html`<div class="label hh-label">Key dates</div>
      ${dates.length ? html`<div class="hh-dates">${dates}</div>` : nothing}
      ${edit && !h.anniversary ? html`<div class="b-quiet hh-quiet"><button class="linkbtn" type="button" id="hhAnniv">${raw(PLUS)} Add an anniversary</button></div>` : nothing}` : nothing;
    // No pets: just a quiet link (the full card comes once there's one).
    const petsHtml = pets.length ? html`<div style="margin-top:22px">${petsCard(pets, { edit })}</div>`
      : edit ? html`<div class="b-quiet hh-quiet hh-pets" data-pets><button class="linkbtn" type="button" data-pet-add>${raw(PLUS)} Add a pet</button></div>` : nothing;
    show(v, html`${budgetHtml}<div class="label hh-label">People</div>
      <div class="stack">${people.map((m) => html`<button class="member" type="button" data-open-person=${m.id}>${raw(avatar(m.name, m.id))}
        <span class="who"><strong>${m.id === state.me.id ? `${m.name} (you)` : m.name}</strong>${m.itemCount != null || (m.id !== state.me.id && plan.get(m.id)) ? html`<small class="hh-sub">${m.itemCount != null ? html`<span>${plural(m.itemCount, "wish", "wishes")}</span>` : nothing}${m.id !== state.me.id ? hhStatus(plan.get(m.id)) : nothing}</small>` : nothing}</span>${raw(CHEV)}</button>`)}</div>
      ${ideasHtml}${datesHtml}${petsHtml}`);
    v.querySelectorAll("[data-open-person]").forEach((b) => (b.onclick = () => (b.dataset.openPerson === state.me.id ? setTab("profile") : setTab("family", b.dataset.openPerson))));
    wirePetsCard(v, pets, { householdId: id });
    $("#hhBudget", v)?.addEventListener("click", () => {
      if (hc) return openHhSheet(hc);
      if (mc.length === 1) return openBudgetFor(t, mc[0].p, mc[0].o);
      setTab("notes");
    });
    wireIdeaRows(v, ideas);
    $("#hhIdea", v)?.addEventListener("click", () => {
      const first = others.find((m) => plan.has(m.id)) || others[0];
      editIdea(null, first.id, { chooser: true, alsoFor: others.filter((m) => m !== first).map((m) => m.id) });
    });
    $("#hhAnniv", v)?.addEventListener("click", () => editHh(true));
  };
  const editHh = (focusDate = false) => {
    const auto = householdAuto(people.map((m) => m.name));
    const back = (msg) => { closeSheet(); toast(msg); state.stale = true; render(); };
    const [am, ad] = h.anniversary ? h.anniversary.split("-").map(Number) : [0, 0];
    openSheet(html`<h3>${label}</h3>
      ${raw(photoRowHtml(label, `h:${id}`))}
      <hr class="set-div">
      <form id="hhRename2" autocomplete="off"><div class="err" hidden></div>
        <label class="field"><span>Household name</span><input class="input" name="name" maxlength="40" value=${h.name || ""} placeholder=${auto}></label>
        <div class="field"><span>Anniversary <em>(optional)</em></span>${raw(bdayPick("am", "ad", am, ad, { label: "Anniversary", icon: "heart" }))}</div>
        <button class="btn primary wide" type="submit">Save</button></form>`, (el) => {
      wirePhotoRow(el, async (photo) => { await api("household/photo", { householdId: id, photo }); back(photo ? "Photo saved" : "Photo removed"); });
      if (focusDate) setTimeout(() => openBdPick($("#hhRename2", el)), 300);
      wireForm($("#hhRename2", el), async ({ name, am: m, ad: d }) => {
        if (!!m !== !!d) throw new Error("Pick a month and a day, or leave both empty.");
        const anniversary = m ? `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
        await api("household/rename", { householdId: id, name, anniversary });
        back("Household saved");
      });
    });
  };
  $("#hhEdit")?.addEventListener("click", () => editHh());
  // Draw right away from what's loaded, then again once Budget's numbers are in.
  draw(state.tracker || null);
  const isLive = renderLive();
  const t = await loadTracker();
  if (!isLive() || !t) return;
  state.tracker = t;
  draw(t);
}

// ---------- someone's list walkthrough ----------
// Spotlight steps for getting a gift, splitting one and asking the circle, the first time you open a list with
// open wishes. Replayable from "How it works" in their hero. Seen state is per device (wishlist-person-tour).
const PERSON_TOUR_KEY = "wishlist-person-tour";
function personTourSeen() { try { return !!localStorage.getItem(PERSON_TOUR_KEY); } catch { return true; } }
function personTour(name, force = false) {
  if ($(".coach") || (!force && (personTourSeen() || guidedThisVisit))) return;
  try { localStorage.setItem(PERSON_TOUR_KEY, "1"); } catch {}
  const n = name; // coachTour escapes titles and text
  const OPEN = ".wish:not(.mine):not(.taken)";
  const chip = $(".wish [data-chip]");
  const joining = chip && chip.textContent.trim() === "Chip in";
  const split = chip
    ? { sel: ".wish [data-chip]", title: joining ? "Chip in on a group gift" : "Splitting a bigger gift?",
        text: joining ? "Someone started a group gift here. Tap Chip in to join and add what you're putting in. Only your share counts in your budget."
          : "Tap Go in on it together to start a group gift and say what you're putting in (optional). Others in your circle can chip in too. Only your share counts in your budget." }
    // No wish offers it right now (they want several, or they're taken), so explain it on an open wish instead.
    : { sel: OPEN, title: "Splitting a bigger gift?",
        text: "Wishes that want just one have Go in on it together. Start a group gift and others in your circle can chip in their share." };
  coachTour([
    { sel: OPEN, title: `${n}'s wishes`, text: `Tap any wish to see the details and where to buy it. ${n} never sees who's getting what.` },
    { sel: `${OPEN} [data-mark]`, title: "Getting it? Tap here",
      text: "It's marked for everyone else so nobody doubles up, and it shows up in Gifts. Changed your mind? Tap Edit to take it back." },
    split,
    { sel: ".wish.taken", title: "Already covered", text: "Someone else is getting this one, so pick something else." },
    { sel: `${OPEN} [data-ask]`, title: "Not sure about something?", text: `Ask the circle, like what size. ${n} can't see the chat.` },
    { sel: '[data-pq="open"]', title: "Only what's left", text: "Tap this to hide wishes someone's already getting." },
    { sel: '[data-pq="bought"]', title: "Already bought", text: `See what's already been bought for ${n}, by you or anyone else.` },
  ], `How ${name}'s list works`, !force);
}

// ---------- chat about a person ----------
// A thread per circle about one person, which that person never sees (the API never sends it to them).
// Opened from the bar on their page, or "Ask about this" on a wish or suggestion (tagged to it).
// Chat checks for new messages every 20 seconds while it's open and showing, slowing to every minute once it's quiet
// (each check is a request and a database read). A new message, or sending one, speeds it back up.
const CHAT_POLL_MS = 20_000, CHAT_POLL_IDLE_MS = 60_000;
// Circles you share with them: one thread each.
const chatCircles = (personId) => state.groups.filter((g) => g.members.some((m) => m.id === personId) && g.members.some((m) => m.id === state.me.id));
const chatUnreadFor = (personId) => chatCircles(personId).reduce((n, g) => n + (g.members.find((m) => m.id === personId)?.chatUnread || 0), 0);

function chatBar(personId, name) {
  if (!chatCircles(personId).length) return nothing;
  const n = chatUnreadFor(personId);
  return html`<button class="chat-bar" type="button" id="chatBar">
    <span class="chat-ic">${raw(MSG)}</span>
    <span class="who"><strong>Chat about ${name}${n ? html`<span class="new-badge chat-badge">${n} new</span>` : nothing}</strong>
      <small>${raw(LOCK)} ${name} can't see this</small></span>${raw(CHEV)}
  </button>`;
}

export const chatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export function chatDay(iso) {
  const d = new Date(iso), t = new Date();
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() !== t.getFullYear() ? { year: "numeric" } : {}) });
}
const tagLabel = (tag) => (tag.title ? `re: ${tag.title}` : tag.kind === "item" ? "re: a removed wish" : "re: a removed idea");

function openChat(personId, opts = {}) {
  const circles = chatCircles(personId);
  if (!circles.length) return;
  const name = personName(personId);
  // Start in the circle with something unread, else the first one.
  let gid = opts.group || (circles.find((g) => g.members.find((m) => m.id === personId)?.chatUnread) || circles[0]).id;
  let msgs = [], admin = false, after = null, tag = opts.tag || null, editing = null, open = null, timer = null, changed = false;
  const starters = (t) => (t
    ? ["What size?", `Does ${name} still want this?`, "Is anyone already getting this?", "I'll get this. Can someone get something to go with it?"]
    : [`What size is ${name} these days?`, `Any ideas for ${name}?`, "Who's getting what?", "Want to go in on something together?"]);

  // The sheet and its messages are lit-html templates: names, circle names and messages are escaped by them.
  const loading = html`<p class="chat-empty">${raw(SPIN)}Loading...</p>`;
  openSheet(html`<div class="chat-sheet">
    <h3>Chat about ${name}</h3>
    <p class="chat-lock">${raw(LOCK)} ${name} can't see this</p>
    ${circles.length > 1 ? html`<div class="chat-circles" role="group" aria-label="Which circle">${circles.map((g) => html`<button class="chip" type="button" data-circle=${g.id}>${g.name}</button>`)}</div>` : nothing}
    <div class="chat-list" id="chatList" aria-live="polite">${loading}</div>
    <div class="chat-compose">
      <div id="chatPending"></div>
      <div class="chat-starters" id="chatStarters"></div>
      <form class="chat-form" id="chatForm">
        <textarea id="chatText" rows="1" maxlength="500" placeholder="Message the circle" aria-label="Message"></textarea>
        <button class="btn primary" type="submit" id="chatSend">Send</button>
      </form>
      <p class="err" id="chatErr" hidden></p>
    </div>
  </div>`, (root) => {
    const list = $("#chatList", root), ta = $("#chatText", root), form = $("#chatForm", root), err = $("#chatErr", root);
    const showErr = (m) => { err.textContent = m; err.hidden = !m; };
    const circleName = () => circles.find((g) => g.id === gid)?.name || "the circle";

    const paintCircles = () => root.querySelectorAll("[data-circle]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.circle === gid));
    function paintCompose() {
      show($("#chatPending", root), editing ? html`<div class="chat-pending">Editing your message <button class="linkbtn" type="button" data-cancel>Cancel</button></div>`
        : tag ? html`<div class="chat-pending"><span class="msg-tag">${raw(GIFT_SM.replace(/18/g, "13"))} ${tagLabel(tag)}</span><button class="x" type="button" data-untag aria-label="Remove tag">&times;</button></div>` : nothing);
      const startersOn = !editing && !ta.value.trim() && (tag || !msgs.some((m) => !m.deleted));
      show($("#chatStarters", root), startersOn ? starters(tag).map((t) => html`<button class="chip" type="button" data-start=${t}>${t}</button>`) : nothing);
      $("#chatSend", root).textContent = editing ? "Save" : "Send";
      root.querySelector("[data-untag]")?.addEventListener("click", () => { tag = null; paintCompose(); ta.focus(); });
      root.querySelector("[data-cancel]")?.addEventListener("click", () => { editing = null; ta.value = ""; paintCompose(); });
      root.querySelectorAll("[data-start]").forEach((b) => (b.onclick = () => { ta.value = b.dataset.start; grow(); paintCompose(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }));
    }
    function grow() { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; }

    function paint(stick) {
      const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      if (!msgs.length) {
        show(list, html`<div class="chat-empty"><strong>Nothing yet</strong>Start the back channel. Everyone in ${circleName()} can see it, except ${name}.</div>`);
      } else {
        let day = "";
        show(list, msgs.map((m) => {
          const d = chatDay(m.at);
          const divider = d !== day ? html`<div class="chat-day">${(day = d)}</div>` : nothing;
          if (m.deleted) return html`${divider}<div class=${`msg gone${m.mine ? " mine" : ""}`}><div class="msg-b"><p>Message removed</p></div></div>`;
          const canAct = m.mine || admin;
          const tagBtn = m.tag ? html`<button class="msg-tag" type="button" data-goto=${`${m.tag.kind}:${m.tag.id}`} ?disabled=${!m.tag.title}>${tagLabel(m.tag)}</button>` : nothing;
          return html`${divider}<div class=${`msg${m.mine ? " mine" : ""}`}>
            ${m.mine ? nothing : raw(avatar(m.authorName, m.authorId))}
            <div class="msg-b" role=${canAct ? "button" : nothing} tabindex=${canAct ? "0" : nothing} data-act=${canAct ? m.id : nothing} aria-label=${canAct ? "Message options" : nothing}>
              ${m.mine ? nothing : html`<span class="msg-who">${m.authorName}</span>`}${tagBtn}
              <p>${m.body}</p><span class="msg-meta">${chatTime(m.at)}${m.edited ? " · edited" : ""}</span>
            </div></div>
            ${open === m.id ? html`<div class=${`msg-acts${m.mine ? " mine" : ""}`}>${m.canEdit ? html`<button class="btn small" type="button" data-edit=${m.id}>Edit</button>` : nothing}<button class="btn small" type="button" data-del=${m.id}>Remove</button></div>` : nothing}`;
        }));
      }
      if (stick || nearBottom) list.scrollTop = list.scrollHeight;
      list.querySelectorAll("[data-act]").forEach((b) => {
        const toggle = (e) => { if (e.target.closest("[data-goto]")) return; open = open === b.dataset.act ? null : b.dataset.act; paint(); };
        b.onclick = toggle;
        b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(e); } };
      });
      list.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); goTo(b.dataset.goto); }));
      list.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => {
        const m = msgs.find((x) => x.id === b.dataset.edit);
        editing = m.id; open = null; ta.value = m.body; grow(); paint(); paintCompose(); ta.focus();
      }));
      list.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
        try {
          await api("chat/delete", { id: b.dataset.del });
          const m = msgs.find((x) => x.id === b.dataset.del);
          if (m) Object.assign(m, { deleted: true, body: null, tag: null });
          open = null; changed = true; paint();
        } catch (e) { showErr(e.message); }
      }));
    }

    function goTo(key) {
      if (state.person !== personId) return;
      const row = document.querySelector(`#view article[data-key="${CSS.escape(key)}"]`);
      if (!row) return toast("That one isn't showing. Try clearing filters.");
      closeSheet();
      row.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
      row.classList.remove("chat-flash"); void row.offsetWidth; row.classList.add("chat-flash");
    }

    // Adds or updates messages by id (polling also returns edits and removals).
    function merge(list2) {
      for (const m of list2) {
        const i = msgs.findIndex((x) => x.id === m.id);
        if (i >= 0) msgs[i] = m; else msgs.push(m);
      }
      msgs.sort((a, b) => a.at.localeCompare(b.at));
    }

    async function loadThread() {
      showErr("");
      msgs = []; after = null; open = null; editing = null;
      paintCircles();
      show(list, loading);
      try {
        const r = await api(`chat?member=${encodeURIComponent(personId)}&group=${encodeURIComponent(gid)}`);
        msgs = r.messages; admin = r.admin; after = r.now;
        const me = circles.find((g) => g.id === gid)?.members.find((m) => m.id === personId);
        if (me?.chatUnread) { me.chatUnread = 0; changed = true; }
        paint(true); paintCompose();
      } catch (e) { list.replaceChildren(); showErr(e.message); }
    }

    async function poll() {
      if (!sheet.open || !document.body.contains(list)) return stop();
      if (document.visibilityState !== "visible" || !after) return;
      try {
        const r = await api(`chat?member=${encodeURIComponent(personId)}&group=${encodeURIComponent(gid)}&after=${encodeURIComponent(after)}`);
        after = r.now;
        if (r.messages.length) { quiet = 0; merge(r.messages); paint(); paintCompose(); } else quiet++;
      } catch {}
    }
    // 20 s, then 40 s after a minute with nothing new, then every minute.
    let quiet = 0;
    function next() {
      if (!timer) return;
      timer = setTimeout(async () => { await poll(); next(); }, quiet >= 6 ? CHAT_POLL_IDLE_MS : quiet >= 3 ? 40_000 : CHAT_POLL_MS);
    }
    const lively = () => { quiet = 0; if (timer) { clearTimeout(timer); timer = true; next(); } };
    function stop() { if (timer && timer !== true) clearTimeout(timer); timer = null; sheet.removeEventListener("close", onClose); }
    function onClose() {
      stop();
      // Refresh unread badges and the "Ask about this" counts on their page.
      if (changed) refreshMe().then(() => { if (state.tab === "family") render(); }).catch(() => {});
    }
    timer = true; next();
    sheet.addEventListener("close", onClose);

    root.querySelectorAll("[data-circle]").forEach((b) => (b.onclick = () => { if (b.dataset.circle !== gid) { gid = b.dataset.circle; loadThread(); } }));
    ta.addEventListener("input", () => { grow(); paintCompose(); });
    // Enter sends on a computer; on phones Enter is a new line (the Send button is right there).
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      showErr("");
      const btn = $("#chatSend", root);
      btn.disabled = true;
      try {
        if (editing) {
          const r = await api("chat/edit", { id: editing, body: text });
          merge([r.message]); editing = null;
        } else {
          lively();
          const r = await api("chat/send", { group: gid, member: personId, body: text, itemId: tag?.kind === "item" ? tag.id : undefined, ideaId: tag?.kind === "idea" ? tag.id : undefined });
          merge([r.message]); tag = null; buzz();
        }
        changed = true;
        ta.value = ""; grow(); paint(true); paintCompose();
      } catch (e2) { showErr(e2.message); }
      finally { btn.disabled = false; }
    });

    loadThread();
    if (tag) setTimeout(() => ta.focus(), 300);
  });
}

// ---------- someone you look after ----------
// On a kid's "You look after" card: no sizes yet, or sizes a few months old (or from before we tracked it).
function sizesNudge(member, name) {
  if (!(everyone().find((m) => m.id === member.id)?.kid ?? member.profile?.kid)) return nothing;
  const p = member.profile || {};
  const has = Object.values(p.sizes || {}).some(Boolean);
  const msg = !has ? `Add ${name}'s sizes so clothes fit.`
    : !p.sizesAt ? `Are ${name}'s sizes still right?`
    : daysSince(p.sizesAt) >= SIZES_STALE_DAYS ? `${name}'s sizes were updated ${monthsAgo(p.sizesAt)}. Kids grow fast.` : "";
  return msg ? html`<p class="mg-nudge">${msg}<button class="linkbtn" type="button" data-mg-sizes>${has ? "Update" : "Add sizes"}</button></p>` : nothing;
}
// Their page shows this card: add wishes (hidden while the list is empty, the big "Add the first wish" button covers it), edit their profile and gift cards, hand the list over, or remove them.
function manageCard(list, name) {
  const addBtn = list.items.length ? html`<button class="btn primary small" type="button" id="mgAdd">${raw(PLUS)} Add a wish for ${name}</button>` : nothing;
  // Someone only you (or your household) shop for: no circle, no invite. Who sees opens their sheet.
  const jm = justMePeople().find((x) => x.id === list.member.id);
  if (jm) return html`<section class="set-card manage-card">
    <h4>${raw(LOCK)} ${jm.shared ? "Only your household sees" : "Only you see"} ${name}</h4>
    <p class="sub">${name} isn't in a circle, so their wishes and ideas stay with ${jm.shared ? "your household" : "you"}.</p>
    <div class="mg-btns">
      ${addBtn}
      <button class="btn small" type="button" id="mgProfile">${raw(PENCIL)} Profile</button>
      <button class="btn small" type="button" id="mgWho">Who sees</button>
    </div>
  </section>`;
  const m = everyone().find((x) => x.id === list.member.id);
  const by = m?.managedBy;
  // You added them, or you help: you share their household, or you run one of their circles (canManage).
  const mine = by === state.me.id;
  const keeper = !by ? "Someone" : everyone().some((x) => x.id === by) ? personName(by) : "Someone in your circle";
  const sameHh = !!m?.householdId && m.householdId === state.me.household?.id;
  const why = sameHh ? "you share a household" : "you run their circle";
  const title = mine ? `You look after ${name}'s list` : `You help with ${name}'s list`;
  const sub = mine ? `You added ${name}, who isn't on Hints yet.`
    : `${keeper} looks after ${name}, who isn't on Hints yet. You can edit it too since ${why}.`;
  // Two ways to pass the list on, up front: send them their own link, or give the list to someone else.
  const sent = !!m?.inviteSent;
  const passRow = (id, ic, title, sub) => html`<button class="mg-pass" type="button" id=${id}><span class="mg-pass-ic" aria-hidden="true">${raw(ic)}</span>
    <span class="mg-pass-txt"><strong>${title}</strong><small>${sub}</small></span>${raw(CHEV)}</button>`;
  return html`<section class="set-card manage-card">
    <div class="mg-top"><div><h4>${title}</h4>
      <p class="sub">${sub}</p></div>
      <button class="iconbtn mg-more" type="button" id="mgMore" aria-label=${`More options for ${name}`} title="More">${raw(DOTS)}</button></div>
    ${sizesNudge(list.member, name)}
    <div class="mg-btns">
      ${addBtn}
      <button class="btn small" type="button" id="mgProfile">${raw(PENCIL)} Profile</button>
      <button class="btn small" type="button" id="mgCards">Gift cards</button>
    </div>
    ${list.surprise ? html`<div class="mg-peek">${raw(swRow("mgPeek", "Show what's been bought",
      list.surprise.show ? "You see what's taken, never who got it." : "Off, so it's a surprise for you too. You still see what you're getting.", list.surprise.show))}</div>` : nothing}
    <div class="mg-pass-list" role="group" aria-label=${`Pass ${name}'s list on`}>
      <p class="mg-pass-head">Ready to pass it on?</p>
      ${passRow("mgInvite", SEND, sent ? `Resend ${name}'s invite` : `Invite ${name} to Hints`,
        sent ? `Invite sent. ${name} hasn't opened it yet.` : `${name} gets a link that signs them in. The list becomes theirs, wishes and all.`)}
      ${passRow("mgHandoff", HANDOFF_I, "Hand off to someone else", `Someone in ${name}'s circles looks after the list instead.`)}
    </div>
  </section>`;
}
function wireManageCard(v, list, name, id) {
  const add = () => editItem(null, { as: id });
  $("#mgAdd", v)?.addEventListener("click", add);
  $("#firstWish", v)?.addEventListener("click", add);
  $("#mgProfile", v).onclick = () => editManagedProfile(list.member, name);
  $("[data-mg-sizes]", v)?.addEventListener("click", () => editManagedProfile(list.member, name, "sizes"));
  // Purchases by others stay hidden from a kid's parents unless they turn this on (never who bought it).
  $("#mgPeek", v)?.addEventListener("click", async () => {
    const show = !list.surprise.show;
    try { await api("managed/peek", { memberId: id, show }); toast(show ? "Showing what's been bought" : "Purchases hidden"); render(); } catch (e) { oops(e.message); }
  });
  $("#mgWho", v)?.addEventListener("click", () => openJustMe({ id, name }));
  $("#mgCards", v)?.addEventListener("click", () => pickGiftCards((list.giftCards || []).filter((c) => !c.removed), id, name));
  v.querySelectorAll("[data-edit-wish]").forEach((b) => (b.onclick = () => {
    const item = list.items.find((x) => x.id === b.dataset.editWish);
    if (item) editItem(item, { as: id, list: list.items });
  }));
  $("#mgInvite", v)?.addEventListener("click", () => sendPersonalInvite(id));
  $("#mgHandoff", v)?.addEventListener("click", () => handOff(id, name));
  if ($("#mgMore", v)) $("#mgMore", v).onclick = () => {
    const hhId = everyone().find((m) => m.id === id)?.householdId;
    const mineHh = hhId && hhId === state.me.household?.id;
    openSheet(html`<h3>${name}'s list</h3>
      <div class="more-list">
        <button class="btn wide" type="button" data-m="share">Share ${name}'s list outside the circle</button>
        ${mineHh ? html`<button class="btn wide" type="button" data-m="out">Take ${name} out of our household</button>` : nothing}
        <button class="btn wide quiet danger" type="button" data-m="remove">Remove ${name}</button>
      </div>`, (el) => {
      const go = { share: () => shareOutside(list.shareToken || null, id, name, (t) => { list.shareToken = t; }), out, remove };
      el.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { closeSheet(); setTimeout(go[b.dataset.m], 250); }));
    });
  };
  const out = async () => {
    if (!(await ask(`Take ${name} out of your household? They stay in the same circles, and you still look after their list.`, { yes: "Take out", danger: true }))) return;
    try { await api("household/remove", { memberId: id }); toast(`${name} is out of your household`); state.stale = true; render(); } catch (e) { oops(e.message); }
  };
  const remove = async () => {
    if (!(await ask(`Remove ${name}? They'll leave every circle and nobody will see their list anymore.`, { yes: "Remove", danger: true }))) return;
    try { await api("managed/remove", { memberId: id }); toast(`Removed ${name}`); state.stale = true; setTab("family"); } catch (e) { oops(e.message); }
  };
}
// Give someone you look after to another person in their circles (a cousin takes over her baby's list). They
// look after the list from then on, without the baby needing a login, and the baby joins their household.
function handOff(id, name) {
  const circles = state.groups.filter((g) => g.members.some((m) => m.id === id));
  const seen = new Map();
const baby = everyone().find((m) => m.id === id);
  // Not you, and not whoever already looks after them (handing it to them changes nothing).
  for (const g of circles) for (const m of g.members) if (m.id !== id && m.id !== state.me.id && m.id !== baby?.managedBy && !m.managedBy && !seen.has(m.id)) seen.set(m.id, m);
  // Their household first (the usual pick, a parent), then everyone else by name.
  const home = (m) => !!m.householdId && m.householdId === baby?.householdId;
  const people = [...seen.values()].sort((a, b) => home(b) - home(a) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const hhName = (m) => (m.householdId ? householdLabel(m.householdId) : "");
  const line = (m) => (home(m) ? `In ${name}'s household` : hhName(m) ? `${name} moves into ${hhName(m)}` : "");
  const finder = people.length > 6 ? html`<label class="field handoff-find"><span class="vh">Find someone</span>
      <input class="input" type="search" id="hoFind" placeholder="Find someone" autocomplete="off" enterkeyhint="search"></label>` : nothing;
  const other = baby?.managedBy && baby.managedBy !== state.me.id;
  openSheet(html`
    <h3>Who should look after ${name}?</h3>
    <p class="subtle">They add ${name}'s wishes and keep the list up to date from now on, and ${other ? personName(baby.managedBy) : "you"} ${other ? "stops" : "stop"} managing it. To let ${name} run it instead, send an invite.</p>
    ${people.length ? html`${finder}<div class="stack" id="hoList" style="margin-top:12px">${people.map((m) => html`<button class="member" type="button" data-to=${m.id} data-n=${m.name.toLowerCase()}>${raw(avatar(m.name, m.id))}
        <span class="who"><strong>${m.name}</strong>${line(m) ? html`<small>${line(m)}</small>` : nothing}</span>${raw(CHEV)}</button>`)}</div>
      <p class="subtle" id="hoNone" hidden>Nobody by that name in ${name}'s circles.</p>`
      : html`<p class="subtle">Nobody else in ${name}'s circles uses the app yet.</p>`}`, (el) => {
    $("#hoFind", el)?.addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      let any = false;
      el.querySelectorAll("[data-to]").forEach((b) => { b.hidden = !!q && !b.dataset.n.includes(q); any ||= !b.hidden; });
      $("#hoNone", el).hidden = any;
    });
    el.querySelectorAll("[data-to]").forEach((b) => (b.onclick = async () => {
      const to = seen.get(b.dataset.to);
      const moves = hhName(to) && to.householdId !== baby?.householdId ? ` ${name} will move into ${hhName(to)}.` : "";
      if (!(await ask(`Hand ${name}'s list to ${to.name}? ${to.name} looks after it from now on and gets a notification.${moves}`, { yes: "Hand it over" }))) return;
      b.disabled = true;
      try {
        const r = await api("managed/handoff", { memberId: id, toId: to.id });
        closeSheet();
        toast(`${r.name} looks after ${name} now`);
        state.stale = true;
        render();
      } catch (e) { oops(e.message); b.disabled = false; }
    }));
  });
}

// Settings > People you look after: everyone not on Hints whose list you run or help with, and people only you (or
// your household) shop for. Each row says what the list needs (no wishes, not touched this year, invite out) and
// has Add a wish plus a menu (open, invite, hand off, who sees). Tapping the row opens their page.
export async function renderLooked(box) {
  if (!box) return;
  let people;
  try { ({ people } = await api("looked")); } catch (e) { show(box, html`<div class="err">${e.message}</div>`); return; }
  if (!box.isConnected) return;
  const yearStart = `${new Date().getFullYear()}-01-01`;
  const fresh = (p) => {
    if (!p.updated) return "";
    const d = daysSince(p.updated);
    if (p.updated < yearStart) return html`<b>Not updated this year</b>`;
    return d < 7 ? "Updated this week" : `Updated ${monthsAgo(p.updated)}`;
  };
  // Each bit of a row's status line, " · " between them.
  const status = (p) => [
    p.wishes ? plural(p.wishes, "wish", "wishes") : html`<b>No wishes yet</b>`,
    p.wishes ? fresh(p) : "",
    p.inviteSent ? "Invite sent" : "",
    p.justMe ? (p.shared ? "Your household sees them" : "Only you see them")
      : p.mine ? "" : p.keeper ? `${p.keeper} looks after them` : p.why === "household" ? "In your household" : "In your circle",
  ].filter(Boolean).map((x, k) => html`${k ? " · " : ""}${x}`);
  const row = (p) => html`<div class="la-row">
      <button class="la-main" type="button" data-lk-open=${p.id}>${raw(avatar(p.name, p.id))}<span class="txt"><strong>${p.name}</strong><small>${status(p)}</small></span></button>
      <span class="la-acts"><button class="btn small" type="button" data-lk-add=${p.id}>${raw(PLUS)} Wish</button>
        <button class="iconbtn" type="button" data-lk-more=${p.id} aria-label=${`More for ${p.name}`} title="More">${raw(DOTS)}</button></span></div>`;
  const sec = (title, list, note) => (list.length ? html`<div class="la-sec"><div class="label">${title}${note ? raw(tip(note)) : nothing}</div><div class="la-card">${list.map(row)}</div></div>` : nothing);
  // Lists that need something first: no wishes, then stale, then by name.
  const need = (p) => (!p.wishes ? 0 : p.updated && p.updated < yearStart ? 1 : 2);
  const sorted = people.slice().sort((a, b) => need(a) - need(b) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const kids = sorted.filter((p) => !p.justMe && p.kid), off = sorted.filter((p) => !p.justMe && !p.kid), jm = sorted.filter((p) => p.justMe);
  show(box, html`${people.length ? nothing : html`<p class="la-empty">Nobody yet. Add a kid, a grandparent or anyone who doesn't use Hints, and you'll keep their list here.</p>`}
    ${sec("Kids", kids, "Everyone in their circles sees their list. Kids never sign in with the circle link; send an invite when they're old enough.")}
    ${sec("Not on Hints", off, "Everyone in their circles sees their list. Send an invite and the list becomes theirs.")}
    ${sec("Just for you", jm, "Nobody in your circles sees them. A budget, ideas and purchases, like a teacher or the bus driver.")}
    <button class="add soft" type="button" id="lkAdd">${raw(PLUS)} Add a person who isn't on Hints</button>`);
  const byId = (id) => people.find((p) => p.id === id);
  box.querySelectorAll("[data-lk-open]").forEach((b) => (b.onclick = () => setTab("family", b.dataset.lkOpen)));
  box.querySelectorAll("[data-lk-add]").forEach((b) => (b.onclick = () => editItem(null, { as: b.dataset.lkAdd })));
  $("#lkAdd", box).onclick = () => addManaged(pickedCircle() === MY_PEOPLE ? "" : pickedCircle());
  box.querySelectorAll("[data-lk-more]").forEach((b) => (b.onclick = () => {
    const p = byId(b.dataset.lkMore);
    if (!p) return;
    const inCircle = !p.justMe && state.groups.some((g) => g.members.some((m) => m.id === p.id));
    openSheet(html`<h3>${p.name}</h3>
      <div class="more-list">
        <button class="btn wide" type="button" data-m="open">Open ${p.name}'s list</button>
        ${inCircle ? html`<button class="btn wide" type="button" data-m="invite">${p.inviteSent ? `Resend ${p.name}'s invite` : `Invite ${p.name} to Hints`}</button>
          <button class="btn wide" type="button" data-m="handoff">Hand off to someone else</button>` : nothing}
        ${p.justMe ? html`<button class="btn wide" type="button" data-m="who">Who sees ${p.name}</button>` : nothing}
      </div>`, (el) => {
      const go = {
        open: () => setTab("family", p.id),
        invite: () => sendPersonalInvite(p.id),
        handoff: () => handOff(p.id, p.name),
        who: () => openJustMe({ id: p.id, name: p.name, justMeMine: p.mine, justMeShared: p.shared }),
      };
      el.querySelectorAll("[data-m]").forEach((x) => (x.onclick = () => { closeSheet(); setTimeout(go[x.dataset.m], 250); }));
    });
  }));
}
// Add a person who isn't on Hints (a kid, a grandparent, a teacher, "Coworkers"). One sheet with one question,
// Who can see them: a circle (others see their list and can buy for them; you add their wishes, and can invite them
// later), my household, or just me (no list, only budgets, ideas and purchases). Nobody needs a household.
// only: a circle id to tick by itself (Manage, or a circle picked on Circles). With no circle picked and two or more
// circles, none is ticked, so nobody lands in a circle you didn't choose. see: "circle" | "household" | "me".
// householdId: add them to that household (a circle admin's Manage > Households): they join its circles, so there's
// no Who can see. after(name): what happens once they're added (default: open their page).
export function addManaged(only = "", { see, householdId, after } = {}) {
  const hh = state.me.household;
  const inCircles = state.groups.length > 0;
  let mode = householdId ? "circle" : see || (inCircles ? "circle" : "me");
  if (mode === "household" && !hh) mode = "me";
  if (mode === "circle" && !inCircles) mode = "me";
  const ctx = state.groups.some((x) => x.id === only) ? only : "";
  const tick = (g) => state.groups.length === 1 || g.id === ctx;
  const intoHh = householdId ? householdLabel(householdId) : "";
  const hhCircles = householdId ? (state.households[householdId]?.circles || []).map(groupName) : [];
  const opts = [...(inCircles ? [["circle", "A circle"]] : []), ...(hh ? [["household", "My household"]] : []), ["me", "Just me"]];
  const why = {
    circle: "Everyone in the circles you pick sees their list and can buy for them. You add their wishes, and you can send them their own invite link anytime.",
    household: `Only ${hh ? hh.label : "your household"} can see them. You plan budgets, ideas and purchases together. Nobody in your circles sees them.`,
    me: "Only you can see them. You get a budget, ideas and purchases for them, like a teacher, the bus driver or Coworkers. Nobody in your circles sees them.",
  };
  openSheet(householdId ? html`
    <h3>Add someone to ${intoHh}</h3>
    <p class="subtle">Someone who isn't on Hints yet. They join ${intoHh}${hhCircles.length ? ` in ${andList(hhCircles)}` : ""}. Add their wishes now, then send them an invite when they're ready.</p>
    <form id="mgForm" autocomplete="off">
      <div class="err" hidden></div>
      ${raw(nameFields("Their"))}
      <label class="check"><span>They're a kid<small>Shows a Kid tag and reminds you about their sizes</small></span><input type="checkbox" name="kid"></label>
      <button class="btn primary wide" type="submit" style="margin-top:12px">Add them</button>
    </form>` : html`
    <h3>Add a person who isn't on Hints</h3>
    <form id="mgForm" autocomplete="off">
      <div class="err" hidden></div>
      ${raw(nameFields("Their"))}
      <h4 class="fsec-h" style="margin-top:12px">Who can see them?</h4>
      ${opts.length > 1 ? html`<div class="seg" role="radiogroup" aria-label="Who can see them" id="mgSee">${opts.map(([k, l]) => html`<button type="button" role="radio" data-v=${k} aria-checked=${String(k === mode)}>${l}</button>`)}</div>` : nothing}
      <p class="subtle" id="mgWhy" style="margin-top:8px">${why[mode]}</p>
      <div id="mgCircle" ?hidden=${mode !== "circle"}>
        ${multi() ? html`<fieldset class="fsec"><h4 class="fsec-h">Which circles?</h4>
          ${state.groups.map((g) => html`<label class="check"><span>${g.name}</span><input type="checkbox" name=${`g:${g.id}`} ?checked=${tick(g)}></label>`)}</fieldset>` : nothing}
        ${hh ? html`<label class="check"><span>Add to my household<small>Joins ${hh.label}, so everyone in it can help with their list</small></span><input type="checkbox" name="liveWithMe"></label>` : nothing}
      </div>
      <label class="check"><span>They're a kid<small>Shows a Kid tag and reminds you about their sizes</small></span><input type="checkbox" name="kid"></label>
      <button class="btn primary wide" type="submit" style="margin-top:12px">Add them</button>
    </form>`, (el) => {
      setTimeout(() => $("#mgForm", el).elements.name.focus(), 300);
      el.querySelectorAll("#mgSee [data-v]").forEach((b) => (b.onclick = () => {
        mode = b.dataset.v;
        el.querySelectorAll("#mgSee [data-v]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
        $("#mgWhy", el).textContent = why[mode];
        $("#mgCircle", el).hidden = mode !== "circle";
        buzz();
      }));
      // Your own kid usually lives with you: ticking Kid ticks "Add to my household" too, until you change it yourself.
      const form = $("#mgForm", el), live = form.elements.liveWithMe;
      let liveTouched = false;
      live?.addEventListener("change", () => { liveTouched = true; });
      form.elements.kid?.addEventListener("change", (e) => { if (live && !liveTouched) live.checked = e.target.checked; });
      wireForm(form, async (d) => {
        const name = d.name.trim();
        if (householdId) {
          await api("managed/add", { name: d.name, lastName: d.lastName, householdId, kid: !!d.kid });
          if (after) return after(name);
          closeSheet(); toast(`Added ${name}`); state.stale = true; render();
          return;
        }
        if (mode !== "circle") {
          await api("managed/add", { name: d.name, lastName: d.lastName, justMe: true, household: mode === "household", kid: !!d.kid });
          await afterJustMe(mode === "household" ? `${name} is on your household's budget` : `${name} is on your budget`);
          return;
        }
        const groupIds = multi() ? state.groups.filter((g) => d[`g:${g.id}`]).map((g) => g.id) : undefined;
        if (groupIds && !groupIds.length) throw new Error("Pick at least one circle.");
        const { id } = await api("managed/add", { name: d.name, lastName: d.lastName, groupIds, joinHousehold: !!d.liveWithMe, kid: !!d.kid });
        if (after) return after(name);
        closeSheet();
        buzz();
        toast(`Added ${name}. Now add what they'd love.`);
        state.stale = true;
        setTab("family", id);
      });
    });
}
// Their name, birthday, photo, sizes, loves, nopes and allergies. A short version of your own profile page.
// Someone you look after: the same sections as your own profile (About, Loves and nopes, Sizes, Allergies), each its
// own short form. sec picks one; without it, the list of sections. Every section's form holds all the fields (the
// others hidden) so a save sends the whole profile, as before.
const MG_SECTIONS = { about: ["About", "Photo, name, birthday and kid"], tags: ["Loves and nopes", "What they're into and what to skip"],
  sizes: ["Sizes", "Clothes, shoes, rings and things they already have"], careful: ["Allergies and hard nos", "So nobody misses them"] };
export function editManagedProfile(member, name, sec = "") {
  const p = member.profile || {};
  const [bm, bd] = p.birthday ? p.birthday.split("-").map(Number) : [0, 0];
  const real = member.fullName || member.name;
  if (!sec) {
    const row = (k) => html`<button class="hh-link" type="button" data-sec=${k}><span class="mg-txt"><strong>${k === "about" ? `About ${name}` : MG_SECTIONS[k][0]}</strong><small>${MG_SECTIONS[k][1]}</small></span>${raw(CHEV)}</button>`;
    return openSheet(html`<h3>${name}</h3><div class="stack">${Object.keys(MG_SECTIONS).map(row)}</div>`, (el) => {
      el.querySelectorAll("[data-sec]").forEach((b) => (b.onclick = () => editManagedProfile(member, name, b.dataset.sec)));
    });
  }
  // Every section's fields, the others hidden.
  const part = (k, body) => html`<div data-part=${k} ?hidden=${k !== sec}>${body}</div>`;
  openSheet(html`
    <h3>${sec === "about" ? `About ${name}` : MG_SECTIONS[sec][0]}</h3>
    ${sec === "about" ? html`<div id="mgPhoto">${raw(photoRowHtml(real, member.id))}</div>` : nothing}
    <form id="mgProfileForm" autocomplete="off">
      <div class="err" hidden></div>
      ${part("about", html`${raw(nameFields("", real, member.lastName || ""))}
      <div class="field"><span>Birthday <em>(optional)</em></span>${raw(bdayPick("bm", "bd", bm, bd))}</div>
      <label class="check"><span>${name} is a kid<small>Shows a Kid tag and reminds you to keep their sizes up to date</small></span><input type="checkbox" name="kid" ?checked=${!!p.kid}></label>`)}
      ${part("sizes", html`${raw(sizeFieldsHtml(p.sizes || {}))}
      <label class="field"><span>Already has <em>(optional)</em></span><input class="input" name="owns" value=${(p.owns || []).join(", ")} placeholder="So nobody buys a second one"></label>`)}
      ${part("tags", html`<label class="field"><span>Loves <em>(optional)</em></span><input class="input" name="likes" value=${(p.likes || []).join(", ")} placeholder="Things they're into, with commas between"></label>
      <label class="field"><span>Nopes <em>(optional)</em></span><input class="input" name="dislikes" value=${(p.dislikes || []).join(", ")} placeholder="Things to skip"></label>`)}
      ${part("careful", html`<label class="field"><span>Allergies and hard nos <em>(optional)</em></span><textarea class="input" name="avoid" maxlength="300" .value=${p.avoid || ""}></textarea></label>`)}
      <button class="btn primary wide" type="submit">Save</button>
    </form>`, (el) => {
      if ($("#mgPhoto", el)) wirePhotoRow($("#mgPhoto", el), async (photo) => { await api("profile", { as: member.id, photo }); closeSheet(); toast(photo ? "Photo saved" : "Photo removed"); state.stale = true; render(); }, { tile: false });
      // Fields of the other sections are hidden, so the browser can't point at one; the server checks them.
      $("#mgProfileForm", el).noValidate = true;
      wireForm($("#mgProfileForm", el), async (d) => {
        if ((d.bm && !d.bd) || (!d.bm && d.bd)) throw new Error("Pick both the month and the day, or neither.");
        const tags = (v) => v.split(",").map((x) => x.trim()).filter(Boolean);
        await api("profile", {
          as: member.id, name: d.name, lastName: d.lastName,
          birthday: d.bm ? `${String(d.bm).padStart(2, "0")}-${String(d.bd).padStart(2, "0")}` : "",
          kid: !!d.kid,
          sizes: Object.fromEntries(SIZE_ALL.map(([k]) => [k, (d[`size_${k}`] || "").trim()])), sizesChecked: true,
          likes: tags(d.likes), dislikes: tags(d.dislikes), owns: tags(d.owns), avoid: d.avoid,
        });
        closeSheet();
        toast("Saved");
        state.stale = true;
        render();
      });
    });
}

// The pencil on someone's page: your own nickname for them. Their budget is edited from the budget bar under it.
function editPerson(member) {
  const real = member.fullName || member.name;
  const hasNick = member.name !== real;
  openSheet(html`
    <h3>${real}${raw(lockTip("Only you see your nickname for them."))}</h3>
    <form id="personForm" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Nickname</span>
        <input class="input" name="nickname" maxlength="40" value=${hasNick ? member.name : ""} placeholder=${real}></label>
      <p class="hint" style="margin-top:0">What you call them in Hints. ${real} never sees it.</p>
      <button class="btn primary wide" type="submit">Save</button>
    </form>`, (el) => {
      wireForm($("#personForm", el), async ({ nickname }) => {
        const nick = nickname.trim();
        if (nick === (hasNick ? member.name : "")) return closeSheet();
        await api("nickname", { subjectId: member.id, nickname: nick });
        closeSheet();
        toast("Saved");
        state.stale = true;
        render();
      });
    });
}

// A wish or idea card on someone's list. A lit-html template: titles, notes and names are escaped by it.
// Strings in raw() are the app's own icons and helpers built with esc() (tile, sidePrice, detailChips, stepPill).
function personRow(i, kind, n = 0, simple = false) {
  const key = `${kind}:${i.id}`;
  const fresh = state.burst === key;
  let foot = [], cls = "", sub = [];
  const spacer = html`<span class="spacer"></span>`;
  const visit = i.url ? html`<a class="open" href=${i.url} target="_blank" rel="noopener" aria-label=${`View at ${host(i.url)}`}><span class="open-at">View at </span>${host(i.url)} ${raw(OUT)}</a>` : nothing;
  // Wishes can want more than one, and can have a group gift (gift: see giftOut in src/lib/wishes.js). Ideas can't.
  const g = kind === "item" ? i.gift : null;
  const grp = g?.group;
  const groupLine = () => {
    const pct = i.price_cents ? Math.min(100, Math.round((grp.pledged_cents / i.price_cents) * 100)) : 0;
    const who = grp.people.filter((p) => !p.mine).map((p) => p.name);
    const people = grp.people.some((p) => p.mine) ? (who.length ? `You and ${andList(who)}` : "Just you so far") : andList(who);
    const buyer = grp.buyer ? (grp.buyer.mine ? (grp.bought ? "you bought it" : "you're buying") : `${grp.buyer.name} ${grp.bought ? "bought it" : "is buying"}`) : "";
    return html`<div class="group-line">${raw(DI("people", 20))}<span><b>Group gift</b> · ${people}${buyer ? ` · ${buyer}` : ""}${grp.pledged_cents ? ` · ${money(grp.pledged_cents)}${i.price_cents ? ` of ${money(i.price_cents)}` : ""} so far` : ""}</span>
      ${i.price_cents && grp.pledged_cents ? html`<span class="gbar" aria-hidden="true"><i style=${`width:${pct}%`}></i></span>` : nothing}</div>`;
  };
  const leftLine = () => !g || g.quantity === 1 || i.claim?.mine && !g.left ? nothing
    : g.quantity === 0 ? (g.taken ? html`<span class="left-line">${g.taken} being given so far</span>` : nothing)
    : html`<span class="left-line">${g.left} of ${g.quantity} still needed</span>`;
  if (i.claim?.mine) {
    cls = " mine";
    const what = i.claim.chipIn ? (grp?.buyer?.mine ? "You're buying the group gift" : "You're in on the group gift") : i.claim.qty > 1 ? `You're getting ${i.claim.qty}` : `You're getting this${occTag(state.person, i.claim.occasion) || " one"}`;
    foot = [html`<span class="mine-line"><span class=${`chk${fresh ? " new" : ""}`}>${raw(CHECK)}</span><span>${what}${i.claim.chipIn ? nothing : raw(stepPill(kind, i.id))}</span></span>`, spacer,
      html`<button class="btn small quiet" type="button" data-mark=${key}>${i.claim.chipIn && grp ? "Open" : "Edit"}</button>`];
    sub = [grp ? groupLine() : nothing, leftLine()];
  } else if (i.claim) {
    cls = " taken";
    const these = g && g.quantity !== 1;
    foot = [html`<span class="taken-line">${i.claim.buyerName} ${i.claim.many ? "are" : "is"} getting ${these ? "these" : "this"}${occTag(state.person, i.claim.occasion)}</span>`];
  } else if (grp) {
    // A group gift is open to anyone. Buying one on your own is only offered while more are left.
    sub = [groupLine(), leftLine()];
    foot = [visit, spacer,
      g.left !== 0 ? html`<button class="btn small" type="button" data-mark=${key}>${raw(GIFT_SM)} I'll get one</button>` : nothing,
      html`<button class="btn small primary" type="button" data-chip=${key}>Chip in</button>`];
  } else {
    // Group gifts are for one bigger thing, so wishes that want several don't offer one.
    sub = [leftLine(), kind === "item" && g?.quantity === 1 ? html`<button class="linkbtn" type="button" data-chip=${key}>Go in on it together</button>` : nothing];
    foot = [visit, spacer, html`<button class="btn small primary" type="button" data-mark=${key}>${raw(GIFT_SM)} I'll get this</button>`];
  }
  // Ask the circle about this one (opens the hidden chat with it tagged).
  if (!i.removed) {
    const c = state.chatCounts?.[key] || 0;
    if (!foot.includes(spacer)) foot.push(spacer);
    foot.push(html`<button class="btn small quiet ask-btn" type="button" data-ask=${key} aria-label=${`${c ? `${c} ${c === 1 ? "message" : "messages"} about this. ` : ""}Ask the circle about this`}>${raw(MSG)}${c ? html`<span>${c}</span>` : nothing}</button>`);
  }
  // Two people bought the same thing: only they see this, so one of them can return it.
  if (kind === "item" && i.also) sub.push(alsoLine(i));
  else if (kind === "item" && !i.removed && i.claim && !i.claim.mine && !i.claim.many) sub.push(html`<button class="linkbtn" type="button" data-also-got=${i.id}>I bought this too</button>`);
  if (i.removed) foot = [html`<span class="taken-line">${i.gotSelf ? `${personName(state.person)} got this themselves` : `Removed by ${personName(state.person)}`}</span>`, spacer, ...foot];
  else if (kind === "item" && (state.manageList || state.fixList)) foot.push(html`<button class="btn small quiet" type="button" data-edit-wish=${i.id} aria-label="Edit this wish">${raw(PENCIL)}</button>`);
  const hasSub = sub.some((x) => x !== nothing);
  const top = kind === "item" && i.priority === "must" && !i.claim;
  const notes = kind === "idea" ? i.note : i.notes;
  // Your own price paid replaces the listed one, except a group gift share (the wish's price still matters there).
  const paid = i.claim?.mine && !i.claim.chipIn && i.claim.price_cents != null ? i.claim.price_cents : i.price_cents;
  const whose = kind === "idea" ? `${i.author_name}'s note` : `${personName(state.person)}'s note`;
  // A note takes the place of "Added" on the card, on one line, so cards with and without notes are the same size.
  // The whole note is in the wish's details.
  const meta = [
    notes ? html`<span class="meta-note"><b>${whose}:</b> ${notes}</span>`
      : kind === "idea" ? html`<span>Idea from ${i.author_name}</span>` : i.created_at ? html`<span>${addedOn(i.created_at)}</span>` : "",
    (i.claim || i.removed) && i.url ? html`<a href=${i.url} target="_blank" rel="noopener">${host(i.url)}</a>` : "",
  ].filter(Boolean).flatMap((x, k) => (k ? [html`<span class="dot" aria-hidden="true"></span>`, x] : [x]));
  const live = (short) => i.url && !i.claim && !i.removed ? html`<span class="live" data-live=${key} data-listed=${i.price_cents ?? ""} data-short=${short ? "" : nothing} hidden></span>` : nothing;
  // Simple list: one text row. Who's getting it (or Top pick) shows as a small badge; the card's buttons stay
  // in the row, hidden, so tapping it opens the details sheet with the same actions.
  if (simple) {
    const badges = [
      i.removed ? html`<span class="cbadge">${i.gotSelf ? "Got it themselves" : "Removed"}</span>`
        : i.claim?.mine ? html`<span class="cbadge ok">${raw(CHECK)}You're getting this</span>`
        : i.claim ? html`<span class="cbadge">${i.claim.buyerName} ${i.claim.many ? "are" : "is"} getting this</span>`
        : grp ? html`<span class="cbadge">Group gift</span>` : null,
      top ? html`<span class="cbadge gold">${raw(STAR)}Top pick</span>` : null,
      i.url && !i.claim && !i.removed ? live(true) : null,
    ].filter(Boolean);
    return html`<article class=${`row wish crow${cls} ${fresh ? "" : "slide"}`} data-key=${key} tabindex="0" aria-label=${`Details for ${i.title}`} style=${`animation-delay:${Math.min(n, 12) * 0.02}s`}>
      ${simpleText(i, badges)}
      ${raw(sidePrice(i, kind, paid))}
      <div class="row-foot" hidden>${foot}</div>
    </article>`;
  }
  return html`<article class=${`row wish${cls}${top ? " is-top" : ""} ${fresh ? "" : "slide"}`} data-key=${key} tabindex="0" aria-label=${`Details for ${i.title}`} style=${`animation-delay:${n * 0.05}s`}>
    ${top ? html`<span class="top-ribbon">${raw(STAR)} Top pick</span>` : nothing}
    <div class="row-top"><div class="side">${raw(tile(i, kind))}${raw(sidePrice(i, kind, paid))}</div>
      <div class="row-main">
        ${nameBlock(i)}
        ${raw(detailChips(i, { who: kind === "item" ? personName(state.person) : "" }))}
        ${live(false)}
        <div class=${`wish-meta${notes ? " has-note" : ""}`}>${meta}</div>
      </div>
    </div>
    ${hasSub && !i.removed ? html`<div class="row-sub">${sub}</div>` : nothing}
    <div class="row-foot">${foot}</div>
    ${fresh && !reduceMotion() ? html`<span class="burst" aria-hidden="true">${raw(CONFETTI)}</span>` : nothing}
  </article>`;
}

// "Sam bought this too", for the people who both bought a wish (also: { mine, names }, src/lib/claim-log.js).
function alsoLine(i) {
  const names = andList([...new Set(i.also.names)]);
  if (!i.also.mine) return html`<p class="also-line">${names} bought this too. Check with each other so one of you can return it.</p>`;
  return html`<p class="also-line">You bought this too. Check with ${i.claim?.buyerName || "whoever has it"} so one of you can return it.
    <button class="linkbtn" type="button" data-also-back=${i.id}>I don't have mine anymore</button></p>`;
}
// You bought a wish someone else has marked: checks first, then tells them.
async function boughtToo(i) {
  const who = i.claim?.buyerName;
  if (!(await ask(`Did you already buy it? ${who ? `${who} already has it marked.` : "Someone already has it marked."} We'll let them know you bought one too, so one of you can return it.`, { yes: "Yes, I bought it", no: "No" }))) return false;
  try { await api("claim/also", { itemId: i.id, on: true }); closeSheet(); toast("We let them know"); render(); return true; }
  catch (e) { oops(e.message); return false; }
}
async function notMineToo(i) {
  try { await api("claim/also", { itemId: i.id, on: false }); closeSheet(); toast("Got it. Only one now."); render(); }
  catch (e) { oops(e.message); }
}
// Asked before taking a mark back, here and in the gift's own sheet (budget.js). True = take it back.
export const takenBack = (r) => (r?.passedOn ? "Taken back. The other person who bought it has it now." : "Taken back");
export const askTakeBack = (title) => ask(`Did you already buy it? If you did, keep it marked so nobody buys a second one. Taking back "${title}" lets someone else get it.`, { yes: "Take it back", no: "Keep it marked", danger: true });

// Full details for a wish or suggestion on someone else's list, read only. The card's own buttons (I'll get this,
// chip in, ask the circle, edit for lists you manage) are repeated at the bottom and do exactly what they do there.
function wishDetails(card, kind, i, name) {
  const key = `${kind}:${i.id}`;
  const src = i.image_url || imageFound.get(key);
  const paid = i.claim?.mine && !i.claim.chipIn && i.claim.price_cents != null ? i.claim.price_cents : i.price_cents;
  const est = i.price_est ?? estFound.get(key);
  const live = i.url && !i.claim && !i.removed ? html`<span class="live" data-live=${key} data-listed=${i.price_cents ?? ""} data-short hidden></span>` : nothing;
  // One row for everything about cost and where to buy it: price (or an estimate), the live check, the store link.
  const cost = paid != null && isGuess(i, paid) ? html`<span class="wd-price est guess">~${money(paid)}</span><small>Estimated. Check the price at the store.</small>`
    : paid != null ? html`<span class="wd-price">${money(paid)}</span>`
    : i.price_range ? html`<span class="wd-price">${rangeLabel(i.price_range)}</span><small>Ballpark price</small>`
    : est ? html`<span class="wd-price est">~${money(Math.max(100, Math.round(est / 100) * 100))}</span><small>Estimated</small>`
    : i.url ? html`<span class="wd-noprice">No price listed</span>` : null;
  const buy = cost || i.url ? html`<div class="wd-buy">
      <div class="wd-cost">${cost || nothing}${live}</div>
      ${i.url ? html`<a class="btn wd-shop" href=${i.url} target="_blank" rel="noopener"><span>${host(i.url)}</span> ${raw(EXT_I)}</a>` : nothing}
    </div>` : nothing;
  const brand = brandOf(i);
  const notes = kind === "idea" ? i.note : i.notes;
  const meta = [
    kind === "idea" ? `Idea from ${i.author_name}` : i.created_at ? addedOn(i.created_at) : "",
    i.claim?.mine ? "You're getting this" : i.claim ? `${i.claim.buyerName} ${i.claim.many ? "are" : "is"} getting this` : "",
  ].filter(Boolean).join(" · ");
  const btns = [...card.querySelectorAll(".row-foot button")];
  // Linked wishes, shown as cards you can open (the sheet switches to that wish).
  const linked = kind === "item" ? (i.goesWith || []).map((l) => ({ l, p: (state.personItems || []).find((o) => o.id === l.id) })).filter(({ p }) => p) : [];
  // iconTile, detailChips and lkCard are the app's own markup (they escape what they draw). The action buttons copy
  // the card's own buttons, which the app drew.
  openSheet(html`
    <div class="wd">
      <div class=${src ? "wd-img photo" : "wd-img"}>${src ? html`<img src=${src} alt="" referrerpolicy="no-referrer">` : raw(iconTile(i.title, i.id))}</div>
      ${brand ? html`<span class="brand-line">${brand}</span>` : nothing}
      <h3 class="wd-title">${brand && i.title.toLowerCase().startsWith(brand.toLowerCase() + " ") ? i.title.slice(brand.length + 1).replace(/^[-|:,]\s*/, "") : i.title}</h3>
      ${buy}
      ${raw(detailChips(i, { links: false }))}
      ${notes ? html`<div class="wish-note"><span>${kind === "idea" ? `${i.author_name}'s note` : `${name}'s note`}</span>${notes}</div>` : nothing}
      ${linked.length ? html`<div class="wd-links"><h4 class="fsec-h">${raw(LINK_I)} Goes with</h4>
        ${linked.map(({ l, p }) => raw(lkCard(p, { tag: LINK_TAGS[l.kind], sub: lkStatus(p), attrs: `data-wd-link="${esc(p.id)}" aria-label="Open ${esc(p.title)}"` })))}</div>` : nothing}
      ${meta ? html`<p class="wd-meta">${meta}</p>` : nothing}
      ${kind !== "item" ? nothing : i.also ? alsoLine(i)
        : i.claim && !i.claim.mine && !i.removed ? html`<p class="wd-meta"><button class="linkbtn" type="button" data-also-got=${i.id}>I bought this too</button></p>` : nothing}
      ${btns.length ? html`<div class="wd-actions">
        ${btns.map((b, n) => html`<button type="button" class=${b.className} data-wd=${n} aria-label=${b.getAttribute("aria-label") || nothing}>${raw(b.innerHTML)}</button>`)}
      </div>` : nothing}
    </div>`, (el) => {
    const live = el.querySelector("[data-live]");
    if (live && liveSeen.get(key)) paintLive(live, liveSeen.get(key));
    el.querySelectorAll("[data-wd]").forEach((b) => (b.onclick = () => { closeSheet(); btns[+b.dataset.wd].click(); }));
    el.querySelector("[data-also-got]")?.addEventListener("click", () => boughtToo(i));
    el.querySelector("[data-also-back]")?.addEventListener("click", () => notMineToo(i));
    el.querySelectorAll("[data-wd-link]").forEach((b) => {
      const go = () => {
        const p = state.personItems.find((o) => o.id === b.dataset.wdLink);
        const card2 = document.querySelector(`#view [data-key="item:${CSS.escape(p.id)}"]`);
        card2?.scrollIntoView({ block: "center" });
        wishDetails(card2 || document.createElement("div"), "item", p, name);
      };
      b.onclick = go;
      b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
    });
    el.querySelector(".wd-img img")?.addEventListener("error", (e) => { const box = e.target.parentElement; box.classList.remove("photo"); box.innerHTML = iconTile(i.title, i.id); });
  });
}

// Group gift sheet, for someone in it: who's buying, everyone's share, and settling up. The buyer marks it bought,
// checks people off as paid back, saves where to pay them, and can hand it off (before it's bought). Everyone else
// gets a pay link for their share. Changes redraw the list and reopen this sheet with fresh data.
const PAY_NAMES = { venmo: "Venmo", paypal: "PayPal", cashapp: "Cash App" };
// A link that opens the pay app with the amount filled in. Venmo notes can be public, so it never names the gift.
function payLink(pay, cents) {
  const amt = cents ? (cents / 100).toFixed(2).replace(/\.00$/, "") : "";
  const h = encodeURIComponent(pay.handle);
  if (pay.app === "venmo") return `https://venmo.com/${h}?txn=pay${amt ? `&amount=${amt}` : ""}&note=${encodeURIComponent("🎁")}`;
  if (pay.app === "paypal") return `https://paypal.me/${h}${amt ? `/${amt}` : ""}`;
  return `https://cash.app/$${h}${amt ? `/${amt}` : ""}`;
}
function groupSheet(x, name, personId) {
  const grp = x.gift.group;
  const me = grp.people.find((p) => p.mine) || {};
  const buyer = grp.people.find((p) => p.buyer);
  const amBuyer = !!grp.buyer?.mine;
  const others = grp.people.filter((p) => !p.buyer);
  const othersCents = others.reduce((n, p) => n + (p.share_cents || 0), 0);
  const total = grp.total_cents ?? x.price_cents;
  // The buyer's own share: what they entered, else what's left once everyone else's shares are in.
  const buyerShare = buyer?.share_cents ?? (total != null ? Math.max(0, total - othersCents) : null);
  const status = amBuyer ? (grp.bought ? "You bought it" : "You're buying this one")
    : `${grp.buyer.name} ${grp.bought ? "bought it" : "is buying this one"}`;
  const row = (p) => {
    const share = p.buyer ? buyerShare : p.share_cents;
    const amt = share != null ? `${money(share)}${p.buyer && buyer?.share_cents == null ? " (the rest)" : ""}` : "No amount yet";
    const tag = p.buyer ? html`<span class="cbadge">Buyer</span>` : p.paid ? html`<span class="cbadge ok">${raw(CHECK)}Paid</span>` : grp.bought ? html`<span class="cbadge">Owes</span>` : nothing;
    const name2 = p.mine ? "You" : p.name;
    if (amBuyer && !p.buyer && p.id) {
      return html`<label class="check gg-row"><span>${name2}<small>${amt}</small></span><input type="checkbox" data-paid=${p.id} ?checked=${!!p.paid} aria-label=${`${name2} paid you back`}></label>`;
    }
    return html`<div class="gg-row gg-static"><span>${name2}<small>${amt}</small></span>${tag}</div>`;
  };
  const owe = me.share_cents;
  const settle = amBuyer ? nothing : me.paid
    ? html`<p class="hint gg-note">${raw(CHECK)} ${grp.buyer.name} marked you as paid back.</p>`
    : grp.pay
      ? html`<a class="btn primary wide gg-pay" href=${payLink(grp.pay, owe)} target="_blank" rel="noopener">Pay ${grp.buyer.name}${owe ? ` ${money(owe)}` : ""} on ${PAY_NAMES[grp.pay.app]} ${raw(EXT_I)}</a>
         <p class="hint gg-note">${grp.bought ? "" : "Not bought yet, so there's no rush. "}${grp.buyer.name} checks you off once it comes through.</p>`
      : html`<p class="hint gg-note">${grp.buyer.name} hasn't added a way to pay yet. Settle up however you usually do${grp.bought ? "" : " once it's bought"}.</p>`;
  const pay = grp.pay || {};
  const handOff = amBuyer && !grp.bought ? others.filter((p) => p.id) : [];
  openSheet(html`
    <h3>Group gift</h3>
    <p class="what">${x.title}</p>
    <div class=${grp.bought ? "gg-status done" : "gg-status"}>${raw(DI(grp.bought ? "gift" : "bag", 22))}<span><b>${status}</b>${grp.bought && grp.total_cents != null ? ` for ${money(grp.total_cents)}` : ""}</span></div>
    <h4 class="fsec-h gg-head">Who's in${amBuyer && others.length ? html`<small>Tick people off as they pay you back</small>` : nothing}</h4>
    <div class="gg-people">${[buyer, ...others].filter(Boolean).map(row)}</div>
    <p class="hint gg-note">${money(othersCents + (buyerShare || 0))}${total != null ? ` of ${money(total)}` : ""} covered. Only your own share counts in your budget.</p>
    ${settle}
    ${amBuyer ? html`<form id="ggBought" autocomplete="off" class="gg-sec"><div class="err" hidden></div>
      ${grp.bought ? html`<button class="btn wide" type="submit" value="undo">Mark not bought</button>`
        : html`<label class="field"><span>What it cost in total</span><div class="input money-in"><span>$</span><input name="total" inputmode="decimal" value=${priceIn(x.price_cents)} placeholder="Optional" aria-label="What it cost in total"></div></label>
           <button class="btn primary wide" type="submit">I bought it</button>
           <p class="hint">Everyone in the group gets a heads up to pay you back.</p>`}</form>
      <form id="ggPay" autocomplete="off" class="gg-sec"><div class="err" hidden></div>
        <h4 class="fsec-h">How people pay you back<small>Saved for your next group gift too</small></h4>
        <div class="gg-payrow"><select class="input" name="app" aria-label="Pay app">${Object.entries(PAY_NAMES).map(([k, l]) => html`<option value=${k} ?selected=${(pay.app || "venmo") === k}>${l}</option>`)}</select>
          <input class="input" name="handle" value=${pay.handle || ""} placeholder="Username" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Username"></div>
        <button class="btn wide" type="submit">Save</button></form>
      ${handOff.length ? html`<form id="ggHand" class="gg-sec"><div class="err" hidden></div>
        <h4 class="fsec-h">Someone else buying it?</h4>
        <div class="gg-payrow gg-hand"><select class="input" name="to" aria-label="Hand it to">${handOff.map((p) => html`<option value=${p.id}>${p.name}</option>`)}</select>
          <button class="btn" type="submit">Hand it off</button></div></form>` : nothing}` : nothing}
    <form id="ggShare" autocomplete="off" class="gg-sec"><div class="err" hidden></div>
      <label class="field"><span>Your share</span><div class="input money-in"><span>$</span><input name="price" inputmode="decimal" value=${priceIn(me.share_cents)} placeholder=${amBuyer ? "The rest" : "Optional"} aria-label="Your share"></div></label>
      <button class="btn wide" type="submit">Save my share</button>
      <p class="hint remove-hint"><button class="linkbtn" type="button" id="ggLeave">Leave the group gift</button></p>
    </form>`, (el) => {
    // Runs a change, then redraws the list and reopens this sheet with what's true now.
    const again = async (msg) => {
      if (msg) toast(msg);
      await render();
      const fresh = (state.personItems || []).find((r) => r.id === x.id);
      if (fresh?.claim?.mine && fresh.gift?.group && sheet.open) groupSheet(fresh, name, personId);
    };
    const f = (sel, fn) => { const form = $(sel, el); if (form) wireForm(form, fn); };
    f("#ggBought", async ({ total, submitter }) => {
      const on = submitter !== "undo";
      await api("group/bought", { itemId: x.id, on, total: on ? total : null });
      if (on) buzz();
      await again(on ? "Marked bought. Everyone can pay you back now." : "Marked not bought");
    });
    f("#ggPay", async ({ app, handle }) => { await api("me/pay", { app, handle }); await again(handle.trim() ? "Saved" : "Removed"); });
    f("#ggHand", async ({ to }) => {
      const who2 = others.find((p) => p.id === to)?.name || "them";
      await api("group/buyer", { itemId: x.id, to });
      await again(`${who2} is buying it now`);
    });
    f("#ggShare", async ({ price }) => { await api("claim", { itemId: x.id, on: true, chipIn: true, price }); await again("Saved"); });
    el.querySelectorAll("[data-paid]").forEach((b) => (b.onchange = async () => {
      try { await api("group/paid", { itemId: x.id, memberId: b.dataset.paid, on: b.checked }); await again(); }
      catch (e) { b.checked = !b.checked; oops(e.message); }
    }));
    $("#ggLeave", el)?.addEventListener("click", async () => {
      try { await api("claim", { itemId: x.id, on: false }); closeSheet(); toast("You left the group gift"); render(); }
      catch (e) { oops(e.message); }
    });
  });
}

// "I'll get this" (or edit what you paid / take it back) for a list item or a shared idea.
// opts.chip: start or join the wish's group gift instead of buying it yourself. Wishes that want more than one
// ask how many you're getting.
export function markPurchased(kind, x, name, personId, opts = {}) {
  const path = kind === "item" ? "claim" : "idea/claim";
  const key = kind === "item" ? "itemId" : "ideaId";
  const editing = !!x.claim?.mine;
  const g = kind === "item" ? x.gift : null;
  const chip = editing ? !!x.claim.chipIn : !!opts.chip;
  const grp = g?.group;
  const joining = chip && grp && !grp.people.some((p) => p.mine);
  const othersInGroup = grp ? grp.people.filter((p) => !p.mine).length : 0;
  // How many you could get: what's left plus what you already have.
  const mineQty = editing && !x.claim.chipIn ? x.claim.qty || 1 : 0;
  const maxQty = !g || chip ? 1 : g.quantity === 0 ? 20 : Math.min(20, (g.left ?? 0) + mineQty);
  const paid = chip ? (editing ? x.claim.price_cents : null) : editing ? x.claim.price_cents ?? x.price_cents : x.price_cents;
  const who = name || "them";
  const title = chip ? (editing ? "Your share" : joining ? "Chip in on this gift?" : "Go in on it together?") : editing ? "Your gift" : "Getting this one?";
  // Linked wishes: offer to get the rest too. Together and "only with" partners start ticked, a wish that's
  // only wanted with this one starts unticked. Ones someone already has just say who.
  const linked = kind === "item" && !editing && !chip
    ? (x.goesWith || []).map((l) => ({ l, p: (opts.list || []).find((o) => o.id === l.id) })).filter(({ p }) => p && !p.removed)
    : [];
  const goesBox = !linked.length ? nothing : html`<div class="goes-box">
    <p>${raw(LINK_I)} ${linked.some(({ l }) => l.kind === "together") ? `${who} wants these together:` : linked.some(({ l }) => l.kind === "needs") ? `${who} only wants this along with:` : "Goes with this:"}</p>
    ${linked.map(({ l, p }) => p.claim
      ? html`<p>${p.title}: ${p.claim.mine ? "you're getting it" : `${p.claim.buyerName} ${p.claim.many ? "are" : "is"} getting it`}</p>`
      : html`<label class="check"><span>Get ${p.title} too${p.price_cents ? html` <small>${money(p.price_cents)}</small>` : nothing}</span><input type="checkbox" data-also=${p.id} ?checked=${l.kind !== "pairs"}></label>`)}
  </div>`;
  const chipHint = joining ? `${grp.buyer?.name || grp.startedBy} is buying this one${grp.pledged_cents ? ` (${money(grp.pledged_cents)} pledged so far)` : ""}. Add what you're putting in, and pay them back once it's bought.`
    : `You'll be the buyer: you buy it, and everyone who chips in pays you back. You can hand it to someone else later. ${who} won't see any of it.`;
  // "They said <b>about $50</b>, <b>a similar one is fine</b>."
  const said = [x.price_range ? rangeLabel(x.price_range) : "", x.flex && FLEX_SAY[x.flex] ? FLEX_SAY[x.flex].toLowerCase() : ""].filter(Boolean)
    .map((t, k) => html`${k ? ", " : ""}<b>${t}</b>`);
  openSheet(html`
    <h3>${title}</h3>
    <p class="what">${x.title}</p>
    ${personId ? html`<div class="gp-for"><span class="gp-lbl">For</span><span class="gp-whos"><span class="gp-who">${raw(avatar(who, personId, "xs"))}${who}</span></span></div>` : nothing}
    ${x.price_cents == null && (x.price_range || x.flex) ? html`<p class="hint said" style="margin-top:0">${who === "them" ? "They" : who} said ${said}.</p>`
      : x.flex && x.flex !== "exact" && FLEX_SAY[x.flex] ? html`<p class="hint said" style="margin-top:0">${who === "them" ? "They" : who} said <b>${FLEX_SAY[x.flex].toLowerCase()}</b>.</p>` : nothing}
    ${chip && !editing ? html`<p class="hint" style="margin-top:0">${chipHint}</p>` : nothing}
    <form id="markForm" autocomplete="off">
      <div class="err" hidden></div>
      ${maxQty > 1 ? html`<label class="field"><span>How many are you getting?</span><select class="input" name="qty">
        ${Array.from({ length: maxQty }, (_, k) => html`<option value=${k + 1} ?selected=${(mineQty || 1) === k + 1}>${k + 1}</option>`)}</select></label>` : nothing}
      <label class="field"><span>${chip ? "Your share" : "Price you paid"}</span>
        <div class="input money-in"><span>$</span><input name="price" inputmode="decimal" value=${priceIn(paid)} placeholder=${chip ? "Optional" : x.price_range ? "What you paid (optional)" : "0"} aria-label=${chip ? "Your share" : "Price"}></div></label>
      ${chip && grp && (joining || othersInGroup) ? nothing : raw(occPicker(personId, x.claim?.occasion, { justBecause: true }))}
      ${goesBox}
      ${editing || chip ? nothing : html`<p class="hint">Not bought yet? Mark it anyway so nobody doubles up.</p>`}
      ${editing ? html`<button class="btn primary wide" type="submit">Save</button><p class="hint remove-hint"><button class="linkbtn" type="button" id="unmark">${chip ? "Leave the group gift" : "I'm not getting it after all"}</button></p>`
        : html`<button class="btn primary wide" type="submit">${chip ? (joining ? "Chip in" : "Start a group gift") : "Yes, I'm getting it"}</button>`}
    </form>`, (el) => {
      const occasion = wireOccPicker(el);
      wireForm($("#markForm", el), async ({ price, qty }) => {
        const payload = { [key]: x.id, on: true, price, occasion: occasion() };
        if (kind === "item") { payload.chipIn = chip; if (!chip) payload.qty = Number(qty || 1); }
        let res;
        try { res = await api(path, payload); }
        catch (e) {
          // Someone got there first. If this person already bought it, both of them should know.
          if (kind === "item" && !editing && !chip && e.status === 409 && maxQty === 1 && (await boughtToo({ ...x, claim: null }))) return;
          throw e;
        }
        // The linked wishes they ticked, for the same occasion. If one fails (someone just took it), say so.
        const also = [...el.querySelectorAll("[data-also]:checked")].map((b) => linked.find(({ p }) => p.id === b.dataset.also).p);
        const got = [];
        for (const p of also) {
          try { await api("claim", { itemId: p.id, on: true, price: priceIn(p.price_cents), occasion: payload.occasion, chipIn: false, qty: 1 }); got.push(p); }
          catch (e) { oops(`${p.title}: ${e.message}`); }
        }
        closeSheet();
        if (editing) { toast("Saved"); return render(); }
        buzz();
        const amount = price && parseFloat(price) > 0 ? money(Math.round(parseFloat(price) * 100)) : "";
        const undo = () => Promise.all([x, ...got].map((p) => api(path, { [key]: p.id, on: false }))).then(render, (e) => oops(e.message));
        if (got.length) { toast(`You're getting ${got.length === 1 ? "both" : `all ${got.length + 1}`}. Nobody else will.`, undo); state.burst = `${kind}:${x.id}`; return render(); }
        if (chip) toast(res.started ? "Group gift started. You're the buyer." : `You're in${amount ? ` for ${amount}` : ""}`, undo);
        else toast(amount ? `Added ${amount} to ${who}'s budget` : x.gift && x.gift.quantity !== 1 ? "Marked so nobody doubles up." : "It's yours. Nobody else will get it.", undo);
        state.burst = `${kind}:${x.id}`;
        render();
      });
      $("#unmark", el)?.addEventListener("click", async () => {
        if (!chip && !(await askTakeBack(x.title))) return;
        try { const r = await api(path, { [key]: x.id, on: false }); closeSheet(); toast(chip ? "You left the group gift" : takenBack(r)); render(); }
        catch (e) { oops(e.message); }
      });
    });
}

