// The app page's one script (public/index.html loads it as a module). Imports every area in the order they used to
// load, so each one's own load-time code (event listeners, constants) runs, and start.js, which boots the app, runs last.
// scripts/check-scripts.mjs checks that no file needs another one at load time before that one has run.
import "./base.js";
import "./core.js";
import "./welcome.js";
import "./my-list.js";
import "./add.js";
import "./circles.js";
import "./person.js";
import "./budget.js";
import "./sharing.js";
import "./profile.js";
import "./settings.js";
import "./start.js";
