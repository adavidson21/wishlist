// Runs in <head> before the page paints (index.html loads it without defer): the saved text size, motion and accent
// choices, and the season's header color. A file of its own, not inline, so the security policy allows no inline scripts.
try {
  var ts = localStorage.getItem("wishlist-text"); if (ts) document.documentElement.dataset.text = ts;
  if (localStorage.getItem("wishlist-motion") === "off") document.documentElement.dataset.motion = "off";
  // Brand v2 jewel accents plus Hints' Black & white. Older picks map over: navy to sapphire, plum to amethyst, teal to tourmaline.
  var ac = localStorage.getItem("wishlist-accent");
  ac = { navy: "sapphire", plum: "amethyst", teal: "tourmaline" }[ac] || ac;
  if (ac === "sapphire" || ac === "amethyst" || ac === "tourmaline" || ac === "mono") { document.documentElement.dataset.accent = ac; localStorage.setItem("wishlist-accent", ac); }
  else localStorage.removeItem("wishlist-accent");
  // The header band follows the season (data-season, colors in app.css): wine Dec to Feb, raspberry Mar to May,
  // bright rose Jun to Aug, cranberry Sep to Nov. The phone's status bar matches it (light, dark).
  var mo = new Date().getMonth() + 1;
  var season = mo === 12 || mo <= 2 ? "winter" : mo <= 5 ? "spring" : mo <= 8 ? "summer" : "fall";
  document.documentElement.dataset.season = season;
  globalThis.HINTS_BAR = { winter: ["#4A0E22", "#2B0D18"], spring: ["#8E2F4F", "#5A1A30"], summer: ["#B4475F", "#6E2438"], fall: ["#6A2318", "#3E150F"] }[season];
  var bar = ac === "mono" ? ["#161314", "#0E0E0E"] : globalThis.HINTS_BAR;
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (m, i) { m.content = bar[i]; }); } catch (e) {}
