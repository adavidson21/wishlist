// Settings: look and feel, notifications, sign-in and passkeys, Add to Hints from the iPhone Share button, households and circle invites.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- settings ----------
// Opens from the gear on Profile. Phones get a menu (#settings) and each section is its own page
// (#settings/look, notify, signin, list, circles, household, help, account, inbox); wide screens show a side list.
import { $, DI } from "./base.js";
import { BACK, CHECK, DOWN, PLUS, SPIN, TEXT_KEY, api, appVersion, ask, avatar, buzz, closeSheet, createPasskey, esc, everyone, groupName, heroTitle, householdAuto, householdLabel, justMePeople, load, multi, myHouseholdId, oops, openSheet, others, passkeyOk, personName, photoRowHtml, pinField, plural, refreshMe, render, setHero, setTab, sheet, state, tileAvatar, tip, toast, wireForm, wirePhotoRow } from "./core.js";
import { installDue, installPrompt, isAppleMobile, isStandalone, myLinkUrl, oneNudge, openTour, party, signOutHere, startInstall } from "./welcome.js";
import { onPhone } from "./my-list.js";
import { COPY, hhActs, inviteBtn, notJoined, openHouseholds, openInvite, peopleNames, setupSummary, setupTodo, startCircleSheet, wireInviteBtns } from "./circles.js";
import { addManaged, chatDay, chatTime, openHousehold, renderLooked } from "./person.js";
import { exportExcel } from "./sharing.js";
import { CHEV_R, SET_I, andList, bdLabel, bdayPick } from "./profile.js";
import { html, nothing, raw, show } from "./view.js";
const MOTION_KEY = "wishlist-motion";
const SUN_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON_I = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
// App color: per device, applied in <head> before paint. The brand's jewel accents (garnet is the default, no
// attribute) change buttons, links and highlights and keep the seasonal band. Black & white turns everything monochrome,
// the band included.
// [key, label, swatch, status bar light, status bar dark]
const ACCENTS = [["garnet", "Garnet", "#7A1B36", "#4A0E22", "#2B0D18"], ["sapphire", "Sapphire", "#33407A", "#4A0E22", "#2B0D18"],
  ["tourmaline", "Tourmaline", "#056374", "#4A0E22", "#2B0D18"], ["amethyst", "Amethyst", "#693375", "#4A0E22", "#2B0D18"],
  ["mono", "Black & white", "#1F1B1C", "#161314", "#0E0E0E"]];
function setAccent(v) {
  const root = document.documentElement, a = ACCENTS.find(([k]) => k === v) || ACCENTS[0];
  try { a[0] === "garnet" ? localStorage.removeItem("wishlist-accent") : localStorage.setItem("wishlist-accent", a[0]); } catch {}
  if (a[0] === "garnet") delete root.dataset.accent; else root.dataset.accent = a[0];
  // The status bar follows the seasonal band (index.html sets HINTS_BAR), except in Black & white.
  const bar = a[0] !== "mono" && globalThis.HINTS_BAR ? globalThis.HINTS_BAR : a.slice(3);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m, i) => (m.content = bar[i]));
}
const TEXT_SIZES = [["sm", "Small", 14], ["md", "Normal", 17], ["lg", "Large", 20], ["xl", "Extra large", 23]];

export function seg(name, options, current, cls = "") {
  return `<div class="seg ${cls}" role="radiogroup" aria-label="${esc(name)}">${options.map(([v, l]) =>
    `<button type="button" role="radio" data-v="${v}" aria-checked="${v === current}">${l}</button>`).join("")}</div>`;
}
export function wireSeg(el, onPick) {
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => {
    el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    onPick(b.dataset.v);
  }));
}
export const swRow = (id, title, sub, on) => `<button class="sw-row" type="button" role="switch" id="${id}" aria-checked="${on}">
  <span class="txt"><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="switch" aria-hidden="true"></span></button>`;

const themeAuto = () => !document.documentElement.dataset.theme;
const isDark = () => (themeAuto() ? matchMedia("(prefers-color-scheme: dark)").matches : document.documentElement.dataset.theme === "dark");
function setTheme(v) {
  const root = document.documentElement;
  try { v === "auto" ? localStorage.removeItem("theme") : localStorage.setItem("theme", v); } catch {}
  if (v === "auto") delete root.dataset.theme; else root.dataset.theme = v;
}
function setTextSize(v) {
  const root = document.documentElement;
  try { v === "md" ? localStorage.removeItem(TEXT_KEY) : localStorage.setItem(TEXT_KEY, v); } catch {}
  if (v === "md") delete root.dataset.text; else root.dataset.text = v;
}
function setMotion(on) {
  const root = document.documentElement;
  try { on ? localStorage.removeItem(MOTION_KEY) : localStorage.setItem(MOTION_KEY, "off"); } catch {}
  if (on) delete root.dataset.motion; else root.dataset.motion = "off";
}

// ---------- notifications ----------
// Web Push, per device. iPhones only allow it from the home screen app (iOS 16.4+). The server side is src/push.js.
// A device's notifications belong to its sign-in: signing out ends them (here and on the server).
const PUSH_KINDS = [["wishes", "New wishes", "When someone adds to their list (at most once an hour)"],
  ["birthdays", "Birthdays and holidays", "Two weeks and two days before, and in December if you still need gifts"],
  ["groupGifts", "Group gifts", "When someone starts one you can chip in on"],
  ["chat", "Chats", "New messages in a chat about someone (once until you read it)"],
  ["chatText", "Show message text", "Put what was said in chat notifications. Off, they just say \"New message about Mom\", in case they see your lock screen"],
  ["reminders", "Your list", "Once in November if your list hasn't changed since last year"],
  ["feed", "Comments", "When someone comments on your posts and updates in the feed"]];
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
function keyBytes(b64) {
  const t = b64.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(t + "===".slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));
}
async function pushSub() {
  const reg = await navigator.serviceWorker.ready;
  return { reg, sub: await reg.pushManager.getSubscription() };
}
// Asks for permission (must come from a tap) and turns notifications on for this device. True when it worked.
export async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") return false;
  const { reg } = await pushSub();
  const { key } = await api("push/key");
  const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await api("push/subscribe", { subscription: s.toJSON() });
  buzz();
  return true;
}
// On every start: re-register this device's subscription with the server (push services rotate them, and a
// subscription only counts for the sign-in that sent it). Once per page load.
let pushSynced = false;
export async function syncPush() {
  if (pushSynced || !pushSupported() || Notification.permission !== "granted") return;
  pushSynced = true;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await api("push/subscribe", { subscription: sub.toJSON() });
  } catch {}
}
// Forget this browser's subscription (signing out, or signed out by the server).
export async function dropBrowserPush() {
  pushSynced = false;
  try {
    if (!pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {}
}

// "Want a heads up when your people add wishes?" on My list. Only where turning them on works from right here
// (not in an iPhone Safari tab; the install card covers that), once you share a circle with someone, never at
// the same time as the install card or during the tour. Not now: 7 days, then 30, then it stops.
const PUSH_NUDGE_KEY = "wishlist-push-nudge";
function readPushNudge() { try { return JSON.parse(localStorage.getItem(PUSH_NUDGE_KEY)) || {}; } catch { return {}; } }
function pushNudgeDue() {
  if (!pushSupported() || Notification.permission !== "default" || installDue() || state.toured || !state.me?.onboarded) return false;
  const st = readPushNudge();
  return !st.off && Date.now() > (st.until || 0) && everyone().some((m) => m.id !== state.me.id);
}
export function paintPushNudge() {
  const slot = $("#pushSlot");
  if (!slot) return;
  if (!pushNudgeDue()) { slot.innerHTML = ""; return; }
  show(slot, html`<div class="starter slide" id="pushNudge" style="margin:0 0 14px"><strong>Want a heads up when your people add wishes?</strong>
    <p>Hints can tell you when someone adds to their list or a birthday is coming up. Never between 9 pm and 8 am.</p>
    <div class="actions" style="margin:0"><button class="btn quiet" type="button" id="pushLater">Not now</button><button class="btn primary" type="button" id="pushYes">Turn on</button></div></div>`);
  oneNudge();
  $("#pushYes", slot).onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const ok = await enablePush();
      slot.innerHTML = "";
      oneNudge();
      if (ok) toast("Notifications are on. Change them anytime in Settings.");
      else { try { localStorage.setItem(PUSH_NUDGE_KEY, JSON.stringify({ off: true })); } catch {} toast("No problem. You can turn them on in Settings."); }
    } catch (err) { oops(err.message || "That didn't work. Try again."); btn.disabled = false; }
  };
  $("#pushLater", slot).onclick = () => {
    const st = readPushNudge(), snoozes = (st.snoozes || 0) + 1;
    try { localStorage.setItem(PUSH_NUDGE_KEY, JSON.stringify({ snoozes, until: Date.now() + (snoozes === 1 ? 7 : 30) * 864e5, off: snoozes >= 3 })); } catch {}
    slot.innerHTML = "";
    oneNudge();
    toast(snoozes >= 3 ? "Okay, I'll stop asking. It's in Settings anytime." : "No problem. It's also in Settings.");
  };
}

async function paintPush(card) {
  if (!card) return;
  const iOS = isAppleMobile();
  if (!pushSupported()) {
    show(card, iOS && !isStandalone()
      ? html`<p class="sub">On iPhone and iPad, notifications work from the Hints app on your home screen. Add it there, open it, and turn them on here.</p>
        <button class="btn wide" type="button" id="pushInstall">Show me how</button>`
      : html`<p class="sub">This browser can't show notifications. Try Chrome, or Safari on a newer iPhone.</p>`);
    $("#pushInstall", card)?.addEventListener("click", () => startInstall());
    return;
  }
  if (Notification.permission === "denied") {
    show(card, html`<p class="sub">Notifications are blocked for Hints on this device. Turn them on in your ${iOS ? "iPhone's Settings > Notifications > Hints" : "browser or phone settings"}, then come back.</p>`);
    return;
  }
  let sub = null;
  try { ({ sub } = await pushSub()); } catch {}
  if (!sub) {
    show(card, html`<p class="sub">Get a heads up when someone adds wishes, a birthday is coming, or a group gift starts. Nothing between 9 pm and 8 am.</p>
      <button class="btn primary wide" type="button" id="pushOn">Turn on notifications</button>`);
    $("#pushOn", card).onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        if (await enablePush()) toast("Notifications are on");
        paintPush(card);
      } catch (err) { oops(err.message || "That didn't work. Try again."); b.disabled = false; }
    };
    return;
  }
  // Keep the server's copy current (it drops ones the push service says are gone).
  api("push/subscribe", { subscription: sub.toJSON() }).catch(() => {});
  const prefs = state.me.notify || {};
  // swRow() builds a string from the app's own labels.
  show(card, html`<p class="sub">On for this device. Nothing comes between 9 pm and 8 am; anything that came up overnight arrives in the morning.</p>
    ${PUSH_KINDS.map(([k, t, d]) => raw(swRow(`push_${k}`, t, d, k === "chatText" ? prefs[k] === true : prefs[k] !== false).replace('type="button"', `type="button" data-push-kind="${k}"`)))}
    <div class="actions"><button class="btn" type="button" id="pushTest">Send a test</button><button class="btn quiet danger" type="button" id="pushOff">Turn off here</button></div>`);
  card.querySelectorAll("[data-push-kind]").forEach((b) => (b.onclick = async () => {
    const on = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(on));
    buzz();
    try { const r = await api("push/prefs", { [b.dataset.pushKind]: on }); state.me.notify = r.notify; }
    catch (err) { b.setAttribute("aria-checked", String(!on)); oops(err.message); }
  }));
  $("#pushTest", card).onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await api("push/test", {}); toast("Sent. It should pop up in a moment."); } catch (err) { oops(err.message); }
    finally { b.disabled = false; }
  };
  $("#pushOff", card).onclick = async () => {
    try { await api("push/unsubscribe", { endpoint: sub.endpoint }); await sub.unsubscribe(); toast("Notifications are off on this device"); }
    catch (err) { oops(err.message); }
    paintPush(card);
  };
}

// Your own sign-in link (POST me/link), for a new phone. Only a hash is kept, so a link can be made, copied
// right then, replaced or turned off, never shown again later.
function paintMyLink(card, fresh = null) {
  if (!card) return;
  const link = fresh ? myLinkUrl(fresh) : "";
  show(card, fresh ? html`<p class="sub">Save this somewhere safe, like a note or an email to yourself. It won't be shown again.</p>
      <div class="input" style="font-size:14px;overflow-wrap:anywhere;user-select:all">${link}</div>
      <div class="actions" style="margin-top:12px"><button class="btn primary" type="button" id="myLinkCopy">${raw(COPY)} Copy</button></div>`
    : state.me.hasLink ? html`<p class="sub">You have a sign-in link. Lost it? Make a new one and the old one stops working.</p>
      <div class="actions"><button class="btn quiet danger" type="button" id="myLinkOff">Turn off</button><button class="btn" type="button" id="myLinkNew">Make a new link</button></div>`
    : html`<p class="sub">Get a link that signs you in on a new phone or computer, no code needed.${state.me.hasPin ? " It still asks for your PIN." : ""}</p>
      <button class="btn wide" type="button" id="myLinkNew">Make my sign-in link</button>`);
  const set = async (on) => {
    try {
      const { token } = await api("me/link", { on });
      state.me.hasLink = !!token;
      paintMyLink(card, token);
      if (!on) toast("Sign-in link turned off");
    } catch (e) { toast(e.message); }
  };
  $("#myLinkNew", card)?.addEventListener("click", () => set(true));
  $("#myLinkOff", card)?.addEventListener("click", () => set(false));
  $("#myLinkCopy", card)?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); buzz(); toast("Link copied"); } catch { toast("Press and hold the link to copy it"); }
  });
}

// Settings > Passkeys: what you have (by device), remove, add.
function paintPasskeys(card) {
  if (!card) return;
  const list = state.me.passkeys || [];
  const when = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); } catch { return ""; } };
  show(card, html`<p class="sub">Get back in with Face ID or your fingerprint, even on a new phone.</p>
    ${list.map((p) => html`<div class="pk-row"><span><strong>${p.label || "Passkey"}</strong><small>Added ${when(p.createdAt)}</small></span>
      <button class="btn small quiet danger" type="button" data-pk=${p.id}>Remove</button></div>`)}
    <button class="btn wide" type="button" id="pkAdd" style=${`margin-top:${list.length ? 12 : 0}px`}>${list.length ? "Add a passkey on this device" : "Save a passkey"}</button>`);
  $("#pkAdd", card).onclick = async () => {
    try { if (await createPasskey()) { toast("Passkey saved"); paintPasskeys(card); } } catch (e) { toast(e.message); }
  };
  card.querySelectorAll("[data-pk]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Remove this passkey? You can still sign in with your PIN or sign-in link.", { yes: "Remove", danger: true }))) return;
    try { state.me.passkeys = (await api("passkey/remove", { id: b.dataset.pk })).passkeys; toast("Passkey removed"); paintPasskeys(card); }
    catch (e) { toast(e.message); }
  }));
}

// ---------- Add to Hints from the iPhone Share button ----------
// iPhones don't let web apps into the Share menu (Android gets share_target in the manifest), so a Shortcut does it:
// it sends the shared link with the person's add key to POST /api/quickadd, which saves it to Maybe.
// SHORTCUT_URL: the iCloud link to the shared "Add to Hints" Shortcut (empty = show how to build it instead).
// How to make and share it: docs/plans/native-app.md.
const SHORTCUT_URL = "";
function paintAddKey(card, fresh = null) {
  if (!card) return;
  const build = html`<details class="more" style="margin-top:10px"><summary>Build the Shortcut yourself</summary>
      <ol class="steps-mini">
        <li><b>1</b><span>Open the Shortcuts app, tap +, and name it <strong>Add to Hints</strong>.</span></li>
        <li><b>2</b><span>Tap the (i) button and turn on <strong>Show in Share Sheet</strong>.</span></li>
        <li><b>3</b><span>Add <strong>Get Contents of URL</strong>: <span style="user-select:all;overflow-wrap:anywhere">${location.origin}/api/quickadd</span>, Method POST, Header <strong>x-hints-key</strong> = your key, Request Body JSON with <strong>text</strong> = Shortcut Input.</span></li>
        <li><b>4</b><span>Add <strong>Show Notification</strong> with <strong>Contents of URL</strong>.</span></li>
      </ol></details>`;
  show(card, fresh ? html`<ol class="steps-mini" style="margin-top:0">
        <li><b>1</b><span>Copy your add key. It won't be shown again.</span></li>
        <li><b>2</b><span>${SHORTCUT_URL ? "Get the Shortcut and paste the key when it asks." : "Make the Shortcut (below) and paste the key into it."}</span></li>
        <li><b>3</b><span>Share any product and pick <strong>Add to Hints</strong>. It lands in Maybe.</span></li>
      </ol>
      <div class="input" style="font-size:14px;overflow-wrap:anywhere;user-select:all;margin-top:12px">${fresh}</div>
      <div class="actions" style="margin-top:12px"><button class=${`btn${SHORTCUT_URL ? "" : " primary"}`} type="button" id="addKeyCopy">${raw(COPY)} Copy key</button>${SHORTCUT_URL ? html`<a class="btn primary" href=${SHORTCUT_URL} target="_blank" rel="noopener">Get the Shortcut</a>` : nothing}</div>
      ${SHORTCUT_URL ? nothing : build}`
    : state.me.hasAddKey ? html`<p class="sub">Add to Hints is set up. New phone or lost the key? Make a new one and the old one stops working.</p>
      <div class="actions"><button class="btn quiet danger" type="button" id="addKeyOff">Turn off</button><button class="btn" type="button" id="addKeyNew">Make a new key</button></div>`
    : html`<p class="sub">Share a product from Safari, Amazon or any app and it lands in your Maybe list. Takes a minute to set up.</p>
      <button class="btn wide" type="button" id="addKeyNew">Set it up</button>`);
  const set = async (on) => {
    try {
      const { key } = await api("addkey", { on });
      state.me.hasAddKey = !!key;
      paintAddKey(card, key);
      if (!on) toast("Add to Hints turned off");
    } catch (e) { toast(e.message); }
  };
  $("#addKeyNew", card)?.addEventListener("click", () => set(true));
  $("#addKeyOff", card)?.addEventListener("click", () => set(false));
  $("#addKeyCopy", card)?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(fresh); buzz(); toast("Key copied"); } catch { toast("Press and hold the key to copy it"); }
  });
}

// Settings menu on phones: Household and Circles as summary cards at the top. Household shows who's in it and the
// people you look after (or, with no household, what one is for); Circles lists each with Invite (and Manage for admins).
function peopleCards() {
  const hh = state.me.household;
  const faces = (list) => html`<span class="pc-faces">${list.slice(0, 6).map((m) => raw(avatar(m.name, m.id)))}${list.length > 6 ? html`<span class="pc-more">+${list.length - 6}</span>` : nothing}</span>`;
  const hhBody = hh
    ? html`${faces(hh.members)}<span class="pc-sub">${hh.members.map((m) => (m.id === state.me.id ? "You" : m.name)).join(", ")}</span>`
    : html`<span class="pc-sub">Add who you live or shop with. You'll share one budget and see what each other bought.</span>`;
  // Everyone not on Hints whose list you can run, plus people only you (or your household) shop for.
  const looked = [...everyone().filter((m) => m.managedBy && m.canManage), ...justMePeople()];
  const lookCard = html`<button class="pc-card" type="button" data-sec="looked">
      <span class="pc-head"><span class="set-ic" aria-hidden="true">${raw(SET_I.looked)}</span><strong>People you look after</strong><span class="pc-go">${looked.length ? "See all" : "Add"}${raw(CHEV_R)}</span></span>
      ${looked.length ? html`${faces(looked)}<span class="pc-sub">${andList(looked.slice(0, 4).map((m) => m.name))}${looked.length > 4 ? ` and ${looked.length - 4} more` : ""}</span>`
        : html`<span class="pc-sub">Kids, grandparents or anyone who doesn't use Hints. You add their wishes.</span>`}</button>`;
  const hhCard = html`<button class="pc-card" type="button" data-sec="household">
      <span class="pc-head"><span class="set-ic" aria-hidden="true">${raw(SET_I.household)}</span><strong>${hh ? hh.label : "Your household"}</strong><span class="pc-go">${hh ? "Manage" : "Add someone"}${raw(CHEV_R)}</span></span>
      ${hhBody}</button>`;
  const circles = state.groups.map((g) => html`<div class="pc-circle">${raw(tileAvatar(g.name, `g:${g.id}`))}
      <span class="txt"><strong>${g.name}</strong><small>${plural(g.members.length, "person", "people")}${isAdmin(g) ? " · Admin" : ""}</small></span>
      ${isAdmin(g) ? html`<button class="btn small quiet" type="button" data-pc-manage=${g.id}>Manage</button>` : nothing}
      <button class="btn small" type="button" data-pc-invite=${g.id}>Invite</button></div>`);
  const cCard = html`<div class="pc-card pc-circles">
      <button class="pc-head" type="button" data-sec="circles"><span class="set-ic" aria-hidden="true">${raw(SET_I.circles)}</span><strong>${state.groups.length > 1 ? "Your circles" : "Your circle"}</strong><span class="pc-go">Join or leave${raw(CHEV_R)}</span></button>
      ${circles}</div>`;
  return html`<div class="set-menu-h">People</div>${hhCard}${lookCard}${cCard}`;
}

export async function renderSettings() {
  const iOS = isAppleMobile();
  const root = document.documentElement;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const v = $("#view");
  const owner = state.me.owner;
  // Sections in groups: [heading, [[key, label, short description, icon], ...]]. Phones open on a menu of these
  // (state.setSec "menu") and each one is its own short page; wide screens keep them in a side list.
  // People first (what parents and circle admins come here for), then your own preferences, then account things.
  // On phones the People pair shows as two summary cards at the top of the menu instead of rows.
  const groups = [
    ["People", [
      ["household", "Household", "Who you live or gift with", SET_I.household],
      ["circles", multi() ? "Circles" : "Circle", "Invite, join or leave", SET_I.circles],
      ["looked", "People you look after", "Kids and others not on Hints", SET_I.looked],
    ]],
    ["You", [
      ["notify", "Notifications", "New wishes, birthdays, group gifts", SET_I.notify],
      ["list", "Your list", iOS ? "Ideas for you, the Share button" : "Ideas for you", SET_I.list],
      ["look", "Appearance", "Light or dark, color, text size", SET_I.look],
    ]],
    ["Account", [
      ["signin", "Sign-in & security", "PIN, sign-in link, passkeys, devices", SET_I.signin],
      ["account", "Account & data", "Download your budget, privacy, delete", SET_I.account],
      ["help", "Help", owner && !owner.you ? "Install the app, the tour, send a note" : "Install the app, the tour", SET_I.help],
    ]],
    ...(owner?.you ? [["Running Hints", [["inbox", "Inbox", "Notes and problems", SET_I.inbox]]]] : []),
  ];
  const secs = groups.flatMap(([, list]) => list);
  const wide = !onPhone();
  // Old links (#settings, "app") land on the menu on phones and Appearance on wide screens.
  if (state.setSec === "app" || (!secs.some(([k]) => k === state.setSec) && state.setSec !== "menu")) state.setSec = wide ? "household" : "menu";
  if (wide && state.setSec === "menu") state.setSec = "household";
  const sec = state.setSec;
  const cur = secs.find(([k]) => k === sec);
  setHero(sec === "menu" || wide
    ? `<button class="back" type="button" id="backBtn">${BACK} Profile</button>${heroTitle("", "Settings")}`
    : `<button class="back" type="button" id="backBtn">${BACK} Settings</button>${heroTitle("", cur[1])}`);
  const body = {
    look: html`
    <div class="set-card">
      <h4 class="look-h">Light or dark</h4>
      <div class="seg modes" role="radiogroup" aria-label="Light or dark" id="modes">
        ${[["light", "Light", SUN_I], ["dark", "Dark", MOON_I], ["auto", "Match phone", ""]].map(([m, l, ic]) =>
          html`<button type="button" role="radio" data-mode=${m} aria-checked="false">${raw(ic)}${l}</button>`)}
      </div>
      <h4 class="look-h">Color <span id="accentName">${(ACCENTS.find(([k]) => k === (root.dataset.accent || "garnet")) || ACCENTS[0])[1]}</span></h4>
      <div class="accents" role="radiogroup" aria-label="Color" id="accents">
        ${ACCENTS.map(([k, l, c]) => html`<button class="accent" type="button" role="radio" data-accent=${k} aria-checked=${String(k === (root.dataset.accent || "garnet"))} aria-label=${l} title=${l}><i style=${`--a1:${c}`} aria-hidden="true"></i></button>`)}
      </div>
      <h4 class="look-h">Text size</h4>
      <div id="textSeg">${raw(seg("Text size", TEXT_SIZES.map(([k, l, px]) => [k, `<b style="font-size:${px}px">Aa</b><span class="vh">${esc(l)}</span>`]), root.dataset.text || "md", "four"))}</div>
      ${raw(swRow("motionSw", "Animations", "", root.dataset.motion !== "off"))}
    </div>`,
    notify: html`
    <p class="subtle set-intro">Turned on separately on each phone or computer.</p>
    <div class="set-card" id="pushCard"><p class="sub">${raw(SPIN)}Checking this device...</p></div>`,
    signin: html`
    <div class="label">Sign-in PIN${raw(tip("Stops anyone else signing in as you and seeing your notes."))}</div>
    <div class="set-card">
      <p class="sub">You'll need it to sign in on a new phone or computer.</p>
      <form id="pinForm" autocomplete="off">
        <div class="err" hidden></div>
        <label class="field"><span>New PIN</span><input class="input pin-in" name="pin" type="tel" inputmode="numeric" pattern="\\d{4}" maxlength="4" required></label>
        <div class="actions">
          <button class="btn" type="submit">Change PIN</button>
        </div>
      </form>
    </div>

    <div class="label">Sign-in link${raw(tip("A link that signs you in on a new phone or computer. Keep it to yourself."))}</div>
    <div class="set-card" id="linkCard"></div>

    ${passkeyOk() ? html`<div class="label">Passkeys${raw(tip("Sign in with Face ID or your fingerprint. Saved in iCloud Keychain or Google Password Manager, so a new phone has it too."))}</div>
    <div class="set-card" id="passkeyCard"></div>` : nothing}

    <div class="label">Signed-in devices</div>
    <div class="set-card">
      <button class="btn wide" type="button" id="signOutOthers">Sign out everywhere else</button>
      <p class="sub" style="margin:6px 0 12px">Lost a phone, or signed in on someone else's? This signs out every other phone and computer.</p>
      <button class="btn wide danger" type="button" id="signOut">Sign out on this device</button>
    </div>`,
    list: html`
    <div class="label">Ideas for you</div>
    <div class="set-card">
      ${raw(swRow("ideasSw", "Show ideas on My list", "Suggestions based on the wishes on your list", !state.me.ideasOff))}
    </div>

    ${iOS ? html`<div class="label">Add from the Share button${raw(tip("Share a product from Safari, Amazon or any app straight to your Maybe list."))}</div>
    <div class="set-card" id="addKeyCard"></div>` : nothing}`,
    help: html`
    <div class="label">The app</div>
    <div class="set-card">
      ${standalone ? nothing : html`<h4>Add to home screen</h4>
      <button class="btn primary wide" type="button" id="installSettings" style="margin-bottom:10px">${iOS ? "Show me how" : installPrompt ? "Install" : "Show me how"}</button>`}
      <button class="btn wide" type="button" id="replayTour">Replay the welcome tour</button>
    </div>

    ${owner && !owner.you ? html`<div class="label">Questions or problems?</div>
    <div class="set-card">
      <p class="sub">Something not working, or an idea for Hints? This goes straight to the Hints team.</p>
      <form id="noteForm" autocomplete="off">
        <div class="err" hidden></div>
        <label class="field"><span>Your note</span><textarea class="input" name="body" maxlength="2000" required placeholder="What happened, or what would make Hints better?"></textarea></label>
        <button class="btn primary wide" type="submit">Send feedback</button>
      </form>
    </div>` : nothing}`,
    account: html`
    <div class="label">Download your budget${raw(tip("An Excel file with your budgets, purchases and gift ideas. Only you can see these."))}</div>
    <div class="set-card">
      <div class="actions" style="margin-top:0">
        <button class="btn" type="button" data-export="christmas">${raw(DOWN)} Christmas</button>
        <button class="btn" type="button" data-export="birthday">${raw(DOWN)} Birthdays</button>
      </div>
    </div>

    <div class="label">Privacy</div>
    <div class="set-card">
      <a class="btn wide quiet" href="/privacy" target="_blank" rel="noopener">What Hints keeps and who sees it</a>
    </div>

    <div class="label">Delete my Hints</div>
    <div class="set-card">
      <p class="sub">Deletes your list, ideas, budgets, chat messages and photos for good.</p>
      <button class="btn wide danger" type="button" id="deleteMe">Delete my Hints</button>
    </div>`,
    circles: html`
    <div class="label">${multi() ? "Your circles" : state.groups.length ? "Your circle" : "Circles"}${raw(tip(multi() ? "Every circle sees the same list. To hide a wish from one, open it and turn that circle off." : "Do gifts with another group too? Join their circle and keep one list for all of them."))}</div>
    <div class="set-card">
      ${state.groups.map((g) => html`<div class="fam">
          ${raw(tileAvatar(g.name, `g:${g.id}`))}
          <span class="who"><strong>${g.name}</strong><small>Code <span class="code-sm">${g.code}</span> · ${plural(g.members.length, "person", "people")}${isAdmin(g) ? " · You're the admin" : g.createdBy ? ` · Admin: ${personName(g.createdBy)}` : ""}</small></span>
          <button class="btn small" type="button" data-share=${g.id}>Invite</button>
          <button class="btn small quiet danger" type="button" data-leave=${g.id}>Leave</button>
        </div>`)}
      <p class="sub" style="margin-top:8px">${!state.groups.length ? "You're not in a circle yet. Start one, or join with an invite code. Your list comes with you."
        : multi() ? "Every circle sees the same list. To hide a wish from one circle, open it and turn that circle off."
        : "Also do gifts with friends, coworkers or your partner's family? Join their circle here and keep one list for all of them."}</p>
      <form id="joinForm" autocomplete="off">
        <div class="err" hidden></div>
        <label class="field"><span>${state.groups.length ? "Join another circle" : "Join a circle"}</span>
          <input class="input code-in" name="code" maxlength="8" placeholder="ABC234" autocapitalize="characters" required></label>
        <div class="actions">
          <button class="btn" type="button" id="startFam">Start a new one</button>
          <button class="btn primary" type="submit">Join</button>
        </div>
      </form>
    </div>`,
    inbox: html`<div id="inbox"><p class="sub">${raw(SPIN)}Loading...</p></div>`,
    looked: html`<p class="subtle set-intro">Kids, grandparents and anyone else who doesn't use Hints. You keep their lists fresh so everyone knows what to get.</p>
    <div id="lookedBox"><p class="sub">${raw(SPIN)}Loading...</p></div>`,
    household: html`
    <div class="label">Your household${raw(tip("People you live or gift with. Add them to a circle together in one tap."))}</div>
    <div class="set-card">${householdCard()}</div>`,
  };
  const badge = (k) => (k === "inbox" && owner?.open ? html`<span class="new-badge" id="inboxCount">${owner.open}</span>` : nothing);
  if (sec === "menu") {
    state.setFromMenu = false;
    // Phone: the menu. Each row opens its section as its own page (a real history step, so Back returns here).
    show(v, html`<nav class="set-menu" aria-label="Settings">
      ${peopleCards()}
      ${groups.filter(([h]) => h !== "People").map(([h, list]) => html`<div class="set-menu-h">${h}</div><div class="set-menu-card">${list.map(([k, l, d, ic]) => html`
        <button class="set-row" type="button" data-sec=${k}><span class="set-ic" aria-hidden="true">${raw(ic)}</span>
          <span class="txt"><strong>${l}${badge(k)}</strong><small>${d}</small></span>${raw(CHEV_R)}</button>`)}</div>`)}
      <div class="set-menu-card set-menu-out"><button class="set-row danger" type="button" id="menuSignOut"><span class="set-ic" aria-hidden="true">${raw(SET_I.out)}</span><span class="txt"><strong>Sign out</strong></span></button></div>
    </nav>`);
  } else {
    show(v, html`<div class="set-layout">
      ${wide ? html`<nav class="set-nav" aria-label="Settings sections">
        ${groups.map(([h, list]) => html`<span class="set-nav-h">${h}</span>${list.map(([k, l, , ic]) =>
          html`<button type="button" data-sec=${k} aria-current=${k === sec ? "page" : nothing}><span class="set-ic" aria-hidden="true">${raw(ic)}</span>${l}${badge(k)}</button>`)}`)}
      </nav>` : nothing}
      <div class="set-body">${wide ? html`<h2 class="set-title">${cur[1]}</h2>` : nothing}${body[sec]}</div>
    </div>`);
  }
  v.querySelectorAll("[data-pc-invite]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openInvite(state.groups.find((g) => g.id === b.dataset.pcInvite)); }));
  v.querySelectorAll("[data-pc-manage]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openCircleManage(b.dataset.pcManage); }));
  v.querySelectorAll("[data-sec]").forEach((b) => (b.onclick = () => {
    if (b.dataset.sec === sec) return;
    state.setSec = b.dataset.sec;
    if (wide) { history.replaceState(null, "", `#settings/${b.dataset.sec}`); renderSettings(); }
    else { state.setFromMenu = true; location.hash = `#settings/${b.dataset.sec}`; }
  }));
  $("#backBtn").onclick = () => {
    if (sec === "menu" || wide) return setTab("profile");
    // Came from the menu: step back to it (so the phone's Back doesn't bounce between them). Otherwise open it.
    if (state.setFromMenu) { state.setFromMenu = false; history.back(); }
    else location.hash = "#settings";
  };
  $("#menuSignOut", v)?.addEventListener("click", async () => {
    if (!(await ask("Sign out on this device? You'll need your PIN to sign back in.", { yes: "Sign out" }))) return;
    await dropBrowserPush();
    try { await api("signout", {}); } catch {}
    signOutHere();
  });
  const reload = (msg) => { closeSheet(); toast(msg); state.stale = true; render(); };

  if (sec === "looked") renderLooked($("#lookedBox", v));
  if (sec === "look") {
    // Light, Dark or Match phone: one segmented control.
    const paintTheme = () => {
      const pick = themeAuto() ? "auto" : isDark() ? "dark" : "light";
      v.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === pick)));
    };
    paintTheme();
    v.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { setTheme(b.dataset.mode); paintTheme(); buzz(); }));
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.onchange = () => { if (state.tab === "settings" && $("#modes")) paintTheme(); };

    v.querySelectorAll("#accents [data-accent]").forEach((b) => (b.onclick = () => {
      v.querySelectorAll("#accents [data-accent]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      setAccent(b.dataset.accent); buzz();
      $("#accentName", v).textContent = b.getAttribute("aria-label");
    }));
    wireSeg($("#textSeg", v), setTextSize);
    $("#motionSw", v).onclick = (e) => {
      const on = e.currentTarget.getAttribute("aria-checked") !== "true";
      setMotion(on);
      e.currentTarget.setAttribute("aria-checked", String(on));
    };
  }
  if (sec === "list") {
    paintAddKey($("#addKeyCard", v));
    $("#ideasSw", v).onclick = async (e) => {
      const b = e.currentTarget, on = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(on));
      try {
        await api("ideas/pref", { on });
        state.me.ideasOff = !on;
        toast(on ? "Ideas are back on My list" : "Ideas turned off");
      } catch (err) {
        b.setAttribute("aria-checked", String(!on));
        oops(err.message);
      }
    };
  }
  if (sec === "help") {
    $("#replayTour", v).onclick = () => { state.welcome = null; openTour(); };
    $("#installSettings", v)?.addEventListener("click", () => startInstall());
    const nf = $("#noteForm", v);
    if (nf) wireForm(nf, async ({ body }) => {
      await api("note", { body, page: location.hash.split("/")[0], version: appVersion });
      nf.reset();
      buzz();
      toast("Sent. Thank you!");
    });
  }
  if (sec === "account") {
    v.querySelectorAll("[data-export]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await exportExcel(await load("tracker"), b.dataset.export); }
      catch (e) { oops(e.message); }
      finally { b.disabled = false; }
    }));
  }
  if (sec === "notify") paintPush($("#pushCard", v));
  if (sec === "signin") {
    paintMyLink($("#linkCard", v));
    paintPasskeys($("#passkeyCard", v));
    wireForm($("#pinForm", v), async ({ pin }) => { await api("profile", { pin }); reload("PIN saved"); });
    $("#signOut", v).onclick = async () => {
      // The server drops this device's notifications with the sign-in; the browser forgets its subscription too,
      // so whoever signs in next starts with notifications off.
      await dropBrowserPush();
      try { await api("signout", {}); } catch {}
      signOutHere();
    };
    $("#signOutOthers", v).onclick = async (e) => {
      const btn = e.currentTarget; // gone once the handler awaits
      if (!(await ask("Sign out everywhere else? Every other phone and computer signed in as you will need your PIN to sign in again. This one stays signed in.", { yes: "Sign them out" }))) return;
      btn.disabled = true;
      try { const { signedOut } = await api("signout/others", {}); toast(signedOut ? `Signed out ${plural(signedOut, "other device", "other devices")}` : "You weren't signed in anywhere else"); }
      catch (err) { oops(err.message); }
      btn.disabled = false;
    };
  }
  if (sec === "account") {
    $("#deleteMe", v).onclick = () => openSheet(html`<form id="delForm" autocomplete="off">
        <h3>Delete my Hints?</h3>
        <p>This deletes your profile, your wish list, your gift ideas, budgets and purchases, your chat messages and your photos, for good. Your circles won't see your list anymore, and it can't be undone.</p>
        <p class="subtle">Circles you run get a new admin. A circle that's just you is deleted too.</p>
        <div class="err" hidden></div>
        ${raw(pinField("Enter your PIN to confirm", ""))}
        <button class="btn danger wide" type="submit">Delete everything</button>
      </form>`, (el) => wireForm($("#delForm", el), async ({ pin }) => {
        await api("account/delete", { pin });
        await dropBrowserPush();
        closeSheet();
        signOutHere();
        toast("Your Hints is deleted");
      }));
  }
  if (sec === "circles") {
    v.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () => openInvite(state.groups.find((g) => g.id === b.dataset.share))));
    v.querySelectorAll("[data-leave]").forEach((b) => (b.onclick = async () => {
      const name = groupName(b.dataset.leave);
      const admin = isAdmin(state.groups.find((g) => g.id === b.dataset.leave)) ? " You're its admin, so that passes to whoever has been in it longest. To pick who, use Manage on the Circles tab first." : "";
      const rest = multi() ? "Your list stays the same for your other circles." : "You keep your list, and can still share it with a link.";
      if (!(await ask(`Leave ${name}? They won't see your list anymore. ${rest}${admin}`, { yes: "Leave", danger: true }))) return;
      try { await api("family/leave", { groupId: b.dataset.leave }); reload(`Left ${name}`); } catch (e) { oops(e.message); }
    }));
    wireForm($("#joinForm", v), async ({ code }) => {
      const r = await joinCircle(code);
      if (!r) return;
      const { group: g, pending } = r;
      reload(pending ? `Asked to join ${g.name}. You're in once the admin says yes.` : `Joined ${g.name}`);
    });
    $("#startFam", v).onclick = () => startCircleSheet();
  }
  if (sec === "household") wireHousehold(v, reload);
  if (sec === "inbox") paintInbox($("#inbox", v));
}

// Settings > Inbox, for whoever runs Hints: notes from Settings > Questions or problems, and problems the app or
// the API ran into (the same problem counts up on one card, and comes back if it happens again after Done).
async function paintInbox(box) {
  let reports;
  try { ({ reports } = await api("reports")); }
  catch (e) { show(box, html`<div class="set-card"><p class="sub" style="margin:0">${e.message}</p></div>`); return; }
  const open = reports.filter((r) => !r.done), done = reports.filter((r) => r.done);
  if (state.me.owner) state.me.owner.open = open.length;
  const badge = $("#inboxCount");
  if (badge) { badge.textContent = open.length; badge.hidden = !open.length; }
  const when = (iso) => `${chatDay(iso)}, ${chatTime(iso)}`;
  const card = (r) => {
    const note = r.kind === "note";
    const head = note
      ? html`${r.from ? raw(avatar(r.from.name, r.from.id)) : nothing}<span class="who"><strong>${r.from?.name || "Someone"}</strong><small>${when(r.createdAt)}</small></span>`
      : html`<span class="report-ic" aria-hidden="true">${raw(DI("warn", 24))}</span><span class="who"><strong>Problem${r.count > 1 ? ` · ${r.count} times` : ""}</strong>
          <small>${r.count > 1 ? `Last ${when(r.lastAt)}` : when(r.lastAt)}${r.from ? ` · ${r.from.name}` : ""}</small></span>`;
    return html`<div class=${`set-card report${r.done ? " is-done" : ""}`}>
      <div class="report-head">${head}</div>
      <p class="report-body">${r.body}</p>
      ${r.detail ? html`<details><summary>Details</summary><pre>${r.detail}</pre></details>` : nothing}
      <div class="actions">
        <button class="btn small quiet danger" type="button" data-rdel=${r.id}>Delete</button>
        <button class=${`btn small${r.done ? " quiet" : " primary"}`} type="button" data-rdone=${r.id} data-on=${r.done ? "" : "1"}>${r.done ? "Reopen" : "Done"}</button>
      </div></div>`;
  };
  show(box, html`<div class="set-card"><p class="sub" style="margin:0">On a computer, the <a href="/admin" target="_blank" rel="noopener">dashboard</a> shows everyone's lists in one place (asks for your PIN).</p></div><div class="label">Notes and problems${raw(tip("Notes people send you from Settings, and errors the app ran into. Only you can see this."))}</div>
    ${open.length ? open.map(card) : html`<div class="set-card"><p class="sub" style="margin:0">All clear. Nothing new.</p></div>`}
    ${done.length ? html`<div class="label">Done</div>${done.map(card)}` : nothing}
    <p class="subtle" style="margin-top:14px">Done cards, and problems that stop happening, clear themselves after 90 days.</p>
    <div class="label">Find someone${raw(tip("Raise AI: only the app's daily cap applies to them, no per-person limits. Delete: for deletion requests by email from people who can't sign in, same as Delete my Hints."))}</div>
    <div class="set-card"><form id="ownerFind" autocomplete="off"><div class="err" hidden></div>
      <label class="field"><span>Their name</span><span class="land-code-row"><input class="input" name="q" maxlength="60" required>
      <button class="btn" type="submit">Find</button></span></label></form><div id="ownerFound"></div></div>`);
  const act = async (b, path, data, msg) => {
    b.disabled = true;
    try { await api(path, data); toast(msg); paintInbox(box); }
    catch (e) { oops(e.message); b.disabled = false; }
  };
  box.querySelectorAll("[data-rdone]").forEach((b) => (b.onclick = () => act(b, "reports/done", { id: b.dataset.rdone, done: !!b.dataset.on }, b.dataset.on ? "Marked done" : "Reopened")));
  box.querySelectorAll("[data-rdel]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Delete this card? It can't be brought back.", { yes: "Delete", danger: true }))) return;
    act(b, "reports/delete", { id: b.dataset.rdel }, "Deleted");
  }));
  const found = $("#ownerFound", box);
  const showFound = (people) => {
    const day = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); } catch { return ""; } };
    show(found, people.length ? people.map((p) => html`<div class="pk-row"><span><strong>${p.name}</strong>
        <small>Joined ${day(p.since)} · ${plural(p.wishes, "wish", "wishes")}${p.circles ? ` · ${p.circles}` : " · no circle"}${p.lookedAfter ? " · looked after" : ""}</small></span>
        <span class="actions" style="margin:0;flex-wrap:nowrap">${p.lookedAfter ? nothing : html`<button class=${`btn small${p.trusted ? " quiet" : ""}`} type="button" data-otrust=${p.id} style="white-space:nowrap">${p.trusted ? "AI raised" : "Raise AI"}</button>`}
        <button class="btn small quiet danger" type="button" data-odel=${p.id}>Delete</button></span></div>`)
      : html`<p class="sub" style="margin:10px 0 0">Nobody by that name.</p>`);
    found.querySelectorAll("[data-otrust]").forEach((b) => (b.onclick = async () => {
      const p = people.find((x) => x.id === b.dataset.otrust);
      if (p.trusted && !(await ask(`Put ${p.name} back on the normal AI limits?`, { yes: "Lower it" }))) return;
      b.disabled = true;
      try { p.trusted = (await api("owner/trust", { memberId: p.id, on: !p.trusted })).trusted; toast(p.trusted ? `${p.name}'s AI limit is raised` : `${p.name} is back on normal limits`); showFound(people); }
      catch (e) { oops(e.message); b.disabled = false; }
    }));
    found.querySelectorAll("[data-odel]").forEach((b) => (b.onclick = async () => {
      const p = people.find((x) => x.id === b.dataset.odel);
      if (!(await ask(`Delete ${p.name} and everything of theirs? This can't be undone.`, { yes: "Delete", danger: true }))) return;
      b.disabled = true;
      try { await api("owner/delete", { memberId: p.id }); toast(`${p.name} is deleted`); showFound(people.filter((x) => x.id !== p.id)); }
      catch (e) { oops(e.message); b.disabled = false; }
    }));
  };
  wireForm($("#ownerFind", box), async ({ q }) => showFound((await api("owner/find", { q })).people));
}

// A new invite link for a circle (admin). Old links and the old code stop working.
async function resetInvite(g, reload) {
  if (!(await ask(`Reset ${g.name}'s invite link? Old links and the old code stop working right away. Everyone already in stays in, and personal links keep working.`, { yes: "Reset link" }))) return;
  try { await api("family/code", { groupId: g.id }); await reload("New invite link ready. Send it with Invite."); }
  catch (e) { oops(e.message); }
}

// Manage a circle (Circles tab, admin only; the API checks too): photo, name, its households, and who's admin.
// Co-admins: everyone in g.admins runs the circle (older servers only send createdBy).
export const isAdmin = (g) => !!g && (g.admins || [g.createdBy]).includes(state.me.id);
export const adminsOf = (g) => (g?.admins || [g?.createdBy]).filter(Boolean);
// "Clear PIN" buttons (circle Manage, Settings > Household): for someone who forgot theirs. They'll see who cleared it.
function wireClearPin(el, reload) {
  el.querySelectorAll("[data-clear-pin]").forEach((b) => (b.onclick = async () => {
    const who = personName(b.dataset.clearPin);
    if (!(await ask(`Clear ${who}'s PIN? Only do this if they forgot it. Anyone could then sign in as them until they set a new one, and they'll see that you cleared it.`, { yes: "Clear PIN", danger: true }))) return;
    b.disabled = true;
    try { await api("pin/clear", { memberId: b.dataset.clearPin }); await reload(`${who}'s PIN is cleared. They can sign in and set a new one.`); }
    catch (e) { oops(e.message); b.disabled = false; }
  }));
}
// Holidays a circle can keep (src/lib/occasions.js HOLIDAYS), in the order Manage shows them, with when they fall.
export const HOLIDAY_ROWS = [
  ["christmas", "Christmas", "December 25"],
  ["hanukkah", "Hanukkah", "First night, in November or December"],
  ["valentines", "Valentine's Day", "February 14"],
  ["mothers", "Mother's Day", "Second Sunday in May"],
  ["fathers", "Father's Day", "Third Sunday in June"],
];
// The Holidays part of a circle's Manage sheet: a switch per holiday, the circle's own days, and Add a day.
function holidaysPart(g) {
  const on = new Set((g.holidays || []).map((h) => h.kind));
  const custom = (g.holidays || []).filter((h) => h.kind.startsWith("custom:"));
  return html`<h4>Holidays${raw(tip("The holidays this circle gives gifts for. Each one can be picked when someone marks a gift, and gets its own budgets in Gifts. Birthdays are always on. A holiday applies to everyone in the circle."))}</h4>
    <div id="cmHolidays">${HOLIDAY_ROWS.map(([k, name, when]) => raw(swRow(`hol-${k}`, name, when, on.has(k))))}
    ${custom.map((h) => html`<div class="hh-row" data-custom=${h.kind}><strong>${h.name}<br><small>${bdLabel(h.month, h.day)}</small></strong>
      <span class="hh-acts"><button class="btn small quiet danger" type="button" data-hol-remove=${h.kind}>Remove</button></span></div>`)}</div>
    <form id="holidayForm" autocomplete="off" style="margin-top:8px"><div class="err" hidden></div>
      <label class="field"><span>Add a day of your own</span><input class="input" name="name" maxlength="40" placeholder="Like Grandma's Day" required></label>
      ${raw(bdayPick("month", "day", 0, 0, { label: "Day", placeholder: "Pick a day", clear: false, icon: "party" }))}
      <button class="btn wide" type="submit" style="margin-top:8px">Add a day</button>
    </form>`;
}
function wireHolidays(el, gid, reload) {
  for (const [k, name] of HOLIDAY_ROWS) {
    const btn = $(`#hol-${k}`, el);
    btn.onclick = async () => {
      const on = btn.getAttribute("aria-checked") !== "true";
      btn.disabled = true;
      try { await api("family/holiday", { groupId: gid, kind: k, on }); await reload(on ? `${name} is on` : `${name} is off`); }
      catch (err) { oops(err.message); btn.disabled = false; }
    };
  }
  el.querySelectorAll("[data-hol-remove]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api("family/holiday", { groupId: gid, kind: b.dataset.holRemove, on: false }); await reload("Day removed"); }
    catch (err) { oops(err.message); b.disabled = false; }
  }));
  wireForm($("#holidayForm", el), async ({ name, month, day }) => {
    if (!month || !day) throw new Error("Pick a day.");
    await api("family/holiday", { groupId: gid, custom: { name, month: +month, day: +day } });
    await reload(`${name} added`);
  });
}
export function openCircleManage(gid) {
  const g = state.groups.find((x) => x.id === gid);
  if (!g || !isAdmin(g)) return closeSheet();
  const reload = async (msg) => { closeSheet(); toast(msg); await refreshMe(); render(); };
  const others = g.members.filter((m) => m.id !== state.me.id);
  // photoRowHtml, swRow, tip, setupSummary, notJoined, setupTodo and inviteBtn return escaped strings.
  const admins = adminsOf(g);
  const canAdmin = others.filter((m) => !m.managedBy && !admins.includes(m.id));
  openSheet(html`<h3>Manage ${g.name}</h3>
    ${raw(photoRowHtml(g.name, `g:${g.id}`))}
    <hr class="set-div">
    <form id="circleForm" autocomplete="off"><div class="err" hidden></div>
      <label class="field"><span>Circle name</span><input class="input" name="name" maxlength="60" value=${g.name} required></label>
      <button class="btn wide" type="submit">Save name</button>
    </form>
    <hr class="set-div">
    <h4>Who can join${raw(tip("Anyone with the invite link can join. Turn on Ask to join and new people wait until you let them in. Resetting the link stops old links and the old code from working."))}</h4>
    ${raw(swRow("askJoin", "Ask to join", "New people wait until you let them in", !!g.askToJoin))}
    <button class="btn wide" type="button" id="cmReset" style="margin-top:8px">Reset invite link</button>
    <hr class="set-div">
    ${holidaysPart(g)}
    <hr class="set-div">
    <h4>Households${raw(tip("A household is people who live or gift together, like Mom & Dad, shown as one group in the circle. Everyone can manage their own household; as admin you can manage any of them here. With Bring the whole household on, everyone in it joins this circle, including people added later."))}</h4>
    <button class="btn wide" type="button" id="cmHh" style="margin-top:8px">Manage households</button>
    <hr class="set-div">
    <h4>People${raw(tip("Add from your other circles asks people you already share a circle with to join (they tap Join), no code needed. People who aren't on Hints go straight in, but only the person who looks after them can add them. Taking someone out stops them seeing this circle's lists, and this circle seeing theirs. They can come back with the invite code. Clear PIN lets someone who forgot theirs sign in again."))}</h4>
    <button class="btn primary wide" type="button" id="cmAddPerson" style="margin:8px 0 0">${raw(PLUS)} Add a person</button>
    ${addFromCandidates(g).length ? html`<button class="btn wide" type="button" id="cmAddFrom" style="margin:8px 0">${raw(PLUS)} Add from your other circles</button>` : nothing}
    <p class="subtle" style="margin-top:6px">People who use Hints can also join with the Invite link. Nobody needs to be in a household.</p>
    ${raw(setupSummary(others))}
    <div style="margin-top:6px">${others.length ? others.map((m) => {
      const viaHh = m.householdId && state.households[m.householdId]?.circles.includes(g.id);
      return html`<div class="hh-row">${raw(avatar(m.name, m.id))}<strong>${m.name}${viaHh ? html`<br><small>In with ${householdLabel(m.householdId)}</small>` : nothing}${raw(notJoined(m))}${raw(setupTodo(m))}</strong>
        ${inviteBtn(m) || m.hasPin || !viaHh ? html`<span class="hh-acts">${raw(inviteBtn(m))}${m.hasPin ? html`<button class="btn small quiet" type="button" data-clear-pin=${m.id}>Clear PIN</button>` : nothing}
        ${viaHh ? nothing : html`<button class="btn small quiet danger" type="button" data-kick=${m.id}>Remove</button>`}</span>` : nothing}</div>`;
    }) : html`<p class="subtle">Just you so far.</p>`}</div>
    ${others.some((m) => m.householdId && state.households[m.householdId]?.circles.includes(g.id)) ? html`<p class="subtle" style="margin-top:6px">People who came in with their household come out through Manage households.</p>` : nothing}
    <hr class="set-div">
    <h4>Admins${raw(tip("Admins manage the circle's name, photo, who can join, people and households. A circle can have more than one, like a couple running it together."))}</h4>
    <div style="margin-top:6px">${admins.map((id) => {
      const name = id === state.me.id ? state.me.name : personName(id);
      return html`<div class="hh-row">${raw(avatar(name, id))}<strong>${name}${id === state.me.id ? html` <small>(you)</small>` : nothing}</strong>
      ${admins.length > 1 ? html`<span class="hh-acts"><button class="btn small quiet danger" type="button" data-unadmin=${id}>${id === state.me.id ? "Step down" : "Remove"}</button></span>` : nothing}</div>`;
    })}</div>
    ${canAdmin.length ? html`<form id="adminForm" autocomplete="off" style="margin-top:8px"><div class="err" hidden></div>
      <label class="field"><span>Add an admin</span><select class="input" name="memberId" required>
        <option value="">Pick someone</option>${canAdmin.map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select></label>
      <button class="btn wide" type="submit">Make admin</button></form>`
      : admins.length > 1 ? nothing : html`<p class="subtle">Once someone else has joined, you can make them an admin too.</p>`}`, (el) => {
    wireInviteBtns(el);
    wirePhotoRow(el, async (photo) => { await api("family/edit", { groupId: gid, photo }); await reload(photo ? "Circle photo saved" : "Circle photo removed"); });
    wireForm($("#circleForm", el), async ({ name }) => { await api("family/edit", { groupId: gid, name }); await reload("Circle renamed"); });
    $("#cmHh", el).onclick = () => openHouseholds(gid);
    $("#cmAddPerson", el).onclick = () => addManaged(gid);
    $("#askJoin", el).onclick = async (e) => {
      const on = e.currentTarget.getAttribute("aria-checked") !== "true";
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await api("family/edit", { groupId: gid, askToJoin: on }); await reload(on ? "New people will ask to join" : "Anyone with the link can join"); }
      catch (err) { oops(err.message); btn.disabled = false; }
    };
    $("#cmReset", el).onclick = () => resetInvite(g, reload);
    wireHolidays(el, gid, reload);
    $("#cmAddFrom", el)?.addEventListener("click", () => openAddFrom(gid));
    wireClearPin(el, reload);
    el.querySelectorAll("[data-kick]").forEach((b) => (b.onclick = async () => {
      const who = personName(b.dataset.kick);
      if (!(await ask(`Take ${who} out of ${g.name}? They won't see anyone's lists here, and nobody here will see theirs.`, { yes: "Take out", danger: true }))) return;
      b.disabled = true;
      try { await api("family/remove", { groupId: gid, memberId: b.dataset.kick }); }
      catch (e) { oops(e.message); b.disabled = false; return; }
      // The old link would let them straight back in.
      if (await ask(`Reset the invite link too? ${who} could rejoin with the old one. Everyone else stays in; new people will need the new link.`, { yes: "Reset link", no: "Not now" })) {
        try { await api("family/code", { groupId: gid }); return reload(`${who} is out, and ${g.name} has a new invite link`); } catch (e) { oops(e.message); }
      }
      await reload(`${who} is out of ${g.name}`);
    }));
    const af = $("#adminForm", el);
    if (af) wireForm(af, async ({ memberId }) => {
      const who = personName(memberId);
      if (!(await ask(`Make ${who} an admin of ${g.name}? You'll both be able to manage it.`, { yes: "Make admin" }))) return;
      await api("family/admin", { groupId: gid, memberId, on: true });
      await reload(`${who} is an admin of ${g.name} now`);
    });
    el.querySelectorAll("[data-unadmin]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.unadmin, self = id === state.me.id, who = self ? "you" : personName(id);
      if (!(await ask(self ? `Step down as an admin of ${g.name}? You'll stay in the circle.` : `Take away ${who}'s admin rights in ${g.name}? They'll stay in the circle.`, { yes: self ? "Step down" : "Remove admin", danger: true }))) return;
      b.disabled = true;
      try { await api("family/admin", { groupId: gid, memberId: id, on: false }); await reload(self ? `You're not an admin of ${g.name} anymore` : `${who} isn't an admin anymore`); }
      catch (e) { toast(e.message); b.disabled = false; }
    }));
  });
}

// People in your other circles who aren't in circle g yet (not you), for Manage > Add from your other circles.
// Each: { m, circles: [names of your other circles they're in] }.
export function addFromCandidates(g) {
  const inIt = new Set(g.members.map((m) => m.id));
  const found = new Map();
  for (const o of state.groups) {
    if (o.id === g.id) continue;
    for (const m of o.members) {
      if (m.id === state.me.id || inIt.has(m.id)) continue;
      // Someone who doesn't use the app goes where whoever looks after them decides (or whoever runs Hints).
      if (m.managedBy && m.managedBy !== state.me.id && !state.me.owner?.you) continue;
      if (!found.has(m.id)) found.set(m.id, { m, circles: [] });
      found.get(m.id).circles.push(o.name);
    }
  }
  return [...found.values()].sort((a, b) => a.m.name.localeCompare(b.m.name));
}
// Circles > Manage > Add from your other circles (admin only; family/add checks too). People are grouped by
// household, each one ticked on their own, so you can add Richie without Emily. "Everyone" ticks a whole household.
export function openAddFrom(gid) {
  const g = state.groups.find((x) => x.id === gid);
  if (!g || !isAdmin(g)) return closeSheet();
  const list = addFromCandidates(g);
  const many = state.groups.length > 2;
  const groups = new Map();
  for (const c of list) {
    const k = c.m.householdId || `solo:${c.m.id}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  // Households first (yours first), then people on their own.
  const mineHh = myHouseholdId();
  const hhKeys = [...groups.keys()].filter((k) => !k.startsWith("solo:"))
    .sort((a, b) => (b === mineHh) - (a === mineHh) || householdLabel(a).localeCompare(householdLabel(b)));
  const solos = [...groups].filter(([k]) => k.startsWith("solo:")).map(([, cs]) => cs[0]);
  const row = (c) => html`<button class="pick-person" type="button" data-pick=${c.m.id} aria-pressed="false">${raw(avatar(c.m.name, c.m.id))}<span>${c.m.name}${many ? html`<small>In ${c.circles.join(", ")}</small>` : nothing}</span><span class="tick-box">${raw(CHECK)}</span></button>`;
  const fromName = state.groups.filter((o) => o.id !== gid).length === 1 ? state.groups.find((o) => o.id !== gid).name : "your other circles";
  const blocks = [
    ...hhKeys.map((k) => { const cs = groups.get(k); return html`<div class="af-hh"><div class="af-head"><span>${raw(tileAvatar(householdLabel(k), `h:${k}`, "xs"))}${k === mineHh ? "My household" : householdLabel(k)}</span>${cs.length > 1 ? html`<button class="linkbtn" type="button" data-all=${k}>Pick everyone</button>` : nothing}</div>
      <div data-hhgroup=${k}>${cs.map(row)}</div></div>`; }),
    solos.length ? html`<div class="af-hh"><div class="af-head"><span>${hhKeys.length ? "Not in a household" : "People"}</span></div>${solos.map(row)}</div>` : nothing,
  ];
  openSheet(html`<button class="back" type="button" id="afBack" style="margin-bottom:6px">${raw(BACK)} Manage ${g.name}</button>
    <h3>Add to ${g.name}</h3>
    <p class="subtle">Tick who should be in ${g.name}. They stay in ${fromName} too. Anyone you leave out isn't affected, even if their partner is added.</p>
    <div class="err" hidden></div>
    ${blocks}
    <p class="subtle" style="margin-top:14px">They'll see ${g.name}'s lists, and everyone in ${g.name} will see theirs. People who use Hints get asked first and join when they tap Join.</p>
    <div class="actions" style="margin-top:12px"><button class="btn" type="button" id="afCancel">Cancel</button><button class="btn primary" type="button" id="afAdd" disabled>Add</button></div>`, (el) => {
    const back = () => openCircleManage(gid);
    $("#afBack", el).onclick = back;
    $("#afCancel", el).onclick = back;
    const add = $("#afAdd", el);
    const picked = () => [...el.querySelectorAll('[data-pick][aria-pressed="true"]')].map((b) => b.dataset.pick);
    const sync = () => { const n = picked().length; add.disabled = !n; add.textContent = n ? `Add ${n === 1 ? personName(picked()[0]) : `${n} people`}` : "Add"; };
    el.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); buzz(); sync(); }));
    el.querySelectorAll("[data-all]").forEach((b) => (b.onclick = () => {
      const btns = [...el.querySelectorAll(`[data-hhgroup="${CSS.escape(b.dataset.all)}"] [data-pick]`)];
      const on = btns.some((x) => x.getAttribute("aria-pressed") !== "true");
      btns.forEach((x) => x.setAttribute("aria-pressed", String(on)));
      buzz(); sync();
    }));
    add.onclick = async () => {
      const ids = picked();
      add.disabled = true;
      let res;
      try { res = await api("family/add", { groupId: gid, memberIds: ids }); }
      catch (e) { const err = $(".err", el); err.textContent = e.message; err.hidden = false; add.disabled = false; return; }
      closeSheet();
      // People who use Hints are asked first; people someone looks after go straight in.
      const asked = res?.asked || 0, added = res?.added ?? ids.length;
      toast(asked && !added ? (ids.length === 1 ? `Asked ${personName(ids[0])} to join ${g.name}` : `Asked ${asked} people to join ${g.name}`)
        : asked ? `Added ${added}, and asked ${asked} to join ${g.name}`
        : ids.length === 1 ? `${personName(ids[0])} is in ${g.name}` : `Added ${ids.length} people to ${g.name}`);
      await refreshMe();
      render();
    };
  });
}

// ---------- household requests ----------
// Joining a household shares gift budgets and purchases both ways, so people who use Hints say yes first (unless a
// circle admin they're under adds them: then they're told and can leave in Settings > Household)
// (src/api/households.js household/answer). The card shows on My list and in Settings > Household until answered.
// ---------- circle invites ----------
// An admin asked you to join another circle (family/add asks people who use Hints first). Join or No thanks.
export function circleInviteCards() {
  return (state.circleInvites || []).map((r) => `<div class="starter slide hh-invite" data-circle-invite="${esc(r.id)}">
    <div class="hh-invite-top">${tileAvatar(r.name, `g:${r.groupId}`)}<div><strong>${esc(r.by)} wants to add you to ${esc(r.name)}</strong>
      <p>${esc(r.name)} has ${plural(r.people, "person", "people")}. Everyone there would see your wish list, and you'd see theirs.</p></div></div>
    <div class="err" hidden></div>
    <div class="actions" style="margin:0"><button class="btn quiet" type="button" data-ci-no>No thanks</button><button class="btn primary" type="button" data-ci-yes>Join</button></div></div>`).join("");
}
export function wireCircleInvites(root) {
  root.querySelectorAll("[data-circle-invite]").forEach((card) => {
    const id = card.dataset.circleInvite;
    const answer = async (accept, btn) => {
      btn.disabled = true;
      try {
        const r = await api("family/answer", { id, accept });
        await refreshMe();
        if (accept) { buzz(); party(); toast(`You're in ${r.group?.name || "the circle"}`); } else toast("Okay, you're not joining.");
        render();
      } catch (e) { const err = $(".err", card); err.textContent = e.message; err.hidden = false; btn.disabled = false; }
    };
    $("[data-ci-yes]", card).onclick = (e) => answer(true, e.currentTarget);
    $("[data-ci-no]", card).onclick = (e) => answer(false, e.currentTarget);
  });
}

export function hhInviteCards() {
  return (state.me?.householdInvites || []).map((r) => `<div class="starter slide hh-invite" data-hh-invite="${esc(r.id)}">
    <div class="hh-invite-top">${tileAvatar(r.label, `hhinv:${r.id}`, undefined, r.people.map((p) => p.id))}<div><strong>${r.fresh ? `${esc(r.by)} wants to make ${esc(r.label)} a household` : `${esc(r.by)} wants to add you to ${esc(r.label === `${r.by}'s household` ? "their household" : r.label)}`}</strong>
      <p>You'd share gift budgets and see what each other buys for everyone outside it. Ideas, and gifts for each other, stay private.</p></div></div>
    <div class="err" hidden></div>
    <div class="actions" style="margin:0"><button class="btn quiet" type="button" data-hh-no>No thanks</button><button class="btn primary" type="button" data-hh-yes>Join</button></div></div>`).join("");
}
export function wireHhInvites(root, after = () => render()) {
  root.querySelectorAll("[data-hh-invite]").forEach((card) => {
    const id = card.dataset.hhInvite;
    const answer = async (accept, btn) => {
      btn.disabled = true;
      try {
        const r = await api("household/answer", { id, accept });
        await refreshMe();
        if (accept) {
          buzz(); party();
          // Your budgets for people outside it moved in, except where the household already had one.
          if (r.kept?.length) setTimeout(() => toast(`Your household already had a budget for ${peopleNames(r.kept)}, so that one stays.`), 900);
        } else toast("Okay, you're not in their household.");
        after();
      } catch (e) { const err = $(".err", card); err.textContent = e.message; err.hidden = false; btn.disabled = false; }
    };
    $("[data-hh-yes]", card).onclick = (e) => answer(true, e.currentTarget);
    $("[data-hh-no]", card).onclick = (e) => answer(false, e.currentTarget);
  });
}
// People asked to join household `hhId` (null: yours, including "start one with me") who haven't answered yet.
export const hhAsks = (hhId) => (state.me?.householdAsks || []).filter((a) => (hhId ? a.householdId === hhId : !a.householdId || a.householdId === state.me.household?.id));
export function hhAskRows(hhId) {
  const asks = hhAsks(hhId);
  return asks.map((a) => `<div class="hh-row hh-asked">${avatar(a.name, a.memberId)}<strong>${esc(a.name)}<small>Asked to join</small></strong>
    ${hhActs(`<button class="btn small quiet" type="button" data-hh-unask="${esc(a.id)}">Take back</button>`)}</div>`).join("");
}
export function wireHhAsks(root, reload) {
  root.querySelectorAll("[data-hh-unask]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api("household/uninvite", { id: b.dataset.hhUnask }); reload("Request taken back"); } catch (e) { oops(e.message); b.disabled = false; }
  }));
}
// After household/add or household/create: what to say.
// Join a circle while signed in. If someone there already set up a list that looks like you, ask first: "That's me"
// nudges whoever set it up to send your own link (returns null, nothing joined); "Not me" joins as you.
export async function joinCircle(code) {
  try { return await api("family/join", { code }); }
  catch (e) {
    const w = e.status === 409 && e.detail?.waiting?.[0];
    if (!w) throw e;
    const pick = await ask(`Is ${w.name}${w.lastName ? ` ${w.lastName}` : ""} you? ${w.by || "Someone"} already made a wish list for ${w.name} in this circle. If that's you, they can send you a link that moves your sign-in to that list, so you don't keep two.`, { yes: "That's me", no: "Cancel", alt: "Not me" });
    if (pick === "alt") return api("family/join", { code, notThem: true });
    if (pick === true) {
      const r = await api("claim/ask", { code, memberId: w.id });
      toast(`We let ${r.by || "the circle's admin"} know. They'll send you ${w.name}'s link.`);
    }
    return null;
  }
}
export const askedMsg = (r, name) => (r?.asked ? (r.again ? `You already asked ${name}` : `Asked ${name}. They'll join once they say yes.`) : null);

// The moment you start (or stop) sharing budgets with someone: who's in your household using the app, compared
// with last time on this device. The first look on a device just remembers, so nobody gets a sheet out of nowhere.
const HH_MATES_KEY = "hints-hh-mates";
export function noteHouseholdChange() {
  const me = state.me;
  if (!me) return;
  const mates = (me.household?.members || []).filter((m) => m.usesApp && m.id !== me.id);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(HH_MATES_KEY) || "null"); } catch { saved = null; }
  try { localStorage.setItem(HH_MATES_KEY, JSON.stringify({ me: me.id, ids: mates.map((m) => m.id) })); } catch {}
  if (!saved || saved.me !== me.id) return;
  const was = new Set(saved.ids || []);
  const added = mates.filter((m) => !was.has(m.id));
  const gone = was.size && !mates.length;
  if (added.length) setTimeout(() => sharingSheet(mates.map((m) => m.name)), 600);
  else if (gone) setTimeout(() => toast("You no longer share gift budgets with anyone. Your budgets are just yours now."), 600);
}
function sharingSheet(names) {
  if (sheet.open) return;
  const who = peopleNames(names);
  openSheet(html`<h3>${names.length > 1 ? `You, ${who}` : `You and ${who}`} plan gifts together</h3>
    <div class="share-split">
      <div><div class="label">Shared with ${who}</div><ul><li>Budgets for everyone outside your household</li><li>What each of you bought them</li><li>Where it's hidden and how it's going</li></ul></div>
      <div><div class="label">Just yours</div><ul><li>Your gift ideas</li><li>Gifts and budgets for each other</li></ul></div>
    </div>
    <p class="subtle">The people you shop for never see any of it.</p>
    <button class="btn primary wide" type="button" id="shareOk" style="margin-top:8px">Got it</button>`, (el) => { $("#shareOk", el).onclick = () => closeSheet(); });
}

// Settings > Household. Optional: people who live or gift together. Turning a circle on puts the
// whole household in it, including people added later.
// hhInviteCards(), hhAskRows(), photoRowHtml(), swRow() and tip() return escaped strings, so they go in raw().
function householdCard() {
  const hh = state.me.household;
  if (!hh) return html`${raw(hhInviteCards())}${raw(hhAskRows(null))}<button class="btn wide" type="button" id="hhAdd" style=${hhAsks(null).length ? "margin-top:8px" : nothing}>${raw(PLUS)} Add someone to your household</button>`;
  const auto = householdAuto(hh.members.map((m) => m.name));
  return html`<div id="hhPhoto">${raw(photoRowHtml(hh.label, `h:${hh.id}`))}</div>
    <h4 style="margin-top:14px">${hh.label}</h4>
    <div style="margin-top:6px">${hh.members.map((m) => {
      const me = m.id === state.me.id;
      return html`<div class="hh-row">${raw(avatar(m.name, m.id))}<strong>${m.name}${me ? html` <small>(you)</small>` : nothing}</strong>
      ${!me ? html`<span class="hh-acts">${m.hasPin ? html`<button class="btn small quiet" type="button" data-clear-pin=${m.id}>Clear PIN</button>` : nothing}
      <button class="btn small quiet danger" type="button" data-hh-out=${m.id}>Remove</button></span>` : nothing}</div>`;
    })}${raw(hhAskRows(hh.id))}</div>
    <button class="btn wide" type="button" id="hhAdd" style="margin-top:8px">${raw(PLUS)} Add someone</button>
    <button class="btn wide quiet" type="button" data-open-hh=${hh.id} style="margin-top:8px">${raw(DI("paw", 18))} Household page and pets</button>
    <hr class="set-div">
    <form id="hhNameForm" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Household name <em style="font-weight:600;color:var(--muted)">(optional)</em></span>
        <input class="input" name="name" maxlength="40" value=${hh.name || ""} placeholder=${auto}></label>
      <button class="btn wide" type="submit">Save name</button>
    </form>
    <hr class="set-div">
    <h4>Bring the whole household${raw(tip("On: everyone in your household is in that circle, including people you add later."))}</h4>
    ${state.groups.map((g, i) => raw(swRow(`hhc${i}`, g.name, "", hh.circles.includes(g.id)).replace('type="button"', `type="button" data-hh-circle="${esc(g.id)}"`)))}
    <hr class="set-div">
    <button class="btn wide quiet danger" type="button" id="hhLeave">Leave household</button>`;
}

function wireHousehold(v, reload) {
  const hh = state.me.household;
  wireHhInvites(v, () => reload());
  wireHhAsks(v, reload);
  v.querySelectorAll("[data-open-hh]").forEach((b) => (b.onclick = () => openHousehold(b.dataset.openHh)));
  if (hh) wirePhotoRow($("#hhPhoto", v), async (photo) => { await api("household/photo", { photo }); reload(photo ? "Photo saved" : "Photo removed"); });
  $("#hhAdd", v)?.addEventListener("click", () => {
    const mine = new Set((hh?.members || []).map((m) => m.id));
    const ppl = others().filter((m) => !mine.has(m.id));
    const free = ppl.filter((m) => !m.householdId);
    const taken = ppl.filter((m) => m.householdId);
    openSheet(html`<h3>Add to your household</h3>
      <p class="subtle">${hh?.circles.length ? `They'll join ${hh.circles.map(groupName).join(", ")} with your household.` : ""}</p>
      <div class="err" hidden></div>
      ${free.length ? free.map((m) => html`<button class="pick-person" type="button" data-hh-in=${m.id}>${raw(avatar(m.name, m.id))}<span>${m.name}</span></button>`)
        : html`<p class="subtle">Nobody to add yet. Invite them to a circle first.</p>`}
      ${taken.length ? html`<p class="subtle" style="margin-top:16px">Already in a household</p>${taken.map((m) => html`<button class="pick-person" type="button" disabled>${raw(avatar(m.name, m.id))}<span>${m.name}<small>${householdLabel(m.householdId)}</small></span></button>`)}` : nothing}`,
    (el) => el.querySelectorAll("[data-hh-in]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { const r = await api("household/add", { memberId: b.dataset.hhIn }); buzz(); reload(askedMsg(r, personName(b.dataset.hhIn)) || `Added ${personName(b.dataset.hhIn)} to your household`); }
      catch (e) { const err = $(".err", el); err.textContent = e.message; err.hidden = false; b.disabled = false; }
    })));
  });
  if (!hh) return;
  wireClearPin(v, reload);
  v.querySelectorAll("[data-hh-out]").forEach((b) => (b.onclick = async () => {
    const name = hh.members.find((m) => m.id === b.dataset.hhOut)?.name || "them";
    if (!(await ask(`Take ${name} out of your household? They'll leave any circle they were only in through it.`, { yes: "Take out", danger: true }))) return;
    try { await api("household/remove", { memberId: b.dataset.hhOut }); reload(`${name} is out of your household`); } catch (e) { oops(e.message); }
  }));
  wireForm($("#hhNameForm", v), async ({ name }) => { await api("household/rename", { name }); reload("Household name saved"); });
  v.querySelectorAll("[data-hh-circle]").forEach((b) => (b.onclick = async () => {
    const on = b.getAttribute("aria-checked") !== "true";
    const g = groupName(b.dataset.hhCircle);
    if (!on && !(await ask(`Take your household out of ${g}? Anyone who's only in ${g} through your household will leave it.`, { yes: "Take out", danger: true }))) return;
    b.disabled = true;
    try {
      const res = await api("household/circle", { groupId: b.dataset.hhCircle, on });
      buzz();
      // In a circle you don't run, the admin lets them in (they wait under Waiting to join).
      reload(res?.asked?.length ? `Asked ${g}'s admin to let ${res.asked.join(" and ")} in` : on ? `Your household is in ${g}` : `Your household is out of ${g}`);
    }
    catch (e) { oops(e.message); b.disabled = false; }
  }));
  $("#hhLeave", v).onclick = async () => {
    if (!(await ask("Leave your household? You'll leave any circle you were only in through it. Your list stays the same.", { yes: "Leave", danger: true }))) return;
    try { await api("household/remove", { memberId: state.me.id }); reload("You left your household"); } catch (e) { oops(e.message); }
  };
}

