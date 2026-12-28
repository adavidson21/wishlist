// The quick way to add a wish or a gift idea: one box (paste a link or type), then one small card with the picture,
// name, price, sizes and colors. The full form (editItem in add.js, editIdea in budget.js) sits behind "More details".
// The card is a view of that same form: it writes into the form's own fields, so saving is one path either way.
// form[data-quick]: started with the box. form[data-card]: showing the card (public/css/forms.css hides the rest).
import { $, DI } from "./base.js";
import { CAMERA, PASTE_I, buzz, catIcon, catOf, host, money, oops, refreshSoon } from "./core.js";
import { GALLERY_I, PRICE_RANGES, SC_CATS, WISH_KINDS, linkKey, looksLikeLink, nameFromLink, offerMatches, storeFromLink, toCents } from "./add.js";
import { html, nothing, raw, show } from "./view.js";
import { linksIn, readWords } from "./words.js";

const MANY_MAX = 10;
const kindIcon = (k) => raw(DI(WISH_KINDS.find(([x]) => x === k)[1], "1.1em"));

// saves: [data-save value, label, primary]. text: words carried over from the other form.
export const quickBox = (text, saves) => html`<div class="quick">
  <div class="linkrow"><div class="inwrap"><input class="input" data-quick-in type="text" enterkeyhint="done" maxlength="2000" placeholder="Paste a link or type what it is" aria-label="Paste a link or type what it is" autocomplete="off" .value=${text}></div>
    <button class="btn small" type="button" data-quick-paste>${raw(PASTE_I)} Paste</button></div>
  <div class="quick-more" role="group" aria-label="Or add another way">
    <button type="button" data-quick-photo="cam">${raw(CAMERA)} Camera</button><button type="button" data-quick-photo="lib">${raw(GALLERY_I)} Library</button>
    <button type="button" data-kind-pick="experience">${kindIcon("experience")} Experience</button>
    <button type="button" data-kind-pick="giftcard">${kindIcon("giftcard")} Gift card</button></div>
  <div class="quick-many" hidden></div>
  <div class="quick-done" hidden>
    <div data-words></div>
    <button class="linkbtn find-store" type="button" data-find-store>Find it in a store</button>
    <div class=${`quick-saves${saves.length > 1 ? " two" : ""}`}>${saves.map(([k, label, primary]) => html`<button class=${`btn wide${primary ? " primary" : ""}`} type="submit" data-save=${k}>${label}</button>`)}</div>
    <p class="end-link"><button class="linkbtn" type="button" data-quick-go>More details</button></p></div>
</div>`;

// The card itself: filled in by wireCard. The link's status line and the photo's matches move in here while it shows.
export const addCard = () => html`<div class="acard">
  <div class="acard-top"><span class="acard-pic" data-c-pic></span>
    <div class="acard-txt"><strong data-c-name aria-live="polite"></strong><span data-c-sub></span>
      <button class="linkbtn" type="button" data-c-edit aria-expanded="false">Edit name or price</button></div></div>
  <div data-c-slot></div>
</div>`;
export const cardMore = () => html`<p class="end-link acard-more"><button class="linkbtn" type="button" data-c-more>More details</button></p>`;

// Sizes and colors sit under the name and price boxes, so opening those doesn't push them out of place.
// Which store sizes and colors to offer. Long lists stay in the full form's dropdown.
const SHOW_MAX = 12;
const OPTS = [["size", "Size"], ["color", "Color"]];


export function wireCard(form) {
  const card = form.querySelector(".acard");
  if (!card) return;
  const f = form.elements, slot = $("[data-c-slot]", card), msg = f.url.closest(".field").querySelector(".fillmsg");
  const status = form.querySelector(".photo-status"), picks = form.querySelector(".picks");
  const homes = [msg, status, picks].map((el) => ({ el, home: el.parentElement }));
  const pickBox = document.createElement("div");
  pickBox.className = "acard-picks";
  form.querySelector(".actions").before(pickBox);
  const lists = { size: [], color: [] };
  const edit = $("[data-c-edit]", card);
  const openEdit = (on) => { form.toggleAttribute("data-c-open", on); edit.setAttribute("aria-expanded", String(on)); edit.hidden = on; };
  const pic = () => form.dataset.photo || (form.dataset.image && form.dataset.imageFor === f.url.value.trim() ? form.dataset.image : "");
  const sub = () => {
    const at = f.url.value.trim() ? storeFromLink(f.url.value.trim()) : "", cents = toCents(f.price?.value);
    const where = at && at !== "the store" ? at : at ? host(f.url.value.trim()) : "";
    if (cents == null) return where ? `At ${where}` : "";
    return `${form.dataset.priceGuess ? "About " : ""}${money(cents)}${where ? ` at ${where}` : ""}`;
  };
  // Drawn only when something it shows changed, so a tap never lands on a redrawn button.
  let was = "";
  const paint = () => {
    if (!form.hasAttribute("data-card")) return;
    const src = pic(), busy = form.classList.contains("is-looking") && !f.title.value.trim();
    const cat = f.category?.value || catOf({ title: f.title.value });
    const mine = SC_CATS.has(cat) && !lists.size.length ? [...form.querySelectorAll(".sc-mine [data-my-size]")].map((b) => b.dataset.mySize) : [];
    const picks = OPTS.map(([k, label]) => [k, label, (lists[k].length ? lists[k] : k === "size" ? [...new Set(mine)] : []).slice(0, SHOW_MAX), f[k]?.value || "", lists[k].length > SHOW_MAX]);
    const now = JSON.stringify([src.length + src.slice(-60), busy, cat, f.title.value, sub(), picks]);
    if (now === was) return;
    was = now;
    show($("[data-c-pic]", card), src ? html`<img src=${src} alt="" referrerpolicy="no-referrer" @error=${(e) => { e.target.hidden = true; }}>` : html`<span class="acard-blank">${raw(catIcon(cat, 34))}</span>`);
    const name = $("[data-c-name]", card);
    name.textContent = busy ? "Getting the details..." : f.title.value.trim() || (form.dataset.photo ? "What is it?" : "Your wish");
    name.classList.toggle("is-busy", busy);
    $("[data-c-sub]", card).textContent = busy ? "You can add it now. The rest fills in." : sub();
    show(pickBox, html`${picks.map(([k, label, opts, val, more]) => opts.length < 2 && !(k === "size" && opts.length && !lists.size.length) ? nothing : html`<div class="acard-opts" role="group" aria-label=${label}><span>${label}</span>
      <div class="chips wrap">${opts.map((o) => html`<button class="chip" type="button" data-c-opt=${k} data-v=${o} aria-pressed=${String(o.toLowerCase() === val.toLowerCase())}>${o}</button>`)}
      ${lists[k].length ? html`<button class="chip" type="button" data-c-opt=${k} data-v="" aria-pressed=${String(!val)}>${more ? "Not picked" : "Any is fine"}</button>` : nothing}
      ${more ? html`<button class="chip" type="button" data-c-more>More</button>` : nothing}</div></div>`)}`);
  };
  form.addEventListener("linkoptions", (e) => { lists.size = e.detail.sizes || []; lists.color = e.detail.colors || []; queueMicrotask(paint); });
  pickBox.addEventListener("click", (e) => {
    const b = e.target.closest("[data-c-opt]");
    if (!b) return;
    const el = f[b.dataset.cOpt], v = b.dataset.v;
    // The store's list is a dropdown in the form; a size of your own may not be on it, and then it's a plain box.
    const has = el.tagName !== "SELECT" || [...el.options].find((o) => o.value.toLowerCase() === v.toLowerCase());
    if (!has) return;
    el.value = v === el.value ? "" : el.tagName === "SELECT" ? has.value : v;
    buzz(); el.dispatchEvent(new Event("input", { bubbles: true })); paint();
  });
  edit.onclick = () => { openEdit(true); if (matchMedia("(pointer: fine)").matches || !f.title.value) f.title.focus(); };
  form.addEventListener("click", (e) => { if (e.target.closest("[data-c-more]")) form.showCard(false); });
  form.addEventListener("input", paint);
  form.addEventListener("change", paint);
  new MutationObserver(paint).observe(form, { attributes: true, attributeFilter: ["class", "data-image", "data-photo", "data-image-for", "data-price-guess", "data-price-auto"] });
  form.showCard = (on) => {
    if (on === form.hasAttribute("data-card")) return;
    form.toggleAttribute("data-card", on);
    if (on) { slot.append(msg, status, picks); was = ""; paint(); return; }
    openEdit(false);
    homes.forEach(({ el, home }) => home.append(el));
    // An exact price stays in view in the full form, whatever kind it is.
    if (f.price?.value.trim()) form.querySelector("[data-c-price]")?.classList.replace("k-thing", "k-any");
  };
  // No name yet (a photo nobody could place): open the name box instead of an error about a box they can't see.
  form.askName = () => { if (!form.hasAttribute("data-card")) return; openEdit(true); f.title.focus(); };
}

// pickKind: the form's own, which shows the fields for that kind. saveLink: saves one link on its own ("Add both").
export function wireQuick(form, pickKind, { saveLinks } = {}) {
  const qIn = form.querySelector("[data-quick-in]");
  if (!qIn) return;
  const f = form.elements, title = f.title, primary = form.querySelector(".quick-saves .primary");
  const words = form.querySelector("[data-words]"), many = form.querySelector(".quick-many");
  const isLink = (v) => /https?:\/\/\S+/i.test(v) || looksLikeLink(v);
  const asLink = (v) => {
    const all = linksIn(v).filter((u, n, a) => a.findIndex((x) => linkKey(x) === linkKey(u)) === n);
    if (all.length > 1 && saveLinks) return askMany(all.slice(0, MANY_MAX));
    clearWords();
    title.value = ""; pickKind("thing", false); form.showCard(true);
    f.url.value = v.trim(); f.url.dispatchEvent(new Event("change"));
  };
  // Several links at once (copied from a note or a chat): each becomes its own wish and fills in by itself.
  function askMany(links) {
    qIn.value = "";
    paint();
    form.querySelector(".quick-more").hidden = true;
    show(many, html`<strong>You pasted ${links.length} links</strong>
      <ul>${links.map((u) => html`<li>${nameFromLink(u)}<small>${host(u)}</small></li>`)}</ul>
      <button class="btn primary wide" type="button" data-many-all>${links.length === 2 ? "Add both" : `Add all ${links.length}`}</button>
      <p class="end-link"><button class="linkbtn" type="button" data-many-one>Just the first one</button></p>`);
    many.hidden = false;
    many.querySelector("[data-many-one]").onclick = () => { many.hidden = true; asLink(links[0]); };
    many.querySelector("[data-many-all]").onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { await saveLinks(links); } catch (err) { oops(err); if (e.target.isConnected) many.querySelector("[data-many-all]").disabled = false; }
    };
  }
  // What was read from the words, as chips: tap one to take it off, which puts its words back in the name.
  const off = new Set();
  const fields = { size: "size", color: "color", price: "price", priceRange: "priceRange", quantity: "quantity" };
  let filled = {};
  const clearWords = () => { for (const k of Object.keys(filled)) if (f[fields[k]]) f[fields[k]].value = k === "quantity" ? "1" : ""; filled = {}; };
  const chipSay = (k, w) => (k === "size" ? `Size ${w.size}` : k === "color" ? w.color : k === "price" ? `${w.about ? "About " : ""}${money(toCents(w.price))}`
    : k === "priceRange" ? PRICE_RANGES.find(([r]) => r === w.priceRange)?.[1] : `${w.quantity} wanted`);
  const paintWords = (v) => {
    const w = readWords(v, off);
    clearWords();
    for (const k of Object.keys(fields)) if (w[k] != null && f[fields[k]]) { f[fields[k]].value = String(w[k]); filled[k] = w[k]; }
    title.value = w.title;
    const got = Object.keys(filled);
    show(words, !got.length ? nothing : html`<p class="words-name" aria-live="polite"><strong>${w.title}</strong></p>
      <div class="chips wrap" role="group" aria-label="We picked up">${got.map((k) => html`<button class="chip" type="button" data-word-off=${k} aria-label=${`Take off ${chipSay(k, w)}`}>${chipSay(k, w)} <span aria-hidden="true">×</span></button>`)}</div>`);
  };
  words.addEventListener("click", (e) => {
    const b = e.target.closest("[data-word-off]");
    if (!b) return;
    off.add(b.dataset.wordOff === "priceRange" ? "price" : b.dataset.wordOff);
    buzz(); paint();
  });
  // The name is kept in step with the box, so saving from here is the same save as the full form's.
  const paint = () => {
    const v = qIn.value.trim();
    if (!v) off.clear();
    if (v && !isLink(v)) paintWords(v); else { clearWords(); title.value = ""; }
    form.querySelector("[data-quick-paste]").hidden = !!v;
    form.querySelector(".quick-more").hidden = !!v;
    form.querySelector(".quick-done").hidden = !v || isLink(v);
    if (v) many.hidden = true;
    return v;
  };
  const open = () => {
    pickKind(filled.size || filled.color ? "thing" : "idea", false);
    if (f.price?.value.trim()) form.querySelector("[data-c-price]")?.classList.replace("k-thing", "k-any");
    if (f.priceRange?.value) form.querySelectorAll("[data-range] [data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === f.priceRange.value)));
    title.dispatchEvent(new Event("input", { bubbles: true }));
  };
  qIn.addEventListener("input", () => {
    const v = paint();
    if (isLink(v)) setTimeout(() => qIn.value.trim() === v && !form.dataset.kind && asLink(v), 400);
  });
  // A one-line box drops line breaks, which would glue pasted links together.
  qIn.addEventListener("paste", (e) => {
    const v = e.clipboardData?.getData("text") || "";
    if (linksIn(v).length > 1) { e.preventDefault(); asLink(v); }
  });
  qIn.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = qIn.value.trim();
    if (v) isLink(v) ? asLink(v) : primary.click();
  });
  form.querySelector("[data-quick-go]").onclick = open;
  form.querySelector("[data-quick-paste]").onclick = async () => {
    let v = "";
    try { v = await navigator.clipboard.readText(); } catch {}
    if (!v.trim()) return qIn.focus();
    if (/https?:\/\/\S+/i.test(v)) return asLink(v);
    qIn.value = v.trim(); qIn.dispatchEvent(new Event("input", { bubbles: true })); qIn.focus();
  };
  form.querySelectorAll("[data-quick-photo]").forEach((b) => (b.onclick = () => {
    form.querySelector(b.dataset.quickPhoto === "cam" ? "[data-photo-cam]" : "[data-photo]").click();
  }));
  // A photo came in (picked here, or shared from another app): on to the card. Backing out of the camera stays here.
  form.photoStarted = () => { if (!form.dataset.kind) { pickKind("thing", false); form.showCard(true); } };
  form.querySelector("[data-find-store]").onclick = async () => {
    const what = [title.value.trim(), f.size?.value && `size ${f.size.value}`, f.color?.value].filter(Boolean).join(", ");
    pickKind("thing", false);
    form.showCard(true);
    title.dispatchEvent(new Event("input", { bubbles: true }));
    await offerMatches(form, { text: what });
  };
  form.words = () => qIn.value;
  paint();
}

// Saves several links, one wish or idea each. Their names, photos and prices fill in by themselves right after.
// save(link, name): the form's own save for one.
export async function saveEach(links, save) {
  const ids = [];
  for (const url of links) ids.push((await save({ url, title: nameFromLink(url), unfilled: true, nameGuess: true })).id);
  refreshSoon();
  return ids;
}
