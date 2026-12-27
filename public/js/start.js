// Runs last: global key and visibility listeners, then signs in and draws the first screen. Everything above is loaded by now.
// An ES module: imports what it uses from the other files, loaded through js/app.js (see docs/DEVELOPERS.md, "The app page").
// Keyboard: Enter/Space on role=button rows.
import { $ } from "./base.js";
import { api, getToken, hardRefresh, meAt, readHash, render, setToken, sheet, state } from "./core.js";
import { clearInvite, invite, offerJoin } from "./welcome.js";
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches('.row[role="button"]')) { e.preventDefault(); e.target.click(); }
});
// Refresh when coming back to the app so new wishes and marks show up.
// Back in the app: refresh, unless the data is under a minute old (switching to Messages and back shouldn't reload
// everything). Same rule as tapping the tab you're on.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && getToken() && !sheet.open && Date.now() - meAt > 60000) { state.stale = true; render(); }
});

readHash();
// One sign-in for every app (src/accounts.js). Signed in on Kitch in this browser but not here: come straight in,
// no PIN. Signed in here from before: pick up the shared sign-in once a day, so Kitch knows who you are.
// Either one failing changes nothing: this device's own sign-in works as always.
async function sharedSignIn() {
  if (!getToken()) {
    if (invite?.hi) return; // a personal link is opening: let it hand over or sign in as usual
    try { const r = await api("session/adopt", {}); if (r.token) setToken(r.token); } catch {}
    return;
  }
  const day = new Date().toISOString().slice(0, 10);
  try { if (localStorage.getItem("hints-shared") === day) return; localStorage.setItem("hints-shared", day); } catch {}
  api("session/link", {}).catch(() => {});
}
// An invite link opened while signed in: offer to join that family once you're loaded.
let signedInInvite = null;
sharedSignIn().finally(() => {
  signedInInvite = getToken() ? invite : null;
  if (signedInInvite) { clearInvite(); history.replaceState(null, "", "/" + location.hash); }
  render().then(() => { if (signedInInvite && state.me) offerJoin(signedInInvite); });
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
$("#update button").onclick = hardRefresh;
// Everything loaded and ran: boot.js can stop watching for a start that failed.
window.hintsReady?.();
