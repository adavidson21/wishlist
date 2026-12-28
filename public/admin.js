// The owner dashboard (admin.html). A file of its own so the security policy allows no inline scripts.
const TOKEN_KEY = "wishlist-token"; // same as the app (public/index.html)
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const token = (() => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } })();
const main = $("#main");
const state = { view: "overview", metrics: null, data: null, sort: "name", dir: 1, filter: "", selected: null, lockTimer: null };

async function api(path, body) {
  const res = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-wishlist-token": token || "", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || "Something went wrong."), { status: res.status, out });
  return out;
}

const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? u : null);
const money = (c) => (c == null ? "" : `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
const daysAgo = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86_400_000) : null);
const ago = (iso) => {
  const d = daysAgo(iso);
  if (d == null) return "Never";
  if (d < 1) return "Today";
  if (d < 2) return "Yesterday";
  if (d < 60) return `${d} days ago`;
  return day(iso);
};
const STALE_MAYBE = 60; // days
const AWAY = 90; // days

// ---------- ID numbers ----------
// Everyone has an ID number (#12). numTag(id) is a small "#12" link that opens their profile from anywhere here.
const byId = (id) => state.data?.people.find((p) => p.id === id);
const numTag = (id) => { const p = byId(id); return p?.num != null ? `<a href="#${p.num}" class="num" data-open="${esc(p.id)}" title="Open ${esc(p.name)}'s profile">#${p.num}</a>` : ""; };
const nameTag = (id, fallback = "Someone") => { const p = byId(id); return p ? `${esc(p.name)}${numTag(id)}` : esc(fallback); };
const circleById = (id) => state.data?.circles.find((c) => c.id === id);
const hhById = (id) => state.data?.households.find((h) => h.id === id);

function gate(message = "") {
  $("#refresh").hidden = $("#lock").hidden = $("#tabs").hidden = true;
  $("#until").textContent = "";
  main.innerHTML = `<div class="gate card">
    <h2>Enter your PIN</h2>
    <p class="muted">The dashboard shows everyone's lists, so it asks for your Hints PIN. It stays open on this computer for 30 minutes.</p>
    <form id="pinForm"><input id="pin" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" aria-label="4-digit PIN" required autofocus><br>
    <button class="primary" type="submit">Open dashboard</button></form>
    <p class="err" id="err">${esc(message)}</p></div>`;
  $("#pinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#err");
    err.textContent = "";
    try {
      await api("owner/unlock", { pin: $("#pin").value });
      await load();
    } catch (x) {
      err.textContent = x.out?.turnstile ? "Too many tries for now. Open Hints, sign in there, then try again." : x.message;
      $("#pin").select();
    }
  });
}

async function load() {
  try {
    state.data = await api("owner/dashboard");
  } catch (x) {
    if (x.status === 403 && x.out?.locked) return gate();
    if (x.status === 401) return (main.innerHTML = `<div class="gate card"><h2>Not signed in</h2><p class="muted">Open <a href="/">Hints</a> in this browser and sign in first, then come back here.</p></div>`);
    if (x.status === 404) return (main.innerHTML = `<div class="gate card"><h2>Not available</h2><p class="muted">Only the person who runs Hints can open this page.</p></div>`);
    return (main.innerHTML = `<div class="gate card"><p class="err">${esc(x.message)}</p></div>`);
  }
  $("#refresh").hidden = $("#lock").hidden = $("#tabs").hidden = false;
  const until = new Date(state.data.until);
  $("#until").textContent = `Open until ${until.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  clearTimeout(state.lockTimer);
  state.lockTimer = setTimeout(() => gate("Locked again after 30 minutes."), Math.max(0, until - Date.now()));
  state.metrics = null;
  markDupes(state.data.people);
  // Deep link: /admin#12 opens person #12.
  const n = Number((location.hash.match(/^#(\d+)$/) || [])[1]);
  const linked = n && state.data.people.find((p) => p.num === n);
  if (linked && !state.selected) { state.view = "people"; state.selected = linked.id; state.selKind = "person"; }
  show();
}

function show() {
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === state.view)));
  const n = state.data?.openReports || 0;
  $("#inboxCount").textContent = n;
  $("#inboxCount").hidden = !n;
  if (state.view === "overview") return overview();
  if (state.view === "shopping") return shopping();
  if (state.view === "activity") return activity();
  if (state.view === "inbox") return inbox();
  render();
  if (state.selected) openPanel();
}
function openPanel() {
  if (state.selKind === "circle") return openCircle(state.selected);
  if (state.selKind === "household") return openHousehold(state.selected);
  return openPerson(state.selected);
}

// ---------- Overview, Shopping and Activity tabs (owner/metrics) ----------
// Overview is the quick, friendly look; each card opens the tab with the detail behind it.
async function withMetrics(paint) {
  if (!state.metrics) {
    main.innerHTML = `<p class="muted">Loading...</p>`;
    const view = state.view;
    try {
      state.metrics = await api("owner/metrics");
    } catch (x) {
      if (x.status === 403 && x.out?.locked) return gate("Locked again after 30 minutes.");
      return (main.innerHTML = `<div class="gate card"><p class="err">${esc(x.message)}</p></div>`);
    }
    if (state.view !== view) return;
  }
  paint(state.metrics);
}
const PRIVACY_NOTE = `<div class="note">Gifts for you, and for anyone whose marks you can't see in the app, are left out of every number here, so nothing can hint at your surprises. Shoppers show only their own totals, never which gift or for whom. No gift ideas, no budgets set for you or your household, and Maybe wishes only as counts.</div>`;
const sum = (arr) => arr.reduce((n, w) => n + w.n, 0);
const lastN = (arr, k = 1) => arr[arr.length - k]?.n || 0;

function daysToChristmas() {
  const now = new Date(), y = now.getMonth() === 11 && now.getDate() > 25 ? now.getFullYear() + 1 : now.getFullYear();
  return Math.ceil((new Date(y, 11, 25) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}
function ring(n, of, label) {
  const p = of ? Math.min(1, n / of) : 0, r = 30, c = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="${r}" class="ring-track"/><circle cx="36" cy="36" r="${r}" class="ring-fill" stroke-dasharray="${c * p} ${c}"/></svg>
    <span class="ring-n">${of ? Math.round(p * 100) : 0}%</span><span class="sr">${esc(label)}</span></div>`;
}
function spark(weeks) {
  const max = Math.max(1, ...weeks.map((w) => w.n)), W = 200, H = 44;
  const pts = weeks.map((w, k) => `${(k / (weeks.length - 1)) * W},${H - 3 - (w.n / max) * (H - 6)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,${H} ${pts} ${W},${H}" class="spark-area"/><polyline points="${pts}" class="spark-line"/></svg>`;
}
const trend = (now, before) => {
  if (!now && !before) return "";
  if (!before) return `<span class="up">New this week</span>`;
  const d = Math.round(((now - before) / before) * 100);
  return d === 0 ? `<span class="muted">Same as last week</span>` : d > 0 ? `<span class="up">Up ${d}% on last week</span>` : `<span class="down">Down ${-d}% on last week</span>`;
};
const go = (view, label) => `<button class="link" data-go="${view}">${esc(label)} &rarr;</button>`;

function overview() {
  withMetrics((m) => {
    const g = m.gifts, d = state.data, all = m.segments.find((s) => s.label === "Everyone") || { people: 0, shopping: 0, budgets: 0 };
    const hh = m.segments.find((s) => s.label === "In a household"), solo = m.segments.find((s) => s.label === "On their own");
    const top = m.shoppers.filter((s) => s.gifts).slice(0, 3);
    const xmas = daysToChristmas();
    const needs = d.people.filter((p) => p.noPrice || p.noCategory).length;
    const busiest = [...m.circles].sort((a, b) => b.active30 - a.active30)[0];
    const compare = (label, a, b, fmt = (v) => v) => {
      const max = Math.max(1, a ?? 0, b ?? 0);
      return `<div class="cmp"><span class="cmp-l">${label}</span>
        <div class="cmp-bars"><div class="cmp-row"><span>Household</span><div class="cmp-track"><div class="cmp-fill" style="width:${((a ?? 0) / max) * 100}%"></div></div><b>${a == null ? "-" : fmt(a)}</b></div>
        <div class="cmp-row"><span>On their own</span><div class="cmp-track"><div class="cmp-fill alt" style="width:${((b ?? 0) / max) * 100}%"></div></div><b>${b == null ? "-" : fmt(b)}</b></div></div></div>`;
    };
    const share = (s, k) => (s?.people ? Math.round((s[k] / s.people) * 100) : null);
    main.innerHTML = `
      <section class="hero">
        <div>
          <div class="eyebrow">${xmas === 0 ? "It's Christmas" : `${xmas} ${xmas === 1 ? "day" : "days"} to Christmas`}</div>
          <div class="hero-big">${m.people.active7} ${m.people.active7 === 1 ? "person" : "people"} opened Hints this week</div>
          <div class="hero-sub">${m.people.active1} today. ${g.count} ${g.count === 1 ? "gift" : "gifts"} bought so far, ${money(g.spent) || "$0"} spent.</div>
        </div>
        <div class="hero-stats">
          <div><b>${m.people.total}</b><span>People</span></div>
          <div><b>${m.wishes.listed}</b><span>Wishes listed</span></div>
          <div><b>${m.circles.length}</b><span>Circles</span></div>
        </div>
      </section>
      <div class="ov">
        <div class="card ov-card"><h2>Shopping now</h2>
          <div class="ov-row">${ring(all.shopping, all.people, "of people have bought a gift")}<div><div class="big">${all.shopping} of ${all.people}</div><div class="muted">people have bought a gift for an occasion ahead</div></div></div>
          ${go("shopping", "Who's shopping")}</div>
        <div class="card ov-card"><h2>Using budgets</h2>
          <div class="ov-row">${ring(all.budgets, all.people, "of people use budgets")}<div><div class="big">${all.budgets} of ${all.people}</div><div class="muted">people have set a budget</div></div></div>
          ${go("shopping", "Budget users")}</div>
        <div class="card ov-card"><h2>Gifts bought <span class="muted">per week</span></h2>
          <div class="big">${lastN(g.weekly)} this week</div><div class="small">${trend(lastN(g.weekly), lastN(g.weekly, 2))}</div>
          ${spark(g.weekly)}${go("activity", "Activity")}</div>
        <div class="card ov-card"><h2>Wishes added <span class="muted">per week</span></h2>
          <div class="big">${lastN(m.wishes.weekly)} this week</div><div class="small">${trend(lastN(m.wishes.weekly), lastN(m.wishes.weekly, 2))}</div>
          ${spark(m.wishes.weekly)}${go("activity", "Activity")}</div>
        <div class="card ov-card wide"><h2>Top shoppers <span class="muted">this season</span></h2>
          ${top.length ? `<div class="podium">${top.map((s, k) => `<div class="pod p${k + 1}"><span class="medal">${k + 1}</span><b>${esc(s.name)}${numTag(s.id)}</b><span class="muted">${s.gifts} ${s.gifts === 1 ? "gift" : "gifts"}, ${money(s.spent) || "$0"}</span><span class="muted">for ${s.forPeople} ${s.forPeople === 1 ? "person" : "people"}</span></div>`).join("")}</div>` : `<p class="muted">Nobody has marked a gift yet.</p>`}
          ${go("shopping", "Every shopper")}</div>
        <div class="card ov-card wide"><h2>Households vs on their own</h2>
          ${hh?.people && solo?.people ? compare("Shopping now", share(hh, "shopping"), share(solo, "shopping"), (v) => `${v}%`)
            + compare("Use budgets", share(hh, "budgets"), share(solo, "budgets"), (v) => `${v}%`)
            + compare("Spent per shopper", hh.perShopper, solo.perShopper, money)
            : `<p class="muted">Once there are people both in households and on their own, they'll compare here.</p>`}
          ${go("shopping", "All groups")}</div>
        <div class="card ov-card wide"><h2>Links by store <span class="muted">last 30 days</span></h2>
          ${m.links?.length ? `<table class="links"><thead><tr><th>Store</th><th>Links</th><th>Name read</th><th>Price read</th></tr></thead><tbody>${m.links.map((l) => `<tr><td>${esc(l.site)}</td><td>${l.tries}</td><td>${Math.round((l.named / l.tries) * 100)}%</td><td>${Math.round((l.priced / l.tries) * 100)}%</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Stores show here after 5 links.</p>`}</div>
        <div class="card ov-card wide"><h2>Trending</h2>
          <div class="facts">
            ${m.wishes.categories[0] ? `<div><span class="muted">Most wished for</span><b>${esc(cap(m.wishes.categories[0].name))}</b></div>` : ""}
            ${g.categories[0] ? `<div><span class="muted">Most bought</span><b>${esc(cap(g.categories[0].name))}</b></div>` : ""}
            ${g.stores[0] ? `<div><span class="muted">Top store</span><b>${esc(g.stores[0].name)}</b></div>` : ""}
            ${busiest?.active30 ? `<div><span class="muted">Busiest circle</span><b>${esc(busiest.name)}</b></div>` : ""}
            ${g.groupGifts ? `<div><span class="muted">Group gifts</span><b>${g.groupGifts}</b></div>` : ""}
          </div>${go("activity", "More")}</div>
        <div class="card ov-card wide"><h2>Needs a look</h2>
          <div class="facts">
            <div><span class="muted">New people, last 12 weeks</span><b>${sum(m.people.joins)}</b></div>
            <div><span class="muted">Lists missing a price or category</span><b>${needs}</b></div>
            <div><span class="muted">Open in Inbox</span><b>${d.openReports || 0}</b></div>
          </div>${go(d.openReports ? "inbox" : "people", d.openReports ? "Inbox" : "People")}</div>
      </div>
      ${PRIVACY_NOTE}`;
  });
}

function shopping() {
  withMetrics((m) => {
    const g = m.gifts;
    main.innerHTML = `
      <div class="card"><h2>Who it appeals to <span class="muted">people who sign in, by group</span></h2>
        <div class="scroll"><table id="segments">${segmentTable(m.segments)}</table></div>
        ${m.circleSegments.length ? `<h2 class="section">By circle</h2><div class="scroll"><table>${segmentTable(m.circleSegments)}</table></div>` : ""}</div>
      <div class="card section"><h2>Shoppers <span class="muted">their own totals, never which gift or for whom</span></h2>
        <div class="scroll"><table id="shoppers"></table></div></div>
      <div class="grid2 section">
        <div class="card"><h2>Gifts by person <span class="muted">this season</span></h2>
          ${g.forWhom.length ? hbars(g.forWhom.map((f) => [byId(f.id)?.num != null ? `${f.name} #${byId(f.id).num}` : f.name, f.gifts, money(f.spent)])) : `<p class="muted">No gifts marked yet.</p>`}</div>
        <div class="card"><h2>What gets bought <span class="muted">by category</span></h2>
          ${g.categories.length ? hbars(g.categories.map((c) => [cap(c.name), c.count])) : `<p class="muted">Nothing with a category yet.</p>`}
          <h2 class="section">Where it's bought <span class="muted">by store link</span></h2>
          ${g.stores.length ? hbars(g.stores.map((c) => [c.name, c.count])) : `<p class="muted">No store links yet.</p>`}</div>
      </div>
      <div class="layout">
        <div class="card"><h2>Recent gifts <span class="muted">what and for whom, never who bought it</span></h2>
          <div class="scroll"><table>
            <thead><tr><th>Gift</th><th>For</th><th class="num">Spent</th><th>Marked</th></tr></thead>
            <tbody>${g.recent.map((r) => `<tr>
              <td>${r.kind === "idea" ? `<span class="muted">A gift idea</span>` : r.kind === "card" ? `Gift card: ${esc(cap(r.title))}` : safeUrl(r.url) ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>` : esc(r.title)}${r.groupGift ? `<span class="chip">Group gift</span>` : ""}</td>
              <td>${r.forId ? nameTag(r.forId, r.for) : esc(r.for)}</td><td class="num">${money(r.spent)}</td><td class="muted">${ago(r.at)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">No gifts marked yet.</td></tr>`}</tbody>
          </table></div></div>
        <div class="card"><h2>Past years</h2>
          <table><thead><tr><th>Year</th><th class="num">Gifts</th><th class="num">Spent</th></tr></thead>
          <tbody>${g.years.map((y) => `<tr><td>${esc(y.year)}</td><td class="num">${y.gifts}</td><td class="num">${money(y.spent)}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">No gift history yet.</td></tr>`}</tbody></table></div>
      </div>
      ${PRIVACY_NOTE}`;
    paintShoppers();
  });
}

function activity() {
  withMetrics((m) => {
    const g = m.gifts;
    const avg = g.count ? Math.round(g.spent / g.count) : null;
    main.innerHTML = `
      <div class="tiles">
        ${tile(m.people.active7, "Active this week", `${m.people.active1} today, ${m.people.active30} in 30 days`)}
        ${tile(m.people.total, "People", `${sum(m.people.joins)} joined in 12 weeks`)}
        ${tile(m.wishes.listed, "Wishes on lists", `${lastN(m.wishes.weekly)} added this week, ${m.wishes.maybes} in Maybe`)}
        ${tile(g.count, "Gifts bought", "For occasions coming up")}
        ${tile(money(g.spent) || "$0", "Spent on them", avg != null ? `About ${money(avg)} a gift` : "")}
        ${tile(g.groupGifts, "Group gifts")}
      </div>
      <div class="grid2">
        <div class="card"><h2>Gifts bought <span class="muted">per week, last 12 weeks</span></h2>${weekChart(g.weekly, "gift")}</div>
        <div class="card"><h2>Wishes added <span class="muted">per week, last 12 weeks</span></h2>${weekChart(m.wishes.weekly, "wish", "wishes")}</div>
        <div class="card"><h2>People active <span class="muted">last time they opened Hints</span></h2>
          ${hbars([["Today", m.people.active1], ["Last 7 days", m.people.active7], ["Last 30 days", m.people.active30], ["Everyone", m.people.total]])}
          <h2 class="section">New people <span class="muted">per week</span></h2>${weekChart(m.people.joins, "person", "people", 80)}</div>
        <div class="card"><h2>What people wish for <span class="muted">by category, last 12 weeks</span></h2>
          ${m.wishes.categories.length ? hbars(m.wishes.categories.map((c) => [cap(c.name), c.count])) : `<p class="muted">Nothing with a category yet.</p>`}</div>
        <div class="card"><h2>Features in use</h2>
          ${hbars([["Use budgets", m.features.budgetPeople], ["Households with budgets", m.features.budgetHouseholds], ["Notifications on", m.features.push], ["Passkeys", m.features.passkeys], ["Done shopping checks", m.features.doneShopping], ["Wish photos", m.features.photos]])}</div>
      </div>
      <div class="card"><h2>Circles</h2>
        <div class="scroll"><table>
          <thead><tr><th>Name</th><th class="num">People</th><th class="num">Active, 30 days</th><th class="num">Wishes added, 30 days</th><th class="num">Gifts this season</th></tr></thead>
          <tbody>${m.circles.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${c.people}</td><td class="num">${c.active30}</td><td class="num">${c.wishes30}</td><td class="num">${c.gifts ?? `<span class="muted">Hidden</span>`}</td></tr>`).join("")}</tbody>
        </table></div></div>
      ${PRIVACY_NOTE}`;
  });
}
const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : "");
function segmentTable(rows) {
  const cell = (n, of) => `<td class="num">${n ? `${n} <span class="muted">${pct(n, of)}</span>` : `<span class="muted">0</span>`}</td>`;
  return `<thead><tr><th>Group</th><th class="num">People</th><th class="num">Active, 30 days</th><th class="num">Shopping now</th><th class="num">Use budgets</th><th class="num">Shopped before</th><th class="num">Gifts</th><th class="num">Spent</th><th class="num">Per shopper</th></tr></thead>
    <tbody>${rows.map((g) => `<tr><td>${esc(g.label)}</td><td class="num">${g.people}</td>${cell(g.active30, g.people)}${cell(g.shopping, g.people)}${cell(g.budgets, g.people)}${cell(g.pastShoppers, g.people)}
      <td class="num">${g.gifts}</td><td class="num">${money(g.spent) || "$0"}</td><td class="num">${g.perShopper != null ? money(g.perShopper) : `<span class="muted">-</span>`}</td></tr>`).join("")}</tbody>`;
}
const SHOP_COLS = [
  ["name", "Name"], ["circles", "Circles"], ["gifts", "Gifts now", true], ["forPeople", "For how many", true], ["spent", "Spent", true],
  ["budgets", "Budgets", true], ["budgetTotal", "Budget total", true], ["pastGifts", "Past gifts", true], ["lastBought", "Last bought"], ["lastSeen", "Last seen"],
];
state.shopSort = "spent"; state.shopDir = -1;
function paintShoppers() {
  const el = $("#shoppers"); if (!el) return;
  const k = state.shopSort;
  const rows = [...state.metrics.shoppers].sort((a, b) => {
    const x = a[k], y = b[k];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * state.shopDir;
  });
  el.innerHTML = `<thead><tr>${SHOP_COLS.map(([c, l, num]) => `<th data-k="${c}" class="${num ? "num" : ""}" aria-sort="${k === c ? (state.shopDir > 0 ? "ascending" : "descending") : "none"}">${l}${k === c ? (state.shopDir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((s) => `<tr>
      <td>${esc(s.name)}${numTag(s.id)}${s.you ? `<span class="chip you">You</span>` : ""}${s.household ? `<span class="chip">Household</span>` : ""}${s.kid ? `<span class="chip">Kid</span>` : ""}</td>
      <td class="muted">${esc(s.circles)}</td>
      <td class="num">${s.gifts || `<span class="muted">0</span>`}${s.groupGifts ? ` <span class="muted" title="Group gift shares">(${s.groupGifts} group)</span>` : ""}</td>
      <td class="num">${s.forPeople || ""}</td><td class="num">${s.spent ? money(s.spent) : ""}</td>
      <td class="num">${s.budgets || ""}${s.budgets && s.household ? ` <span class="muted" title="Set as a household">shared</span>` : ""}</td><td class="num">${s.budgetTotal ? money(s.budgetTotal) : ""}</td>
      <td class="num">${s.pastGifts || ""}</td><td class="muted">${s.lastBought ? ago(s.lastBought) : ""}</td><td class="muted">${s.lastSeen ? ago(s.lastSeen) : "Never"}</td></tr>`).join("") || `<tr><td colspan="${SHOP_COLS.length}" class="muted">Nobody yet.</td></tr>`}</tbody>`;
  el.querySelector("thead").addEventListener("click", (e) => {
    const c = e.target.closest("th")?.dataset.k;
    if (!c) return;
    state.shopDir = state.shopSort === c ? -state.shopDir : (c === "name" || c === "circles" ? 1 : -1);
    state.shopSort = c;
    paintShoppers();
  });
}

const cap = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());
const wk = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
function weekChart(weeks, one, many = `${one}s`, height = 140) {
  const max = Math.max(1, ...weeks.map((w) => w.n));
  return `<div class="chart" style="height:${height}px">${weeks.map((w) => `<div class="col${w.n ? "" : " empty"}">
      <div class="bar" style="height:${(w.n / max) * 100}%"></div>
      <span class="tip">Week of ${wk(w.week)}: ${w.n} ${w.n === 1 ? one : many}</span></div>`).join("")}</div>
    <div class="axis"><span>${wk(weeks[0].week)}</span><span>This week</span></div>`;
}
function hbars(rows) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return rows.map(([name, n, extra]) => `<div class="hbar" title="${esc(name)}: ${n}${extra ? `, ${esc(extra)}` : ""}">
    <span class="name">${esc(name)}</span><div class="track"><div class="fill" style="width:${(n / max) * 100}%"></div></div>
    <span class="v">${n}</span></div>`).join("");
}

function render() {
  const d = state.data;
  const people = d.people;
  const sum = (k) => people.reduce((n, p) => n + (p[k] || 0), 0);
  const staleMaybes = people.filter((p) => p.maybes && daysAgo(p.oldestMaybe) >= STALE_MAYBE).length;
  const noPin = people.filter((p) => !p.hasPin && !p.lookedAfterBy).length;
  main.innerHTML = `
    <div class="tiles">
      ${tile(people.length, "People", people.some((p) => p.lookedAfterBy) ? `${people.filter((p) => p.lookedAfterBy).length} looked after by someone` : "")}
      ${tile(d.circles.length, "Circles")}
      ${tile(sum("wishes"), "Wishes on lists")}
      ${tile(sum("maybes"), "In Maybe", staleMaybes ? `${staleMaybes} ${staleMaybes === 1 ? "person has" : "people have"} one over ${STALE_MAYBE} days old` : "")}
      ${tile(sum("noPrice") + sum("noCategory"), "Wishes to tidy", `${sum("noPrice")} no price, ${sum("noCategory")} no category`)}
      ${tile(d.openReports, "Open in Inbox", d.openReports ? `<a href="#" data-go="inbox">Open Inbox</a>` : "", d.openReports > 0)}
      ${(() => { const n = people.filter((p) => p.dupes.length).length; return tile(n, "Possible duplicates", n ? `<a href="#" data-dupes>Show them</a>` : "", n > 0); })()}
      ${tile(noPin, "No PIN", noPin ? "Anyone with the link could sign in as them" : "", noPin > 0)}
    </div>
    <div class="layout">
      <div>
        <div class="card">
          <div class="toolbar">
            <h2 style="margin:0">People</h2><span class="grow" style="flex:1"></span>
            ${d.people.some((p) => p.dupes.length) ? `<label><input type="checkbox" id="dupesOnly"${state.dupesOnly ? " checked" : ""}> Possible duplicates only</label>` : ""}
            <label>Find <input id="filter" type="search" value="${esc(state.filter)}" placeholder="Name, #ID or circle"></label>
          </div>
          <div class="scroll"><table id="people"></table></div>
          <div class="note">Taken counts are hidden on your own list, so your surprises stay safe. They show only for people you share a circle with, the same lists where the app already shows you marks. Open someone to see the history of marks on their wishes, with who made them. Maybe wishes show as counts only.</div>
        </div>
        <div class="card section">
          <h2>Circles <span class="muted">pick one to organize it</span></h2>
          <div class="scroll"><table id="circlesTable">
            <thead><tr><th>Name</th><th class="num">People</th><th>Households</th><th>Admin</th><th>Since</th></tr></thead>
            <tbody>${d.circles.map((c) => `<tr tabindex="0" data-circle="${esc(c.id)}" class="${state.selKind === "circle" && state.selected === c.id ? "on" : ""}">
              <td>${esc(c.name)}</td><td class="num">${c.people}</td><td class="num">${c.households.length || ""}</td>
              <td>${c.admins.map((a) => nameTag(a)).join(", ")}</td><td class="muted">${day(c.since)}</td></tr>`).join("")}</tbody>
          </table></div>
        </div>
        <div class="card section">
          <h2>Households <span class="muted">pick one to organize it</span></h2>
          <div class="scroll"><table id="hhTable">
            <thead><tr><th>Name</th><th>People</th><th>Circles</th></tr></thead>
            <tbody>${d.households.map((h) => `<tr tabindex="0" data-hh="${esc(h.id)}" class="${state.selKind === "household" && state.selected === h.id ? "on" : ""}">
              <td>${esc(h.name)}</td><td>${h.people.map((id) => nameTag(id)).join(", ") || `<span class="muted">Nobody</span>`}</td>
              <td class="muted">${h.circles.map((g) => esc(circleById(g)?.name || "")).join(", ")}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">No households yet.</td></tr>`}</tbody>
          </table></div>
        </div>
      </div>
      <aside class="card panel" id="panel"><p class="muted">Pick someone to see their profile and list, or a circle or household to organize it.</p></aside>
    </div>`;
  $("#filter").addEventListener("input", (e) => { state.filter = e.target.value; paintPeople(); });
  $("#dupesOnly")?.addEventListener("change", (e) => { state.dupesOnly = e.target.checked; paintPeople(); });
  for (const [sel, attr, open] of [["#circlesTable", "circle", openCircle], ["#hhTable", "hh", openHousehold]]) {
    const tb = $(`${sel} tbody`);
    const pick = (e) => { if (e.target.closest("a")) return; const id = e.target.closest("tr")?.dataset[attr]; if (id) open(id); };
    tb.addEventListener("click", pick);
    tb.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
  }
  paintPeople();
}

function tile(n, label, sub = "", warn = false) {
  return `<div class="card tile"><div class="n${warn ? " warn-text" : ""}">${n}</div><div class="l">${esc(label)}</div>${sub ? `<div class="l">${sub}</div>` : ""}</div>`;
}

// Possible duplicates: same first name, and the same last name or one of them has none. Only a hint (two real
// people can share a name), so the panel shows both side by side before anything is deleted.
const firstOf = (p) => p.name.split(" ")[0].toLowerCase();
const lastOf = (p) => p.name.split(" ").slice(1).join(" ").toLowerCase();
function markDupes(people) {
  for (const p of people) p.dupes = people.filter((o) => o.id !== p.id && firstOf(o) === firstOf(p) && (!lastOf(o) || !lastOf(p) || lastOf(o) === lastOf(p))).map((o) => o.id);
}

const COLS = [
  ["num", "ID", true], ["name", "Name"], ["circles", "Circles"], ["wishes", "Wishes", true], ["maybes", "Maybe", true], ["taken", "Taken", true],
  ["noPrice", "No price", true], ["noCategory", "No category", true], ["lastEdit", "Last edit"], ["lastSeen", "Last seen"],
];

function paintPeople() {
  const q = state.filter.trim().toLowerCase();
  const rows = state.data.people
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.circles.toLowerCase().includes(q) || (/^#?\d+$/.test(q) && String(p.num) === q.replace("#", "")))
    .filter((p) => !state.dupesOnly || p.dupes.length)
    .sort((a, b) => {
      const k = state.sort, x = a[k], y = b[k];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * state.dir;
    });
  $("#people").innerHTML = `
    <thead><tr>${COLS.map(([k, l, num]) => `<th data-k="${k}" class="${num ? "num" : ""}" aria-sort="${state.sort === k ? (state.dir > 0 ? "ascending" : "descending") : "none"}">${l}${state.sort === k ? (state.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(personRow).join("") || `<tr><td colspan="${COLS.length}" class="muted">Nobody matches.</td></tr>`}</tbody>`;
  $("#people thead").addEventListener("click", (e) => {
    const k = e.target.closest("th")?.dataset.k;
    if (!k) return;
    state.dir = state.sort === k ? -state.dir : (k === "name" || k === "circles" ? 1 : -1);
    state.sort = k;
    paintPeople();
  });
  $("#people tbody").addEventListener("click", (e) => { if (e.target.closest("a")) return; const id = e.target.closest("tr")?.dataset.id; if (id) openPerson(id); });
  $("#people tbody").addEventListener("keydown", (e) => {
    const id = e.target.closest("tr")?.dataset.id;
    if (id && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPerson(id); }
  });
}

function personRow(p) {
  const chips = [
    p.you ? `<span class="chip you">You</span>` : "",
    p.lookedAfterBy ? `<span class="chip" title="Looked after by ${esc(p.lookedAfterBy)}">${p.kid ? "Kid" : "Looked after"}</span>` : "",
    !p.hasPin && !p.lookedAfterBy ? `<span class="chip warn">No PIN</span>` : "",
    p.dupes.length ? `<span class="chip warn" title="Same name as someone else. Check before deleting: two real people can share a name.">Possible duplicate</span>` : "",
  ].join("");
  const staleMaybe = p.maybes && daysAgo(p.oldestMaybe) >= STALE_MAYBE;
  const away = !p.lookedAfterBy && (p.lastSeen == null || daysAgo(p.lastSeen) >= AWAY);
  return `<tr tabindex="0" data-id="${esc(p.id)}" class="${state.selKind !== "circle" && state.selKind !== "household" && state.selected === p.id ? "on" : ""}">
    <td class="num idcol">${numTag(p.id)}</td>
    <td>${esc(p.name)}${chips}</td>
    <td class="muted">${esc(p.circles)}</td>
    <td class="num">${p.wishes}</td>
    <td class="num${staleMaybe ? " warn-text" : ""}" title="${p.maybes ? `Oldest added ${day(p.oldestMaybe)}` : ""}">${p.maybes || ""}</td>
    <td class="num">${p.taken == null ? `<span class="muted" title="${p.you ? "Hidden on your own list" : "You don't share a circle"}">·</span>` : p.taken || ""}</td>
    <td class="num">${p.noPrice || ""}</td>
    <td class="num">${p.noCategory || ""}</td>
    <td class="muted">${p.lastEdit ? ago(p.lastEdit) : ""}</td>
    <td class="${away ? "warn-text" : "muted"}">${p.lookedAfterBy ? `By ${esc(p.lookedAfterBy)}` : ago(p.lastSeen)}</td>
  </tr>`;
}

function highlight() {
  const k = state.selKind, id = state.selected;
  document.querySelectorAll("#people tbody tr").forEach((tr) => tr.classList.toggle("on", k === "person" && tr.dataset.id === id));
  document.querySelectorAll("#circlesTable tbody tr").forEach((tr) => tr.classList.toggle("on", k === "circle" && tr.dataset.circle === id));
  document.querySelectorAll("#hhTable tbody tr").forEach((tr) => tr.classList.toggle("on", k === "household" && tr.dataset.hh === id));
}
// Opens a panel from any tab: switches to People first.
function toPeople() {
  if (state.view === "people" && $("#panel")) return;
  state.view = "people";
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === "people")));
  render();
  scrollTo(0, 0);
}
async function openPerson(id) {
  state.selected = id;
  state.selKind = "person";
  toPeople();
  highlight();
  const p0 = byId(id);
  if (p0?.num != null) history.replaceState(null, "", `#${p0.num}`);
  const panel = $("#panel");
  panel.innerHTML = `<p class="muted">Loading...</p>`;
  let d, prof;
  try {
    [d, prof] = await Promise.all([api(`owner/person?member=${encodeURIComponent(id)}`), api(`owner/profile?member=${encodeURIComponent(id)}`)]);
  } catch (x) {
    if (x.status === 403 && x.out?.locked) return gate("Locked again after 30 minutes.");
    panel.innerHTML = `<p class="err">${esc(x.message)}</p>`;
    return;
  }
  if (state.selected !== id) return;
  const maybe = d.member.you
    ? (d.maybes.length ? d.maybes.map((i) => itemHtml(i, false)).join("") : `<p class="muted">Nothing in your Maybe.</p>`)
    : `<p class="muted">${d.maybeCount ? `${d.maybeCount} in Maybe. Oldest added ${day(d.oldestMaybe)}.` : "Nothing in Maybe."} What's in someone's Maybe stays private to them.</p>`;
  panel.innerHTML = `
    <h2>${esc(d.member.name)}${numTag(id)}${d.member.you ? `<span class="chip you">You</span>` : ""}</h2>
    ${profileHtml(prof)}
    ${organizeHtml(prof)}
    ${personActions(d.member)}
    ${d.marksShown ? "" : `<div class="note">${d.member.you ? "Taken marks are hidden on your own list." : "Taken marks are hidden: you don't share a circle with them."}</div>`}
    <h2 class="section">On their list <span class="muted">(${d.wishes.length})</span></h2>
    ${d.wishes.length ? d.wishes.map((i) => itemHtml(i, d.marksShown, true)).join("") : `<p class="muted">Nothing on their list yet.</p>`}
    ${d.marksShown ? `<h2 class="section">Mark history</h2><div id="markHist"><button class="small" data-hist="${esc(id)}">Show who marked what</button></div>` : ""}
    <h2 class="section">Maybe</h2>
    ${maybe}`;
}

// Every mark, unmark and blocked try on their wishes (owner/marks), loaded only when asked for.
const HIST = {
  mark: "marked it", unmark: "took the mark back", join: "joined the group gift", leave: "left the group gift",
  blocked: "tried to mark it, but it was taken", also: "said they bought it too", returned: "doesn't have the extra one anymore",
};
async function showMarks(id) {
  const box = $("#markHist");
  box.innerHTML = `<p class="muted">Loading...</p>`;
  try {
    const { marks } = await api(`owner/marks?member=${encodeURIComponent(id)}`);
    if (state.selected !== id) return;
    const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
    // One block per wish, the one that changed last first, each oldest to newest.
    const wishes = new Map();
    for (const m of marks) wishes.set(m.itemId, [m, ...(wishes.get(m.itemId) || [])]);
    box.innerHTML = [...wishes.values()].map((list) => `<div class="item"><div><div class="t">${esc(list.at(-1).title)}</div>
      ${list.map((m) => `<div class="muted" style="font-size:13px">${esc(when(m.at))}: <strong>${esc(m.by)}</strong> ${HIST[m.action] || esc(m.action)}</div>`).join("")}</div></div>`).join("")
      || `<p class="muted">Nobody has marked anything on their list yet.</p>`;
    box.insertAdjacentHTML("beforeend", `<div class="note">Marks someone took back before this history was added aren't here.</div>`);
  } catch (x) { box.innerHTML = `<p class="err">${esc(x.message)}</p>`; }
}

// ---------- cleanup actions on one person (owner/trust, owner/delete) ----------
function dupeCompare(p) {
  if (!p?.dupes.length) return "";
  const all = [p, ...p.dupes.map((id) => state.data.people.find((x) => x.id === id)).filter(Boolean)];
  return `<div class="note"><strong>Possible duplicate.</strong> Same name as ${p.dupes.length === 1 ? "another account" : `${p.dupes.length} other accounts`}. Keep the one they actually use.
    <table style="margin-top:8px"><thead><tr><th>Account</th><th class="num">Wishes</th><th>Joined</th><th>Last seen</th></tr></thead><tbody>
    ${all.map((x) => `<tr><td>${x.id === p.id ? `<strong>This one</strong>` : `<a href="#" data-open="${esc(x.id)}">${esc(x.name)}</a>`}${x.you ? `<span class="chip you">You</span>` : ""}${x.lookedAfterBy ? `<span class="chip">Looked after</span>` : ""}<div class="muted" style="font-size:12px">${esc(x.circles)}</div></td>
      <td class="num">${x.wishes + (x.maybes || 0)}</td><td class="muted">${day(x.since)}</td><td class="muted">${x.lookedAfterBy ? `By ${esc(x.lookedAfterBy)}` : ago(x.lastSeen)}</td></tr>`).join("")}
    </tbody></table></div>`;
}
function personActions(member) {
  const p = state.data.people.find((x) => x.id === member.id);
  if (!p) return "";
  if (member.you) return dupeCompare(p);
  return `${dupeCompare(p)}<div class="actions" id="actions">
      <button class="small" id="trustBtn" title="Raised: only the app's daily AI cap applies to them, no per-person limits">${p.trusted ? "AI limits: raised. Set back to normal" : "Raise AI limits"}</button>
      <button class="small danger" id="delBtn">Delete account</button>
    </div><div id="confirmBox"></div>`;
}
document.addEventListener("click", async (e) => {
  const go = e.target.closest("[data-go]");
  if (go) { e.preventDefault(); state.view = go.dataset.go; return show(); }
  if (e.target.closest("[data-dupes]")) { e.preventDefault(); state.dupesOnly = true; state.view = "people"; return show(); }
  const hist = e.target.closest("[data-hist]");
  if (hist) return showMarks(hist.dataset.hist);
  const pick = e.target.closest("[data-open]");
  if (pick) { e.preventDefault(); return openPerson(pick.dataset.open); }
  const oc = e.target.closest("[data-open-circle]");
  if (oc) { e.preventDefault(); return openCircle(oc.dataset.openCircle); }
  const oh = e.target.closest("[data-open-hh]");
  if (oh) { e.preventDefault(); return openHousehold(oh.dataset.openHh); }
  const m = e.target.closest("[data-manage]");
  if (m) { e.preventDefault(); return manage(m); }
  if (state.selKind && state.selKind !== "person") return;
  const id = state.selected;
  const p = id && state.data?.people.find((x) => x.id === id);
  if (!p) return;
  if (e.target.id === "trustBtn") {
    e.target.disabled = true;
    try {
      await api("owner/trust", { memberId: id, on: !p.trusted });
      p.trusted = !p.trusted;
      toast(p.trusted ? `Raised AI limits for ${p.name}` : `${p.name} is back to normal AI limits`);
      openPerson(id);
    } catch (x) { toast(x.message); e.target.disabled = false; }
  }
  if (e.target.id === "delBtn") {
    $("#confirmBox").innerHTML = `<div class="confirm">
      <strong>Delete ${esc(p.name)}'s account?</strong> Their list, Maybe, ideas, chats and place in every circle go away for good, along with gifts they marked for others and gifts marked for them. A circle only they used goes too. This can't be undone.
      ${p.lookedAfterBy ? `<br>${esc(p.lookedAfterBy)} looks after this list.` : ""}
      <input id="delName" placeholder="Type ${esc(p.name)} to confirm" autocomplete="off">
      <div class="actions"><button class="small danger solid" id="delYes" disabled>Delete for good</button><button class="small" id="delNo">Cancel</button></div></div>`;
    $("#delName").focus();
    $("#delName").addEventListener("input", (ev) => { $("#delYes").disabled = ev.target.value.trim().toLowerCase() !== p.name.toLowerCase(); });
  }
  const fix = e.target.closest("[data-fix]");
  if (fix) {
    const box = fix.closest(".item").querySelector(".fixbox");
    if (box.innerHTML) { box.innerHTML = ""; return; }
    box.innerHTML = `<form class="confirm" style="border-color:var(--line-strong);background:var(--panel)" data-item="${esc(fix.dataset.fix)}">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <label class="muted" style="font-size:13px">Price $ <input name="price" inputmode="decimal" style="width:90px" value="${esc(fix.dataset.price)}" placeholder="None"></label>
        <label class="muted" style="font-size:13px">Category <select name="category" style="font:inherit;padding:6px;border-radius:8px">
          <option value="">None</option>${CATS.map((c) => `<option value="${c}"${c === fix.dataset.cat ? " selected" : ""}>${cap(c)}</option>`).join("")}</select></label>
      </div>
      <div class="muted" style="font-size:12px;margin-top:6px">${esc(p.name)} will see the change on their list.</div>
      <div class="actions"><button class="small primary" type="submit">Save</button><button class="small" type="button" data-fixno>Cancel</button></div></form>`;
    box.querySelector("input").focus();
    box.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.target, btn = f.querySelector("[type=submit]");
      btn.disabled = true;
      const change = {};
      if (f.price.value.trim() !== String(fix.dataset.price)) change.price = f.price.value.trim();
      if (f.category.value !== fix.dataset.cat) change.category = f.category.value || null;
      if (!Object.keys(change).length) { box.innerHTML = ""; return; }
      try {
        await api("owner/wish", { itemId: f.dataset.item, ...change });
        toast("Saved");
        const scroll = $("#panel").scrollTop;
        await load();
        $("#panel").scrollTop = scroll;
      } catch (x) {
        if (x.status === 403 && x.out?.locked) return gate("Locked again after 30 minutes.");
        toast(x.message); btn.disabled = false;
      }
    });
    return;
  }
  if (e.target.closest("[data-fixno]")) { e.target.closest(".fixbox").innerHTML = ""; return; }
  if (e.target.id === "delNo") $("#confirmBox").innerHTML = "";
  if (e.target.id === "delYes") {
    e.target.disabled = true;
    try {
      await api("owner/delete", { memberId: id });
      toast(`Deleted ${p.name}`);
      state.selected = null;
      await load();
    } catch (x) { toast(x.message); e.target.disabled = false; }
  }
});

// ---------- Profile and organizing (owner/profile, owner/manage) ----------
// Buttons carry what to change: data-manage="<action>", data-args='{"memberId":...}', and optionally data-fields
// ("key:#inputSelector,...") for values typed or picked in the panel. data-sure asks for a second click first.
const args = (o) => esc(JSON.stringify(o));
const btn = (label, action, a, { fields = "", sure = "", cls = "small" } = {}) =>
  `<button class="${cls}" data-manage="${action}" data-args="${args(a)}"${fields ? ` data-fields="${esc(fields)}"` : ""}${sure ? ` data-sure-text="${esc(sure)}"` : ""}>${label}</button>`;
const peopleOptions = (list, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ""}${list
  .sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} #${p.num}</option>`).join("")}`;
const circleLink = (id) => `<a href="#" data-open-circle="${esc(id)}">${esc(circleById(id)?.name || "Circle")}</a>`;
const hhLink = (id, label) => `<a href="#" data-open-hh="${esc(id)}">${esc(label || hhById(id)?.name || "Household")}</a>`;
const bday = (v) => { if (!v) return ""; const [mm, dd] = v.split("-").map(Number); return new Date(2024, mm - 1, dd).toLocaleDateString(undefined, { month: "long", day: "numeric" }); };

function profileHtml(p) {
  const sizes = Object.entries(p.profile.sizes || {}).filter(([, v]) => v).map(([k, v]) => `${cap(k)} ${v}`).join(", ");
  const rows = [
    ["ID", `#${p.num}`],
    ["Name", `${esc(p.first)} ${p.last ? esc(p.last) : `<span class="muted">(no last name)</span>`}`],
    ["Joined", day(p.since)],
    p.profile.birthday && ["Birthday", bday(p.profile.birthday)],
    ["Kind", p.justMe ? "Someone only one person shops for" : p.lookedAfterBy ? (p.kid ? "Kid, looked after" : "Looked after (doesn't sign in yet)") : p.kid ? "Kid, signs in" : "Signs in on their own"],
    p.lookedAfterBy && ["Looked after by", nameTag(p.lookedAfterBy.id, p.lookedAfterBy.name)],
    p.looksAfter.length && ["Looks after", p.looksAfter.map((x) => nameTag(x.id, x.name)).join(", ")],
    ["Household", p.household ? `${hhLink(p.household.id, p.household.name)}${p.household.people.length ? `<div class="muted" style="font-size:13px">With ${p.household.people.map((x) => nameTag(x.id, x.name)).join(", ")}</div>` : ""}` : `<span class="muted">None</span>`],
    ["Circles", p.circles.length ? p.circles.map((c) => `${circleLink(c.id)}${c.admin ? `<span class="chip">${c.admin === "main" ? "Admin" : "Co-admin"}</span>` : ""}`).join(", ") : `<span class="muted">None</span>`],
    !p.lookedAfterBy && !p.justMe && ["Sign-in", `${p.signIn.devices} ${p.signIn.devices === 1 ? "device" : "devices"}${p.signIn.pin ? ", PIN" : `, <span class="warn-text">no PIN</span>`}${p.signIn.passkeys ? `, ${p.signIn.passkeys} passkey${p.signIn.passkeys === 1 ? "" : "s"}` : ""}${p.signIn.lastSeen ? `. Last seen ${ago(p.signIn.lastSeen).toLowerCase()}` : ""}`],
    p.profile.bio && ["About", esc(p.profile.bio)],
    p.profile.likes?.length && ["Likes", esc(p.profile.likes.join(", "))],
    p.profile.dislikes?.length && ["Not into", esc(p.profile.dislikes.join(", "))],
    sizes && ["Sizes", esc(sizes)],
  ].filter(Boolean);
  return `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
}

function organizeHtml(p) {
  const d = state.data, id = p.id;
  const notIn = d.circles.filter((c) => !p.circles.some((x) => x.id === c.id));
  const keepers = d.people.filter((x) => !x.lookedAfterById && !x.justMe && x.id !== id && x.id !== p.lookedAfterBy?.id);
  const hhChoices = d.households.filter((h) => h.id !== p.household?.id);
  return `<details class="note" style="color:var(--ink)"${state.orgOpen ? " open" : ""} id="orgBox"><summary style="cursor:pointer;font-weight:700">Organize ${esc(p.first)}</summary>
    <h2 class="section" style="font-size:14px">Name</h2>
    <div class="rename"><input id="rnFirst" value="${esc(p.first)}" aria-label="First name" placeholder="First name"><input id="rnLast" value="${esc(p.last)}" aria-label="Last name" placeholder="Last name">
      ${btn("Save name", "rename", { memberId: id }, { fields: "first:#rnFirst,last:#rnLast" })}</div>
    ${p.justMe ? `<p class="muted">Only one person shops for ${esc(p.first)}, so they stay out of circles and households.</p>` : `
    <h2 class="section" style="font-size:14px">Circles</h2>
    <div class="org">${p.circles.map((c) => `<div class="org-row"><span class="who">${circleLink(c.id)}${c.viaHousehold ? `<span class="chip">Through household</span>` : ""}</span>
      <span class="btns">${c.viaHousehold ? "" : btn("Take out", "circle", { memberId: id, groupId: c.id, on: false }, { sure: "Sure?" })}</span></div>`).join("") || `<p class="muted">Not in any circle.</p>`}</div>
    ${notIn.length ? `<div class="org-add"><select id="addCircle" aria-label="Circle to add them to">${notIn.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select>
      ${btn("Add to circle", "circle", { memberId: id, on: true }, { fields: "groupId:#addCircle" })}</div>` : ""}
    <h2 class="section" style="font-size:14px">Household</h2>
    <div class="org-add"><select id="moveHh" aria-label="Household">
      ${p.household ? `<option value="" disabled selected>Move to...</option><option value="none">No household</option>` : `<option value="" disabled selected>Put in...</option>`}
      <option value="new">A new household</option>
      ${hhChoices.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("")}</select>
      ${btn(p.household ? "Move" : "Put in household", "household", { memberId: id }, { fields: "householdId:#moveHh" })}</div>
    <p class="muted" style="font-size:12px;margin:6px 0 0">Joining a household puts them in every circle it's in. Leaving drops the circles they were only in through it (never their last one).</p>`}
    ${p.lookedAfterBy && !p.justMe ? `<h2 class="section" style="font-size:14px">Looked after by</h2>
      <div class="org-add"><select id="keeper" aria-label="Who looks after them">${peopleOptions(keepers)}</select>
      ${btn("Hand over", "manager", { memberId: id }, { fields: "toId:#keeper" })}</div>
      <p class="muted" style="font-size:12px;margin:6px 0 0">The new person gets a notification. Any invite link already sent for ${esc(p.first)} stops working.</p>` : ""}
    <p class="muted" style="font-size:12px">Changes here go straight through, without asking anyone, and nobody is notified (except a new keeper).</p>
  </details>`;
}

async function openCircle(gid) {
  state.selected = gid;
  state.selKind = "circle";
  toPeople();
  highlight();
  history.replaceState(null, "", location.pathname);
  const c = circleById(gid), d = state.data, panel = $("#panel");
  if (!c) { panel.innerHTML = `<p class="muted">That circle is gone.</p>`; return; }
  const admins = new Set(c.admins);
  const viaHh = new Set(c.households.flatMap((h) => hhById(h)?.people || []));
  const members = c.members.map((m) => ({ ...m, p: byId(m.id) })).filter((m) => m.p).sort((a, b) => a.p.name.localeCompare(b.p.name));
  const outside = d.people.filter((p) => !c.members.some((m) => m.id === p.id) && !p.justMe);
  const hhOut = d.households.filter((h) => !c.households.includes(h.id));
  panel.innerHTML = `
    <h2>${esc(c.name)} <span class="muted">circle</span></h2>
    <div class="rename"><input id="cName" value="${esc(c.name)}" aria-label="Circle name">${btn("Rename", "circleName", { groupId: gid }, { fields: "name:#cName" })}</div>
    <h2 class="section">Households <span class="muted">(${c.households.length})</span></h2>
    <div class="org">${c.households.map((h) => `<div class="org-row"><span class="who">${hhLink(h)}<div class="muted" style="font-size:12px">${(hhById(h)?.people || []).map((id) => nameTag(id)).join(", ")}</div></span>
      <span class="btns">${btn("Take out", "householdCircle", { householdId: h, groupId: gid, on: false }, { sure: "Sure?" })}</span></div>`).join("") || `<p class="muted">No whole households in it.</p>`}</div>
    ${hhOut.length ? `<div class="org-add"><select id="addHh" aria-label="Household to add">${hhOut.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("")}</select>
      ${btn("Add household", "householdCircle", { groupId: gid, on: true }, { fields: "householdId:#addHh" })}</div>` : ""}
    <h2 class="section">People <span class="muted">(${members.length})</span></h2>
    <div class="org">${members.map(({ id, direct, p }) => `<div class="org-row"><span class="who">${nameTag(id)}
        ${c.admins[0] === id ? `<span class="chip you">Admin</span>` : admins.has(id) ? `<span class="chip you">Co-admin</span>` : ""}
        ${p.lookedAfterById ? `<span class="chip">Looked after</span>` : ""}${!direct && viaHh.has(id) ? `<span class="chip">Through household</span>` : ""}</span>
      <span class="btns">
        ${p.lookedAfterById ? "" : admins.has(id) ? (c.admins.length > 1 ? btn("Not admin", "circleAdmin", { groupId: gid, memberId: id, on: false }) : "") : btn("Make admin", "circleAdmin", { groupId: gid, memberId: id, on: true })}
        ${!direct && viaHh.has(id) ? "" : btn("Take out", "circle", { memberId: id, groupId: gid, on: false }, { sure: "Sure?" })}
      </span></div>`).join("")}</div>
    ${outside.length ? `<div class="org-add"><select id="addPerson" aria-label="Person to add">${peopleOptions(outside)}</select>
      ${btn("Add to circle", "circle", { groupId: gid, on: true }, { fields: "memberId:#addPerson" })}</div>` : ""}
    <p class="muted" style="font-size:12px">People in it through their household come out with the household. Changes go straight through, without asking, and nobody is notified.</p>`;
}

async function openHousehold(hid) {
  state.selected = hid;
  state.selKind = "household";
  toPeople();
  highlight();
  history.replaceState(null, "", location.pathname);
  const h = hhById(hid), d = state.data, panel = $("#panel");
  if (!h) { panel.innerHTML = `<p class="muted">That household is gone (a household goes away when the last person leaves it).</p>`; return; }
  const free = d.people.filter((p) => !p.householdId && !p.justMe);
  const out = d.circles.filter((c) => !h.circles.includes(c.id));
  panel.innerHTML = `
    <h2>${esc(h.name)} <span class="muted">household</span></h2>
    <div class="rename"><input id="hName" value="${h.named ? esc(h.name) : ""}" placeholder="${esc(h.name)} (made from their names)" aria-label="Household name">${btn("Rename", "householdName", { householdId: hid }, { fields: "name:#hName" })}</div>
    <h2 class="section">People <span class="muted">(${h.people.length})</span></h2>
    <div class="org">${h.people.map((id) => `<div class="org-row"><span class="who">${nameTag(id)}${byId(id)?.lookedAfterById ? `<span class="chip">Looked after</span>` : ""}</span>
      <span class="btns">${btn("Take out", "household", { memberId: id, householdId: null }, { sure: "Sure?" })}</span></div>`).join("")}</div>
    <div class="org-add"><select id="addToHh" aria-label="Person to add">${free.length ? peopleOptions(free) : `<option value="">Everyone is in a household</option>`}</select>
      ${btn("Add to household", "household", { householdId: hid }, { fields: "memberId:#addToHh" })}</div>
    <p class="muted" style="font-size:12px;margin:6px 0 0">Only people in no household are listed. To move someone from another household, open them and use Move.</p>
    <h2 class="section">Circles <span class="muted">(${h.circles.length})</span></h2>
    <div class="org">${h.circles.map((g) => `<div class="org-row"><span class="who">${circleLink(g)}</span>
      <span class="btns">${btn("Take out", "householdCircle", { householdId: hid, groupId: g, on: false }, { sure: "Sure?" })}</span></div>`).join("") || `<p class="muted">Not in any circle as a household.</p>`}</div>
    ${out.length ? `<div class="org-add"><select id="hhCircle" aria-label="Circle">${out.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select>
      ${btn("Add to circle", "householdCircle", { householdId: hid, on: true }, { fields: "groupId:#hhCircle" })}</div>` : ""}
    <p class="muted" style="font-size:12px">Everyone in the household is in each of its circles, including people added later.</p>`;
}

async function manage(b) {
  if (b.dataset.sureText && !b.dataset.sure) {
    b.dataset.sure = "1";
    const was = b.textContent;
    b.textContent = b.dataset.sureText;
    b.classList.add("danger");
    setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = was; b.classList.remove("danger"); } }, 4000);
    return;
  }
  const a = { action: b.dataset.manage, ...JSON.parse(b.dataset.args || "{}") };
  for (const pair of (b.dataset.fields || "").split(",").filter(Boolean)) {
    const [k, sel] = pair.split(":");
    const v = $(sel)?.value ?? "";
    a[k] = k === "householdId" && v === "none" ? null : v;
    if (!v && k !== "last" && k !== "name") return toast("Pick one first.");
  }
  if (a.action === "circle" && typeof a.on !== "boolean") a.on = true;
  state.orgOpen = !!$("#orgBox")?.open;
  b.disabled = true;
  try {
    await api("owner/manage", a);
    toast("Saved");
    const scroll = $("#panel").scrollTop;
    await load();
    if ($("#panel")) $("#panel").scrollTop = scroll;
  } catch (x) {
    if (x.status === 403 && x.out?.locked) return gate("Locked again after 30 minutes.");
    toast(x.message);
    b.disabled = false;
  }
}

// ---------- Inbox tab (reports, reports/done, reports/delete) ----------
async function inbox() {
  main.innerHTML = `<p class="muted">Loading...</p>`;
  let reports;
  try { ({ reports } = await api("reports")); }
  catch (x) { return (main.innerHTML = `<div class="gate card"><p class="err">${esc(x.message)}</p></div>`); }
  if (state.view !== "inbox") return;
  const open = reports.filter((r) => !r.done), done = reports.filter((r) => r.done);
  state.data.openReports = open.length;
  $("#inboxCount").textContent = open.length;
  $("#inboxCount").hidden = !open.length;
  const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const row = (r) => `<div class="report${r.done ? " done" : ""}">
      <div>
        <div><strong>${r.kind === "note" ? `Note from ${esc(r.from?.name || "someone")}` : `Problem${r.count > 1 ? `, ${r.count} times` : ""}`}</strong>
          ${r.kind === "note" && r.from ? numTag(r.from.id) : ""}<span class="muted" style="font-size:13px"> ${esc(when(r.lastAt))}${r.kind !== "note" && r.from ? `, ${esc(r.from.name)}` : ""}</span>${r.kind !== "note" && r.from ? numTag(r.from.id) : ""}</div>
        <div class="body">${esc(r.body)}</div>
        ${r.detail ? `<details><summary class="muted" style="font-size:13px;cursor:pointer">Details</summary><pre>${esc(r.detail)}</pre></details>` : ""}
      </div>
      <div class="btns">
        <button class="small${r.done ? "" : " primary"}" data-rdone="${esc(r.id)}" data-on="${r.done ? "" : "1"}">${r.done ? "Reopen" : "Done"}</button>
        <button class="small danger" data-rdel="${esc(r.id)}">Delete</button>
      </div></div>`;
  main.innerHTML = `
    <div class="card"><div class="toolbar"><h2 style="margin:0">Open <span class="muted">(${open.length})</span></h2><span style="flex:1"></span>
      ${open.length > 1 ? `<button class="small" id="allDone">Mark all done</button>` : ""}</div>
      ${open.length ? open.map(row).join("") : `<p class="muted">All clear. Nothing new.</p>`}</div>
    ${done.length ? `<div class="card section"><h2>Done <span class="muted">(${done.length})</span></h2>${done.map(row).join("")}
      <p class="muted" style="font-size:13px">Done cards, and problems that stop happening, clear themselves after 90 days.</p></div>` : ""}`;
  const act = async (b, path, data, msg) => {
    b.disabled = true;
    try { await api(path, data); toast(msg); inbox(); }
    catch (x) { toast(x.message); b.disabled = false; }
  };
  main.querySelectorAll("[data-rdone]").forEach((b) => (b.onclick = () => act(b, "reports/done", { id: b.dataset.rdone, done: !!b.dataset.on }, b.dataset.on ? "Marked done" : "Reopened")));
  main.querySelectorAll("[data-rdel]").forEach((b) => (b.onclick = () => {
    if (b.dataset.sure) return act(b, "reports/delete", { id: b.dataset.rdel }, "Deleted");
    b.dataset.sure = "1";
    b.textContent = "Delete for good?";
    b.classList.add("solid");
    setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete"; b.classList.remove("solid"); } }, 4000);
  }));
  const all = $("#allDone");
  if (all) all.onclick = async () => {
    all.disabled = true;
    try { for (const r of open) await api("reports/done", { id: r.id, done: true }); toast(`Marked ${open.length} done`); }
    catch (x) { toast(x.message); }
    inbox();
  };
}

let toastTimer;
function toast(msg) {
  document.querySelector(".toast")?.remove();
  const t = Object.assign(document.createElement("div"), { className: "toast", textContent: msg, role: "status" });
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 3000);
}

const CATS = ["beauty", "tech", "clothing", "shoes", "accessories", "home", "kitchen", "books", "toys", "outdoors", "treats", "experiences", "other"];
function itemHtml(i, marks, editable = false) {
  const src = i.image_url && (safeUrl(i.image_url) || String(i.image_url).startsWith("/api/photo?")) ? i.image_url : null;
  const img = src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-gone="ph">` : `<div class="ph"></div>`;
  const bits = [money(i.price_cents), i.category, i.brand, i.size && `Size ${i.size}`, i.color].filter(Boolean).map(esc);
  const flags = [
    i.priority === "must" ? `<span class="chip">Top pick</span>` : "",
    i.quantity !== 1 ? `<span class="chip">${i.quantity === 0 ? "Any number" : `Wants ${i.quantity}`}</span>` : "",
    i.price_cents == null ? `<span class="chip warn">No price</span>` : "",
    !i.category ? `<span class="chip warn">No category</span>` : "",
    editable ? `<button class="small" style="margin-left:6px" data-fix="${esc(i.id)}" data-price="${i.price_cents == null ? "" : i.price_cents / 100}" data-cat="${esc(i.category || "")}">Fix price or category</button>` : "",
  ].join("");
  let taken = "";
  if (marks && i.taken) {
    const left = i.quantity === 0 ? null : Math.max(0, i.quantity - i.taken.qty);
    if (i.taken.groupGift) taken = `<span class="chip">Group gift</span>`;
    else if (i.taken.qty) taken = `<span class="chip">${left === 0 ? "Taken" : `${i.taken.qty} taken`}</span>`;
  }
  return `<div class="item">${img}<div>
    <div class="t">${safeUrl(i.url) ? `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a>` : esc(i.title)}${taken}</div>
    <div class="muted" style="font-size:13px">${bits.join(" · ")}</div>
    <div>${flags}</div>
    ${i.notes ? `<div class="muted" style="font-size:13px">${esc(i.notes)}</div>` : ""}
    <div class="fixbox"></div>
    <div class="muted" style="font-size:12px">Added ${day(i.created_at)}${i.updated_at && i.updated_at !== i.created_at ? `, edited ${day(i.updated_at)}` : ""}</div>
  </div></div>`;
}

$("#refresh").addEventListener("click", load);
main.addEventListener("click", (e) => {
  const v = e.target.closest("[data-go]")?.dataset.go;
  if (v) { state.view = v; show(); scrollTo(0, 0); }
});
$("#tabs").addEventListener("click", (e) => {
  const v = e.target.closest("button")?.dataset.view;
  if (v && v !== state.view) { state.view = v; show(); }
});
$("#lock").addEventListener("click", async () => {
  await api("owner/lock", {}).catch(() => {});
  state.selected = null;
  gate();
});

if (!token) main.innerHTML = `<div class="gate card"><h2>Not signed in</h2><p class="muted">Open <a href="/">Hints</a> in this browser and sign in first, then come back here.</p></div>`;
else load();

// Pictures that don't load become a grey box (no inline onerror: the security policy blocks inline handlers).
document.addEventListener("error", (e) => {
  const el = e.target;
  if (el instanceof HTMLImageElement && el.dataset.gone === "ph") el.replaceWith(Object.assign(document.createElement("div"), { className: "ph" }));
}, true);
