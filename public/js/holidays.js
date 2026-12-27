// Holidays each person celebrates: Mother's Day, Father's Day and Valentine's Day are per person (everything else a
// circle keeps applies to everyone in it). All start off; only the person, or whoever looks after them, turns one on.
// The choices come from the server as { offered, mine, asked } (GET me: me.holidays, and holidays on people you look
// after) and save with "POST holidays/mine". Asked once, on My list, with a Not now that never asks again.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
import { $, DI } from "./base.js";
import { PENCIL, api, closeSheet, oops, openSheet, render as paint, state, toast, wireForm } from "./core.js";
import { bdLabel, bdayPick } from "./profile.js";
import { seg, swRow, wireSeg } from "./settings.js";
import { draw as render, html, nothing, raw } from "./view.js";

export const CELEBRATE = {
  mothers: ["Mother's Day", "Second Sunday in May"],
  fathers: ["Father's Day", "Third Sunday in June"],
  valentines: ["Valentine's Day", "February 14, just within your household"],
};
const rowId = (pre, k) => `${pre}-${k}`;
// The switches, one per holiday offered (built with swRow, which escapes; returns a string).
export const celebrateRows = (ch, pre) => ch.offered.map((k) => swRow(rowId(pre, k), CELEBRATE[k][0], CELEBRATE[k][1], ch.mine.includes(k))).join("");
const picked = (el, ch, pre) => ch.offered.filter((k) => $(`#${rowId(pre, k)}`, el)?.getAttribute("aria-checked") === "true");
const save = async (ch, kinds, as) => {
  await api("holidays/mine", { kinds, as: as || undefined });
  ch.mine = kinds;
  ch.asked = true;
};

// Switches that save as soon as they're flipped (Profile, and profiles you look after).
export function wireCelebrate(el, ch, pre, as = null) {
  for (const k of ch.offered) {
    const btn = $(`#${rowId(pre, k)}`, el);
    if (!btn) continue;
    btn.onclick = async () => {
      const on = btn.getAttribute("aria-checked") !== "true";
      btn.setAttribute("aria-checked", String(on));
      btn.disabled = true;
      try { await save(ch, picked(el, ch, pre), as); toast(on ? `${CELEBRATE[k][0]} is on` : `${CELEBRATE[k][0]} is off`); }
      catch (e) { btn.setAttribute("aria-checked", String(!on)); oops(e.message); }
      btn.disabled = false;
    };
  }
}

// The one-time My list card. Shown only while there's something per person to answer and they haven't yet.
export function celebrateCard() {
  const ch = state.me?.holidays;
  if (!ch || ch.asked || !ch.offered.length) return "";
  return `<section class="held-card slide" id="celebrateCard">
    <h4>Do you celebrate any of these?</h4>
    <p class="sub">Your people will see them as gift days for you. Leave them off if not. You can change this anytime in Profile.</p>
    <div class="cel-rows">${celebrateRows(ch, "cel")}</div>
    <div class="actions"><button class="btn quiet" type="button" id="celNo">Not now</button><button class="btn primary" type="button" id="celYes">Done</button></div>
  </section>`;
}
export function wireCelebrateCard(v) {
  const card = $("#celebrateCard", v), ch = state.me?.holidays;
  if (!card || !ch) return;
  for (const k of ch.offered) {
    const btn = $(`#${rowId("cel", k)}`, card);
    btn.onclick = () => btn.setAttribute("aria-checked", String(btn.getAttribute("aria-checked") !== "true"));
  }
  const finish = async (b, kinds) => {
    b.disabled = true;
    try { await save(ch, kinds); toast(kinds.length ? "Saved. Change it anytime in Profile." : "No problem. It's in Profile if you change your mind."); paint(); }
    catch (e) { oops(e.message); b.disabled = false; }
  };
  $("#celNo", card).onclick = (e) => finish(e.currentTarget, []);
  $("#celYes", card).onclick = (e) => finish(e.currentTarget, picked(card, ch, "cel"));
}

// ---------- life dates (Profile > Dates) ----------
// A person's or household's own gift days: a graduation, a wedding, an anniversary. Adding one is the kind and a date;
// the kind sets everything else (LIFE_KINDS in src/lib/occasions.js has the same defaults), with Change for the rest.
// dates: [{ id, kind, name, month, day, year, both, audience }] from GET me (me.dates) or a looked-after person.
export const LIFE = {
  anniversary: { name: "Anniversary", once: false, both: true, audience: "household" },
  graduation: { name: "Graduation", once: true, both: false, audience: "all" },
  wedding: { name: "Wedding", once: true, both: true, audience: "all" },
  shower: { name: "Baby shower", once: true, both: false, audience: "all" },
  housewarming: { name: "Housewarming", once: true, both: true, audience: "all" },
  retirement: { name: "Retirement", once: true, both: false, audience: "all" },
  other: { name: "Something else", once: false, both: false, audience: "all" },
};
const dateWhen = (d) => `${bdLabel(d.month, d.day)}${d.year ? `, ${d.year}` : ""}`;
// "Every year · Both of us · Just your household": what a date's settings mean, in one line.
const dateSummary = (o, who) => [o.once ? "Just once" : "Every year", o.both ? "Both of us" : "", o.audience === "household" ? `Just ${who ? "their" : "your"} household gives gifts`
  : `Everyone who shops for ${who || "you"} can give gifts`].filter(Boolean).join(" · ");
// Rows for the dates (built with the app's own escaping; returns a lit template).
export const dateRows = (dates) => dates.map((d) => html`<button class="hh-link" type="button" data-date=${d.id}>
  <span class="pf-circ-ico" style="background:var(--gold-soft);color:var(--ink)" aria-hidden="true">${raw(DI(d.kind === "anniversary" || d.kind === "wedding" ? "heart" : "party", 20))}</span>
  <span class="mg-txt"><strong>${d.name}</strong><small>${[dateWhen(d), d.year ? "Just once" : "Every year", d.both ? "Both of us" : "", d.audience === "household" ? "Just the household" : ""].filter(Boolean).join(" · ")}</small></span>${raw(PENCIL)}</button>`);
// opts: { as (someone you look after), who (their name), hh (they're in a household), done (after a save) }
export function wireDateRows(el, dates, opts) {
  el.querySelectorAll("[data-date]").forEach((b) => (b.onclick = () => openDateSheet(dates.find((d) => d.id === b.dataset.date), opts)));
}
export function openDateSheet(date, { as = null, who = "", hh = false, done = null } = {}) {
  const t = state.today || 0, thisYear = Math.floor(t / 10000) || new Date().getFullYear();
  // The choices so far. A new date starts from Anniversary's defaults until a kind is picked.
  const o = date ? { kind: date.kind, name: date.kind === "other" ? date.name : "", once: !!date.year, year: date.year || thisYear, both: date.both, audience: date.audience }
    : { kind: "", name: "", once: false, year: thisYear, both: false, audience: "all" };
  const setKind = (k) => { const d = LIFE[k]; Object.assign(o, { kind: k, once: d.once, both: d.both && hh, audience: hh ? d.audience : "all" }); };
  const years = [0, 1, 2, 3, 4, 5].map((n) => thisYear + n);
  const tpl = () => html`
    <h3>${date ? date.name : `Add a special day${who ? ` for ${who}` : ""}`}</h3>
    <form id="dateForm" autocomplete="off"><div class="err" hidden></div>
      <span class="flabel">What is it?</span>
      <div class="pick-chips" id="dateKinds">${Object.entries(LIFE).map(([k, d]) => html`<button class="chip" type="button" data-kind=${k} aria-pressed=${String(o.kind === k)}>${d.name}</button>`)}</div>
      <label class="field" ?hidden=${o.kind !== "other"}><span>Name it</span><input class="input" name="name" maxlength="40" placeholder="Like Gotcha day" .value=${o.name}></label>
      <div ?hidden=${!o.kind}>
        ${raw(bdayPick("month", "day", date?.month || 0, date?.day || 0, { label: "Date", placeholder: "Pick a date", clear: false, icon: "party" }))}
        <label class="field" ?hidden=${!o.once}><span>Year</span><select class="input" name="year">${years.map((y) => html`<option value=${y} ?selected=${y === o.year}>${y}</option>`)}</select></label>
        <p class="hint" id="dateSum">${dateSummary(o, who)}. <button class="linkbtn" type="button" id="dateChange">Change</button></p>
        <div id="dateMore" hidden>
          <span class="flabel">Repeats</span>${raw(seg("Repeats", [["yearly", "Every year"], ["once", "Just once"]], o.once ? "once" : "yearly", "two"))}
          ${hh ? html`<span class="flabel">Whose</span>${raw(seg("Whose", [["me", who || "Me"], ["both", "Both of us"]], o.both ? "both" : "me", "two"))}
          <span class="flabel">Who gives gifts</span>${raw(seg("Who gives gifts", [["all", "Everyone"], ["household", "Just the household"]], o.audience, "two"))}` : nothing}
        </div>
      </div>
      <button class="btn primary wide" type="submit" style="margin-top:14px" ?disabled=${!o.kind}>Save</button>
      ${date ? html`<button class="linkbtn danger end-link" type="button" id="dateRemove">Remove</button>` : nothing}
    </form>`;
  const save = async (body) => { await api("dates", { ...body, as: as || undefined }); closeSheet(); toast(body.remove ? "Removed" : "Saved"); if (done) done(); else { state.stale = true; paint(); } };
  const wire = (el) => {
    const host = $(".lit-host", el), form = $("#dateForm", el);
    // lit-html redraws in place, so what's typed and the picked date stay.
    const redraw = () => { o.name = form.elements.namedItem("name").value; o.year = +form.elements.namedItem("year").value || o.year; render(tpl(), host); sum(); };
    const sum = () => { const p = $("#dateSum", el); if (p) p.firstChild.textContent = `${dateSummary(o, who)}. `; };
    el.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { setKind(b.dataset.kind); redraw(); wireSegs(); }));
    $("#dateChange", el).onclick = () => { $("#dateMore", el).hidden = false; $("#dateChange", el).hidden = true; };
    const wireSegs = () => {
      const segs = el.querySelectorAll("#dateMore .seg");
      for (const sg of segs) sg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === ({ Repeats: o.once ? "once" : "yearly", Whose: o.both ? "both" : "me", "Who gives gifts": o.audience })[sg.getAttribute("aria-label")])));
      if (segs[0]) wireSeg(segs[0], (v) => { o.once = v === "once"; redraw(); });
      if (segs[1]) wireSeg(segs[1], (v) => { o.both = v === "both"; redraw(); });
      if (segs[2]) wireSeg(segs[2], (v) => { o.audience = v; redraw(); });
    };
    wireSegs();
    $("#dateRemove", el)?.addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { await save({ id: date.id, remove: true }); } catch (err) { oops(err.message); b.disabled = false; } });
    wireForm(form, async ({ name, month, day, year }) => {
      if (!month || !day) throw new Error("Pick a date.");
      await save({ ...(date ? { id: date.id } : {}), kind: o.kind, name: o.kind === "other" ? name : undefined, month: +month, day: +day,
        year: o.once ? +year : null, both: o.both, audience: o.audience });
    });
  };
  openSheet(tpl(), wire);
}
