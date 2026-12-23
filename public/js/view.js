// Screens drawn with lit-html (see docs/DEVELOPERS.md, "Screens with lit-html"). A template escapes every value put
// into it, so names and notes people typed can't turn into markup. The app's own icon and helper strings (CHEV_R,
// tip(), seg() ...) are markup on purpose: wrap those in raw(). Never pass raw() anything a person typed.
import { html, nothing, render } from "lit-html";
import { unsafeHTML } from "lit-html/directives/unsafe-html.js";
import { repeat } from "lit-html/directives/repeat.js";

// draw(template, el) (lit-html's render; core.js already has a render()) redraws in place, keeping what didn't change (use it on an element the screen owns);
// repeat(list, key, template) keeps each item's element across redraws.
export { html, nothing, render as draw, repeat };
export const raw = (s) => (s ? unsafeHTML(String(s)) : nothing);

// Draws a template into a container that other screens still fill with innerHTML. Each call starts from a fresh
// host element (display: contents, so the container's layout and CSS see its children directly).
export function show(container, template) {
  const host = document.createElement("div");
  host.className = "lit-host";
  container.replaceChildren(host);
  render(template, host);
  return host;
}

// A template drawn once, as loose nodes, to put in place of an element (el.replaceWith(frag(template))).
export function frag(template) {
  const box = document.createElement("div");
  render(template, box);
  const out = document.createDocumentFragment();
  out.append(...box.childNodes);
  return out;
}
