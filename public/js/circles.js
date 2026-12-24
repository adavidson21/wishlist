// The Circles tab: circles, the activity feed, done shopping, gifts for several people, household shopping and invites.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- family ----------
// "2 new" on a Family row: wishes added since you last opened that person's list. Kept on the server (GET me
// "seen", POST seen) so it's the same on every device. This device's old local copy is sent up once
// (copySeenOnce) so nobody's badges reset, and still fills in for anyone the server doesn't have yet.
import { $, DI, LOCK } from "./base.js";
import { BACK, CHECK, CHEV, DOODLE, ME_FRESH_MS, MSG, PLUS, SPIN, SQUIGGLE, STAR, api, ask, avatar, buzz, circleColor, closeSheet, daysUntil, dupeHtml, dupeTag, esc, everyone, group, groupName, hash, helpQ, heroTitle, householdAuto, householdLabel, iconTile, inDays, justMePeople, loadTracker, meAt, money, multi, myHouseholdId, occName, offAppTag, oops, openSheet, others, personName, photoRowHtml, photoTile, plural, reduceMotion, refreshMe, render, renderLive, setHero, setTab, sheet, state, tileAvatar, tip, toast, wireForm, wirePhotoRow } from "./core.js";
import { DOTS, giftBox, party, readPasted, wireGiftBox } from "./welcome.js";
import { CHECK_SM, CLOSE_I, SEARCH_I } from "./my-list.js";
import { gotoLinked } from "./add.js";
import { addManaged, chatDay, openHousehold, petCount, petsOf } from "./person.js";
import { addJustMe, allBuys, openBudgetWho, renderPeopleTab, setBudgetTab, stageAt } from "./budget.js";
import { shareOutside } from "./sharing.js";
import { CHEV_R, andList } from "./profile.js";
import { addFromCandidates, adminsOf, askedMsg, hhAskRows, isAdmin, joinCircle, openAddFrom, openCircleManage, swRow, wireHhAsks } from "./settings.js";
import { draw, html, nothing, raw, repeat, show } from "./view.js";
const SEEN_KEY = "wishlist-seen";
const SEEN_SYNC_KEY = "wishlist-seen-synced";
function readLocalSeen() { try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch { return {}; } }
const readSeen = () => ({ ...readLocalSeen(), ...(state.seen || {}) });
export function markSeen(id, count) {
  try { const s = readLocalSeen(); s[id] = count; localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch {}
  if (state.seen?.[id] === count) return;
  state.seen = { ...(state.seen || {}), [id]: count };
  api("seen", { ownerId: id, count }).catch(() => {});
  updateAppBadge();
}
export function copySeenOnce() {
  try {
    if (localStorage.getItem(SEEN_SYNC_KEY) === state.me.id) return;
    const local = readLocalSeen();
    const missing = Object.fromEntries(Object.entries(local).filter(([id, n]) => state.seen[id] == null && Number.isInteger(n)));
    localStorage.setItem(SEEN_SYNC_KEY, state.me.id);
    if (!Object.keys(missing).length) return;
    state.seen = { ...missing, ...state.seen };
    api("seen", { seen: missing, merge: true }).catch(() => {});
  } catch {}
}
const newCount = (m) => { const seen = readSeen()[m.id]; return seen == null ? 0 : Math.max(0, (m.itemCount || 0) - seen); };
function newBadge(m) {
  const n = newCount(m);
  return n > 0 ? `<span class="new-badge">${n} new</span>` : "";
}
// The number on the home screen icon (installed app, where the phone supports it): new wishes across everyone.
export function updateAppBadge() {
  if (!("setAppBadge" in navigator) || !state.groups) return;
  const best = new Map();
  for (const g of state.groups) for (const m of g.members) if (m.id !== state.me?.id) best.set(m.id, Math.max(best.get(m.id) || 0, newCount(m)));
  const total = [...best.values()].reduce((a, b) => a + b, 0);
  (total ? navigator.setAppBadge(total) : navigator.clearAppBadge()).catch(() => {});
}

// ---------- activity feed (Circles tab) ----------
// docs/FEATURES.md. Cards come from the server already filtered for privacy: wishes added, profile
// updates and posts. Posts and comments are seen by everyone in the circle, including who they're about.
const FEED_FIELD_LABELS = { photo: "New photo", cover: "New cover", bio: "Bio", likes: "Loves", dislikes: "Nopes", sizes: "Sizes",
  colors: "Favorite colors", brands: "Brands", giftStyle: "Gift style", owns: "Already has" };
const FEED_EMOJI = ["❤️", "😂", "😍", "🎁", "🔥"];
// Reactions are saved as these emoji (the server checks them); the app draws each one.
const REACT_ICON = { "❤️": "heart", "😂": "laugh", "😍": "loveeyes", "🎁": "gift", "🔥": "flame" };
const rxIcon = (e, size = 18) => (REACT_ICON[e] ? DI(REACT_ICON[e], size) : esc(e));
const HEART = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>';
export const SHARE_IC = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/></svg>';
// Activity (the feed: new wishes, profile updates, posts) is its own page under Circles, opened from the New row.
export async function renderActivity() {
  if (!state.groups.length) return renderNoCircle();
  setHero(`<button class="back" type="button" id="backBtn">${BACK} Circles</button>${heroTitle("", "Activity")}`);
  const v = $("#view");
  v.innerHTML = `<div id="feedBox"></div>`;
  const box = $("#feedBox", v);
  $("#backBtn").onclick = () => setTab("family");
  await renderFeed(box);
  if (state.composeOnLoad) { state.composeOnLoad = false; if (document.body.contains(box)) openFeedComposer(box); }
}
// The circle picked in the Circles switcher ("" = all, MY_PEOPLE = My people). Remembered on this device; a circle
// you've left falls back to all.
const CV_KEY = "wishlist-circle-view";
// My people: a private space, always in the picker, for people only you (or your household) shop for. They're in no
// circle. Someone in no circle at all uses it as their home page.
export const MY_PEOPLE = "me";
export function pickedCircle() {
  let id = "";
  try { id = localStorage.getItem(CV_KEY) || ""; } catch {}
  if (id === MY_PEOPLE) return id;
  if (!multi()) return "";
  return state.groups.some((g) => g.id === id) ? id : "";
}
// The picker shows once there's more than one place to pick: 2+ circles, or a circle plus My people.
const hasPicker = () => multi() || (state.groups.length > 0 && justMePeople().length > 0);
const myPeopleTile = (cls = "") => `<span class="ctab-all my-tile${cls}" aria-hidden="true">${LOCK}</span>`;
export function pickCircle(id) { try { id ? localStorage.setItem(CV_KEY, id) : localStorage.removeItem(CV_KEY); } catch {} }

// "How circles work": shown once, the first time someone is in two or more circles, and from the link in Circles.
const INTRO_KEY = "wishlist-circles-intro";
const introSeen = () => { try { return !!localStorage.getItem(INTRO_KEY); } catch { return true; } };
function openCirclesIntro() {
  try { localStorage.setItem(INTRO_KEY, "1"); } catch {}
  const gs = state.groups;
  // "<b>A</b>, <b>B</b> and <b>C</b>", each name typed by people, so drawn as text.
  const names = gs.map((g, k) => html`${k ? (k === gs.length - 1 ? " and " : ", ") : ""}<strong>${g.name}</strong>`);
  const step = (icon, title, body) => html`<div class="ci-step"><span class="ci-ico" aria-hidden="true">${raw(icon)}</span><div><strong>${title}</strong><p>${body}</p></div></div>`;
  openSheet(html`<div class="ci-tiles" aria-hidden="true">${gs.slice(0, 4).map((g) => raw(tileAvatar(g.name, `g:${g.id}`)))}</div>
    <h3>${gs.length > 1 ? `You're in ${gs.length} circles` : "How circles work"}</h3>
    <p class="subtle">${gs.length > 1 ? html`Each circle is its own group of people: ${names}. Here's what's shared between them and what isn't.`
      : html`A circle is a group of people who shop for each other, like ${names}. You can be in more than one. Here's how that works.`}</p>
    ${step(DI("gift", 24), "One list for every circle", html`Everyone in all your circles sees your wish list. To keep a wish from one circle, open the wish and untick that circle under <em>Who can see this</em>.`)}
    ${step(DI("bag", 24), "Purchases are shared too", "When someone marks a wish as bought, it shows as taken in every circle, so nobody buys the same gift twice.")}
    ${step(DI("hidden", 24), "Names stay in their circle", html`If the buyer isn't in any of your circles, you'll see <em>Someone in another circle is getting this</em> instead of their name.`)}
    ${step(DI("chat", 24), "Each circle has its own chat", "Chats about a person stay in the circle they were started in.")}
    ${step(DI("swap", 24), "Switch circles anytime", "At the top of Circles, tap the circle names above the title to pick one circle and see just its people.")}
    <button class="btn primary wide" type="button" id="ciDone" style="margin-top:16px">Got it</button>`, (el) => {
    $("#ciDone", el).onclick = closeSheet;
  });
}

// "now", "5m", "3h", "Yesterday", "Nov 2".
function feedTime(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (ms < 60_000) return "now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`;
  return chatDay(iso);
}
const openPersonOrMe = (id) => (id === state.me.id ? setTab("profile") : setTab("family", id));
// After opening a list, flash the wish once its card has drawn.
function flashWhenReady(itemId, tries = 0) {
  if (document.querySelector(`#view [data-key="item:${CSS.escape(itemId)}"], #view .row[data-id="${CSS.escape(itemId)}"]`)) return gotoLinked(itemId);
  if (tries < 25) setTimeout(() => flashWhenReady(itemId, tries + 1), 160);
}
// Avatar for someone on a card: your own shows your initial, not the "Y" of "You".
const feedAv = (p, size) => avatar(p.id === state.me.id ? state.me.name : p.name, p.id, size);
function feedWhat(c) {
  if (c.kind === "wishes") return c.count === 1 ? "added a wish" : `added ${c.count} wishes`;
  if (c.kind === "profile") return c.actor.id === state.me.id ? "updated your profile" : "updated their profile";
  return c.shared && !c.shared.gone ? `shared ${c.shared.actor.id === c.actor.id ? (c.actor.id === state.me.id ? "your own" : "their own") : `${c.shared.actor.name}'s`} ${c.shared.kind === "wishes" ? (c.shared.count === 1 ? "wish" : "wishes") : "profile update"}` : "";
}
// The part of a card that shows what happened (also used for a shared card inside a post). A lit-html template:
// titles and names are escaped by it. Strings in raw() are the app's own tiles and icons (esc() on typed values).
function feedInner(c) {
  if (c.kind === "wishes") {
    return html`<div class="fc-wishes">${c.items.map((i) => html`<button class="fc-wish" type="button" data-wish=${`${c.actor.id}:${i.id}`} aria-label=${i.title}>
      ${raw(i.image_url ? photoTile(i.image_url, i.title, i.id) : iconTile(i.title, i.id))}<span>${i.title}</span>${i.price_cents != null ? html`<small>${money(i.price_cents)}</small>` : nothing}</button>`)}
      ${c.more ? html`<button class="fc-more" type="button" data-person=${c.actor.id}>+${c.more} more</button>` : nothing}</div>`;
  }
  if (c.kind === "profile") {
    return html`<button class="fc-fields" type="button" data-person=${c.actor.id}>${c.fields.map((f) => html`<span class="pchip">${FEED_FIELD_LABELS[f] || f}</span>`)}<span class="fc-see">See profile ${raw(CHEV)}</span></button>`;
  }
  return nothing;
}
// A card someone shared, inside a post or the composer.
const feedShared = (s) => html`<div class="fc-shared"><div class="fc-shead">${raw(feedAv(s.actor, "xs"))}<span><strong>${s.actor.name}</strong> ${feedWhat(s)}</span></div>${feedInner(s)}</div>`;
function feedCard(c) {
  const r = c.reactions, top = Object.entries(r.counts).sort((a, b) => b[1] - a[1]).map(([e]) => raw(rxIcon(e, 16))).slice(0, 3);
  const shared = c.kind === "post" && c.shared ? (c.shared.gone ? html`<div class="fc-shared gone">This isn't available anymore.</div>` : feedShared(c.shared)) : nothing;
  const latest = c.comments.latest.map((m) => html`<div class="fc-cmt">${raw(feedAv(m.author, "xs"))}<p><strong>${m.author.name}</strong> ${m.body}</p></div>`);
  return html`<article class="fcard" data-fid=${c.id}>
    <header class="fc-head">
      <button class="fc-who" type="button" data-person=${c.actor.id}>${raw(feedAv(c.actor))}</button>
      <div class="fc-txt"><p><strong>${c.actor.name}</strong> ${feedWhat(c)}</p><small>${feedTime(c.at)}${c.edited ? " · edited" : ""}${c.circle ? ` · ${c.circle.name} only` : ""}</small></div>
      ${c.mine ? html`<button class="iconbtn fc-menu" type="button" data-menu aria-label="Post options">${raw(DOTS)}</button>` : nothing}
    </header>
    ${c.kind === "post" && c.body ? html`<p class="fc-body">${c.body}</p>` : nothing}
    ${c.kind === "post" ? shared : feedInner(c)}
    ${r.total || c.comments.count ? html`<div class="fc-stats">${r.total ? html`<button class="fc-rx" type="button" data-who>${top} <span>${r.total}</span></button>` : html`<span></span>`}${c.comments.count ? html`<button class="linkbtn" type="button" data-comments>${plural(c.comments.count, "comment", "comments")}</button>` : nothing}</div>` : nothing}
    <div class="fc-bar">
      <button type="button" data-react class=${r.mine ? "on" : ""} aria-expanded="false">${r.mine ? html`<span class="fc-emo">${raw(rxIcon(r.mine))}</span>` : raw(HEART)} React</button>
      <button type="button" data-comments>${raw(MSG)} Comment</button>
      ${c.kind !== "post" ? html`<button type="button" data-share>${raw(SHARE_IC)} Share</button>` : nothing}
    </div>
    <div class="fc-pick" hidden role="group" aria-label="Pick a reaction">${FEED_EMOJI.map((e) => html`<button type="button" data-emoji=${e} aria-pressed=${String(r.mine === e)}>${raw(rxIcon(e, 28))}</button>`)}</div>
    ${latest.length ? html`<div class="fc-cmts">${latest}${c.comments.count > 2 ? html`<button class="linkbtn" type="button" data-comments>View all ${c.comments.count} comments</button>` : nothing}</div>` : nothing}
  </article>`;
}

// Draws the feed into box from state.feed (lit-html keeps the cards that didn't change). No feed yet = loading.
function paintFeed(box) {
  const f = state.feed;
  const me = state.me;
  draw(html`<button class="fc-compose" type="button" data-compose>${raw(avatar(me.name, me.id))}<span class="fc-ph">Share something with your circle...</span></button>
    ${!f ? html`<p class="footnote" style="text-align:center">${raw(SPIN)}Loading...</p>`
      : f.cards.length ? html`<div class="fc-list">${repeat(f.cards, (c) => c.id, feedCard)}</div>${f.next ? html`<button class="btn wide quiet" type="button" data-feed-more>Show more</button>` : nothing}`
      : html`<div class="empty">${raw(giftBox("Nothing yet"))}<strong>Nothing here yet</strong><p>When your people add wishes or update their profiles, it shows up here. Or share something first!</p></div>`}`, box);
  // A reaction picker someone opened closes on a redraw (lit-html leaves `hidden` alone on a card it keeps).
  box.querySelectorAll(".fc-pick").forEach((p) => { p.hidden = true; });
  box.querySelectorAll("[data-react]").forEach((b) => b.setAttribute("aria-expanded", "false"));
  wireFeed(box);
}
// Fetches the feed. Keeps the last answer on screen while the new one loads, so it doesn't flicker.
async function renderFeed(box) {
  const isLive = renderLive();
  paintFeed(box);
  try {
    const r = await api("feed");
    if (!isLive() || !document.body.contains(box)) return;
    state.feed = { cards: r.cards, next: r.next };
    paintFeed(box);
  } catch (e) {
    if (!state.feed && isLive()) box.querySelector(".footnote")?.replaceWith(Object.assign(document.createElement("p"), { className: "footnote", textContent: e.message }));
  }
}
function feedReplace(box, card) {
  const f = state.feed;
  if (!f) return;
  const i = f.cards.findIndex((c) => c.id === card.id);
  if (i >= 0) f.cards[i] = card;
  if (box.isConnected) paintFeed(box);
}
function wireFeed(box) {
  const cardOf = (el) => state.feed?.cards.find((c) => c.id === el.closest("[data-fid]")?.dataset.fid);
  box.querySelector("[data-compose]").onclick = () => openFeedComposer(box);
  const more = box.querySelector("[data-feed-more]");
  if (more) more.onclick = async () => {
    more.disabled = true;
    try {
      const r = await api(`feed?before=${encodeURIComponent(state.feed.next)}`);
      const have = new Set(state.feed.cards.map((c) => c.id));
      state.feed.cards.push(...r.cards.filter((c) => !have.has(c.id)));
      state.feed.next = r.next;
      const y = scrollY;
      paintFeed(box);
      scrollTo(0, y);
    } catch (e) { oops(e.message); more.disabled = false; }
  };
  box.querySelectorAll("[data-person]").forEach((b) => (b.onclick = () => openPersonOrMe(b.dataset.person)));
  box.querySelectorAll("[data-wish]").forEach((b) => (b.onclick = () => {
    const [owner, item] = b.dataset.wish.split(":");
    if (owner === state.me.id) setTab("mine"); else setTab("family", owner);
    flashWhenReady(item);
  }));
  box.querySelectorAll("[data-react]").forEach((b) => (b.onclick = () => {
    const pick = b.closest(".fcard").querySelector(".fc-pick");
    box.querySelectorAll(".fc-pick").forEach((p) => { if (p !== pick) p.hidden = true; });
    pick.hidden = !pick.hidden;
    b.setAttribute("aria-expanded", String(!pick.hidden));
  }));
  box.querySelectorAll("[data-emoji]").forEach((b) => (b.onclick = async () => {
    const c = cardOf(b);
    buzz();
    try { const r = await api("feed/react", { id: c.id, emoji: b.dataset.emoji }); if (r.card) feedReplace(box, r.card); }
    catch (e) { oops(e.message); }
  }));
  box.querySelectorAll("[data-who]").forEach((b) => (b.onclick = () => openFeedReactions(cardOf(b))));
  box.querySelectorAll("[data-comments]").forEach((b) => (b.onclick = () => openFeedComments(box, cardOf(b))));
  box.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () => openFeedComposer(box, { share: cardOf(b) })));
  box.querySelectorAll("[data-menu]").forEach((b) => (b.onclick = () => {
    const c = cardOf(b);
    openSheet(html`<h3>${c.kind === "post" ? "Your post" : "Your update"}</h3>
      ${c.kind === "post" ? html`<button class="btn wide" type="button" id="fcEdit" style="margin-bottom:8px">Edit</button>` : html`<p class="subtle">Hints made this when you ${c.kind === "wishes" ? "added wishes" : "updated your profile"}. You can take it off the feed.</p>`}
      <button class="btn wide danger" type="button" id="fcDel">Remove from the feed</button>`, (el) => {
      $("#fcEdit", el)?.addEventListener("click", () => openFeedComposer(box, { edit: c }));
      $("#fcDel", el).onclick = async () => {
        try {
          await api("feed/delete", { id: c.id });
          state.feed.cards = state.feed.cards.filter((x) => x.id !== c.id);
          closeSheet(); paintFeed(box); toast("Removed");
        } catch (e) { oops(e.message); }
      };
    });
  }));
}
// New post, sharing a card (opts.share), or editing your post (opts.edit).
function openFeedComposer(box, opts = {}) {
  const editing = opts.edit || null;
  const share = editing ? (editing.shared && !editing.shared.gone ? editing.shared : null) : opts.share || null;
  let circle = editing?.circle?.id || "";
  openSheet(html`<h3>${editing ? "Edit your post" : share ? "Share with your circle" : "Share something"}</h3>
    <form id="fcForm" autocomplete="off"><div class="err" hidden></div>
      <textarea class="input fc-ta" name="body" maxlength="500" placeholder=${share ? "Say something about it (optional)" : "What's on your mind?"} .value=${editing?.body || ""}></textarea>
      ${share ? html`<div id="fcShare">${feedShared(share)}</div>` : nothing}
      ${multi() && !editing ? html`<div class="label" style="margin-top:14px;font-size:15px">Who sees it</div><div class="chips fc-circles" role="group" aria-label="Who sees it">
        <button class="chip" type="button" data-c="" aria-pressed="true">All my circles</button>${state.groups.map((g) => html`<button class="chip" type="button" data-c=${g.id} aria-pressed="false">${g.name}</button>`)}</div>` : nothing}
      <p class="hint">Everyone in the circle sees posts and comments, including anyone they're about. For surprises, use the chat on their page.</p>
      <div class="actions"><button class="btn" type="button" id="fcCancel">Cancel</button><button class="btn primary" type="submit">${editing ? "Save" : "Post"}</button></div>
    </form>`, (el) => {
    el.querySelectorAll(".fc-wish, .fc-more, .fc-fields").forEach((b) => (b.disabled = true));
    const ta = $(".fc-ta", el);
    setTimeout(() => ta.focus(), 300);
    $("#fcCancel", el).onclick = closeSheet;
    el.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
      circle = b.dataset.c;
      el.querySelectorAll("[data-c]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    }));
    wireForm($("#fcForm", el), async ({ body }) => {
      if (!body.trim() && !share) throw new Error("Write something first.");
      const r = editing ? await api("feed/edit", { id: editing.id, body })
        : await api("feed/post", { body, shareId: share?.id, groupId: circle || undefined });
      closeSheet();
      if (editing) feedReplace(box, r.card);
      else {
        state.feed = state.feed || { cards: [], next: null };
        state.feed.cards.unshift(r.card);
        paintFeed(box);
        toast("Posted");
      }
    });
  });
}

function openFeedComments(box, c) {
  let comments = null;
  // lit-html templates: names and comments are escaped by them.
  openSheet(html`<div class="chat-sheet">
    <h3>Comments</h3>
    <p class="chat-lock">Everyone who can see this post sees comments, including ${c.actor.id === state.me.id ? "you" : c.actor.name}.</p>
    <div class="chat-list fc-clist" id="fcList"><p class="chat-empty">${raw(SPIN)}Loading...</p></div>
    <div class="chat-compose"><form class="chat-form" id="fcCForm">
      <textarea id="fcCText" rows="1" maxlength="500" placeholder="Add a comment" aria-label="Comment"></textarea>
      <button class="btn primary" type="submit">Send</button></form><p class="err" id="fcCErr" hidden></p></div>
  </div>`, (root) => {
    const list = $("#fcList", root), ta = $("#fcCText", root), err = $("#fcCErr", root);
    const showErr = (m) => { err.textContent = m; err.hidden = !m; };
    const sync = () => {
      // Keep the card's count and latest two in step without refetching the feed.
      c.comments = { count: comments.length, latest: comments.slice(-2) };
      feedReplace(box, c);
    };
    const paint = () => {
      show(list, comments.length ? comments.map((m) => html`<div class=${`msg${m.mine ? " mine" : ""}`}>${m.mine ? nothing : raw(feedAv(m.author))}
        <div class="msg-b">${m.mine ? nothing : html`<span class="msg-who">${m.author.name}</span>`}<p>${m.body}</p>
          <span class="msg-meta">${feedTime(m.at)}${m.canDelete ? html` · <button class="linkbtn fc-cdel" type="button" data-cdel=${m.id}>Remove</button>` : nothing}</span></div></div>`)
        : html`<div class="chat-empty"><strong>No comments yet</strong>Say something nice!</div>`);
      list.scrollTop = list.scrollHeight;
      list.querySelectorAll("[data-cdel]").forEach((b) => (b.onclick = async () => {
        try { comments = (await api("feed/comment/delete", { id: b.dataset.cdel })).comments; paint(); sync(); }
        catch (e) { showErr(e.message); }
      }));
    };
    api(`feed/comments?id=${encodeURIComponent(c.id)}`).then((r) => { comments = r.comments; paint(); }, (e) => { list.replaceChildren(); showErr(e.message); });
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); $("#fcCForm", root).requestSubmit(); }
    });
    $("#fcCForm", root).addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      showErr("");
      const btn = root.querySelector('#fcCForm [type="submit"]');
      btn.disabled = true;
      try { comments = (await api("feed/comment", { id: c.id, body: text })).comments; ta.value = ""; grow(); paint(); sync(); }
      catch (e2) { showErr(e2.message); }
      finally { btn.disabled = false; }
    });
    if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => ta.focus(), 300);
  });
}

async function openFeedReactions(c) {
  openSheet(html`<h3>Reactions</h3><div id="fcRx"><p class="subtle">${raw(SPIN)}Loading...</p></div>`, async (el) => {
    try {
      const { people } = await api(`feed/reactions?id=${encodeURIComponent(c.id)}`);
      show($("#fcRx", el), people.length ? html`<div class="stack">${people.map((p) => html`<div class="fc-rxrow">${raw(feedAv(p))}<strong>${p.name}</strong><span class="fc-emo">${raw(rxIcon(p.emoji, 22))}</span></div>`)}</div>`
        : html`<p class="subtle">No reactions yet.</p>`);
    } catch (e) { show($("#fcRx", el), html`<p class="err">${e.message}</p>`); }
  });
}

// Circles tab for someone who isn't in a circle yet: what a circle is, start one, or join with a code.
function renderNoCircle() {
  setHero(heroTitle("Bring your people in", "Circles"));
  const v = $("#view");
  const waiting = state.pending.length ? html`<div class="starter slide" style="margin:0 0 14px"><strong>Waiting on ${state.pending[0].name}</strong>
      <p>${state.pending[0].admin || "The circle's admin"} lets new people in. You'll see everyone's lists once they say yes.</p></div>` : nothing;
  show(v, html`${waiting}<div class="maybe-empty slide">
      ${raw(giftBox("Start a circle"))}
      <strong>A circle is the group you swap gifts with</strong>
      <p>Your family, your friends, your book club. Everyone keeps a list, quietly marks what they're getting so nobody doubles up, and you never see what's for you.</p>
      <button class="add big shine" type="button" id="ncStart">${raw(PLUS)} Start a circle</button>
    </div>
    <div class="or">Got an invite?</div>
    <form class="card" id="ncJoin" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Invite code</span>
        <span class="land-code-row"><input class="input code-in" name="code" maxlength="300" placeholder="ABC234" autocapitalize="characters" required>
        <button class="btn primary" type="submit">Join</button></span></label>
      <p class="hint" style="margin:8px 0 0">Your list comes with you. Anything in Maybe stays private.</p>
    </form>
    <p class="hint" style="text-align:center;margin-top:18px"><button class="linkbtn" type="button" id="ncShare">Or just share your list with a link</button></p>
    <p class="hint" style="text-align:center;margin-top:8px"><button class="linkbtn" type="button" id="ncMine">Or keep track of gifts for people on your own</button></p>`);
  wireGiftBox(v, () => startCircleSheet());
  $("#ncStart").onclick = () => startCircleSheet();
  $("#ncShare").onclick = () => shareOutside(state.me.shareToken || null);
  $("#ncMine").onclick = () => addJustMe();
  wireForm($("#ncJoin"), async ({ code }) => {
    const c = readPasted(code).code;
    if (!c) throw new Error("That doesn't look like an invite code.");
    const r = await joinCircle(c);
    if (!r) return;
    const { group: g, pending } = r;
    if (pending) toast(`Asked to join ${g.name}. You're in once the admin says yes.`);
    else { party(); toast(`You joined ${g.name}`); }
    state.stale = true;
    render();
  });
}

// Start a circle while signed in (Settings, the Circles tab, My list). Then the invite sheet, so the next step is
// sending the link.
export function startCircleSheet() {
  openSheet(html`
    <h3>Start a new circle</h3>
    <p class="subtle">Name it, then send everyone one link. Your list comes with you.</p>
    <form id="startForm" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Circle name</span><input class="input" name="groupName" maxlength="60" placeholder="Family, Book club, Roommates" required></label>
      <button class="btn primary wide" type="submit">Create circle</button>
    </form>`, (el) => wireForm($("#startForm", el), async ({ groupName: n }) => {
      const { group: g } = await api("family/start", { groupName: n });
      closeSheet();
      party();
      state.stale = true;
      await render();
      const made = state.groups.find((x) => x.id === g.id);
      if (made) openInvite(made);
      else toast(`Started ${g.name}. Code: ${g.code}`);
    }));
}

// The + at the end of the circle switcher (and links on Profile): start a circle, or join one with a code.
export function circleNewSheet(first = false) {
  openSheet(html`
    <h3>${first ? "Start or join a circle" : "Another circle"}</h3>
    <p class="subtle">Friends, your partner's family, a book club. Your one list works in every circle.</p>
    <button class="btn primary wide" type="button" id="cnStart">${raw(PLUS)} Start a new circle</button>
    <div class="or">Got an invite?</div>
    <form id="cnJoin" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Invite code</span>
        <span class="land-code-row"><input class="input code-in" name="code" maxlength="300" placeholder="ABC234" autocapitalize="characters" required>
        <button class="btn primary" type="submit">Join</button></span></label>
    </form>`, (el) => {
    $("#cnStart", el).onclick = () => { closeSheet(); setTimeout(startCircleSheet, 200); };
    wireForm($("#cnJoin", el), async ({ code }) => {
      const c = readPasted(code).code;
      if (!c) throw new Error("That doesn't look like an invite code.");
      const r = await joinCircle(c);
      closeSheet();
      if (!r) return;
      const { group: g, pending } = r;
      if (pending) toast(`Asked to join ${g.name}. You're in once the admin says yes.`);
      else { party(); toast(`You joined ${g.name}`); }
      state.stale = true;
      render();
    });
  });
}

// "All circles ▾" on the Circles tab: pick one circle (or all), start or join another, or read how circles work.
function openCirclePicker() {
  const cv = pickedCircle();
  // tile: the app's own markup (tileAvatar and myPeopleTile escape the names they draw).
  const row = (id, tile, name, sub) => html`<button class="cp-row" type="button" data-cp=${id} aria-pressed=${String(cv === id)}>${raw(tile)}<span class="cp-txt"><strong>${name}</strong><small>${sub}</small></span>${cv === id ? html`<span class="cp-on" aria-hidden="true">✓</span>` : nothing}</button>`;
  const jm = justMePeople();
  const everyoneN = new Set(state.groups.flatMap((g) => g.members.map((m) => m.id)).filter((id) => id !== state.me.id)).size + jm.length;
  openSheet(html`<h3>Show</h3>
    <div class="cp-list">
      ${row("", `<span class="ctab-all cp-all" aria-hidden="true">${state.groups.length}</span>`, "All circles", plural(everyoneN, "person", "people"))}
      ${state.groups.map((g) => row(g.id, tileAvatar(g.name, `g:${g.id}`), g.name, `${plural(g.members.length, "person", "people")}${isAdmin(g) ? " · You're an admin" : ""}`))}
      ${row(MY_PEOPLE, myPeopleTile(" cp-all"), "My people", jm.length ? `${plural(jm.length, "person", "people")} · Private, in no circle` : "People only you shop for, like a teacher")}
    </div>
    <button class="btn wide" type="button" id="cpNew" style="margin-top:14px">${raw(PLUS)} Start or join a circle</button>
    <p class="hint" style="text-align:center;margin-top:12px"><button class="linkbtn" type="button" id="cpHow">How circles work</button></p>`, (el) => {
    el.querySelectorAll("[data-cp]").forEach((b) => (b.onclick = () => { pickCircle(b.dataset.cp); buzz(); closeSheet(); renderFamily(); }));
    $("#cpNew", el).onclick = () => { closeSheet(); setTimeout(circleNewSheet, 200); };
    $("#cpHow", el).onclick = () => { closeSheet(); setTimeout(openCirclesIntro, 200); };
  });
}

// The countdown's days tick down to today's number, once per app open (not on every refresh), then give a little bump.
let countTicked = false;
function tickCountdown(root) {
  const b = root.querySelector(".cc-days b[data-days]");
  if (!b || countTicked) return;
  countTicked = true;
  const to = +b.dataset.days, from = to + Math.min(9, 60 - to);
  if (reduceMotion() || from === to) return;
  const t0 = performance.now(), d = 850;
  b.textContent = from;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 3);
    b.textContent = Math.round(from - (from - to) * e);
    if (p < 1) requestAnimationFrame(step); else { b.textContent = to; b.classList.add("bump"); }
  };
  requestAnimationFrame(step);
}
// "Your gift pile" on Circles: your (and your household's) Christmas gifts for the people in view, by stage, as small
// stacks of gift doodles, then the newest few you bought. Tapping it opens Budget > To do. Hidden until there's a gift.
function giftPile(buys, lbl) {
  if (!buys.length) return "";
  const n = [0, 0, 0, 0];
  for (const b of buys) n[[0, 0, 1, 2, 3][stageAt(b.x.status)]]++;
  const icons = ["box", "gift", "gift", "tree"];
  const cell = (i, name) => `<span class="gp-cell${i === 1 && n[1] ? " gp-hot" : ""}${n[i] ? "" : " gp-none"}">
      <span class="gp-stack">${n[i] ? Array.from({ length: Math.min(n[i], 3) }, () => DI(icons[i], 18)).join("") : DI(icons[i], 18)}</span>
      <b>${n[i]}</b><small>${name}</small></span>`;
  const recent = buys.slice().sort((a, b) => String(b.x.date).localeCompare(String(a.x.date))).slice(0, 8);
  return `${lbl("Your gift pile", "", " c-home")}
    <div class="gp-wrap c-home"><button class="gp" type="button" data-pile aria-label="Your gift pile: ${n[0]} on the way, ${n[1]} to wrap, ${n[2]} wrapped, ${n[3]} given. Open To do">
      ${cell(0, "On the way")}${cell(1, "To wrap")}${cell(2, "Wrapped")}${cell(3, "Given")}</button>
    <div class="c-recent" aria-label="Recently bought">${recent.map((b) => `<button class="rb" type="button" data-pile>
      ${b.x.image_url ? photoTile(b.x.image_url, b.x.title, `${b.x.id}`) : iconTile(b.x.title, `${b.x.id}`)}<span class="rb-txt"><strong>${esc(b.x.title)}</strong><small>for ${esc(b.p.name)}</small></span></button>`).join("")}</div></div>`;
}

// "Featured gift" on Circles: one wish from someone you still need a gift for. The pick changes each day (the same
// all day), and Shuffle steps to the next one. Uses the wish previews Circles already loads (GET peeks).
let gotdTurn = 0;
function giftOfTheDay(need, byId, lbl) {
  // Top picks (starred wishes) come first: the day's pick is a top pick whenever there is one, and Shuffle goes
  // through every top pick before the rest. Each group starts at a different spot each day.
  const all = need.flatMap((m) => (state.peeks?.people?.[m.id] || []).map((x) => ({ x, m })));
  if (!all.length) return "";
  const day = hash(new Date().toDateString());
  const turn = (list) => list.map((_, i) => list[(i + day) % list.length]);
  const pool = [...turn(all.filter((c) => c.x.must)), ...turn(all.filter((c) => !c.x.must))];
  const { x, m } = pool[gotdTurn % pool.length];
  const price = x.price_cents != null ? money(x.price_cents) : x.price_est ? `~${money(x.price_est)}` : "";
  return `${lbl("Featured gift", "", " c-home")}
    <div class="gotd c-home">${x.image_url ? photoTile(x.image_url, x.title, x.id) : iconTile(x.title, x.id)}<span class="gotd-txt">
      <span class="gotd-who">${avatar(m.name, m.id)}${esc(m.name)} would love</span>
      <strong>${esc(x.title)}</strong>${price || x.must ? `<small>${x.must ? `<span class="gotd-fav">${STAR} Top pick</span>` : ""}${price && x.must ? " · " : ""}${price}</small>` : ""}
      <span class="gotd-btns"><button class="btn small primary" type="button" data-fw="${esc(m.id)}:${esc(x.id)}">See it</button>
      ${pool.length > 1 ? `<button class="btn small quiet" type="button" data-gotd-shuffle>${DI("dice", 16)} Shuffle</button>` : ""}</span></span></div>`;
}

// The slim "next date" line at the top of Circles: the soonest birthday of someone on your gift list in the next 60
// days, or Christmas (when the December countdown card isn't already there). Taps through to them, or to Budget.
function nextDateLine(t, people, keep, hasCountdown) {
  const plan = new Map((t?.people || []).map((p) => [p.id, p]));
  const dates = [];
  for (const m of people) {
    if (!keep(m.id) || plan.get(m.id)?.skipped) continue;
    const b = (m.occasions || []).find((o) => o.birthday);
    if (b) dates.push({ days: daysUntil(b), to: m.id, icon: "cake", what: html`<strong>${m.name}’s birthday</strong>` });
  }
  const xmas = (t?.people || []).filter((p) => keep(p.id) && !p.skipped).map((p) => p.occasions.find((o) => o.christmas)).find(Boolean);
  if (xmas && !hasCountdown) dates.push({ days: daysUntil(xmas), to: "budget", icon: "tree", what: html`<strong>Christmas</strong>` });
  const next = dates.filter((d) => d.days >= 0 && d.days <= 60).sort((a, b) => a.days - b.days)[0];
  if (!next) return nothing;
  const when = next.days === 0 ? "today" : next.days === 1 ? "tomorrow" : `in ${next.days} days`;
  return html`<button class="c-next c-home" type="button" data-next=${next.to}>${raw(DI(next.icon, 20))}<span>${next.what} ${when}</span>${raw(CHEV)}</button>`;
}

// The Christmas countdown card on Circles (and My people), for the people on your gift list that keep(id) picks:
// in December, opens Budget. It tracks people, never money (nobody should feel bad for going over a budget):
// "6 of 18 people done" counts people checked off as Done shopping (the green check on Circles, the round check on
// Budget), not people with a gift bought. Only people, never households (Alexis). The bar follows people.
function xmasCountdown(t, keep) {
  const xmas = (t?.people || []).filter((p) => keep(p.id) && !p.skipped).map((p) => ({ p, o: p.occasions.find((o) => o.christmas) })).filter((x) => x.o);
  const xDays = xmas.length ? daysUntil(xmas[0].o) : -1;
  // December only (Hints is year-round now): the rest of the year the home leads with fresh wishes and the next date.
  if (xDays < 0 || xDays > 31 || Math.floor((state.today || 0) / 100) % 100 !== 12) return "";
  const has = (x) => !!x.o.done;
  const got = xmas.filter(has).length;
  const pct = Math.round((got / xmas.length) * 100);
  const line = got === xmas.length ? "Done shopping for everyone"
    : `${got} of ${plural(xmas.length, "person", "people")} done`;
  return `<button class="c-count c-home" type="button" data-count="budget">
      <span class="cc-days">${xDays ? `<b data-days="${xDays}">${xDays}</b><small>${xDays === 1 ? "day" : "days"}</small>` : `<b>${DI("tree", 30)}</b><small>today</small>`}</span>
      <span class="cc-txt"><strong>Christmas</strong>
        <small>${line}</small>
        <span class="cc-bar"><i style="width:${pct}%"></i></span></span>${CHEV}</button>`;
}

// A person row's picture; done shopping for them adds a small green check on it (the row is also dimmed).
const doneAvatar = (m, done) => (done ? `<span class="av-done">${avatar(m.name, m.id)}<span class="done-badge" role="img" aria-label="Done shopping">${CHECK_SM}</span></span>` : avatar(m.name, m.id));

// One row for someone in My people (only you or your household shop for them, they're in no circle): what you've got
// them and the budget bar. They have no list, so the row opens their gift sheet, the same one Budget opens.
function jmRow(m, p) {
  const skipped = !!p?.skipped, done = !skipped && isDoneFor(p);
  const getting = p && !skipped ? p.occasions[0]?.purchases.length || 0 : 0;
  return html`<button class=${`member slide${skipped ? " is-off" : ""}${done ? " is-done" : ""}`} type="button" data-jm=${m.id} data-q=${m.name.toLowerCase()}>
    ${raw(doneAvatar(m, done))}
    <span class="who"><strong>${m.name}<span class="jm-tag">${raw(LOCK)} ${m.shared ? "Household" : "Just you"}</span></strong>
      <span class="pchips"><small>${skipped ? "Not on your gift list" : getting ? `You're getting ${getting}` : "Nothing yet"}</small></span>${skipped ? nothing : raw(budgetMini(p))}</span>${raw(CHEV)}
  </button>`;
}
// Tapping a person opens their page everywhere, people only you shop for too (their page has Wishes | Ideas and Who sees).
function wireJmRows(v) {
  v.querySelectorAll("[data-jm]").forEach((b) => (b.onclick = () => setTab("family", b.dataset.jm)));
}

// My people: picked in the circle picker, or the home page for someone in no circle who shops for people anyway.
// Same countdown and "Still need a gift for" as Circles, then everyone in it, and a way to add more. Private: nobody in
// your circles sees any of it.
async function renderMyPeople() {
  const isLive = renderLive();
  const [t] = await Promise.all([loadTracker(), Date.now() - meAt > ME_FRESH_MS ? refreshMe().catch(() => {}) : null]);
  if (!isLive()) return;
  if (t) state.tracker = t;
  const solo = !state.groups.length;
  if (solo && !justMePeople().length) return renderNoCircle();
  const jm = justMePeople();
  const plan = new Map((t?.people || []).map((p) => [p.id, p]));
  const ids = new Set(jm.map((m) => m.id));
  const shared = jm.some((m) => m.shared);
  // Like Circles, the kicker line is the picker when there's more than one place to pick.
  const kicker = hasPicker()
    ? `<button class="kicker c-hpick" type="button" data-circle-pick aria-haspopup="dialog" aria-label="Pick a circle"><span>Private</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
    : solo ? "" : `<p class="kicker">Private</p>`;
  setHero(`${kicker}<h1>My people</h1>${SQUIGGLE}<p class="c-hero-size">${plural(jm.length, "person", "people")}</p>`);
  const v = $("#view");
  const who = shared ? "Only you and your household see these people." : "Only you see these people.";
  const headHtml = html`<div class="c-headcard">${raw(myPeopleTile())}<span class="c-hc-txt"><strong>${who}</strong><small>${solo ? "They don't need Hints. Plan budgets, ideas and gifts for them here." : "Nobody in your circles does. They don't need Hints."}</small></span></div>`;
  const lbl = (name) => html`<div class="c-lbl c-home"><span>${name}</span></div>`;
  if (t) state.tracker = t;
  const need = jm.filter((m) => { const p = plan.get(m.id); return p && !p.skipped && !isDoneFor(p) && p.occasions[0] && !p.occasions[0].purchases.length; }).sort(byMostLeft(plan));
  const needHtml = need.length && jm.length > 1 ? html`${lbl("Still need a gift for")}
    <div class="c-need c-home">${need.map((m) => html`<button class="cn" type="button" data-jm=${m.id}>${raw(avatar(m.name, m.id))}<strong>${m.name}</strong><small>Nothing yet</small></button>`)}</div>` : nothing;
  const on = jm.filter((m) => !plan.get(m.id)?.skipped), off = jm.filter((m) => plan.get(m.id)?.skipped);
  const order = (list) => [...list].sort((a, b) => isDoneFor(plan.get(a.id)) - isDoneFor(plan.get(b.id)) || a.name.localeCompare(b.name));
  const listHtml = jm.length ? html`<div class="c-lbl c-everyone"><span>Everyone</span></div>
    <div class="csection"><div class="stack c-units">${order(on).map((m) => jmRow(m, plan.get(m.id)))}</div>
    ${off.length ? html`<div class="cgroup"><div class="sublabel">Not on your gift list</div><div class="stack">${off.map((m) => jmRow(m, plan.get(m.id)))}</div></div>` : nothing}</div>`
    : html`<div class="empty">${raw(giftBox("Add someone"))}<strong>Nobody here yet</strong><p>Add people you buy for who don't need Hints, like a teacher, the bus driver or a coworker.</p></div>`;
  const circleHtml = solo ? html`<div class="starter slide" style="margin-top:18px"><strong>Swap lists with family or friends?</strong>
      <p>Start a circle and everyone keeps a list, quietly marks what they're getting, and never sees what's for them.</p>
      <div class="btns" style="margin-top:10px"><button class="btn primary small" type="button" data-start-circle>${raw(PLUS)} Start a circle</button><button class="btn quiet small" type="button" data-circle-new>Join with a code</button></div></div>` : nothing;
  // The countdown is the app's own markup (built with esc()), so it goes in raw().
  show(v, html`${headHtml}${raw(xmasCountdown(t, (id) => ids.has(id)))}${needHtml}${listHtml}
    <button class="add soft c-add" type="button" data-add-jm>${raw(PLUS)} Add a person</button>${circleHtml}`);
  wireGiftBox(v, () => addJustMe());
  wireJmRows(v);
  $("#hero [data-circle-pick]")?.addEventListener("click", () => openCirclePicker());
  v.querySelectorAll("[data-count]").forEach((b) => (b.onclick = () => setTab("notes")));
  tickCountdown(v);
  $("[data-add-jm]", v).onclick = () => addJustMe();
  v.querySelector("[data-start-circle]")?.addEventListener("click", () => startCircleSheet());
  v.querySelector("[data-circle-new]")?.addEventListener("click", () => circleNewSheet(true));
}

export async function renderFamily() {
  if (!state.groups.length && !justMePeople().length) return renderNoCircle();
  if (!state.groups.length || pickedCircle() === MY_PEOPLE) return renderMyPeople();
  // Fresh wish counts (and "new" badges) every time, not the ones from when the app opened.
  // render() may have just fetched it; skip a second /me call right after.
  const isLive = renderLive();
  const [t, pk] = await Promise.all([loadTracker(), api("peeks").catch(() => state.peeks || null), Date.now() - meAt > ME_FRESH_MS ? refreshMe().catch(() => {}) : null]);
  if (pk) state.peeks = pk;
  if (!isLive()) return;
  if (t) state.tracker = t; // households for each person's budget share (budgetMini)
  const g = group();
  const people = others();
  const plan = new Map((t?.people || []).map((p) => [p.id, p]));
  // Turned off in Budget > "Who I'm buying for": still listed, but in their own group at the bottom.
  const off = (m) => !!plan.get(m.id)?.skipped;
  // In 2+ circles: a switcher picks one circle (or all). A picked circle takes over the header: its name, its colour.
  const cv = pickedCircle();
  const cg = cv && state.groups.find((x) => x.id === cv);
  const viewGroups = cg ? [cg] : state.groups;
  const v = $("#view");
  // Everyone you share a circle with (or the picked circle), once each.
  const all = [...new Map(viewGroups.flatMap((x) => x.members).filter((m) => m.id !== state.me.id).map((m) => [m.id, m])).values()];
  // The header holds the circle picker, so nothing sits between it and the countdown: in 2+ circles (or one plus My
  // people) the kicker line is the picker (a sheet with every circle). Search lives on the Everyone heading (below).
  const kickerTxt = cg ? "Circle" : state.groups.map((x) => x.name).join(" · ");
  const kicker = hasPicker()
    ? `<button class="kicker c-hpick" type="button" data-circle-pick aria-haspopup="dialog" aria-label="Pick a circle"><span>${esc(kickerTxt)}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
    : `<p class="kicker">${esc(kickerTxt)}</p>`;
  // Invite is a labeled pill in the header on every Circles view. With a circle on screen (picked, or your only
  // one) it opens that circle's invite; on All circles it asks which circle first.
  const menuFam = cg || (!multi() ? g : null);
  const menuBtn = state.groups.length ? `<button class="hero-gear hero-circ" type="button" data-circle-menu aria-label="${menuFam ? `Invite people to ${esc(menuFam.name)}` : "Invite people to a circle"}">${PLUS}<span>Invite</span></button>` : "";
  setHero(`${menuBtn}${helpQ("circlesHelp")}${kicker}<h1>${esc(cg ? cg.name : "Circles")}</h1>${SQUIGGLE}`, "", cg ? circleColor(cg.id) : "");
  $("#circlesHelp").onclick = openCirclesIntro;
  const mineHh = myHouseholdId();
  const hhName = (id) => (id === mineHh ? "My household" : householdLabel(id));
  // A household counts in a circle only when 2+ of its people are in it (you included). Someone added on their own
  // (Richie without Emily) shows like anyone not in a household, not as a one-person "Richie & Emily" card.
  const hhIn = (ppl) => {
    const n = new Map();
    for (const m of ppl) if (m.householdId) n.set(m.householdId, (n.get(m.householdId) || 0) + 1);
    if (mineHh) n.set(mineHh, (n.get(mineHh) || 0) + 1);
    return new Set([...n].filter(([, c]) => c > 1).map(([id]) => id));
  };
  // Search (from 5 people): a row under the header, shown only after the header's search pill is tapped.
  const searching = all.length > 4;
  const topRow = searching ? html`<div class="c-toprow" hidden><input class="input c-search" type="search" placeholder=${`Search ${all.length} people`} aria-label="Search people" autocomplete="off" enterkeyhint="search"></div>` : nothing;

  // The home sections above everyone (docs/FEATURES.md, "Circles home"): a countdown to Christmas (or a birthday
  // in the next 2 weeks), Fresh wishes (the newest open wishes), and Still need a gift for. All hide while searching.
  // These are lit-html templates (names and wish titles are escaped by them). The countdown, gift pile and gift of the
  // day, and the small badge helpers, are the app's own markup strings built with esc(), so they go in raw().
  const lbl = (name, link, cls = "") => html`<div class=${`c-lbl${cls}`}><span>${name}</span>${link ? html`<button class="linkbtn" type="button" data-activity>${link} ${raw(CHEV)}</button>` : nothing}</div>`;
  const ids = new Set(all.map((m) => m.id));
  const byId = new Map(all.map((m) => [m.id, m]));
  // People only you (or your household) shop for are in no circle, but they're on your gift list. With All circles
  // picked, count them like Budget does, so "Gifts for X of Y" matches "Buying for"; a picked circle counts only its people.
  const jmIds = cg ? new Set() : new Set(justMePeople().map((m) => m.id));
  const onList = (id) => ids.has(id) || jmIds.has(id);
  const countHtml = xmasCountdown(t, onList);
  const wishTile = (x) => (x.image_url ? photoTile(x.image_url, x.title, x.id) : iconTile(x.title, x.id));
  const priceOf = (x) => (x.price_cents != null ? money(x.price_cents) : x.price_est ? `~${money(x.price_est)}` : "");
  // Fresh wishes first (Circles home option B): the newest open wishes as picture cards, the newest one big.
  const fresh = (state.peeks?.fresh || []).filter((x) => ids.has(x.owner)).slice(0, 7);
  const freshHtml = fresh.length ? html`${lbl("New from your people", "All activity", " c-home")}
    <div class="c-fresh c-home">${fresh.map((x) => html`<button class="fw" type="button" data-fw=${`${x.owner}:${x.id}`}>
      <span class="fw-pic">${raw(wishTile(x))}${raw(avatar(byId.get(x.owner)?.name || "", x.owner))}${x.must ? html`<span class="fw-top">${raw(STAR)} Top pick</span>` : nothing}</span>
      <strong>${x.title}</strong><small>${byId.get(x.owner)?.name || ""}${x.created_at ? ` · ${feedTime(x.created_at)}` : ""}${priceOf(x) ? ` · ${priceOf(x)}` : ""}</small></button>`)}</div>` : nothing;
  // The next date on your gift list, as one slim line (a birthday, or Christmas when the countdown isn't showing).
  const nextHtml = nextDateLine(t, [...all, ...justMePeople().filter((m) => jmIds.has(m.id))], onList, !!countHtml);
  const need = [...all, ...justMePeople().filter((m) => jmIds.has(m.id))].filter((m) => { const p = plan.get(m.id); return p && !p.skipped && !isDoneFor(p) && p.occasions[0] && !p.occasions[0].purchases.length; }).sort(byMostLeft(plan));
  const needHtml = need.length ? html`${lbl("Still need a gift for", "", " c-home")}
    <div class="c-need c-home">${need.map((m) => jmIds.has(m.id)
      ? html`<button class="cn" type="button" data-jm=${m.id}>${raw(avatar(m.name, m.id))}<strong>${m.name}</strong><small>${raw(LOCK)} My people</small></button>`
      : html`<button class="cn" type="button" data-cu=${m.id}>${raw(avatar(m.name, m.id))}<strong>${m.name}</strong>
      <small>${m.itemCount ? plural(m.itemCount, "wish", "wishes") : "No list yet"}</small></button>`)}</div>` : nothing;
  const xbuys = t ? allBuys(t).filter((b) => b.o.christmas && onList(b.p.id)) : [];
  // giftPile and giftOfTheDay build strings; their label helper stays a string too.
  const lblStr = (name, link, cls = "") => `<div class="c-lbl${cls}"><span>${name}</span>${link ? `<button class="linkbtn" type="button" data-activity>${link} ${CHEV}</button>` : ""}</div>`;
  const pileHtml = giftPile(xbuys, lblStr);
  const gotdHtml = giftOfTheDay(need.filter((m) => !jmIds.has(m.id)), byId, lblStr);
  const catchUpHtml = html`${raw(countHtml)}${nextHtml}${freshHtml}${raw(pileHtml)}${needHtml}${raw(gotdHtml)}`;

  // One card per person: name and badges, then wishes and what you're getting, Kid and birthday chips, budget bar.
  // Inside a household card the card's header names the household, so the row doesn't repeat it.
  let i = 0;
  const personBtn = (m, hhId, inHh) => {
    const skipped = off(m);
    const p = plan.get(m.id);
    const buys = p && !skipped ? p.occasions.flatMap((o) => o.purchases) : [];
    const getting = buys.length;
    // Shared household purchases count here too, so only say "you" when every one is yours.
    const gettingLine = !getting ? "" : buys.every((x) => !x.buyerId || x.buyerId === state.me.id) ? ` · you're getting ${getting}` : ` · your household is getting ${getting}`;
    const wishes = m.itemCount ? plural(m.itemCount, "wish", "wishes") : "No wishes yet";
    const bday = (m.occasions || []).find((o) => o.birthday);
    const soon = !skipped && bday && daysUntil(bday) <= 30 ? html`<span class="pchip occ-chip">${raw(DI("cake", 15))} Birthday ${inDays(bday)}</span>` : nothing;
    const age = m.kid ? html`<span class="pchip kid-chip">Kid</span>` : nothing;
    // Not in a household: their own pets, the way a household card shows its pets.
    const pets = m.householdId ? [] : petsOf(`m:${m.id}`);
    const petLine = pets.length ? raw(`<small class="row-pets">${petCount(pets)}</small>`) : nothing;
    const dupe = hhId && dupeTag(m) === householdLabel(hhId) ? "" : dupeHtml(m);
    const q = [m.name, m.fullName, m.lastName].filter(Boolean).join(" ").toLowerCase();
    const done = !skipped && isDoneFor(p);
    const cls = `member${inHh ? " in-hh" : " slide"}${skipped ? " is-off" : ""}${done ? " is-done" : ""}`;
    const delay = inHh ? nothing : `animation-delay:${Math.min(i++, 12) * 0.05}s`;
    // All circles: small tiles for the circles you share with them, so one list still says where everyone's from.
    const dots = multi() && !cg ? html`<span class="c-dots">${state.groups.filter((x) => x.members.some((y) => y.id === m.id)).map((x) => raw(tileAvatar(x.name, `g:${x.id}`, "xs")))}</span>` : nothing;
    const peeks = state.peeks?.people?.[m.id] || [];
    return html`<button class=${cls} style=${delay} type="button" data-id=${m.id} data-q=${q}>
      ${raw(doneAvatar(m, done))}
      <span class="who"><strong>${m.name}${raw(dupe)}${dots}${raw(newBadge(m))}${m.chatUnread ? html`<span class="new-badge chat-badge" aria-label=${plural(m.chatUnread, "new message", "new messages")}>${raw(DI("chat", 13))} ${m.chatUnread}</span>` : nothing}</strong><span class="pchips"><small>${wishes}${gettingLine}</small>${petLine}${age}${raw(offAppTag(m))}${done ? nothing : soon}</span>${skipped ? nothing : raw(budgetMini(p))}</span>${peeks.length ? html`<span class="m-pv" aria-hidden="true">${peeks.map((x) => raw(wishTile(x)))}</span>` : nothing}${raw(CHEV)}
    </button>`;
  };
  // Each household is one card holding its people; someone not in a household gets their own card right alongside,
  // sorted together by name (yours first), so nobody reads as left over. Anyone you're done shopping for comes after the
  // rest, and anyone you turned off in Budget goes last.

  const groupsHtml = (list) => {
    const vis = list;
    const on = vis.filter((m) => !off(m)), skipped = vis.filter(off);
    const real = hhIn(list);
    const by = new Map(), loose = [];
    for (const m of on) real.has(m.householdId) ? by.set(m.householdId, [...(by.get(m.householdId) || []), m]) : loose.push(m);
    // The household's header opens its page and shows how many pets it has.
    const hhCard = (id) => html`<div class="hh-card cgroup slide" style=${`animation-delay:${Math.min(i++, 12) * 0.05}s`}>
      <button class="hh-head" type="button" data-open-hh=${id}>${raw(tileAvatar(householdLabel(id), `h:${id}`))}<span class="hh-txt"><strong>${hhName(id)}</strong>${petsOf(`h:${id}`).length ? raw(`<small>${petCount(petsOf(`h:${id}`))}</small>`) : nothing}</span>${raw(CHEV)}</button>
      ${by.get(id).map((m) => personBtn(m, id, true))}</div>`;
    const units = [
      ...[...by.keys()].map((id) => ({ key: householdLabel(id), mine: id === mineHh, done: by.get(id).every((m) => isDoneFor(plan.get(m.id))), html: () => hhCard(id) })),
      ...loose.map((m) => ({ key: m.name, mine: false, done: isDoneFor(plan.get(m.id)), html: () => personBtn(m) })),
    ].sort((a, b) => b.mine - a.mine || a.done - b.done || a.key.localeCompare(b.key));
    return html`${units.length ? html`<div class="stack c-units">${units.map((u) => u.html())}</div>` : nothing}
      ${skipped.length ? html`<div class="cgroup"><div class="sublabel"><span>Not on your gift list</span><button class="linkbtn" type="button" data-who-change>Change</button></div>
      <div class="stack">${skipped.map((m) => personBtn(m))}</div></div>` : nothing}`;
  };
  // The header's Invite: the circle's invite ticket straight away, with who runs it and Manage for its admins
  // underneath. On All circles (more than one), pick the circle first.
  const openCircleMenu = (fam) => {
    if (!fam) {
      openSheet(html`<h3>Invite to which circle?</h3>
        <div class="cp-list">${state.groups.map((x) => html`<button class="cp-row" type="button" data-ci=${x.id}>${raw(tileAvatar(x.name, `g:${x.id}`))}<span class="cp-txt"><strong>${x.name}</strong><small>${plural(x.members.length, "person", "people")}${isAdmin(x) ? " · You're an admin" : ""}</small></span>${raw(CHEV_R)}</button>`)}</div>`, (el) => {
        el.querySelectorAll("[data-ci]").forEach((b) => (b.onclick = () => { closeSheet(); setTimeout(() => openCircleMenu(state.groups.find((x) => x.id === b.dataset.ci)), 200); }));
      });
      return;
    }
    const ad = adminsOf(fam).map((id) => (id === state.me.id ? "you" : personName(id)));
    const hh = hhIn(fam.members.filter((m) => m.id !== state.me.id)).size;
    openSheet(html`<h3>Invite to ${fam.name}</h3>
      <p class="subtle c-menu-sub">Run by ${andList(ad) || "nobody yet"} · ${plural(fam.members.length, "person", "people")}${hh ? ` · ${plural(hh, "household", "households")}` : ""}</p>
      ${inviteCard(fam)}
      ${isAdmin(fam) ? html`<div class="c-inv-foot"><button class="btn quiet small" type="button" data-cm-manage>Manage circle</button></div>` : nothing}`, (el) => {
      wireInviteCard(el, fam);
      $("[data-cm-manage]", el)?.addEventListener("click", () => { closeSheet(); setTimeout(() => openCircleManage(fam.id), 200); });
    });
  };
  const addRow = html`<button class="add soft c-add" type="button" data-add-managed>${raw(PLUS)} Add a person who isn't on Hints</button>`;
  // Ask to join: people waiting on you (circles you run).
  const reqs = state.groups.filter(isAdmin).flatMap((fam) => (fam.requests || []).map((r) => ({ ...r, g: fam })));
  const requestsHtml = reqs.length ? html`<div class="label" style="margin-top:0">Waiting to join</div>
    <div class="stack req-stack">${reqs.map((r) => html`<div class="req-row slide">${raw(avatar(r.name, r.id))}
      <span class="who"><strong>${r.name}${r.lastName ? ` ${r.lastName}` : ""}</strong><small>Wants to join ${r.g.name}</small></span>
      <span class="req-btns"><button class="btn small quiet" type="button" data-req=${`${r.g.id}:${r.id}`} data-allow="">Decline</button>
      <button class="btn small primary" type="button" data-req=${`${r.g.id}:${r.id}`} data-allow="1">Let in</button></span></div>`)}</div>` : nothing;

  // All circles: My people at the end, so everyone on your gift list is here once.
  const myHtml = !cg && jmIds.size ? html`${lbl("My people", "", " c-everyone")}<div class="csection"><div class="stack c-units">${justMePeople().map((m) => jmRow(m, plan.get(m.id)))}</div></div>` : nothing;
  // People heading, with the way into Activity when the New row isn't showing it already.
  // From 5 people, a search icon on the Everyone heading opens a search box right under it (the icon turns into an X
  // that closes and clears it). While you type, the home sections above hide, so the heading and results move up.
  const searchBtn = searching ? html`<button class="iconbtn stoggle c-stoggle" type="button" aria-label="Search people" aria-expanded="false">${raw(SEARCH_I)}</button>` : nothing;
  const actLink = fresh.length ? nothing : html`<button class="linkbtn" type="button" data-activity>Activity ${raw(CHEV)}</button>`;
  const peopleLbl = all.length ? html`<div class="c-lbl c-evlbl"><span>Everyone</span>${!fresh.length || searching ? html`<span class="c-lbl-acts">${actLink}${searchBtn}</span>` : nothing}</div>${topRow}` : nothing;
  if (multi()) {
    // In more than one circle: All circles is one list with everyone once (tiles say which circles they're in).
    // A picked circle shows just its people, under a card with who runs it and Manage / Invite.
    const empty = (fam) => html`<p class="footnote" style="margin:12px 0 0">Just you so far. Tap Invite to send ${fam.name} the link${isAdmin(fam) && addFromCandidates(fam).length ? ", or add people you already share a circle with." : "."}</p>
      ${isAdmin(fam) && addFromCandidates(fam).length ? html`<button class="btn wide" type="button" data-add-from=${fam.id} style="margin-top:10px">${raw(PLUS)} Add from your other circles</button>` : nothing}`;
    const body = all.length ? html`<section class="csection">${groupsHtml(all)}</section>` : cg ? empty(cg) : nothing;
    show(v, html`${requestsHtml}${catchUpHtml}${peopleLbl}${body}${myHtml}
      <p class="footnote c-nomatch" hidden>No one by that name.</p>${addRow}`);
  } else {
    show(v, html`${requestsHtml}
      ${people.length ? html`${catchUpHtml}${peopleLbl}<div class="csection">${groupsHtml(people)}</div>${myHtml}<p class="footnote c-nomatch" hidden>No one by that name.</p>` : html`
        <div class="empty">${raw(giftBox("Invite your people"))}<strong>Just you so far</strong><p>Their lists show up here once they join.</p></div>
        <div style="margin-top:12px">${g ? inviteCard(g) : nothing}</div>`}
      ${addRow}
      <p class="footnote">In another circle too, like friends or your partner's family? <button class="linkbtn" type="button" data-circle-new>Start or join one</button> and keep one list for both.</p>`);
  }
  v.querySelectorAll("[data-activity]").forEach((b) => (b.onclick = () => setTab("activity")));
  v.querySelectorAll("[data-count]").forEach((b) => b.addEventListener("click", (e) => { const to = e.currentTarget.dataset.count; to === "budget" ? setTab("notes") : setTab("family", to); }));
  tickCountdown(v);
  v.querySelector("[data-next]")?.addEventListener("click", (e) => { const to = e.currentTarget.dataset.next; to === "budget" ? setTab("notes") : setTab("family", to); });
  v.querySelectorAll("[data-fw]").forEach((b) => (b.onclick = () => { const [owner, item] = b.dataset.fw.split(":"); setTab("family", owner); flashWhenReady(item); }));
  v.querySelectorAll("[data-pile]").forEach((b) => (b.onclick = () => { setBudgetTab("bought"); setTab("notes"); }));
  v.querySelector("[data-gotd-shuffle]")?.addEventListener("click", () => { gotdTurn++; buzz(); renderFamily(); });
  $("#hero [data-circle-pick]")?.addEventListener("click", () => openCirclePicker());
  $("#hero [data-circle-menu]")?.addEventListener("click", () => openCircleMenu(menuFam));
  v.querySelectorAll(".member[data-id]").forEach((b) => (b.onclick = () => setTab("family", b.dataset.id)));
  v.querySelectorAll("[data-cu]").forEach((b) => (b.onclick = () => {
    if (b.hasAttribute("data-cu-chat")) state.chatOnLoad = true;
    setTab("family", b.dataset.cu);
  }));
  v.querySelectorAll("[data-add-managed]").forEach((b) => (b.onclick = () => addManaged(pickedCircle())));
  wireJmRows(v);
  v.querySelectorAll("[data-add-from]").forEach((b) => (b.onclick = () => openAddFrom(b.dataset.addFrom)));
  v.querySelectorAll("[data-circle-new]").forEach((b) => (b.onclick = () => circleNewSheet()));
  // First time in a second circle: a quick walk-through of how sharing works across circles.
  if (multi() && !introSeen() && !sheet.open) openCirclesIntro();
  v.querySelectorAll("[data-req]").forEach((b) => (b.onclick = async () => {
    const [groupId, memberId] = b.dataset.req.split(":");
    const allow = !!b.dataset.allow;
    const who = reqs.find((r) => r.id === memberId)?.name || "them";
    if (!allow && !(await ask(`Turn ${who} away? They won't be able to see ${groupName(groupId)}.`, { yes: "Decline", danger: true }))) return;
    b.disabled = true;
    try { await api("family/request", { groupId, memberId, allow }); toast(allow ? `${who} is in ${groupName(groupId)}` : "Request declined"); state.stale = true; render(); }
    catch (e) { oops(e.message); b.disabled = false; }
  }));
  v.querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => openHousehold(b.dataset.openHh)));
  v.querySelectorAll("[data-who-change]").forEach((b) => (b.onclick = () => t && openBudgetWho(t, () => renderFamily())));
  // Search: hides cards (and then empty groups and circles) as you type. Catch up hides while searching.
  const search = v.querySelector(".c-search");
  if (search) search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    let any = false;
    v.querySelectorAll(".member[data-q]").forEach((c) => { c.hidden = !!q && !c.dataset.q.includes(q); any ||= !c.hidden; });
    v.querySelectorAll(".cgroup").forEach((gr) => (gr.hidden = !gr.querySelector(".member:not([hidden])")));
    v.querySelectorAll(".c-home, .c-everyone").forEach((e) => (e.hidden = !!q));
    $(".c-nomatch", v).hidden = any || !q;
  };
  const stoggle = v.querySelector(".c-stoggle");
  if (stoggle && search) stoggle.onclick = () => {
    const row = search.parentElement, open = row.hidden;
    row.hidden = !open;
    stoggle.setAttribute("aria-expanded", String(open));
    stoggle.setAttribute("aria-label", open ? "Close search" : "Search people");
    stoggle.innerHTML = open ? CLOSE_I : SEARCH_I;
    if (open) search.focus();
    else { search.value = ""; search.oninput(); }
  };
  if (g && !multi()) wireInviteCard(v, g);
  v.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () => openInvite(state.groups.find((x) => x.id === b.dataset.share))));
  v.querySelectorAll("[data-manage]").forEach((b) => (b.onclick = () => openCircleManage(b.dataset.manage)));
  wireGiftBox(v, () => {
    const card = $("[data-ticket]", v);
    if (!card) return openInvite(g);
    card.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
    setTimeout(() => { card.classList.remove("wiggle"); void card.offsetWidth; card.classList.add("wiggle"); }, 450);
  });
}

// Circles > Manage > Households (admin only): group the circle's people into households, rename them,
// and add or take people out. A new household made here is put in this circle. The admin can also set up
// households of people who aren't on Hints yet (they show "Not on Hints yet" with an Invite button).
export function openHouseholds(gid) {
  const g = state.groups.find((x) => x.id === gid);
  if (!g || !isAdmin(g)) return closeSheet();
  const by = new Map(), loose = [];
  for (const m of g.members) m.householdId ? by.set(m.householdId, [...(by.get(m.householdId) || []), m]) : loose.push(m);
  const nm = (m) => html`${m.name}${m.id === state.me.id ? html` <small>(you)</small>` : nothing}`;
  // Not everyone in a household has to be in every circle (Richie can be in Fam Squad without Emily). Say who isn't.
  const inG = new Set(g.members.map((m) => m.id));
  const notHere = (id) => everyone().filter((m) => m.householdId === id && !inG.has(m.id));
  // notJoined() and inviteBtn() return escaped strings.
  const row = (m, extra = nothing) => {
    const inv = inviteBtn(m);
    return html`<div class="hh-row">${raw(avatar(m.name, m.id))}<strong>${nm(m)}${raw(notJoined(m))}</strong>${inv || extra !== nothing ? html`<span class="hh-acts">${raw(inv)}${extra}</span>` : nothing}</div>`;
  };
  const waiting = g.members.filter((m) => m.managedBy && m.canManage);
  const back = async (msg) => {
    await refreshMe();
    toast(msg);
    render();
    openHouseholds(gid);
  };
  const showErr = (el, e) => { const err = $(".err", el); err.textContent = e.message; err.hidden = false; };
  openSheet(html`<button class="back" type="button" id="hhToManage" style="margin-bottom:6px">${raw(BACK)} Manage ${g.name}</button>
    <h3>Households in ${g.name}${raw(tip("People who live or gift together, like Mom & Dad. As admin you can set these up for everyone in the circle."))}</h3>
    <div class="err" hidden></div>
    ${waiting.length ? html`<p class="subtle">${plural(waiting.length, "person isn't", "people aren't")} on Hints yet. Add wishes for them now, then tap Invite to send each one their own sign-in link.</p>` : nothing}
    ${[...by].map(([id, ppl]) => html`<div class="hh" style="margin-bottom:12px">
      <div class="hh-name">${raw(tileAvatar(householdLabel(id), `h:${id}`))} ${householdLabel(id)}<button class="btn quiet small" type="button" data-rename=${id}>Edit</button></div>
      <div style="background:var(--card);border-radius:14px;padding:4px 12px">${ppl.map((m) => row(m, html`<button class="btn small quiet danger" type="button" data-out=${m.id} data-hh=${id}>Remove</button>`))}${raw(hhAskRows(id))}</div>
      ${notHere(id).length ? html`<p class="footnote" style="margin:6px 2px 0">${andList(notHere(id).map((m) => m.name))} ${notHere(id).length > 1 ? "are" : "is"} in this household but not in ${g.name}.</p>` : nothing}
      <button class="btn small wide" type="button" data-addto=${id} style="margin-top:8px">${raw(PLUS)} Add someone</button></div>`)}
    ${by.size ? nothing : html`<p class="subtle">No households yet.</p>`}
    ${loose.length ? html`<div class="label" style="margin-top:18px">Not in a household</div>
      <div>${loose.map((m) => row(m))}</div>` : nothing}
    <button class="btn primary wide" type="button" id="setupHh" style="margin-top:14px">${raw(PLUS)} Add a household</button>
    <button class="btn wide" type="button" id="hhOnePerson" style="margin-top:8px">${raw(PLUS)} Add one person, no household</button>
    ${loose.length ? html`<button class="btn wide" type="button" id="newHh" style="margin-top:8px">Group people already here</button>` : nothing}`,
  (el) => {
    $("#hhToManage", el).onclick = () => openCircleManage(gid);
    $("#hhOnePerson", el).onclick = () => addManaged(gid);
    wireInviteBtns(el);
    wireHhAsks(el, back);
    // New people who aren't on Hints yet. You look after their lists until they open their invite.
    $("#setupHh", el).onclick = () => {
      const nameRow = (i) => `<div data-prow><div class="two"><label class="field"><span>Person ${i}</span><input class="input" data-first maxlength="40" placeholder="First name"></label>
        <label class="field"><span>Last name</span><input class="input" data-last maxlength="40" placeholder="Optional"></label></div>
        <label class="check hh-kid"><span>Kid</span><input type="checkbox" data-kid></label></div>`;
      // nameRow() is the app's own markup (only a number goes in), also added with insertAdjacentHTML below.
      openSheet(html`<h3>Add a household</h3>
        <p class="subtle">Everyone you shop for in one home. They don't need to be on Hints yet: you can add wishes for them, then send each one an invite.</p>
        <form id="setupForm" autocomplete="off"><div class="err" hidden></div>
          <label class="field"><span>Household name <em style="font-weight:600;color:var(--muted)">(optional)</em></span><input class="input" name="name" maxlength="40" placeholder="Uses first names if empty"></label>
          <div id="setupPeople">${raw(nameRow(1) + nameRow(2))}</div>
          <button class="btn quiet small" type="button" id="morePpl">${raw(PLUS)} Another person</button>
          <div class="actions" style="margin-top:16px"><button class="btn" type="button" id="hhBack">Back</button><button class="btn primary" type="submit">Add household</button></div>
        </form>`, (el2) => {
        const box = $("#setupPeople", el2);
        setTimeout(() => box.querySelector("input")?.focus(), 300);
        $("#hhBack", el2).onclick = () => openHouseholds(gid);
        $("#morePpl", el2).onclick = () => {
          const n = box.querySelectorAll("[data-prow]").length;
          if (n >= 12) return;
          box.insertAdjacentHTML("beforeend", nameRow(n + 1));
          box.querySelectorAll("[data-first]")[n].focus();
        };
        wireForm($("#setupForm", el2), async ({ name }) => {
          const people = [...box.querySelectorAll("[data-prow]")]
            .map((r) => ({ name: r.querySelector("[data-first]").value.trim(), lastName: r.querySelector("[data-last]").value.trim(), kid: r.querySelector("[data-kid]").checked }))
            .filter((x) => x.name || x.lastName);
          if (!people.length) throw new Error("Add at least one person.");
          const half = people.find((x) => !x.name);
          if (half) throw new Error(`Add a first name for ${half.lastName}.`);
          // One person isn't a household: add them on their own (they can join one later).
          if (people.length === 1 && !name) {
            await api("managed/add", { name: people[0].name, lastName: people[0].lastName, groupIds: [gid], joinHousehold: false, kid: people[0].kid });
            return back(`Added ${people[0].name}`);
          }
          await api("household/new", { groupId: gid, name, people });
          await back(`Added ${people.length === 1 ? people[0].name : plural(people.length, "person", "people")}`);
        });
      });
    };
    // The same Add sheet as everywhere else, with this household picked.
    const addNew = (hhId) => addManaged(gid, { householdId: hhId, after: (name) => back(`Added ${name}`) });
    el.querySelectorAll("[data-out]").forEach((b) => (b.onclick = async () => {
      const name = b.dataset.out === state.me.id ? "yourself" : personName(b.dataset.out);
      if (!(await ask(`Take ${name} out of ${householdLabel(b.dataset.hh)}?`, { yes: "Take out", danger: true }))) return;
      b.disabled = true;
      try { await api("household/remove", { householdId: b.dataset.hh, memberId: b.dataset.out }); await back(b.dataset.out === state.me.id ? "You left that household" : `${name} is out`); }
      catch (e) { showErr(el, e); b.disabled = false; }
    }));
    el.querySelectorAll("[data-rename]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.rename;
      const h = state.households[id] || {};
      const auto = householdAuto((by.get(id) || []).map((m) => m.name));
      openSheet(html`<h3>${householdLabel(id)}</h3>
        ${raw(photoRowHtml(householdLabel(id), `h:${id}`))}
        <hr class="set-div">
        <form id="hhRename" autocomplete="off"><div class="err" hidden></div>
          <label class="field"><span>Household name</span><input class="input" name="name" maxlength="40" value=${h.name || ""} placeholder=${auto}></label>
          <div class="actions"><button class="btn" type="button" id="hhBack">Back</button><button class="btn primary" type="submit">Save</button></div></form>`, (el2) => {
        $("#hhBack", el2).onclick = () => openHouseholds(gid);
        wirePhotoRow(el2, async (photo) => { await api("household/photo", { householdId: id, photo }); await back(photo ? "Photo saved" : "Photo removed"); });
        wireForm($("#hhRename", el2), async ({ name }) => { await api("household/rename", { householdId: id, name }); await back("Household name saved"); });
      });
    }));
    // Pick people: one for adding to a household, several for a new one.
    const picker = (title, many, onDone, hhId) => openSheet(html`<h3>${title}</h3>
      <p class="subtle">As the admin you can add people straight in. They get a notification and can leave anytime in Settings &gt; Household.</p>
      <div class="err" hidden></div>
      ${hhId ? html`<button class="btn primary wide" type="button" id="pickNew" style="margin-bottom:12px">${raw(PLUS)} Someone not on Hints yet</button><div class="label">Or someone already here</div>` : nothing}
      ${many ? html`<label class="field"><span>Household name <em style="font-weight:600;color:var(--muted)">(optional)</em></span><input class="input" id="hhNewName" maxlength="40" placeholder="Uses first names if empty"></label>` : nothing}
      ${loose.map((m) => html`<button class="pick-person" type="button" data-pick=${m.id} aria-pressed="false">${raw(avatar(m.name, m.id))}<span>${nm(m)}</span>${many ? html`<span class="tick-box">${raw(CHECK)}</span>` : nothing}</button>`)}
      <div class="actions" style="margin-top:16px"><button class="btn" type="button" id="hhBack">Back</button>${many ? html`<button class="btn primary" type="button" id="hhMake">Create</button>` : nothing}</div>`, (el2) => {
      $("#hhBack", el2).onclick = () => openHouseholds(gid);
      $("#pickNew", el2)?.addEventListener("click", () => addNew(hhId));
      el2.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = async () => {
        if (many) { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); buzz(); return; }
        b.disabled = true;
        try { await onDone([b.dataset.pick]); } catch (e) { showErr(el2, e); b.disabled = false; }
      }));
      $("#hhMake", el2)?.addEventListener("click", async (e) => {
        const ids = [...el2.querySelectorAll('[data-pick][aria-pressed="true"]')].map((b) => b.dataset.pick);
        if (!ids.length) return showErr(el2, new Error("Pick who's in the household."));
        const btn = e.currentTarget;
        btn.disabled = true;
        try { await onDone(ids, $("#hhNewName", el2).value); } catch (err) { showErr(el2, err); btn.disabled = false; }
      });
    });
    el.querySelectorAll("[data-addto]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.addto;
      if (!loose.length) return addNew(id);
      picker(`Add to ${householdLabel(id)}`, false, async ([memberId]) => {
        const r = await api("household/add", { householdId: id, memberId });
        await back(askedMsg(r, personName(memberId)) || `Added ${memberId === state.me.id ? "you" : personName(memberId)}`);
      }, id);
    }));
    $("#newHh", el)?.addEventListener("click", () => picker("New household", true, async (memberIds, name) => {
      const r = await api("household/create", { groupId: gid, memberIds, name });
      await back(r.asked ? `Household made. Asked ${plural(r.asked, "person", "people")} to join, since they use Hints.` : "Household made");
    }));
  });
}

// Shared budgets: for people outside your household, your household shares one budget (their whole
// household's at Christmas, see src/lib/households.js sharesBudget). o.household is set on a Christmas occasion
// planned for the whole household.
export const hhOf = (o) => (o?.household && state.tracker?.households?.[o.household]) || null;
export const sharedNames = () => (state.tracker?.sharedWith || []).map((x) => x.name);
// "Shared with Sam" / "Only you see this." for a tracker person.
export const budgetPrivacy = (p) => (p?.shared && sharedNames().length ? `Shared with ${peopleNames(sharedNames())}. ${p.name} never sees it.` : "Only you see this.");
export function peopleNames(list) { return list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`; }

// One person's share of an occasion's budget: { budget, spent } in cents (budget null: none set).
// A household Christmas split per person uses that person's own amount; one budget for the whole household is
// divided evenly between everyone in it (so is what's been spent), the same math as Budget's household rows.
export function personBudget(p, o) {
  const h = hhOf(o);
  if (!h) return { budget: o.budget_cents ?? null, spent: o.spent_cents || 0 };
  const per = o.split ? o.people?.[p.id] : null;
  if (per) return { budget: per.budget_cents ?? null, spent: per.spent_cents || 0 };
  if (o.budget_cents == null) return { budget: null, spent: 0 };
  // Not split: an even share of the household's budget, against only what was bought for this person (gifts for
  // the others count toward theirs, not an even slice of everyone's).
  const n = Math.max(1, h.members?.length || 1);
  return { budget: Math.round(o.budget_cents / n), spent: o.own_spent_cents ?? 0, ofHousehold: n > 1 ? h : null };
}

// "Still need a gift for" order: most budget left to spend first (each person's share, as above), then people with no
// budget, each by soonest occasion, then name.
function byMostLeft(plan) {
  const left = (m) => { const p = plan.get(m.id); const o = p?.occasions[0]; if (!o) return null; const { budget, spent } = personBudget(p, o); return budget == null ? null : budget - spent; };
  const when = (m) => plan.get(m.id)?.occasions[0]?.code ?? Infinity;
  return (a, b) => { const x = left(a), y = left(b); return (x == null) - (y == null) || (y ?? 0) - (x ?? 0) || when(a) - when(b) || a.name.localeCompare(b.name); };
}

// Budget bar for someone's next occasion (if you set a budget for it): just their share, no household name.
// Only a birthday gets a label, so it isn't mistaken for Christmas.
function budgetMini(p) {
  const o = p?.occasions[0];
  if (!o) return "";
  const { budget, spent } = personBudget(p, o);
  if (budget == null) return "";
  const over = spent > budget;
  const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 100;
  const tag = o.birthday && !o.christmas ? `, ${occName(o)}` : "";
  return `<span class="mini${over ? " over" : ""}"><span class="bar"><i style="width:${over ? 100 : pct}%"></i></span>
    <span>${over ? `${money(spent - budget)} over` : `${money(spent)} of ${money(budget)}`}${tag}</span></span>`;
}

// ---------- done shopping ----------
// A check per person per occasion: you're done shopping for them. Yours, or from someone in your household who shares
// their checks (doneBy). The person it's about never sees it. Other tabs go by their next occasion.
const isDoneFor = (p) => !!p?.occasions?.[0]?.done;
export const doneLabel = (o) => (o.doneMine || !o.doneBy?.length ? "Done shopping" : `${o.doneBy[0]} is done`);
// Check or uncheck people (a whole household at Christmas) for occasion o, then redraw Budget so they re-sort.
// A check only someone else in your household made is theirs to undo.
let doneTap = null; // the check you just tapped, so it can pop before the list re-sorts
export const setDoneTap = (el) => { doneTap = el; };
export async function toggleDone(t, rows, name) {
  const tap = doneTap;
  doneTap = null;
  const o = rows[0].o;
  const done = !rows.every((r) => r.o.done);
  if (!done && !rows.some((r) => r.o.doneMine)) return toast(`${o.doneBy?.[0] || "Someone in your household"} checked off ${name}. Only they can undo it.`);
  try {
    await api("done", { subjectIds: rows.map((r) => r.p.id), occasion: o.code, done });
    for (const r of rows) {
      r.o.doneMine = done;
      r.o.done = done || !!r.o.doneBy?.length;
    }
    buzz();
    if (done) toast(`Done shopping for ${name}`, async () => { await toggleDone(t, rows, name); });
    state.lastLeft = null;
    const row = tap?.closest(".brow");
    const moves = row && rows.every((r) => r.o.done) && !row.classList.contains("is-done");
    if (done && tap && !reduceMotion()) {
      tap.classList.add("on", "just");
      // A small, low-key puff of confetti for every person you check off (the big one is for the last).
      const tr = tap.getBoundingClientRect();
      if (!allDoneFor(t, o.code)) party(tr.left + tr.width / 2, tr.top + tr.height / 2, 12, 0.32);
      if (moves) row.classList.add("leaving");
      await new Promise((ok) => setTimeout(ok, moves ? 520 : 0));
    }
    const body = $("#btabBody");
    if (body) {
      if (done) $("#view").classList.add("still");
      renderPeopleTab(t, body);
      if (done && moves && !reduceMotion()) {
        const key = row.dataset.card;
        const landed = key && [...body.querySelectorAll(".brow[data-card]")].find((x) => x.dataset.card === key);
        if (landed?.closest(".is-done")) landed.classList.add("landed");
      }
      if (done && allDoneFor(t, o.code)) {
        const r = (body.querySelector('[data-fold$=":done"]') || body).getBoundingClientRect();
        setTimeout(() => party(r.left + r.width / 2, r.top + 20, 30), 120);
      }
    }
  } catch (e) { oops(e.message); }
}
// Everyone you're buying for is checked off for this occasion (people you turned off don't count).
const allDoneFor = (t, code) => {
  const os = (t?.people || []).filter((p) => !p.skipped).map((p) => p.occasions.find((o) => o.code === code)).filter(Boolean);
  return os.length > 0 && os.every((o) => o.done);
};
export function wireDone(card, open) {
  card.querySelectorAll("[data-done]").forEach((el) => {
    el.addEventListener("click", (e) => { e.stopPropagation(); doneTap = el; open(); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); doneTap = el; open(); } });
  });
}
// Who sees your checks: just you, or your household too (never the people they're about).
export function openDoneShare(t) {
  const hh = state.me?.household;
  openSheet(html`<h3>Done shopping checks</h3>
    <p class="subtle">Check someone off when you've finished shopping for them. They move to the bottom and drop off "Still need a gift for" and reminders. It starts fresh each Christmas and birthday. The people you check off never see it.</p>
    ${raw(swRow("doneSw", "Show my checks to my household", `${hh ? hh.label : "Your household"} sees who you're done with`, !!t.doneShared))}`, (el) => {
    $("#doneSw", el).addEventListener("click", async (e) => {
      const btn = e.currentTarget, on = btn.getAttribute("aria-checked") !== "true";
      btn.disabled = true;
      try { await api("done/share", { on }); t.doneShared = on; btn.setAttribute("aria-checked", String(on)); buzz();
        const line = $("#doneShare"); if (line) line.lastChild.textContent = line.lastChild.textContent.replace(/·.*$/, `· ${on ? "Your household sees your checks" : "Only you see your checks"}`); toast(on ? "Your household sees your checks now" : "Your checks are just yours now"); }
      catch (err) { oops(err.message); }
      btn.disabled = false;
    });
  });
}

// ---------- gifts for several people ----------
// A gift idea or purchase can be for several people in one household (for_ids). The tracker lists it under each of
// them with their even share (spent_cents) and what it cost (total_cents). Shown once where gifts are listed.
const buyKey = (x) => `${x.kind}:${x.id}:${x.buyerId}:${x.occasion}`;
export function dedupeBuys(list, get = (b) => b.x) {
  const seen = new Set();
  return list.filter((b) => { const x = get(b); if (!x.for_ids || x.for_ids.length < 2) return true; const k = buyKey(x); if (seen.has(k)) return false; seen.add(k); return true; });
}
// "Everyone", "Maria and Nolan" for a gift for several people in household `hhIds` (all of its people when known).
export function forWho(x, hhIds) {
  if (!x.for_ids || x.for_ids.length < 2) return null;
  if (hhIds && hhIds.length && hhIds.every((id) => x.for_ids.includes(id))) return "everyone";
  return peopleNames(x.for_ids.map((id) => personName(id)));
}

// ---------- shopping as a household ----------

// ---------- invites ----------
// The link opens a landing page for that family, and `from` lets it say who sent it.
const inviteLink = (g) => `${location.origin}/join/${encodeURIComponent(g.code)}?from=${encodeURIComponent(state.me.id)}`;
// When lists are already set up for people (not kids), the message tells them to tap their name.
const inviteText = (g) => `${state.me.name} invited you to ${g.name} on Hints 🎁 ${(g.members || []).some((m) => m.managedBy && !m.kid)
  ? "Your list is already set up: open the link, tap your name, and add a PIN so only you can sign in as you."
  : "Add what you'd love this year, see what everyone's hoping for, and keep gifts a surprise."}`;
export const COPY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
export const HANDOFF_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h13l-4-4M20 15H7l4 4"/></svg>';
export const SEND = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg>';
const QR_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>';

// A ticket with the code, the link, Copy / Send, and a QR code to show someone in person.
export function inviteCard(g) {
  const link = inviteLink(g);
  const canSend = !!navigator.share;
  return html`<div class="ticket" data-ticket>
    <div class="ticket-top">${raw(DOODLE)}<p>${g.name}</p>
      <div class="code-big" role="img" aria-label=${`Invite code ${[...g.code].join(" ")}`}>${[...g.code].map((c, i) => html`<span style=${`animation-delay:${0.1 + i * 0.07}s`}>${c}</span>`)}</div>
      <small>${link.replace(/^https?:\/\//, "").replace(/\?.*$/, "")}</small></div>
    <div class="ticket-mid"></div>
    <div class="ticket-body">
      <div class="ticket-actions">
        <button class=${`btn${canSend ? "" : " primary"}`} type="button" data-copy>${raw(COPY)} Copy invite</button>
        ${canSend ? html`<button class="btn primary" type="button" data-send>${raw(SEND)} Send</button>` : nothing}
      </div>
      <div class="qr" hidden></div>
      <button class="btn quiet qr-btn" type="button" data-qr>${raw(QR_ICON)} Show QR code</button>
    </div></div>`;
}

let qrLoading;
function loadQr() {
  return (qrLoading ||= new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "/qr.js";
    sc.onload = ok;
    sc.onerror = () => { qrLoading = null; no(new Error("Couldn't load the QR code. Check your connection.")); };
    document.head.appendChild(sc);
  }));
}

export function wireInviteCard(root, g) {
  const card = $("[data-ticket]", root);
  if (!card) return;
  const link = inviteLink(g);
  const copyBtn = $("[data-copy]", card);
  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${inviteText(g)}\n\nJoin here: ${link}\nInvite code: ${g.code}`);
    } catch { return toast(`Invite code: ${g.code}`); }
    buzz();
    copyBtn.innerHTML = `${CHECK} Copied!`;
    copyBtn.classList.add("copied");
    card.classList.remove("wiggle"); void card.offsetWidth; card.classList.add("wiggle");
    const r = copyBtn.getBoundingClientRect();
    party(r.left + r.width / 2, r.top, 14);
    clearTimeout(copyBtn._t);
    copyBtn._t = setTimeout(() => { copyBtn.innerHTML = `${COPY} Copy invite`; copyBtn.classList.remove("copied"); }, 2400);
  };
  $("[data-send]", card)?.addEventListener("click", async () => {
    try { await navigator.share({ title: `Join ${g.name} on Hints`, text: inviteText(g), url: link }); }
    catch (e) { if (e?.name !== "AbortError") copyBtn.click(); }
  });
  const qrBtn = $("[data-qr]", card), qrBox = $(".qr", card);
  qrBtn.onclick = async () => {
    if (!qrBox.hidden) { qrBox.hidden = true; qrBtn.innerHTML = `${QR_ICON} Show QR code`; return; }
    try { await loadQr(); } catch (e) { return oops(e.message); }
    qrBox.innerHTML = window.qrSvg(link, { dark: "#4A0E22", light: "#FFFFFF", label: `QR code to join ${g.name}` }) + "<small>Point a phone camera here to join</small>";
    qrBox.hidden = false;
    qrBtn.innerHTML = `${QR_ICON} Hide QR code`;
  };
}

export function openInvite(g) {
  openSheet(html`<h3>Invite to ${g.name}</h3>${inviteCard(g)}`, (el) => wireInviteCard(el, g));
}

// Personal invite for someone who isn't on Hints yet (you set up their list). Opening the link signs them in
// as themselves, so there's no shared PIN and no picking a name. One link per person; a new one replaces the old.
export const notJoined = (m) => (m.managedBy && m.canManage ? `<br><small>${m.inviteSent ? "Invite sent" : "Not joined yet"}</small>` : "");
// Circles > Manage (admin only): who still needs a hand getting set up. setup comes from GET me for circles you
// run: signedIn (on Hints on at least one phone or computer) and push (notifications on somewhere). People
// someone looks after don't sign in, so they're left out.
const setupPeople = (list) => list.filter((m) => m.setup && !m.managedBy);
export function setupTodo(m) {
  if (!m.setup || m.managedBy) return "";
  const todo = [!m.setup.signedIn && "Not signed in", !m.hasPin && "No PIN", !m.setup.push && "Notifications off"].filter(Boolean);
  return `<br><small${todo.length ? ' class="todo"' : ""}>${todo.length ? esc(todo.join(" · ")) : "All set ✓"}</small>`;
}
export function setupSummary(list) {
  const ppl = setupPeople(list);
  if (!ppl.length) return "";
  const n = (f) => ppl.filter(f).length;
  return `<p class="setup-sum"><b>${n((m) => m.setup.signedIn)} of ${ppl.length}</b> signed in · <b>${n((m) => m.hasPin)}</b> with a PIN · <b>${n((m) => m.setup.push)}</b> with notifications</p>`;
}
// A person row's buttons, kept together so they drop below the name as a group when space runs out.
export const hhActs = (html) => (html.trim() ? `<span class="hh-acts">${html}</span>` : "");
export const inviteBtn = (m) => (m.managedBy && m.canManage ? `<button class="btn small${m.inviteSent ? " quiet" : ""}" type="button" data-hi="${esc(m.id)}">${m.inviteSent ? "Resend" : "Invite"}</button>` : "");
export const wireInviteBtns = (el) => el.querySelectorAll("[data-hi]").forEach((b) => (b.onclick = () => sendPersonalInvite(b.dataset.hi)));
export function sendPersonalInvite(id) {
  const m = everyone().find((x) => x.id === id);
  const g = state.groups.find((x) => x.members.some((y) => y.id === id));
  if (!m || !g) return oops("Person not found");
  const name = m.name;
  const mark = () => state.groups.forEach((x) => x.members.forEach((y) => { if (y.id === id) y.inviteSent = true; }));
  const make = async (el) => {
    const err = $(".err", el);
    err.hidden = true;
    let res;
    try { res = await api("managed/invite", { memberId: id }); } catch (e) { err.textContent = e.message; err.hidden = false; return; }
    mark();
    state.stale = true;
    const link = `${location.origin}/join/${encodeURIComponent(g.code)}?from=${encodeURIComponent(state.me.id)}&hi=${encodeURIComponent(res.token)}`;
    const msg = `Hi ${m.fullName || name}! I set up your wish list on Hints 🎁 Tap this link and it signs you right in as you. Keep it: it works again on a new phone too.`;
    show($("#hiBody", el), html`
      <div class="input" style="font-size:14px;overflow-wrap:anywhere;user-select:all">${link}</div>
      <div class="actions" style="margin-top:12px">
        <button class="btn" type="button" id="hiCopy">${raw(COPY)} Copy</button>
        ${navigator.share ? html`<button class="btn primary" type="button" id="hiShare">Send to ${name}</button>` : nothing}
      </div>`);
    $("#hiCopy", el).onclick = async () => {
      try { await navigator.clipboard.writeText(`${msg}\n${link}`); buzz(); toast("Invite copied"); } catch { toast("Press and hold the link to copy it"); }
    };
    $("#hiShare", el)?.addEventListener("click", async () => {
      try { await navigator.share({ title: "Hints", text: msg, url: link }); } catch (e) { if (e?.name !== "AbortError") $("#hiCopy", el).click(); }
    });
  };
  openSheet(html`<h3>Invite ${name}</h3>
    <p class="subtle">This link is just for ${name}. It signs them in as themselves, with everything already on their list, and they can add a PIN after. It keeps working, so they can use it again on a new phone.</p>
    <div class="err" hidden></div>
    <div id="hiBody">${m.inviteSent ? html`<p>You already sent ${name} a link. A new one turns the old one off.</p>
      <div class="actions"><button class="btn" type="button" id="hiOff">Turn off link</button><button class="btn primary" type="button" id="hiNew">Make a new link</button></div>`
      : html`<div class="loading">Making their link...</div>`}</div>`, (el) => {
    if (!m.inviteSent) return make(el);
    $("#hiNew", el).onclick = () => make(el);
    $("#hiOff", el).onclick = async () => {
      try { await api("managed/uninvite", { memberId: id }); closeSheet(); toast(`${name}'s link is off`); await refreshMe(); render(); } catch (e) { oops(e.message); }
    };
  });
}

// "Remind them" on someone's empty list.
export async function shareInvite(g, nudgeName) {
  const link = inviteLink(g);
  const text = `Hi ${nudgeName}! Add a few things to your list on Hints so we know what to get you 🎁`;
  try {
    if (navigator.share) return await navigator.share({ title: "Hints", text, url: link });
    await navigator.clipboard.writeText(`${text}\n${link}`);
    toast("Reminder copied");
  } catch (e) {
    if (e?.name !== "AbortError") toast(`Code: ${g.code}`);
  }
}

