// Gift cards, received wishes, share links outside your circle, and the Excel export.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// ---------- gift cards ----------
// Brands come from public/giftcards.js (shared with the server). A gift card is never "taken":
// anyone can give one, and the owner never learns who.
import { $, DI } from "./base.js";
import { CHECK, CONFETTI, GIFT_SM, OUT, PLUS, api, buzz, closeSheet, codeIn, esc, lockTip, money, occPicker, occTag, occasionsOf, oops, openSheet, plural, priceIn, reduceMotion, render, setTab, state, tip, toast, wireForm, wireOccPicker } from "./core.js";
import { party } from "./welcome.js";
import { STAGES, foldBody, foldHead, stageAt, viewLabel, viewOcc } from "./budget.js";
import { swRow } from "./settings.js";
import { html, nothing, raw, show } from "./view.js";
export const GIFT_LIST = window.GIFT_CARDS || [];
// A drawing per store group, for stores without a logo (the emoji in giftcards.js stays for the server).
const GC_ICON = { "Coffee & food": "mug", Groceries: "bag", Shopping: "bag", Clothing: "shirt", "Shoes & active": "shoe", Home: "sofa",
  "Beauty & spa": "bottle", "Tech & electronics": "device", "Games & apps": "game", "Pets & hobbies": "paw", "Trips & outings": "plane" };
export const GC = Object.fromEntries(GIFT_LIST.map((g) => [g.key, g]));
// The stores shown as quick picks for a gift card idea (Someone else). Any other store can be typed.
const GC_QUICK = ["amazon", "target", "visa", "starbucks", "sephora", "apple", "homedepot", "etsy"];
// The store chips under "Which store?": popular stores while the box is empty, then the stores that match what's
// typed (names starting with it first). The one that matches the box exactly shows as picked.
export function gcChips(typed = "") {
  const q = String(typed || "").trim().toLowerCase();
  const names = !q ? GC_QUICK.filter((k) => GC[k]).map((k) => GC[k].name) : [
    ...GIFT_LIST.filter((g) => g.name.toLowerCase().startsWith(q)),
    ...GIFT_LIST.filter((g) => !g.name.toLowerCase().startsWith(q) && g.name.toLowerCase().includes(q)),
  ].slice(0, 8).map((g) => g.name);
  return names.map((n) => `<button class="chip" type="button" data-v="${esc(n)}" aria-pressed="${n.toLowerCase() === q}">${esc(n)}</button>`).join("");
}
const GC_GROUPS = [...new Set(GIFT_LIST.map((g) => g.group))];
const gcFindUrl = (g) => `https://www.google.com/search?q=${encodeURIComponent(`${g.name} gift card`)}`;
const squash = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function giftCard(g, extra = "") {
  // The logo falls back to the emoji if its file can't load (offline before it was ever cached).
  const mark = g.logo ? `<span class="gc-logo${g.logo.endsWith(".svg") ? " mark" : ""}">${DI(GC_ICON[g.group] || "card", "100%")}<img src="${g.logo}" alt="" loading="lazy" decoding="async" data-gone="broken"></span>`
    : `<span class="gc-emoji">${DI(GC_ICON[g.group] || "card", "1em")}</span>`;
  // The store's name is the focal point: big and bold at the bottom, with its logo and a small "Gift card" tag above.
  return `<span class="gc" style="--gc:${g.color}" aria-hidden="true"><span class="gc-top">${mark}<small class="gc-tag">Gift card</small></span>
    <span class="gc-name${g.name.length > 20 ? " xl" : g.name.length > 12 ? " l" : ""}"><span class="gc-brand">${esc(g.name)}</span></span>${extra}</span>`;
}

// My list: the gift cards I picked, plus a tile to change them.
// ---------- received wishes ----------
// An occasion code (YYYYMMDD) that has passed: "Christmas 2026", or "birthday 2026".
// kind: what the server says it was for (christmas, birthday, justbecause, a holiday), else worked out from the date.
// name: a holiday's name, for any other kind ("Mother's Day 2027").
const seasonLabel = (code, whose = "", kind = null, name = "") => (name && !["christmas", "birthday", "justbecause"].includes(kind) ? `${name} ${Math.floor(code / 10000)}`
  : (kind || (code % 10000 === 1225 ? "christmas" : "birthday")) === "christmas" ? `Christmas ${Math.floor(code / 10000)}`
  : kind === "justbecause" ? `a just-because gift (${dayLabel(code)})` : `${whose ? `${whose} ` : ""}birthday ${Math.floor(code / 10000)}`);
// A day code (YYYYMMDD) as "Dec 24, 2026".
const dayLabel = (code) => new Date(Date.UTC(Math.floor(code / 10000), Math.floor(code / 100) % 100 - 1, code % 100)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
// From Christmas Day, another holiday or a birthday: have they opened their gifts? Everyone with wishes is asked, marked or not, and
// nothing about what was bought shows until they say yes. Not yet asks again the next day (or 3 days later, once the day has passed), remembered on this device.
const OPENED_LATER = "wishlist-opened-later";
const openedKey = (ask, as) => `${as || state.me.id}:${ask.code}`;
const readLater = () => { try { return JSON.parse(localStorage.getItem(OPENED_LATER)) || {}; } catch { return {}; } };
export function openedCard(ask, as = null, asName = "") {
  if (!ask || readLater()[openedKey(ask, as)] > (state.today || 0)) return "";
  // "birthday", "Christmas", "birthday and Mother's Day": the occasion's name, with birthday in lower case.
  const what = ask.kinds.every((k) => k === "birthday" || k === "christmas")
    ? [ask.kinds.includes("birthday") && "birthday", ask.kinds.includes("christmas") && "Christmas"].filter(Boolean).join(" and ")
    : (ask.name || "holiday").replace(/^Birthday/, "birthday").replace(/ & /g, " and ");
  return `<section class="held-card slide" id="openedCard">
    <h4>${as ? `Has ${esc(asName)} opened their ${what} gifts?` : `Have you opened your ${what} gifts?`}</h4>
    <p class="sub">We ask everyone. Say yes once they're all open, and we'll help tidy ${as ? "the" : "your"} list.</p>
    <div class="actions"><button class="btn quiet" type="button" id="openedNo">Not yet</button><button class="btn primary" type="button" id="openedYes">Yes, all opened</button></div>
  </section>`;
}
export function wireOpened(v, ask, as = null) {
  $("#openedNo", v)?.addEventListener("click", () => {
    const wait = (state.today || 0) > ask.code ? 3 : 1;
    try { localStorage.setItem(OPENED_LATER, JSON.stringify({ ...readLater(), [openedKey(ask, as)]: codeIn(wait) })); } catch {}
    $("#openedCard", v)?.remove();
    toast(wait === 1 ? "No rush. We'll ask again tomorrow." : "No rush. We'll ask again in a few days.");
  });
  $("#openedYes", v)?.addEventListener("click", async () => {
    try { await api("list/opened", { code: ask.code, as: as || undefined }); buzz(); toast("Thanks! Hope it was a good one."); state.stale = true; render(); } catch (e) { oops(e.message); }
  });
}
// After that: wishes that were on the list for it, waiting on "Got it" or "Still want it". as: someone you look after.
export function heldCard(held, as = null, asName = "") {
  if (!held?.length) return "";
  const seasons = [...new Set(held.map((i) => i.held))];
  const kindOf = (code) => held.find((i) => i.held === code)?.heldOccasion;
  const nameOf = (code) => held.find((i) => i.held === code)?.heldOccasionName;
  const whose = as ? `${asName}'s` : "your";
  const when = seasons.length === 1 ? seasonLabel(seasons[0], whose, kindOf(seasons[0]), nameOf(seasons[0])) : "your last occasions";
  return `<section class="held-card slide" id="heldCard">
    <h4>Did ${as ? `${esc(asName)} get` : "you get"} these?</h4>
    <p class="sub">They were on ${as ? "the" : "your"} list for ${esc(when)}, so they're off everyone's list for now.</p>
    ${held.map((i) => `<div class="held-row"><span class="t">${esc(i.title)}${seasons.length > 1 ? ` <small>· ${esc(seasonLabel(i.held, whose, i.heldOccasion, i.heldOccasionName))}</small>` : ""}</span>
      <button class="btn small quiet" type="button" data-got-no="${esc(i.id)}">Still want it</button>
      <button class="btn small primary" type="button" data-got="${esc(i.id)}">Got it</button></div>`).join("")}
    ${held.length > 1 ? `<button class="linkbtn held-all" type="button" id="gotAll">Got them all</button>` : ""}
  </section>`;
}
// share: your own list only, whether your household sees what you got yourself (null: no household).
export function receivedSection(received, as = null, share = null) {
  if (!received?.length) return "";
  const hh = !as && share !== null && received.some((r) => r.self);
  const open = state.receivedOpen ? " open" : "";
  return `<details class="received"${open} id="receivedBox"><summary>${CHECK} Received <span class="chip-n">${received.length}</span></summary>
    ${received.map((r) => `<div class="rec-row"><span class="t"><strong>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title)}</strong>
      <small>${r.self ? `${as ? "Got it themselves" : "Got it myself"} · ${esc(dayLabel(r.season))}` : esc(((l) => l[0].toUpperCase() + l.slice(1))(r.occasion === "justbecause" ? `Just because · ${dayLabel(r.season)}` : seasonLabel(r.season, as ? "their" : "your", r.occasion, r.occasionName)))}</small></span>
      ${r.self ? "" : `<label class="thx"><input type="checkbox" data-thanked="${esc(r.id)}"${r.thanked ? " checked" : ""}> Thanked</label>`}
      <button class="btn small quiet" type="button" data-unreceive="${esc(r.id)}" aria-label="Put back on the list">Put back</button></div>`).join("")}
    ${hh ? swRow("gotSelfShare", "Show what I got myself to my household", "The last 90 days, on your page. Only your household.", !!share) : ""}
  </details>`;
}
export function wireReceived(v, as = null) {
  const done = async (body, msg) => { try { await api("item/got", { ...body, as: as || undefined }); toast(msg); state.stale = true; render(); } catch (e) { oops(e.message); } };
  v.querySelectorAll("[data-got]").forEach((b) => (b.onclick = () => { buzz(); done({ id: b.dataset.got, got: true }, "Nice! It's in Received."); }));
  v.querySelectorAll("[data-got-no]").forEach((b) => (b.onclick = () => done({ id: b.dataset.gotNo, got: false }, "Back on the list")));
  $("#gotAll", v)?.addEventListener("click", () => { buzz(); done({ all: true, got: true }, "All moved to Received"); });
  $("#receivedBox", v)?.addEventListener("toggle", (e) => { state.receivedOpen = e.target.open; });
  v.querySelectorAll("[data-thanked]").forEach((c) => (c.onchange = async () => {
    try { await api("item/thanked", { id: c.dataset.thanked, on: c.checked, as: as || undefined }); if (c.checked) buzz(); }
    catch (e) { c.checked = !c.checked; oops(e.message); }
  }));
  $("#gotSelfShare", v)?.addEventListener("click", async (e) => {
    const b = e.currentTarget, on = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(on));
    try { await api("gotself/share", { on }); buzz(); toast(on ? "Your household sees what you got yourself" : "Only you see what you got yourself"); }
    catch (err) { b.setAttribute("aria-checked", String(!on)); oops(err.message); }
  });
  v.querySelectorAll("[data-unreceive]").forEach((b) => (b.onclick = async () => {
    try { await api("item/unreceive", { id: b.dataset.unreceive, as: as || undefined }); toast("Back on the list"); state.stale = true; render(); } catch (e) { oops(e.message); }
  }));
}

// On someone in your household's page, if they share it: what they got themselves in the last 90 days.
export const gotSelfSection = (list, name) => (!list?.length ? nothing : html`<section class="got-self-hh">
  <div class="label">${name} got these themselves${raw(tip(`${name} chose to show your household. Nobody else sees this.`))}</div>
  ${list.map((r) => html`<div class="rec-row"><span class="t"><strong>${r.url ? html`<a href=${r.url} target="_blank" rel="noopener">${r.title}</a>` : r.title}</strong>
    <small>${new Date(r.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}${r.price_cents != null ? ` · ${money(r.price_cents)}` : ""}</small></span></div>`)}
</section>`);

// ---------- share outside your circle ----------
// A read-only link (/s/TOKEN) for people who aren't in your circles. as / asName: someone you look after.
// saved(token) keeps the caller's copy of the token current.
export function shareOutside(token, as = null, asName = "", saved = (t) => { state.me.shareToken = t; }) {
  const whose = as ? `${asName}'s` : "your";
  const link = (t) => `${location.origin}/s/${t}`;
  openSheet(html`<h3>Share ${whose} list</h3>
    <p class="subtle">${!as && !state.groups.length ? "For anyone you like: family, friends, a coworker." : `For people outside ${as ? "the" : "your"} circles, like a coworker or a friend.`} They see wishes, gift cards, sizes and loves. Never what's been bought, and nothing in Maybe or hidden from a circle.</p>
    <div id="shareBody"></div>`, (el) => {
    const body = $("#shareBody", el);
    const set = async (on, msg) => {
      try { const r = await api("share/link", { on, as: as || undefined }); token = r.token; saved(token); paint(); if (msg) toast(msg); }
      catch (e) { toast(e.message); }
    };
    const paint = () => {
      if (!token) {
        show(body, html`<button class="btn primary wide" type="button" id="shareMake">Make a link</button>`);
        $("#shareMake", body).onclick = () => set(true);
        return;
      }
      show(body, html`<label class="field"><span>Anyone with this link can see ${whose} list</span><input class="input" readonly value=${link(token)} id="shareUrl"></label>
        <div class="actions">${navigator.share ? html`<button class="btn" type="button" id="shareSend">Share</button>` : nothing}<button class="btn primary" type="button" id="shareCopy">Copy link</button></div>
        <p class="hint" style="margin-top:12px"><button class="linkbtn" type="button" id="shareNew" style="padding:0">Make a new link</button> (the old one stops working) · <button class="linkbtn" type="button" id="shareOff" style="padding:0">Turn off</button></p>`);
      $("#shareUrl", body).onclick = (e) => e.target.select();
      $("#shareCopy", body).onclick = async () => { try { await navigator.clipboard.writeText(link(token)); buzz(); toast("Link copied"); } catch { $("#shareUrl", body).select(); } };
      $("#shareSend", body)?.addEventListener("click", () => navigator.share({ title: as ? `${asName}'s wish list` : `${state.me.name}'s wish list`, url: link(token) }).catch(() => {}));
      $("#shareNew", body).onclick = () => set(true, "New link made. The old one no longer works.");
      $("#shareOff", body).onclick = () => set(false, "Link turned off");
    };
    paint();
  });
}

// With some picked, the heading folds the row away (remembered on this device) and keeps the count showing.
export function myGiftCards(cards = []) {
  const list = cards.filter((c) => GC[c.brand]);
  let k = 0;
  const why = tip("They stay on your list every year, and people can give as many as they like.");
  const row = `<div class="gc-grid${list.length ? " gc-row" : ""}">${list.map((c, n) => {
      const pop = state.gcNew?.has(c.brand);
      return `<button class="gc-item ${pop ? "gc-pop" : "slide"}" type="button" data-gc-edit style="${pop ? `--d:${k++ * 0.08}s` : `animation-delay:${n * 0.04}s`}"
        aria-label="${esc(GC[c.brand].name)} gift card. Tap to change your gift cards.">${giftCard(GC[c.brand])}</button>`;
    }).join("")}
      <button class="gc-add" type="button" data-gc-edit>${PLUS}<span>${list.length ? "Add or remove" : "Add gift cards"}</span></button></div>`;
  if (!list.length) return `<div class="label">Gift cards${why}</div>${row}`;
  return foldHead(GC_FOLD, "Gift cards", { n: list.length, extra: why, cls: "gc-fold" }) + foldBody(GC_FOLD, row);
}
const GC_FOLD = "mine:giftcards";

// Pick gift cards: tap stores on and off, then save. Replaces the whole set.
// as / asName: someone you look after (their gift cards instead of yours).
export function pickGiftCards(current = [], as = null, asName = "") {
  const before = new Set(current.map((c) => c.brand).filter((k) => GC[k]));
  const chosen = new Set(before);
  // giftCard() is the app's own markup for a store's card.
  const card = (g) => html`<button class="gc-item" type="button" data-pick=${g.key} aria-pressed=${String(chosen.has(g.key))} aria-label=${g.name}>${raw(giftCard(g, `<span class="gc-check">${CHECK}</span>`))}</button>`;
  openSheet(html`
    <h3>${as ? `Gift cards ${asName} would love` : "Gift cards you'd love"}</h3>
    <input class="input gc-search" type="search" placeholder="Search stores" aria-label="Search stores" autocomplete="off">
    ${GC_GROUPS.map((grp) => html`<section data-group><div class="gc-group">${grp}</div>
      <div class="gc-pick">${GIFT_LIST.filter((g) => g.group === grp).map(card)}</div></section>`)}
    <p class="subtle" id="gcNone" hidden style="margin-top:14px">No matches</p>
    <div class="gc-pick-foot"><div class="err" hidden></div><button class="btn primary wide" type="button" id="gcSave"></button></div>`, (el) => {
      const save = $("#gcSave", el);
      const label = () => {
        const same = chosen.size === before.size && [...chosen].every((k) => before.has(k));
        save.textContent = same ? "Done" : chosen.size ? `Save ${plural(chosen.size, "gift card", "gift cards")}` : "Remove all gift cards";
      };
      label();
      el.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => {
        const k = b.dataset.pick;
        if (chosen.has(k)) chosen.delete(k); else chosen.add(k);
        b.setAttribute("aria-pressed", String(chosen.has(k)));
        buzz();
        label();
      }));
      const search = $(".gc-search", el);
      search.oninput = () => {
        const q = squash(search.value);
        let any = false;
        el.querySelectorAll("[data-group]").forEach((sec) => {
          let shown = 0;
          sec.querySelectorAll("[data-pick]").forEach((b) => {
            const ok = !q || squash(GC[b.dataset.pick].name).includes(q) || squash(GC[b.dataset.pick].group).includes(q);
            b.hidden = !ok;
            if (ok) shown++;
          });
          sec.hidden = !shown;
          if (shown) any = true;
        });
        $("#gcNone", el).hidden = any;
      };
      save.onclick = async () => {
        const added = [...chosen].filter((k) => !before.has(k));
        const removed = [...before].filter((k) => !chosen.has(k));
        if (!added.length && !removed.length) return closeSheet();
        const err = $(".err", el);
        err.hidden = true;
        save.disabled = true;
        try {
          await api("giftcards/save", { brands: [...chosen], as: as || undefined });
          closeSheet();
          buzz();
          toast(added.length ? `Added ${plural(added.length, "gift card", "gift cards")} to ${as ? `${asName}'s` : "your"} list` : "Gift cards saved");
          if (as) return render();
          state.stale = true;
          state.gcNew = new Set(added);
          if (added.length) setTimeout(() => party(innerWidth / 2, innerHeight / 2.4, 26), 350);
          if (state.tab !== "mine" || state.person) return setTab("mine");
          render();
        } catch (e) {
          err.textContent = e.message;
          err.hidden = false;
          save.disabled = false;
        }
      };
    });
}

// Someone else's list: their gift cards. Never shown as taken. Removed ones only show if you're giving it.
// c.mine: your gifts for their upcoming occasions, [{ occasion, amount_cents }].
export function theirGiftCards(cards = [], name, personId) {
  const list = cards.filter((c) => GC[c.brand]);
  if (!list.length) return "";
  return `<div class="label">Gift cards ${esc(name)} would love${tip(`Anyone can give one. ${name} won't see who.`)}</div>
    <div class="gc-grid gc-row">${list.map((c, n) => {
      const g = GC[c.brand];
      const mine = c.mine || [];
      const fresh = state.burst === `gc:${c.brand}`;
      const cap = mine.length > 1 ? `You're giving ${mine.length}, one for each`
        : mine.length ? `You're giving ${mine[0].amount_cents ? money(mine[0].amount_cents) : "one"}${occTag(personId, mine[0].occasion)}`
        : c.others === 1 ? "1 other is giving one" : c.others ? `${c.others} others are giving one` : "Tap to give one";
      return `<button class="gc-item${c.removed ? " removed" : ""} ${fresh ? "gc-pop" : "slide"}" type="button" data-give="${c.brand}" style="animation-delay:${n * 0.05}s"
        aria-label="${esc(g.name)} gift card. ${esc(cap)}">${giftCard(g, mine.length ? `<span class="gc-badge">${CHECK}</span>` : "")}
        <span class="gc-cap${mine.length ? " mine" : ""}">${c.removed ? `Removed by ${esc(name)}` : esc(cap)}</span>
        ${fresh && !reduceMotion() ? `<span class="burst" aria-hidden="true">${CONFETTI}</span>` : ""}</button>`;
    }).join("")}</div>`;
}

// "I'm giving one" for one of their occasions (Christmas, or their birthday if they added one), with an
// optional amount. Picking an occasion you already gave for switches to editing that gift.
export function giveGiftCard(c, member, name, personId) {
  if (!c) return;
  const g = GC[c.brand];
  const who = name || "them";
  const mine = c.mine || [];
  const occ = occasionsOf(personId);
  const mineAt = (code) => mine.find((m) => String(m.occasion) === String(code));
  const first = mine[0]?.occasion;
  openSheet(html`
    <h3>${mine.length ? "Your gift card" : `Give ${who} a gift card?`}${raw(lockTip(`${who} won't see it's from you.`))}</h3>
    <div class="gc-hero">${raw(giftCard(g))}</div>
    ${c.removed ? html`<p class="hint" style="margin-top:0">${who} removed this from their list.</p>` : nothing}
    ${c.others ? html`<p class="hint" style="margin-top:0">${c.others === 1 ? "1 other person is" : `${c.others} others are`} giving one too.</p>` : nothing}
    <form id="giveForm" autocomplete="off">
      <div class="err" hidden></div>
      ${raw(occPicker(personId, first))}
      <label class="field"><span>Amount</span>
        <div class="input money-in"><span>$</span><input name="amount" inputmode="decimal" placeholder="25" aria-label="Gift card amount"></div></label>
      <div id="giveActions"></div>
      <a class="btn quiet wide gc-find" href=${gcFindUrl(g)} target="_blank" rel="noopener">Find ${g.name} gift cards ${raw(OUT)}</a>
    </form>`, (el) => {
      const form = $("#giveForm", el);
      const occasion = wireOccPicker(el);
      const send = (on, amount, code) => api("giftcard/give", { memberId: member.id, brand: c.brand, on, amount, occasion: code, status: "tobuy" });
      // The amount and buttons follow the picked occasion: your gift for it, or a new one.
      const paint = () => {
        const have = mineAt(occasion() ?? first ?? occ[0]?.code);
        form.elements.amount.value = have ? priceIn(have.amount_cents) : "";
        show($("#giveActions", el), have
          ? html`<button class="btn primary wide" type="submit">Save</button><p class="hint remove-hint"><button class="linkbtn" type="button" id="ungive">I'm not giving one after all</button></p>`
          : html`<button class="btn primary wide" type="submit">${raw(GIFT_SM)} Yes, I'm giving one</button>`);
        $("#ungive", el)?.addEventListener("click", async () => {
          try { await send(false, undefined, have.occasion); closeSheet(); toast("Taken back"); render(); }
          catch (e) { oops(e.message); }
        });
      };
      paint();
      el.querySelectorAll("[data-occ] button").forEach((b) => b.addEventListener("click", paint));
      wireForm(form, async ({ amount }) => {
        const code = occasion() ?? first;
        const editing = !!mineAt(code ?? occ[0]?.code);
        await send(true, amount, code);
        closeSheet();
        if (editing) { toast("Saved"); return render(); }
        buzz();
        const n = parseFloat(String(amount).replace(/[$,\s]/g, ""));
        const filed = code ?? occ[0]?.code;
        toast(n > 0 ? `Added ${money(Math.round(n * 100))} to ${who}'s budget` : `You're giving ${who} a ${g.name} gift card`,
          () => send(false, undefined, filed).then(render, (e) => oops(e.message)));
        state.burst = `gc:${c.brand}`;
        render();
      });
    });
}

// ---------- Excel export ----------
function loadXlsx() {
  if (window.buildXlsx) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "/xlsx.js";
    s.onload = ok;
    s.onerror = () => no(new Error("Couldn't load the exporter. Check your connection."));
    document.head.appendChild(s);
  });
}

// Exports the view you're looking at (Christmas, another holiday or Birthdays).
export async function exportExcel(t, view) {
  try {
    await loadXlsx();
    const dollars = (c) => (c == null ? null : c / 100);
    const day = (iso) => (iso ? iso.slice(0, 10) : null);
    const rows = t.people.map((p) => ({ p, o: viewOcc(p, view) })).filter((r) => r.o);
    if (view === "birthday") rows.sort((a, b) => a.o.code - b.o.code);
    // A household planned for as a whole at Christmas is one summary row (its budget covers all of them).
    const lines = [];
    for (const r of rows) {
      const h = r.o.household && t.households?.[r.o.household];
      if (!h) { lines.push({ name: r.p.name, o: r.o, buys: r.o.purchases.length, ideas: r.p.ideas.length }); continue; }
      let l = lines.find((x) => x.h === h);
      if (!l) lines.push((l = { h, name: h.label, o: r.o, buys: 0, ideas: 0 }));
      l.buys += r.o.purchases.length;
      l.ideas += r.p.ideas.length;
    }
    const summary = lines.map(({ name, o, buys, ideas }) => [name, o.date, dollars(o.budget_cents), dollars(o.spent_cents), o.budget_cents == null ? null : dollars(o.budget_cents - o.spent_cents), buys, ideas]);
    const tb = lines.reduce((n, l) => n + (l.o.budget_cents || 0), 0), ts = lines.reduce((n, l) => n + l.o.spent_cents, 0);
    summary.push(["Total", null, dollars(tb), dollars(ts), dollars(tb - ts), rows.reduce((n, r) => n + r.o.purchases.length, 0), rows.reduce((n, r) => n + r.p.ideas.length, 0)]);
    const blob = window.buildXlsx([
      { name: "Summary", boldLast: true, columns: [
          { header: "Person", width: 20 }, { header: view === "birthday" ? "Birthday" : "Date", width: 12 }, { header: "Budget", money: true }, { header: "Spent", money: true },
          { header: "Left", money: true }, { header: "Gifts bought", width: 13 }, { header: "Open ideas", width: 12 }],
        rows: summary },
      { name: "Purchases", columns: [
          { header: "Person", width: 18 }, { header: "Gift", width: 36 }, { header: "From", width: 22 }, { header: "Paid", money: true },
          { header: "Listed price", money: true }, { header: "Status", width: 12 }, { header: "Hidden", width: 22 }, { header: "Date", width: 12 }, { header: "Link", width: 40 }],
        rows: rows.flatMap(({ p, o }) => o.purchases.map((x) => [p.name, x.title, x.mine === false ? `${x.buyerName} got it` : x.from, dollars(x.spent_cents), dollars(x.list_cents), STAGES[stageAt(x.status)][1], x.stash, day(x.date), x.url])) },
      { name: "Ideas", columns: [
          { header: "Person", width: 18 }, { header: "Idea", width: 36 }, { header: "Price", money: true }, { header: "Shared", width: 10 },
          { header: "Note", width: 40 }, { header: "Link", width: 40 }],
        rows: rows.flatMap(({ p }) => p.ideas.map((i) => [p.name, i.title, dollars(i.price_cents), i.shared ? "Yes" : "No", i.note, i.url])) },
    ]);
    const filename = view === "birthday" ? `Hints birthdays ${state.today ? String(state.today).slice(0, 4) : ""}.xlsx`.replace(" .", ".") : `Hints budget ${viewLabel(t, view)}.xlsx`.replace(/[\\/:*?"<>|]/g, "");
    const file = new File([blob], filename, { type: blob.type });
    // Phones: the share sheet lets you save to Files or send it. Computers: a normal download.
    if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch (e) { oops(e.message); }
}

