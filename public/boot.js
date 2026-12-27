// Runs in <head> before the page paints (index.html loads it without defer): the saved text size, motion and accent
// choices, and the season. A file of its own, not inline, so the security policy allows no inline scripts.
try {
  var ts = localStorage.getItem("wishlist-text"); if (ts) document.documentElement.dataset.text = ts;
  if (localStorage.getItem("wishlist-motion") === "off") document.documentElement.dataset.motion = "off";
  // Brand v2 jewel accents plus Hints' Black & white. Older picks map over: navy to sapphire, plum to amethyst, teal to tourmaline.
  var ac = localStorage.getItem("wishlist-accent");
  ac = { navy: "sapphire", plum: "amethyst", teal: "tourmaline" }[ac] || ac;
  if (ac === "sapphire" || ac === "amethyst" || ac === "tourmaline" || ac === "mono") { document.documentElement.dataset.accent = ac; localStorage.setItem("wishlist-accent", ac); }
  else localStorage.removeItem("wishlist-accent");
  // The action color follows the season (data-season, colors in css/base.css): wine Dec to Feb, raspberry Mar to May,
  // bright rose Jun to Aug, cranberry Sep to Nov.
  var mo = new Date().getMonth() + 1;
  document.documentElement.dataset.season = mo === 12 || mo <= 2 ? "winter" : mo <= 5 ? "spring" : mo <= 8 ? "summer" : "fall";
} catch (e) {}

// If the app never starts (its script didn't download, broke while loading, or the browser is too old for it), the
// page would say "Loading..." forever, and nobody would hear about it, since the problem reports in js/core.js never
// loaded either. So: remember the first thing that went wrong, and if js/start.js hasn't said it's ready by the time
// the page has finished loading, say so with a Refresh button and send it to Settings > Inbox.
// Plain old JavaScript on purpose, so it runs in browsers that can't run the rest.
(function () {
  var ready = false, why = null, stack = "", where = "";
  window.hintsReady = function () { ready = true; };
  addEventListener("error", function (e) {
    if (ready || why) return;
    var t = e.target;
    if (t && t.tagName === "SCRIPT") { if (t.src.indexOf(location.origin) === 0) { why = "a script didn't load"; where = t.src; } }
    // Only Hints' own files: a browser extension's error isn't why the app didn't start.
    else if (e.message && String(e.filename).indexOf(location.origin) === 0) {
      why = e.message; where = e.filename + ":" + e.lineno + ":" + e.colno; stack = (e.error && e.error.stack) || "";
    }
  }, true);
  addEventListener("load", function () {
    if (ready) return;
    var view = document.getElementById("view");
    if (!view) return;
    var box = document.createElement("div"), btn = document.createElement("button");
    box.className = "err";
    box.textContent = "Hints didn't load. Check your connection, then refresh.";
    btn.className = "btn"; btn.type = "button"; btn.textContent = "Refresh";
    // Drop the saved offline copy first, in case that's what is broken (same as hardRefresh in js/core.js).
    btn.onclick = function () {
      btn.disabled = true;
      var again = function () { location.reload(); };
      if (!window.caches) return again();
      caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf("wishlist-") === 0; }).map(function (k) { return caches.delete(k); }));
      }).then(again, again);
    };
    view.textContent = "";
    view.appendChild(box); view.appendChild(btn);
    if (!window.fetch) return;
    fetch("/api/report", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "The app didn't start: " + (why || "no error given"), where: where.replace(location.origin, ""), stack: String(stack).slice(0, 3000), page: location.hash.split("/")[0] || "#" }),
    }).catch(function () {});
  });
})();
