// Signed-out screens: the landing page, invite and join flow, sign-in and PINs, the welcome tour and the install nudge.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- welcome / join ----------
// Invite links: /join/CODE?from=memberId (older links: /?code=CODE). The path stays until you've joined,
// so a refresh keeps the invite. Personal invites add &hi=TOKEN: that link signs one person in as themselves.
import { $, DI, LOCK } from "./base.js";
import { html, nothing, raw, show as showTpl } from "./view.js";
import { AV_COLORS, BACK, CACHE_KEY, CHECK, CHEV, CONFETTI, GIFTBOX, PLUS, STAR, api, ask, avatar, buzz, closeSheet, createPasskey, esc, everyone, group, hash, heroTitle, initial, nameFields, notePhotos, oops, openSheet, passkeyBtn, passkeyOk, passkeySignIn, pinField, plural, reduceMotion, render, setHero, setTab, setToken, sheet, state, tile, tip, toast, wireForm } from "./core.js";
import { LINK_I } from "./my-list.js";
import { COPY, inviteCard, wireInviteCard } from "./circles.js";
import { bdayPick } from "./profile.js";
import { enablePush, joinCircle, pushSupported } from "./settings.js";
function readInvite() {
  const m = location.pathname.match(/^\/join\/([A-Za-z0-9]+)/);
  const q = new URLSearchParams(location.search);
  const code = (m?.[1] || q.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const hi = (q.get("hi") || "").replace(/[^A-Za-z0-9]/g, "");
  return code || hi ? { code, from: q.get("from") || "", hi } : null;
}
export let invite = readInvite();
// Your own sign-in link. No circle code in it, so it works for people who aren't in a circle yet.
export const myLinkUrl = (token) => `${location.origin}/?hi=${encodeURIComponent(token)}`;
// What someone pasted into "Already on Hints?": a sign-in link, an invite link, or a bare code.
export function readPasted(value) {
  const v = String(value || "").trim();
  const hi = v.match(/[?&]hi=([A-Za-z0-9]+)/)?.[1] || "";
  const code = (v.match(/\/join\/([A-Za-z0-9]+)/)?.[1] || (/^[A-Za-z0-9 -]{3,12}$/.test(v) ? v : "")).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return { hi, code };
}
async function useCodeOrLink(value) {
  const { hi, code } = readPasted(value);
  if (hi) { invite = { code, from: "", hi }; return renderWelcome("claim"); }
  if (!code) throw new Error("That doesn't look like an invite code or a Hints link.");
  const res = await api("lookup", { code });
  renderWelcome("who", { code, ...res });
}

const ENVELOPE = `<svg viewBox="0 0 150 118" aria-hidden="true">
  <defs><clipPath id="envClip"><rect x="0" y="-120" width="150" height="234"/></clipPath></defs>
  <rect class="back-p" x="5" y="40" width="140" height="74" rx="10"/>
  <path class="flap" d="M5 46 L75 92 L145 46 Z" stroke-linejoin="round"/>
  <g clip-path="url(#envClip)"><g class="letter-wrap">
    <rect class="letter" x="22" y="30" width="106" height="78" rx="8"/>
    <rect class="letter-b" x="60" y="52" width="30" height="22" rx="3"/><rect class="letter-b" x="56" y="45" width="38" height="8" rx="2.5"/>
    <rect class="letter" x="73" y="45" width="4" height="29"/>
    <path class="letter-g" d="M75 45c-3-7-12-9-12-4 0 3 6 4 12 4zM75 45c3-7 12-9 12-4 0 3-6 4-12 4z"/>
    <rect class="letter-b" x="46" y="84" width="58" height="5" rx="2.5" opacity=".25"/><rect class="letter-b" x="56" y="94" width="38" height="5" rx="2.5" opacity=".18"/>
  </g></g>
  <path class="front-p" d="M5 50 L75 88 L145 50 V104 a10 10 0 0 1 -10 10 H15 a10 10 0 0 1 -10 -10 Z"/>
</svg>`;
const envelope = (sad) => `<div class="env${sad ? " sad" : ""}">${ENVELOPE}${sad || reduceMotion() ? "" : `<span class="bits">${CONFETTI}</span>`}</div>`;

// Overlapping avatars of who's already in the family. `you` adds a dashed "you" bubble on the end.
function avatarStack(members, you) {
  notePhotos(members);
  const shown = members.slice(0, 5);
  const extra = members.length - shown.length;
  const delayed = (h, s) => h.replace('style="', `style="animation-delay:${s}s;`);
  return `<div class="avs">${shown.map((m, i) => delayed(avatar(m.name, m.id), 0.9 + i * 0.09)).join("")}${extra > 0 ? `<span class="avatar more" style="animation-delay:${0.9 + shown.length * 0.09}s" aria-hidden="true">+${extra}</span>` : ""}${you
    ? `<span class="avatar you" style="background:var(--panel);color:var(--muted);animation-delay:${1 + shown.length * 0.09}s" aria-hidden="true">?</span>` : ""}</div>`;
}
function whoIsHere(members) {
  const n = members.map((m) => html`<strong>${m.name}</strong>`);
  if (!n.length) return "Be the first one here.";
  if (n.length === 1) return html`${n[0]} is already here.`;
  if (n.length === 2) return html`${n[0]} and ${n[1]} are already here.`;
  return html`${n[0]}, ${n[1]} and ${plural(n.length - 2, "other", "others")} are already here.`;
}
const PERK_GIFT = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>';
const PERK_EYE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const perks = () => `<div class="perks">
  <div class="perk slide" style="animation-delay:1.3s"><span class="pi" style="background:var(--t0);color:var(--t0-ink)">${PERK_GIFT}</span><span>Make your wish list<small>Paste a link from any store or app, or just type a name</small></span></div>
  <div class="perk slide" style="animation-delay:1.4s"><span class="pi" style="background:var(--t3);color:var(--t3-ink)">${PERK_EYE}</span><span>See what everyone's hoping for<small>And quietly mark what you're getting</small></span></div>
  <div class="perk slide" style="animation-delay:1.5s"><span class="pi" style="background:var(--t1);color:var(--t1-ink)">${LOCK.replace(/width="14" height="14"/, 'width="22" height="22"')}</span><span>Gifts stay a surprise<small>You never see what's been bought for you</small></span></div>
</div>`;

export async function renderWelcome(step = "code", info = {}) {
  const v = $("#view");
  $("#hero").classList.toggle("tall", step === "invite" || step === "badInvite");
  const backBtn = `<button class="back" type="button" id="backBtn">${BACK} Back</button>`;

  // A personal invite: someone set up this person's list already. One tap and it's theirs.
  if (step === "claim") {
    setHero(heroTitle("Hints", "You're invited"));
    v.innerHTML = '<div class="loading">Opening your invite...</div>';
    let res;
    try { res = await api("claim/lookup", { token: invite.hi }); }
    catch (e) { invite.hi = ""; oops(e.message); return renderWelcome(invite.code ? "invite" : "code"); }
    const circle = res.circles[0];
    if (res.returning) {
      // Their own sign-in link, used again (a new phone): sign in, with their PIN if they set one.
      setHero(heroTitle("Hints", `Welcome back, ${res.name}!`));
      showTpl(v, html`<form class="card slide" id="backForm" autocomplete="off">
        <div class="err" hidden></div>
        <p class="lead" style="margin-top:0">This is your personal link. ${res.pin ? "Enter your PIN to sign in on this device." : "Pick a PIN to sign in on this device."}</p>
        ${res.pin ? html`<label class="field"><span>Your PIN</span><input class="input" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" required style="text-align:center;letter-spacing:.4em;font-size:22px"></label>` : raw(pinField())}
        <button class="btn primary wide" type="submit">Sign in as ${res.name}</button>
        <p style="text-align:center;margin:12px 0 0"><button class="btn quiet" type="button" id="notMe">Not ${res.name}?</button></p>
      </form>`);
      setTimeout(() => $("#backForm").elements.pin.focus(), 300);
      wireForm($("#backForm"), async (d) => finishJoin(await api("invite/claim", { token: invite.hi, pin: d.pin })));
      $("#notMe").onclick = () => { invite.hi = ""; renderWelcome(invite.code ? "invite" : "code"); };
      return;
    }
    setHero(envelope() + heroTitle(res.by ? `${res.by} invited you` : "You're invited", `Hi ${res.name}!`));
    showTpl(v, html`
      <p class="lead" style="text-align:center">${res.by ? `${res.by} set up` : "Someone set up"} your wish list${circle ? html` in <strong>${circle}</strong>` : nothing}.${res.wishes ? ` It already has ${plural(res.wishes, "wish", "wishes")} on it.` : ""} Pick a PIN and it's yours.</p>
      ${raw(perks())}
      <form class="card slide" id="claimForm" autocomplete="off" style="animation-delay:1.65s">
        <div class="err" hidden></div>
        ${raw(pinField())}
        <button class="add big shine" type="submit">I'm ${res.name}, let's go</button>
      </form>
      <p style="text-align:center;margin-top:14px"><button class="btn quiet" type="button" id="notMe">Not ${res.name}?</button></p>`);
    wireForm($("#claimForm"), async ({ pin }) => finishJoin(await api("invite/claim", { token: invite.hi, pin }), { joined: circle || "" }));
    $("#notMe").onclick = () => { invite.hi = ""; renderWelcome(invite.code ? "invite" : "code"); };
    return;
  }

  // Opened an invite link: the envelope, the family, one big Join button.
  if (step === "invite") {
    if (!invite?.code) return renderLanding();
    setHero(heroTitle("Hints", "You're invited"));
    v.innerHTML = '<div class="loading">Opening your invite...</div>';
    let res;
    try { res = await api("lookup", { code: invite.code, from: invite.from }); }
    catch (e) { return renderWelcome(e.status === 404 || e.status === 400 ? "badInvite" : "code", { message: e.message }); }
    info = { code: invite.code, ...res };
    setHero(envelope() + heroTitle(res.inviter ? `${res.inviter} invited you to` : "You're invited to", res.group.name));
    showTpl(v, html`
      ${raw(avatarStack(res.members, true))}
      <p class="avs-cap">${whoIsHere(res.members)}</p>
      ${raw(perks())}
      <button class="add big shine slide" style="animation-delay:1.65s" type="button" id="joinBtn">Join ${res.group.name}</button>
      <p style="text-align:center;margin-top:14px"><button class="btn quiet" type="button" id="otherCode">Different circle? Enter a code</button></p>`);
    $("#joinBtn").onclick = () => renderWelcome("who", info);
    $("#otherCode").onclick = () => { invite = null; renderWelcome("code"); };
    return;
  }

  // No invite at all: someone found Hints on their own. Sell it, then make starting a circle the obvious next step.
  if (step === "code") return renderLanding();

  // The link didn't match a family (old, mistyped, or the family was renamed). Offer the code box.
  if (step === "badInvite") {
    const bad = true;
    setHero(bad ? envelope(true) + heroTitle("Hmm", "That invite didn't work")
      : `<img class="welcome-logo" src="/icons/icon.svg" alt="">${heroTitle("", "Welcome to Hints")}`);
    showTpl(v, html`
      <p class="lead">${bad ? "The link may be old or cut off. Ask whoever sent it for the invite code and type it here."
        : "Make your own wish list, see what everyone else would love, and quietly mark what you're getting them."}</p>
      <form class="card" id="codeForm" autocomplete="off">
        <div class="err" hidden></div>
        <label class="field"><span>Enter your invite code</span>
          <input class="input code-in" name="code" maxlength="8" value=${bad ? "" : invite?.code || ""} placeholder="ABC234" autocapitalize="characters" required></label>
        <button class="btn primary wide" type="submit">Continue</button>
      </form>
      ${bad ? nothing : raw(passkeyBtn())}
      <p style="text-align:center;margin-top:18px;color:var(--muted)">No code yet?<br><button class="btn quiet" type="button" id="soloBtn">Just make my own list</button>
        <br><button class="btn quiet" type="button" id="startBtn">Start a new circle</button>
        <br><button class="btn quiet" type="button" id="aboutBtn">What's Hints?</button></p>`);
    $("#aboutBtn").onclick = () => renderLanding();
    wireForm($("#codeForm"), async ({ code }) => useCodeOrLink(code));
    $("#passkeyIn")?.addEventListener("click", passkeySignIn);
    $("#startBtn").onclick = () => renderWelcome("start");
    $("#soloBtn").onclick = () => renderWelcome("solo");
    return;
  }

  // Names first, so someone back on a new phone taps their name instead of making a second list; "I'm new" sits below.
  if (step === "who") {
    notePhotos(info.members);
    // Someone set up lists for people before they joined: lead with the names, so nobody makes a second one.
    const waiting = info.members.some((m) => m.waiting);
    const picker = info.members.length ? html`<div class="picker">
        ${info.members.map((m, i) => html`<button class="member slide" style=${`animation-delay:${0.1 + i * 0.05}s`} type="button" data-id=${m.id}>
            ${raw(avatar(m.name, m.id))}
            <span class="who"><strong>${m.name}${m.lastInitial ? ` ${m.lastInitial}.` : ""}${m.household ? html`<span class="dupe-tag">${m.household}</span>` : nothing}</strong>${m.waiting ? html`<small>Ready for you${m.by ? `, set up by ${m.by}` : ""}</small>` : m.hasPin ? html`<small>${raw(LOCK)} PIN protected</small>` : nothing}</span>${raw(CHEV)}
          </button>`)}
      </div>` : null;
    setHero(backBtn + heroTitle(info.group.name, picker ? "Find your name" : "Are you new here?"));
    showTpl(v, picker
      ? html`<p class="lead" style="margin-top:0">${waiting ? "Tap your name to get started." : "Been here before? Tap your name."}</p>${picker}
        <div class="or">${waiting ? "Not on the list?" : "New here?"}</div><button class="add slide" type="button" id="newBtn">${raw(PLUS)} I'm new, add me</button>`
      : html`<button class="add big shine slide" type="button" id="newBtn">${raw(PLUS)} Yes, add me</button>`);
    $("#backBtn").onclick = () => renderWelcome(invite ? "invite" : "code");
    $("#newBtn").onclick = () => renderWelcome("new", info);
    v.querySelectorAll("[data-id]").forEach((b) => (b.onclick = async () => {
      const m = info.members.find((x) => x.id === b.dataset.id);
      // Newer circles don't hand set-up lists over from the circle link (the admin sends a personal link). The server
      // says so and nudges the admin.
      if (m.waiting && info.group.linkClaims === false) {
        try { return finishJoin(await api("join", { code: info.code, memberId: m.id }), { returning: true }); }
        catch (e) { return renderWelcome("elsewhere", { ...info, member: m, message: e.message }); }
      }
      if (m.waiting) return renderWelcome("mine", { ...info, member: m });
      if (m.hasPin) return renderWelcome("pin", { ...info, member: m });
      // No PIN yet: the server says whether they can pick one here (428) or are signed in somewhere else (423).
      try { finishJoin(await api("join", { code: info.code, memberId: m.id }), { returning: true }); }
      catch (e) {
        if (e.status === 428) return renderWelcome("firstpin", { ...info, member: m });
        if (e.status === 423) return renderWelcome("elsewhere", { ...info, member: m, message: e.message });
        oops(e.message);
      }
    }));
    return;
  }

  // A list someone set up for you, picked from the circle link: confirm it's you, then it's yours.
  if (step === "mine") {
    const m = info.member;
    setHero(backBtn + envelope() + heroTitle(info.group.name, `Hi ${m.name}!`));
    showTpl(v, html`
      <p class="lead" style="text-align:center">${m.by ? `${m.by} set up` : "Someone set up"} your wish list. Pick a PIN and it's yours. The PIN makes sure only you can sign in as you.</p>
      ${raw(perks())}
      <form class="card slide" id="mineForm" autocomplete="off">
        <div class="err" hidden></div>
        ${raw(pinField())}
        <button class="add big shine" type="submit">I'm ${m.name}, let's go</button>
      </form>
      <p style="text-align:center;margin-top:14px"><button class="btn quiet" type="button" id="notMine">Not ${m.name}?</button></p>`);
    $("#backBtn").onclick = () => renderWelcome("who", info);
    $("#notMine").onclick = () => renderWelcome("who", info);
    wireForm($("#mineForm"), async ({ pin }) => finishJoin(await api("join", { code: info.code, memberId: m.id, pin }), { joined: info.group.name }));
    return;
  }

  // Someone with no PIN yet who isn't signed in anywhere (or whose PIN was cleared): they pick one now.
  if (step === "firstpin") {
    const m = info.member;
    setHero(backBtn + heroTitle(info.group.name, `Hi ${m.name}`));
    showTpl(v, html`
      <form class="card slide" id="firstPinForm" autocomplete="off">
        <div class="err" hidden></div>
        <p class="lead" style="margin-top:0">Hints asks everyone for a 4-digit PIN now, so nobody else can sign in as you and peek at your surprises.</p>
        ${raw(pinField())}
        <button class="btn primary wide" type="submit">Sign in as ${m.name}</button>
        <p style="text-align:center;margin:12px 0 0"><button class="btn quiet" type="button" id="notMine">Not ${m.name}?</button></p>
      </form>`);
    setTimeout(() => $("#firstPinForm").elements.pin.focus(), 300);
    $("#backBtn").onclick = $("#notMine").onclick = () => renderWelcome("who", info);
    wireForm($("#firstPinForm"), async ({ pin }) => finishJoin(await api("join", { code: info.code, memberId: m.id, pin }), { returning: true }));
    return;
  }

  // No PIN, but already signed in on another device: they set a PIN there first.
  if (step === "elsewhere") {
    const m = info.member;
    setHero(backBtn + heroTitle(info.group.name, `Hi ${m.name}`));
    showTpl(v, html`<div class="card slide">
        <p class="lead" style="margin-top:0">${info.message}</p>
        <p class="subtle">Not ${m.name}? Go back and tap your own name, or add yourself.</p>
        <button class="btn primary wide" type="button" id="elseBack">Back</button>
      </div>`);
    $("#backBtn").onclick = $("#elseBack").onclick = () => renderWelcome("who", info);
    return;
  }

  if (step === "pin") {
    setHero(backBtn + heroTitle("Enter your PIN", `Hi ${info.member.name}`));
    showTpl(v, html`
      <form class="card" id="pinForm" autocomplete="off">
        <div class="err" hidden></div>
        <label class="field"><span>PIN</span>
          <input class="input pin-in" name="pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" required autofocus></label>
        <button class="btn primary wide" type="submit">Sign in</button>
        <button class="btn quiet wide" type="button" id="forgotPin" style="margin-top:8px">Forgot your PIN?</button>
        <p class="subtle" id="forgotHelp" hidden style="margin-top:10px">Still signed in on another phone? Open Settings there and set a new PIN. If not, ask someone in your household${info.group.admin && info.group.admin !== info.member.name ? ` or ${info.group.admin} (the circle's admin)` : " or your circle's admin"} to clear it. It's next to your name in Manage on the Circles tab, or in Settings &gt; Household. Then come back here and tap your name.</p>
      </form>`);
    $("#forgotPin").onclick = (e) => { e.currentTarget.hidden = true; $("#forgotHelp").hidden = false; };
    $("#backBtn").onclick = () => renderWelcome("who", info);
    wireForm($("#pinForm"), async ({ pin }) => finishJoin(await api("join", { code: info.code, memberId: info.member.id, pin }), { returning: true }));
    return;
  }

  // Just you, no circle: a name and a PIN, and your list is ready. Circles can come later.
  if (step === "solo") {
    setHero(backBtn + heroTitle("Free, and takes a minute", "Start your list"));
    showTpl(v, html`
      <p class="lead" style="margin-top:0">Add what you'd love, then send one link to anyone. When you're ready, bring your people into a circle.</p>
      <form class="card slide" id="soloForm" autocomplete="off">
        <div class="err" hidden></div>
        <div class="name-preview" id="namePrev">${raw(avatar("?", "new", true))}</div>
        ${raw(nameFields("Your"))}
        ${raw(pinField())}
        <button class="btn primary wide" type="submit">Make my list</button>
        <p class="hint" style="text-align:center;margin:10px 0 0"><a href="/privacy" target="_blank" rel="noopener">How Hints keeps your info private</a></p>
      </form>`);
    const nameIn = $("#soloForm").elements.name;
    let last = "?";
    nameIn.addEventListener("input", () => {
      const ch = initial(nameIn.value.trim() || "?");
      if (ch === last) return;
      last = ch;
      $("#namePrev").innerHTML = avatar(ch, nameIn.value.trim() || "new", true).replace('class="avatar big"', 'class="avatar big bump"');
    });
    $("#backBtn").onclick = () => renderWelcome("code");
    wireForm($("#soloForm"), async (d) => {
      const res = await api("start", { name: d.name, lastName: d.lastName, pin: d.pin });
      finishJoin(res, { solo: true, link: res.link || "" });
    });
    return;
  }

  // Your name (with your avatar updating as you type) and a PIN.
  if (step === "new" || step === "start") {
    const starting = step === "start";
    setHero(backBtn + heroTitle(starting ? "Free, and takes a minute" : `Join ${info.group.name}`, starting ? "Start a new circle" : "Nice to meet you"));
    showTpl(v, html`
      ${starting ? html`<p class="lead" style="margin-top:0">A circle is the group you swap gifts with: your family, your friends, your book club. Name it, add your name, and you'll get one link to send everyone.</p>` : nothing}
      <form class="card slide" id="newForm" autocomplete="off">
        <div class="err" hidden></div>
        <div class="name-preview" id="namePrev">${raw(avatar("?", "new", true))}</div>
        ${starting ? nothing : html`<p class="hint" style="margin-top:0">Already on Hints?${raw(tip("Sign in as yourself, then join this circle from Settings. That way you keep one list."))}</p>`}
        ${starting ? html`<label class="field"><span>Circle name</span><input class="input" name="groupName" maxlength="60" placeholder="Family, Book club, Roommates" required></label>` : nothing}
        ${raw(nameFields("Your"))}
        <p class="hint" style="margin-top:-4px">Only needed if someone here has the same first name.</p>
        ${raw(pinField())}
        ${!starting && info.group.askToJoin ? html`<p class="hint">${info.group.admin || "The circle's admin"} lets new people in, so you'll see everyone's lists once they say yes.</p>` : nothing}
        <button class="btn primary wide" type="submit">${starting ? "Create circle" : info.group.askToJoin ? "Ask to join" : `Join ${info.group.name}`}</button>
        <p class="hint" style="text-align:center;margin:10px 0 0"><a href="/privacy" target="_blank" rel="noopener">How Hints keeps your info private</a></p>
      </form>`);
    const nameIn = $("#newForm").elements.name;
    let last = "?";
    nameIn.addEventListener("input", () => {
      const ch = initial(nameIn.value.trim() || "?");
      if (ch === last) return;
      last = ch;
      $("#namePrev").innerHTML = avatar(ch, nameIn.value.trim() || "new", true).replace('class="avatar big"', 'class="avatar big bump"');
    });
    if (!starting) setTimeout(() => nameIn.focus(), 350);
    $("#backBtn").onclick = () => (starting ? renderWelcome(invite ? "invite" : "code") : renderWelcome("who", info));
    wireForm($("#newForm"), async (d) => {
      if (starting) finishJoin(await api("start", d), { started: d.groupName.trim() });
      else {
        const send = { code: info.code, name: d.name, lastName: d.lastName, pin: d.pin };
        try { finishJoin(await api("join", send), { joined: info.group.name }); }
        catch (e) {
          // Someone already set up a list with a name like this one: ask before making a second, empty account.
          if (e.status === 409 && e.detail?.waiting?.length) return renderWelcome("isyou", { ...info, waiting: e.detail.waiting, send });
          throw e;
        }
      }
    });
  }

  // "Is this you?" A list someone set up looks like the name just typed. That's me: whoever set it up gets a nudge to
  // send their own link (or, in older circles, they take it over right here). Not me: join as someone new.
  if (step === "isyou") {
    const w = info.waiting[0];
    const full = `${w.name}${w.lastName ? ` ${w.lastName}` : ""}`;
    setHero(backBtn + heroTitle(info.group.name, "Is this you?"));
    showTpl(v, html`<div class="card slide">
        <div class="err" hidden></div>
        <div class="member" style="pointer-events:none">${raw(avatar(w.name, w.id))}<span class="who"><strong>${full}</strong><small>Ready for you${w.by ? `, set up by ${w.by}` : ""}</small></span></div>
        <p class="lead">${w.by || "Someone"} already made a wish list for ${w.name}. If that's you, use it so you don't end up with two lists.</p>
        <button class="btn primary wide" type="button" id="isMe">That's me</button>
        <button class="btn quiet wide" type="button" id="notMe" style="margin-top:8px">No, I'm someone else</button>
      </div>`);
    const err = (e) => { const el = $(".err", v); el.textContent = e.message; el.hidden = false; };
    $("#backBtn").onclick = () => renderWelcome("new", info);
    $("#isMe").onclick = async () => {
      if (info.group.linkClaims !== false) return renderWelcome("mine", { ...info, member: w });
      try {
        const r = await api("claim/ask", { code: info.code, memberId: w.id });
        renderWelcome("elsewhere", { ...info, member: w, message: `We let ${r.by || "the circle's admin"} know. They'll send you your own link, and it opens your list with everything already on it.` });
      } catch (e) { err(e); }
    };
    $("#notMe").onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { finishJoin(await api("join", { ...info.send, notThem: true }), { joined: info.group.name }); }
      catch (x) { e.currentTarget.disabled = false; err(x); }
    };
    return;
  }
}

// The front door for someone with no invite: what Hints is, why it's nicer than the group text, and how to start.
// Invite links skip this and open straight to their circle.
const L_ICON = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const L_CHECK = L_ICON('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>');
const L_CHAT = L_ICON('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>');
const L_BELL = L_ICON('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>');
const L_HOME = L_ICON('<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>');

function renderLanding() {
  const v = $("#view");
  invite = null;
  $("#hero").classList.add("tall");
  setHero(`<img class="welcome-logo" src="/icons/icon.svg" alt="" style="margin-inline:auto">${heroTitle("Hints", "A little list of things you'd love")}
    <p class="hero-sub land-sub">Everyone shares what they'd love. Nobody sees what's been bought for them.</p>`);
  const feat = (bg, icon, title, text, i) => `<div class="perk slide" style="animation-delay:${0.15 + i * 0.06}s"><span class="pi" style="background:var(--${bg});color:var(--${bg}-ink)">${icon}</span><span>${title}<small>${text}</small></span></div>`;
  const start = (id, label) => `<button class="add big shine" type="button" id="${id}">${PLUS} ${label}</button>`;
  v.innerHTML = `<div class="landing">
    <div class="demo slide" aria-hidden="true">
      <div class="demo-card">
        <div class="demo-head">${avatar("Mom", "demo-mom")}<span><strong>Mom's wish list</strong><small>4 wishes</small></span></div>
        <div class="demo-item"><span class="demo-thumb" style="background:var(--t2)">${DI("scarf", 24)}</span><span class="demo-t">Cashmere scarf<small>$68 · Nordstrom</small></span><span class="demo-star">★</span></div>
        <div class="demo-item got"><span class="demo-thumb" style="background:var(--t1)">${DI("book", 24)}</span><span class="demo-t">Book club pick<small>$18 · Bookshop</small></span><span class="demo-tag">${PERK_GIFT.replace(/width="22" height="22"/, 'width="14" height="14"')} You're getting this</span></div>
        <div class="demo-item"><span class="demo-thumb" style="background:var(--t3)">${DI("candle", 24)}</span><span class="demo-t">Fig candle<small>$32</small></span></div>
      </div>
      <div class="demo-note">${EYE_OFF} Mom never sees who's getting what</div>
    </div>

    <div class="land-cta">
      ${start("startTop", "Start your list")}
      <p class="land-fine">Free, no ads, nothing to download. Takes about a minute. <a href="/privacy">Privacy</a></p>
      <p class="land-fine" style="margin-top:4px"><button class="linkbtn" type="button" id="circleTop">Or start a circle with your people</button></p>
    </div>

    <h2 class="land-h">Shop as a household</h2>
    <div class="hh-demo slide">
      <div class="hh-demo-head">${avatar("Sam", "demo-sam", "xs")}${avatar("Jordan", "demo-jordan", "xs")}<span><strong>The Garcias</strong><small>Christmas · one budget for all three</small></span><span class="hh-demo-left">$70 left</span></div>
      <div class="hh-demo-bar"><i style="width:44%;background:${AV_COLORS[hash("demo-sam") % AV_COLORS.length]}"></i><i style="width:28%;background:${AV_COLORS[hash("demo-jordan") % AV_COLORS.length]}"></i></div>
      <div class="giver-key"><span><b style="background:${AV_COLORS[hash("demo-sam") % AV_COLORS.length]}"></b>Sam $110</span><span><b style="background:${AV_COLORS[hash("demo-jordan") % AV_COLORS.length]}"></b>Jordan $70</span><span>of $250</span></div>
      <p class="hh-demo-line">${avatar("Jordan", "demo-jordan", "xs")} Jordan got the board game · yesterday</p>
    </div>
    <p class="hh-demo-sub">You and your partner share one budget per family, see what each other bought, and never double up. The people you shop for never see a thing.</p>

    <h2 class="land-h">No more "what do you want this year?" texts</h2>
    <div class="perks land-feats">
      ${feat("t0", PERK_GIFT, "Everyone keeps a wish list", "Paste a link from any store or app and the photo and price fill in for you. Or just type a name.", 0)}
      ${feat("t1", L_CHECK, "No doubles, no spoilers", "Quietly mark what you're getting so nobody buys the same thing. The person never sees it.", 1)}
      ${feat("t2", LOCK.replace(/width="14" height="14"/, 'width="22" height="22"'), "Plan in secret", "Private gift ideas and a budget for each person, hidden from the people you shop for.", 2)}
      ${feat("t3", L_CHAT, "A chat they can't see", "Talk about someone's gifts with the rest of the circle (\"Is she still a size M?\") without tipping them off.", 3)}
      ${feat("t0", L_BELL, "A heads up when it matters", "Get a nudge when someone adds wishes, and before birthdays and holidays.", 4)}
      ${feat("t1", L_HOME, "Room for everyone", "Set up lists for kids and grandparents who'll never download an app, and keep each family together.", 5)}
    </div>

    <h2 class="land-h">How it works</h2>
    <ol class="land-steps">
      <li><b>1</b><span>Make your list<small>Add your name and a 4-digit PIN, then drop a few hints. No passwords or emails.</small></span></li>
      <li><b>2</b><span>Share it<small>Send one link to anyone. They see your wishes without signing up.</small></span></li>
      <li><b>3</b><span>Bring your people in<small>Start a circle when you're ready. Everyone keeps a list and quietly marks what they're getting.</small></span></li>
    </ol>

    <div class="land-cta">${start("startBottom", "Start your list")}</div>

    <div class="or">Already on Hints?</div>
    <form class="card land-code" id="codeForm" autocomplete="off">
      <div class="err" hidden></div>
      <label class="field"><span>Invite code or sign-in link</span>
        <span class="land-code-row"><input class="input code-in" name="code" maxlength="300" placeholder="ABC234" autocapitalize="characters" required>
        <button class="btn primary" type="submit">Go</button></span></label>
      <p class="hint" style="margin:8px 0 0">Got a link? Just open it, or paste it here.</p>
    </form>
    ${passkeyBtn()}
  </div>`;
  wireForm($("#codeForm"), async ({ code }) => useCodeOrLink(code));
  $("#passkeyIn")?.addEventListener("click", passkeySignIn);
  $("#startTop").onclick = $("#startBottom").onclick = () => { scrollTo(0, 0); renderWelcome("solo"); };
  $("#circleTop").onclick = () => { scrollTo(0, 0); renderWelcome("start"); };
}

// Everyone needs a PIN. People from before PINs were required (or whose PIN someone cleared) get this sheet, which
// can't be closed until they pick one.
let pinAsked = false;
export function requirePin() {
  if (pinAsked || state.me.hasPin || tourEl.open) return;
  pinAsked = true;
  guidedThisVisit = true;
  const pc = state.me.pinCleared;
  closeSheet();
  openSheet(html`<form id="needPin" autocomplete="off">
      <h3>${pc ? "Pick a new PIN" : "Pick a PIN"}</h3>
      <p>${pc ? `${pc.by} cleared your old one so you could sign in. ` : ""}Hints now asks everyone for a 4-digit PIN. It stops anyone else with your circle's link from signing in as you and seeing your surprises.</p>
      <div class="err" hidden></div>
      ${raw(pinField("Your PIN"))}
      <button class="btn primary wide" type="submit">Save PIN</button>
    </form>`, (el) => {
    el.querySelector(".sheet-close")?.remove();
    sheet.dataset.locked = "1";
    setTimeout(() => $("#needPin", el).elements.pin.focus(), 300);
    wireForm($("#needPin", el), async ({ pin }) => {
      await api("profile", { pin });
      delete sheet.dataset.locked;
      state.me.hasPin = true;
      state.me.pinCleared = null;
      closeSheet();
      toast("PIN saved");
    });
  });
}

// Waiting for a circle's admin to let you in (Ask to join).
export function renderWaiting() {
  $("#tabs").hidden = true;
  $("#navMe") && ($("#navMe").hidden = true);
  const p = state.pending[0];
  setHero(envelope() + heroTitle(p.name, "Almost in"));
  showTpl($("#view"), html`<div class="card slide" style="text-align:center">
      <p class="lead" style="margin-top:0">${p.admin || "The circle's admin"} lets new people into <strong>${p.name}</strong>. You'll see everyone's lists as soon as they say yes.</p>
      <button class="btn primary wide" type="button" id="waitCheck">Check again</button>
      <button class="btn quiet wide" type="button" id="waitCancel" style="margin-top:8px">Cancel my request</button>
    </div>`);
  $("#waitCheck").onclick = async (e) => {
    e.currentTarget.disabled = true;
    state.stale = true;
    await render();
    if (!state.groups.length) toast("Still waiting");
  };
  $("#waitCancel").onclick = async () => {
    if (!(await ask(`Cancel your request to join ${p.name}?`, { yes: "Cancel request", no: "Keep waiting", danger: true }))) return;
    try { await api("join/cancel", {}); } catch {}
    signOutHere();
  };
}

// Forget this device's sign-in and go back to the start.
export function signOutHere() {
  setToken(null);
  try { localStorage.removeItem(CACHE_KEY); } catch {}
  state.me = null;
  state.tab = "mine";
  history.replaceState(null, "", location.pathname);
  render();
}

// Signed in: clean up the URL, then the welcome tour (for new people) plays over My list.
export function finishJoin({ token }, how = {}) {
  setToken(token);
  try { localStorage.removeItem(CACHE_KEY); } catch {}
  invite = null;
  history.replaceState(null, "", "/#mine");
  $("#hero").classList.remove("tall");
  state.me = null;
  state.tab = "mine";
  state.person = null;
  state.welcome = how;
  render();
}

// Confetti from a point on screen (default: the middle). Skipped with Reduce Motion.
// spread < 1 keeps it small (the little puff on a Done check).
export function party(x = innerWidth / 2, y = innerHeight / 2.6, count = 34, spread = 1) {
  if (reduceMotion()) return;
  const colors = ["#7A1B36", "#D9A94A", "#2F6B4F", "#E8A5B5", "#33407A"];
  const el = document.createElement("div");
  el.className = "party";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.innerHTML = Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4, d = (90 + Math.random() * 140) * spread;
    return `<i class="bit" style="background:${colors[i % colors.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 60 * spread}px;--r:${Math.round(Math.random() * 720 - 360)}deg;animation-delay:${Math.random() * 0.12}s"></i>`;
  }).join("");
  // Open dialogs sit above everything else, so the confetti goes inside them.
  (tourEl.open ? tourEl : sheet.open ? sheet : document.body).appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

// ---------- invite link opened while signed in ----------
export async function offerJoin(inv) {
  if (inv.hi) {
    // Someone's personal invite opened on a phone that's already signed in (often your own, testing it).
    let res;
    try { res = await api("claim/lookup", { token: inv.hi }); } catch (e) { return oops(e.message); }
    if (res.id === state.me.id) return toast(`You're signed in, ${state.me.name}`);
    return openSheet(html`<h3>This link is for ${res.name}</h3>
      <p>It signs ${res.name} in as themselves, on any phone. Send it to ${res.name} to open on their own. You're signed in as ${state.me.name} here, so nothing changed.</p>
      <div class="actions"><button class="btn primary" type="button" id="okHi">Got it</button></div>`, (el) => ($("#okHi", el).onclick = closeSheet));
  }
  if (state.groups.some((g) => g.code === inv.code)) return; // already in it: just open the app
  let res;
  try { res = await api("lookup", { code: inv.code, from: inv.from }); }
  catch (e) { return oops(e.status === 404 ? "That invite link didn't work" : e.message); }
  const name = res.group.name;
  openSheet(html`
    ${raw(envelope())}
    <h3 style="text-align:center;margin:0 0 6px">Join ${name}?</h3>
    <p style="text-align:center">${res.inviter ? `${res.inviter} invited you. ` : ""}You keep one list for all your circles, and you can hide any wish from ${name} later.</p>
    ${raw(avatarStack(res.members, true))}
    <p class="avs-cap">${whoIsHere(res.members)}</p>
    <div class="err" hidden></div>
    <div class="actions"><button class="btn" type="button" id="notNow">Not now</button><button class="btn primary shine" type="button" id="yesJoin">Join ${name}</button></div>`, (el) => {
    $("#notNow", el).onclick = closeSheet;
    $("#yesJoin", el).onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const r = await joinCircle(inv.code);
        closeSheet();
        if (!r) return;
        if (r.pending) { toast(`Asked to join ${name}. You're in once the admin says yes.`); return; }
        party();
        toast(`You joined ${name}`);
        state.stale = true;
        render();
      } catch (err) {
        const box = $(".err", el);
        box.textContent = err.message;
        box.hidden = false;
        btn.disabled = false;
      }
    };
  });
}

// ---------- welcome tour ----------
// Shown once per person after they join (the server remembers), and from Settings any time.
export const tourEl = $("#tour");
export let installPrompt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; paintInstallCard(); });
addEventListener("appinstalled", () => {
  installPrompt = null;
  saveInstall({ ...readInstall(), done: true });
  $("#installCard")?.remove();
  toast("Hints is on your home screen");
});

// ---------- install: nudge people to put Hints on their home screen ----------
// A card at the top of My list, only when installing is actually possible from where you are:
// - "prompt": Chrome, Edge and Samsung Internet hand us their own install prompt (it never fires once installed).
// - "ios": Safari on iPhone and iPad has no prompt, so we show the taps. "ios-other": Chrome, Edge, Firefox on iOS.
// - "inapp": opened inside Facebook, Instagram, Gmail and so on, which can't install. We say how to open a real browser.
// "Not now" snoozes it for 7 days, then 30, then stops. Settings > Help always has it.
// iPhone home screen apps keep their own storage, so we can't see from Safari that it's installed:
// the how-to sheet ends with "I've added it", which turns the card off for good.
const INSTALL_KEY = "wishlist-install";
function readInstall() { try { return JSON.parse(localStorage.getItem(INSTALL_KEY)) || {}; } catch { return {}; } }
function saveInstall(v) { try { localStorage.setItem(INSTALL_KEY, JSON.stringify(v)); } catch {} }
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
export const isAppleMobile = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function installWay() {
  const ua = navigator.userAgent;
  if (isStandalone()) return null;
  if (/FBAN|FBAV|FB_IAB|Instagram|Snapchat|Pinterest|LinkedInApp|musical_ly|TikTok|Line\/|GSA\/|; wv\)/i.test(ua)) return "inapp";
  if (installPrompt) return "prompt";
  if (isAppleMobile()) return /CriOS|EdgiOS|FxiOS/.test(ua) ? "ios-other" : "ios";
  return null;
}
export function installDue() {
  const st = readInstall();
  return !!installWay() && !st.done && !st.off && Date.now() > (st.until || 0) && !!state.me?.onboarded && !state.toured;
}

const SHARE_IOS = '<svg class="ico-in" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Share"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const ADD_HOME = '<svg class="ico-in" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-label="Add to Home Screen"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
export const DOTS = '<svg class="ico-in" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-label="More"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
const KEBAB = '<svg class="ico-in" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-label="Menu"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

// My list shows one nudge card at a time, most useful first. The rest wait their turn (a later visit, or once this
// one is answered). Called after each card paints.
export function oneNudge() {
  const cards = ["#lastNotice", "#staleNudge", "#installCard", "#pushNudge", "#bdayNudge"].map((sel) => $(sel)).filter(Boolean);
  cards.forEach((el, n) => { el.style.display = n ? "none" : ""; });
}

export function paintInstallCard() {
  const slot = $("#installSlot");
  if (!slot) return;
  if (!installDue()) { slot.innerHTML = ""; return; }
  const way = installWay();
  const sub = way === "prompt" ? "Open it in one tap, full screen, like any other app."
    : way === "inapp" ? `This page is open inside another app. Open it in ${isAppleMobile() ? "Safari" : "Chrome"} to add it to your home screen.`
    : way === "ios" ? "Keeps you signed in and opens in one tap. In a Safari tab, you may be signed out after a week away."
    : "Put it on your home screen so it opens in one tap. It takes a few seconds.";
  slot.innerHTML = `<div class="install-card slide" id="installCard">
    <div class="install-top"><img class="install-icon" src="/icons/icon-192.png" alt="">
      <div><strong>Get the Hints app</strong><span>${esc(sub)}</span></div></div>
    <div class="install-actions">
      <button class="btn quiet small" type="button" id="installLater">Not now</button>
      <button class="btn primary small" type="button" id="installGo">${way === "prompt" ? "Install" : "Show me how"}</button>
    </div></div>`;
  oneNudge();
  $("#installGo", slot).onclick = () => startInstall();
  $("#installLater", slot).onclick = () => {
    const st = readInstall(), snoozes = (st.snoozes || 0) + 1;
    saveInstall({ ...st, snoozes, until: Date.now() + (snoozes === 1 ? 7 : 30) * 864e5, off: snoozes >= 3 });
    slot.innerHTML = "";
    oneNudge();
    toast(snoozes >= 3 ? "Okay, I'll stop asking. It's in Settings anytime." : "No problem. It's also in Settings.");
  };
}

export async function startInstall() {
  const way = installWay();
  if (way === "prompt") {
    try {
      installPrompt.prompt();
      const r = await installPrompt.userChoice;
      installPrompt = null;
      if (r.outcome === "accepted") { saveInstall({ ...readInstall(), done: true }); $("#installCard")?.remove(); party(); }
      else paintInstallCard();
    } catch {}
    return;
  }
  installHowTo(way);
}

// Step-by-step taps for browsers with no install prompt, with the same icons the phone shows.
function installHowTo(way) {
  const apple = isAppleMobile();
  const code = group()?.code;
  const ua = navigator.userAgent;
  const step = (html) => `<li><b></b><span>${html}</span></li>`;
  const signIn = !apple ? "" : code ? step(`Open Hints from your home screen and sign in once: invite code <strong class="code-inline">${esc(code)}</strong>, then tap your name.`)
    : step("Open Hints from your home screen and paste your sign-in link under <strong>Already on Hints?</strong> No link? Make one in Settings &gt; Sign-in &amp; security first.");
  let title = "Add Hints to your home screen", intro = "", steps = [];
  if (way === "ios") {
    intro = "Safari doesn't have an install button, but it's just a few taps:";
    steps = [
      step(`Tap the Share button ${SHARE_IOS} at the bottom of Safari. On newer iPhones, tap ${DOTS} first, then Share.`),
      step(`Scroll down and tap <strong>Add to Home Screen</strong> ${ADD_HOME}. If you don't see it, tap <strong>More</strong> or <strong>Edit Actions</strong>.`),
      step("Tap <strong>Add</strong> in the top corner."),
      signIn,
    ];
  } else if (way === "ios-other") {
    const firefox = /FxiOS/.test(ua);
    intro = "A few taps and it's on your home screen:";
    steps = [
      step(firefox ? `Tap the menu at the bottom, then <strong>Share</strong> ${SHARE_IOS}.` : `Tap the Share button ${SHARE_IOS} next to the address bar at the top.`),
      step(`Tap <strong>Add to Home Screen</strong> ${ADD_HOME}. If you don't see it, tap <strong>More</strong>.`),
      step("Tap <strong>Add</strong>."),
      signIn,
    ];
  } else if (way === "inapp") {
    const browser = apple ? "Safari" : "Chrome";
    title = `Open this in ${browser} first`;
    intro = `You're viewing Hints inside another app, which can't add it to your home screen. ${browser} can.`;
    steps = [
      step(`Tap ${DOTS} or ${KEBAB} in a corner of this screen.`),
      step(`Choose <strong>Open in ${browser}</strong> (or <strong>Open in browser</strong>).`),
      step(`Sign in there${code ? ` (invite code <strong class="code-inline">${esc(code)}</strong>)` : ""}, then tap <strong>Get the Hints app</strong> on My list.`),
    ];
  } else {
    intro = "Use your browser's menu:";
    steps = [
      step(`Tap ${KEBAB} or the menu button.`),
      step("Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>."),
    ];
  }
  openSheet(`
    <h3>${esc(title)}</h3>
    <p>${esc(intro)}</p>
    <ol class="install-steps">${steps.join("")}</ol>
    ${way === "inapp" ? `<p>Or copy the link and paste it into ${apple ? "Safari" : "Chrome"}.</p>` : ""}
    <div class="actions">
      ${way === "inapp" ? `<button class="btn" type="button" id="installCopy">${COPY} Copy link</button>` : `<button class="btn" type="button" id="installClose">Later</button>`}
      ${way === "inapp" ? `<button class="btn primary" type="button" id="installClose">Got it</button>` : `<button class="btn primary" type="button" id="installDone">${CHECK} I've added it</button>`}
    </div>`, (el) => {
      $("#installClose", el).onclick = closeSheet;
      $("#installDone", el)?.addEventListener("click", () => {
        saveInstall({ ...readInstall(), done: true });
        closeSheet();
        $("#installCard")?.remove();
        party();
        toast("Nice! Open Hints from your home screen.");
      });
      $("#installCopy", el)?.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(location.origin + "/"); toast("Link copied"); } catch { toast(location.origin); }
      });
    });
}
export const LOCK_BIG = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path class="shackle" d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const GIFT_W = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>';

function ringScene() {
  const real = everyone().filter((m) => m.id !== state.me.id).slice(0, 6);
  const ppl = real.length ? real : [{ name: "?", id: "a" }, { name: "?", id: "b" }, { name: "?", id: "c" }, { name: "?", id: "d" }];
  const around = ppl.map((m, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / ppl.length;
    const pos = `left:${Math.round(100 + Math.cos(a) * 74 - 26)}px;top:${Math.round(100 + Math.sin(a) * 74 - 26)}px;animation-delay:${0.1 + i * 0.08}s;`;
    return avatar(m.name, m.id).replace('style="', `style="${pos}`).replace('" aria-hidden', `${real.length ? "" : ";background:var(--line);color:var(--muted)"}" aria-hidden`);
  }).join("");
  return `<div class="scene"><span class="blob"></span><div class="ring">${around}${avatar(state.me.name, state.me.id).replace('class="avatar"', 'class="avatar me"')}<span class="bits">${CONFETTI}</span></div></div>`;
}
const addScene = () => `<div class="scene"><span class="blob"></span><div class="mock">
    <span class="sparkle">${STAR.replace("<path", '<path fill="currentColor" stroke="currentColor"').replace('width="18" height="18"', 'width="28" height="28"')}</span>
    <div class="ln">Paste:&nbsp;<b>shop.example.com/cozy-slippers</b></div>
    <div class="res">${tile("Cozy slippers", "slip")}<span><strong>Cozy slippers</strong><span class="price-tag">$32</span></span></div>
  </div></div>`;
const surpriseScene = () => `<div class="scene"><span class="blob"></span><div class="pair">
    <div class="mini-card"><small>Others see</small>${tile("Slippers", "slip")}<span class="chk">${CHECK}</span><small style="color:var(--ok)">Getting it</small></div>
    <div class="mini-card"><small>You see</small>${tile("Slippers", "slip")}<span class="eye">${EYE_OFF}</span><small>No spoilers</small></div>
  </div></div>`;
const linkScene = () => `<div class="scene"><span class="blob"></span><div class="pair linked">
    <div class="mini-card">${tile("Coloring book", "book")}<small>Coloring book</small></div>
    <div class="mini-card">${tile("Colored pencils", "pencils")}<small>Pencils</small></div>
    <span class="link-mid">${LINK_I.replace('width="13" height="13"', 'width="22" height="22"')}</span>
  </div></div>`;
const privateScene = () => `<div class="scene"><span class="blob"></span><div class="note">
    <span class="lockbadge">${LOCK_BIG}</span>
    <strong style="font-size:15px">Ideas for Mom</strong>
    <div class="l" style="width:90%;margin-top:12px"></div><div class="l" style="width:68%"></div><div class="l" style="width:80%"></div>
    <div class="meter"><i style="width:64%"></i></div><small style="color:var(--muted);font-size:12px">$64 of $100 budget</small>
  </div></div>`;
const pinScene = () => `<div class="scene" style="height:180px"><span class="blob"></span><div style="position:relative">
    <span class="lockbadge" style="width:66px;height:66px;margin:0 auto 18px">${LOCK_BIG}</span>
    <div class="pin-dots" id="pinDots"><i></i><i></i><i></i><i></i></div></div></div>`;
// A pretend lock screen notification.
const notifyScene = () => `<div class="scene"><span class="blob"></span><div class="mock ping">
    <div class="res" style="margin:0;align-items:flex-start"><img src="/icons/icon-192.png" alt="" width="38" height="38" style="border-radius:10px;flex:none">
      <span style="font-size:13px;line-height:1.35"><small style="color:var(--muted)">Hints · now</small><br><strong>Sam added 3 wishes</strong><br>See what's new on Sam's list.</span></div>
  </div></div>`;
const installScene = () => `<div class="scene"><span class="blob"></span><div class="phone"><div class="grid">
    ${Array.from({ length: 9 }, (_, i) => (i === 4 ? `<span class="app ours">${GIFT_W}</span>` : '<span class="app"></span>')).join("")}</div></div></div>`;

// One walkthrough per visit: once the welcome tour, the PIN sheet or a page tour has shown, page tours wait for
// another visit. Page tours that start on their own show one tip, with "Show me around" for the rest.
export let guidedThisVisit = false;
// A tour's slides, drawn into tourEl. title and text are plain text (they can hold names); scene and extra are the
// app's own markup (scenes draw names with avatar(), which escapes them).
export const tourSlides = (slides, skip) => html`
    <div class="tour-top"><div class="dots" aria-hidden="true">${slides.map(() => html`<i></i>`)}</div>
      <button class="btn quiet" type="button" id="tourSkip">${skip}</button></div>
    <div class="track" id="track">${slides.map((sl, i) => html`<section class="slide-card" data-i=${i} aria-roledescription="slide" aria-label=${`${i + 1} of ${slides.length}`}>
      ${raw(sl.scene)}<h2>${sl.title}</h2><p>${sl.text}</p>${raw(sl.extra || "")}</section>`)}</div>
    <div class="tour-foot"><button class="add big" type="button" id="tourNext" autofocus>Next</button></div>`;
// Other files can't assign an imported name, so they call these.
export const markGuided = () => { guidedThisVisit = true; };
export const clearInvite = () => { invite = null; };
export function openTour() {
  guidedThisVisit = true;
  state.toured = true;
  const w = state.welcome || {};
  const fam = w.joined || w.started || "";
  const iOS = isAppleMobile();
  const standalone = isStandalone();
  const steps = (list) => `<ol class="steps-mini">${list.map((t, i) => `<li class="slide" style="animation-delay:${0.3 + i * 0.1}s"><b>${i + 1}</b>${t}</li>`).join("")}</ol>`;
  const slides = [
    { id: "hi", scene: ringScene(), title: w.started ? `${fam} is ready!` : fam ? `Welcome to ${fam}!` : `Welcome, ${state.me.name}!`,
      text: w.started ? "Here's how Hints works. It takes about 20 seconds." : fam ? `So glad you're here, ${state.me.name}. Here's how it works.` : "Here's a quick look at how Hints works." },
    { id: "add", scene: addScene(), title: "Drop a hint", text: "Paste a link from any store or app (TikTok Shop, Amazon, anywhere), or just type a name. Put it on your wish list, or tuck it in Maybe (only you see it) until you're sure." },
    { id: "link", scene: linkScene(), title: "Some things go together", text: "Only want the pencils if you get the coloring book? Press and hold a wish on My list and drop it on the one it goes with (or use Goes with when you edit it)." },
    { id: "surprise", scene: surpriseScene(), title: "Gifts stay a surprise", text: "When someone marks a gift on your list, you never see it. No spoilers, ever." },
    { id: "private", scene: privateScene(), title: "Plan in secret", text: "Jot down gift ideas and set a budget for each person in Gifts. The people you're shopping for never see any of it." },
    !state.me.hasPin && { id: "pin", scene: pinScene(), title: "Add a PIN?",
      text: "Your ideas and budgets are already hidden from the people you shop for. A 4-digit PIN just stops someone else from signing in as you on another phone.",
      extra: '<div class="tour-pin"><input class="input pin-in" id="tourPin" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="off" aria-label="4-digit PIN" placeholder="····"></div>' },
    w.solo && passkeyOk() && { id: "passkey", scene: pinScene(), title: "Save a passkey",
      text: "Get back in with Face ID or your fingerprint, even on a new phone. Nothing to remember.",
      extra: '<button class="btn primary" type="button" id="tourPasskey" style="margin-top:18px">Save a passkey</button>' },
    w.solo && w.link && { id: "signin", scene: pinScene(), title: "Save your sign-in link",
      text: "This link (and your PIN) gets you back into your list on a new phone. Save it somewhere safe, like a note or an email to yourself. It won't be shown again, but you can make a new one in Settings.",
      extra: `<div class="tour-invite"><div class="input" style="font-size:14px;overflow-wrap:anywhere;user-select:all;text-align:left">${esc(myLinkUrl(w.link))}</div>
        <button class="btn primary" type="button" id="tourLinkCopy" style="margin-top:12px">${COPY} Copy link</button></div>` },
    !standalone && { id: "install", scene: installScene(), title: "Keep it on your home screen", text: "Open Hints in one tap, like any other app.",
      extra: iOS ? steps([`Tap Share ${SHARE_IOS} in Safari (on newer iPhones, it's in the ${DOTS} menu)`, `Choose <strong>Add to Home Screen</strong> ${ADD_HOME}`])
        : installPrompt ? '<button class="btn primary" type="button" id="installBtn" style="margin-top:18px">Add to home screen</button>'
        : steps(["Open your browser's menu (the three dots)", "Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>"]) },
    // Only where notifications can be turned on from right here (so not in an iPhone Safari tab).
    pushSupported() && Notification.permission === "default" && { id: "notify", scene: notifyScene(), title: "Hear about new wishes",
      text: "Get a heads up when someone adds to their list or a birthday is coming up. Never between 9 pm and 8 am. You can change this in Settings.",
      extra: '<button class="btn primary" type="button" id="tourPush" style="margin-top:18px">Turn on notifications</button>' },
    w.started && group() && { id: "invite", scene: "", title: "Now invite your people", text: "Send them this link. It opens right to your circle.",
      extra: '<div class="tour-invite" id="tourInvite"></div>' },
  ].filter(Boolean);

  showTpl(tourEl, tourSlides(slides, "Skip"));
  if (!tourEl.open) tourEl.showModal();
  if (w.joined || w.started) setTimeout(() => tourEl.open && party(innerWidth / 2, innerHeight * 0.36, 40), 1050);
  const track = $("#track", tourEl), next = $("#tourNext", tourEl), cards = [...tourEl.querySelectorAll(".slide-card")], dots = [...tourEl.querySelectorAll(".dots i")];
  let idx = -1;
  const pinIn = $("#tourPin", tourEl);
  const label = () => {
    const sl = slides[idx];
    if (sl.id === "pin") return pinIn.value.length === 4 ? "Save PIN" : "Skip for now";
    return idx === slides.length - 1 ? "Start my list" : "Next";
  };
  const show = (i) => {
    if (i === idx) return;
    idx = i;
    cards.forEach((c, n) => c.classList.toggle("on", n === i));
    dots.forEach((d, n) => d.classList.toggle("on", n === i));
    next.textContent = label();
    next.classList.toggle("shine", idx === slides.length - 1);
    $("#tourSkip", tourEl).style.visibility = idx === slides.length - 1 ? "hidden" : "visible";
  };
  const go = (i) => track.scrollTo({ left: i * track.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" });
  track.addEventListener("scroll", () => show(Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / track.clientWidth)))), { passive: true });
  show(0);

  if (pinIn) {
    const pinDots = $("#pinDots", tourEl);
    pinIn.addEventListener("input", () => {
      pinIn.value = pinIn.value.replace(/\D/g, "").slice(0, 4);
      [...pinDots.children].forEach((d, n) => d.classList.toggle("on", n < pinIn.value.length));
      next.textContent = label();
    });
  }
  $("#installBtn", tourEl)?.addEventListener("click", async () => {
    try { installPrompt.prompt(); const r = await installPrompt.userChoice; installPrompt = null; if (r.outcome === "accepted") { party(); go(idx + 1 < slides.length ? idx + 1 : idx); } } catch {}
  });
  // The invite ticket is a lit-html template, drawn into its slide once the tour's markup is in.
  if (w.started && group()) { showTpl($("#tourInvite", tourEl), inviteCard(group())); wireInviteCard(tourEl, group()); }
  $("#tourLinkCopy", tourEl)?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(myLinkUrl(w.link)); buzz(); toast("Link copied"); } catch { toast("Press and hold the link to copy it"); }
  });
  $("#tourPasskey", tourEl)?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      if (await createPasskey()) { b.textContent = "Passkey saved"; party(); go(idx + 1 < slides.length ? idx + 1 : idx); }
      else b.disabled = false;
    } catch (err) { oops(err.message); b.disabled = false; }
  });
  $("#tourPush", tourEl)?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      if (await enablePush()) { b.textContent = "Notifications are on"; party(); go(idx + 1 < slides.length ? idx + 1 : idx); }
      else { b.textContent = "Okay, maybe later"; }
    } catch (err) { oops(err.message || "That didn't work. Try again."); b.disabled = false; }
  });

  next.onclick = async () => {
    const sl = slides[idx];
    if (sl.id === "pin" && pinIn.value.length === 4) {
      next.disabled = true;
      try {
        await api("profile", { pin: pinIn.value });
        state.me.hasPin = true;
        $("#pinDots", tourEl).classList.add("done");
        const r = next.getBoundingClientRect();
        party(r.left + r.width / 2, r.top - 120, 18);
        buzz();
        await new Promise((ok) => setTimeout(ok, reduceMotion() ? 0 : 650));
      } catch (e) {
        const pd = $("#pinDots", tourEl);
        pd.classList.remove("shake"); void pd.offsetWidth; pd.classList.add("shake");
        oops(e.message);
        return;
      } finally { next.disabled = false; }
    }
    if (idx === slides.length - 1) return finishTour();
    go(idx + 1);
  };
  $("#tourSkip", tourEl).onclick = finishTour;
}
tourEl.addEventListener("cancel", (e) => { e.preventDefault(); finishTour(); });

export function finishTour() {
  if (!tourEl.open) return;
  tourEl.close();
  if (tourEl.dataset.kind === "budget") { delete tourEl.dataset.kind; return; } // the Budget guide: nothing else to do
  state.welcome = null;
  if (state.me && !state.me.onboarded) {
    state.me.onboarded = true;
    api("onboarded", {}).catch(() => {});
    writeStarter(true);
  }
  if (state.tab !== "mine" || state.person) setTab("mine");
  else render();
}

// "Add 3 things" on My list, after the tour. Remembered on this device until you reach 3.
const STARTER_KEY = "wishlist-starter";
// A one-time "add your birthday" card on My list, until you add one or tap Not now.
export const BDAY_NUDGE_KEY = "wishlist-bday-nudge";
// In November, a "Your list hasn't changed since last year" card on My list when no published wish was added
// or edited this year. "Looks good" hides it until next November on every device (members.stale_ok_year), and also
// skips that year's Nov 15 reminder notification.
export const STALE_NUDGE_KEY = "wishlist-stale-nudge";
export function showStaleNudge(live) {
  const t = state.today || 0, year = Math.floor(t / 10000);
  if (Math.floor(t / 100) % 100 !== 11 || !live.length) return false;
  const latest = live.reduce((a, i) => [a, i.created_at || "", i.updated_at || ""].sort().pop(), "");
  if (latest >= `${year}-01-01`) return false;
  if (state.me.staleOk === year) return false;
  try { return localStorage.getItem(STALE_NUDGE_KEY) !== `${state.me.id}:${year}`; } catch { return false; }
}
export const showBdayNudge = () => { if (state.me?.profile?.birthday) return false; try { return localStorage.getItem(BDAY_NUDGE_KEY) !== state.me.id; } catch { return false; } };
export function readStarter() { try { return localStorage.getItem(STARTER_KEY) === state.me?.id; } catch { return false; } }
export function writeStarter(on) { try { on ? localStorage.setItem(STARTER_KEY, state.me.id) : localStorage.removeItem(STARTER_KEY); } catch {} }
export const STARTER_IDEAS = [["book", "A book", { kind: "idea", placeholder: "A book you'd like to read" }], ["sock", "Something cozy", { kind: "idea", placeholder: "Something comfy to wear or wrap up in" }],
  ["pan", "For the kitchen", { kind: "idea", placeholder: "A tool or treat for the kitchen" }], ["ticket", "An experience", { kind: "experience", placeholder: "Tickets, a class, a day out" }],
  ["card", "Gift cards", { giftCards: true }]];

// The birthday nudge's sheet: just month and day, saved right here (the year and the rest live in Profile).
export function quickBirthday() {
  openSheet(`
    <h3>When's your birthday?</h3>
    <p class="subtle">No year needed.</p>
    <form id="bdayForm" autocomplete="off">
      <div class="err" hidden></div>
      ${bdayPick("bmonth", "bday", 0, 0, { clear: false })}
      <button class="btn primary wide" type="submit">Save birthday</button>
    </form>`, (el) => {
    wireForm($("#bdayForm", el), async ({ bmonth, bday }) => {
      if (!bmonth || !bday) throw new Error("Pick a month and a day.");
      const pad = (v) => String(v).padStart(2, "0");
      await api("profile", { birthday: `${pad(bmonth)}-${pad(bday)}` });
      closeSheet();
      party();
      toast("Birthday saved. Everyone will see it coming.");
      state.stale = true;
      render();
    });
  });
}

// ---------- empty state: a bobbing gift box that pops open ----------
export function giftBox(label) {
  return `<button class="giftbox" type="button" data-giftbox aria-label="${esc(label)}">${GIFTBOX}<span class="shadow"></span></button>`;
}
export function wireGiftBox(root, action) {
  const box = root.querySelector("[data-giftbox]");
  if (!box) return;
  box.onclick = () => {
    box.classList.add("opened");
    setTimeout(() => { action(); setTimeout(() => box.classList.remove("opened"), 400); }, reduceMotion() ? 0 : 420);
  };
}

