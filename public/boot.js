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
