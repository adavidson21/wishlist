// Holidays each person celebrates: Mother's Day, Father's Day and Valentine's Day are per person (everything else a
// circle keeps applies to everyone in it). All start off; only the person, or whoever looks after them, turns one on.
// The choices come from the server as { offered, mine, asked } (GET me: me.holidays, and holidays on people you look
// after) and save with "POST holidays/mine". Asked once, on My list, with a Not now that never asks again.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
import { $ } from "./base.js";
import { api, oops, render, state, toast } from "./core.js";
import { swRow } from "./settings.js";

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
    try { await save(ch, kinds); toast(kinds.length ? "Saved. Change it anytime in Profile." : "No problem. It's in Profile if you change your mind."); render(); }
    catch (e) { oops(e.message); b.disabled = false; }
  };
  $("#celNo", card).onclick = (e) => finish(e.currentTarget, []);
  $("#celYes", card).onclick = (e) => finish(e.currentTarget, picked(card, ch, "cel"));
}
