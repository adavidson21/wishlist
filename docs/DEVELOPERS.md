# Hints: developer guide

Hints is one Cloudflare Worker with a D1 database and no build step. It runs at **hints.alexisdavidson.org** (the old **wishlist.alexisdavidson.org** redirects there, invite links included). The app installs on phones as a PWA.

- What each feature does and the code behind it: [FEATURES.md](FEATURES.md)
- The user-facing overview: [README](../README.md)
- Decisions and parked ideas: [plans/](plans/)

## Layout

```
wrangler.jsonc        Cloudflare config: Worker, custom domains, D1, rate limits, hourly cron, the preview env
src/worker.js         Router: /api/* to wishlist.js, /join/CODE invite pages, /s/ share pages, everything else from public/
src/wishlist.js       The API's front door: the privacy rules overview, every route merged from src/api/, handle() (errors, Accounts sync)
src/api/              API routes by area, one object per file ("POST item/save" -> /api/item/save)
src/lib/              What the routes share, by area (core, members, wishes, households, circles, products, ai, notify, ...)
src/gemini.js         Gemini calls (link lookups, photo search, names, price guesses)
src/limits.js         Abuse limits: rate limits, quotas and caps
src/push.js           Web Push: VAPID signing and payload encryption
src/accounts.js       The shared Accounts service: one sign-in for every app (see accounts-move.md)
src/lib/accounts-client/  Copy of the accounts repo's client/: the contract (accounts.d.ts) and callAccounts. Don't edit
src/stores.js         Stores photo search may link to, plus blocked marketplaces
migrations/           D1 schema (wrangler d1 migrations)
public/index.html     The app's page: markup only, loads app.css and public/js/app.js (built into dist/ for deploy)
public/app.css        The app's styles: imports public/css/, one file per part of the app, in the order they apply
public/js/            The app's code as ES modules, one file per area (base, core, welcome, my-list, add, circles, person, budget, sharing, profile, settings, start)
public/admin.html     Owner dashboard (desktop, read only)
public/privacy.html   Privacy page
public/sw.js          Service worker (network first, offline fallback, notifications)
public/brand/         Shared brand tokens and components (synced, see brand/AGENTS.md)
public/brands/        Gift card logos; public/giftcards.js lists the brands
public/theme.js, xlsx.js, qr.js   Light/dark, the budget Excel export, the invite QR code
scripts/              check-scripts, check-style, check-routes, check-delete, backup, import-history, compare-budgets, dev demos, readme-images
test/                 node:test suites; harness.mjs (light) and worker-harness.mjs (real Worker in Miniflare); browser/ (the app in Chromium)
```

## The app page

`public/index.html` is markup only. The styles are in `public/css/` (base, lists, forms, settings, profile, shell for tabs/sheets/toasts, budget, welcome, desktop, motion, activity, todo), joined by `public/app.css` in that order (later rules win, so a new file goes in the right place in that list and in `SHELL`; `scripts/check-scripts.mjs` checks both), and the code is in `public/js/`, one file per area of the app. Each file says at the top what it holds.

| File | What's in it |
| --- | --- |
| `app.js` | The one script `index.html` loads: imports every file below |
| `view.js` | lit-html for screens: `html`, `raw()`, `show()` (see below) |
| `base.js` | The few things other files use while they load: `$`, drawn icons (`DI`), the lock icon. Imports nothing |
| `core.js` | Helpers, drawn icons, `api()`, header, sheets and confirm dialogs, `state`, `render()` and `readHash()`, occasions, desktop sidebar |
| `welcome.js` | Landing page, invites and joining, sign-in and PINs, welcome tour, install nudge |
| `my-list.js` | My list |
| `add.js` | The Add sheet, Which one? (size and color), autofill from a link |
| `add-card.js` | The one box and the small card a new wish starts with |
| `words.js` | Reads size, color, price and how many from typed words. Imports nothing |
| `circles.js` | Circles tab, done shopping, household shopping, invites |
| `person.js` | Someone's list, pet and household pages, people you look after |
| `budget.js` | Gifts tab: budgets, purchases, private ideas, gift history, budget guide |
| `sharing.js` | Gift cards, received wishes, share links, Excel export |
| `profile.js` | Profile tab |
| `settings.js` | Settings, notifications, passkeys card, iPhone Share button, households, circle invites |
| `start.js` | Runs last: starts the app |

They are ES modules: each file imports what it uses from the others and exports what the others use, so there are no shared globals (ESLint catches a name that isn't imported).

**Build:** `npm run build` (Vite, `vite.config.mjs`) turns `public/` into `dist/`, which is what gets deployed: `js/app.js` and everything it imports, plus `app.css` and the brand styles, become one script and one stylesheet in `dist/assets/` with a content hash in each name. The Worker tells browsers to keep `/assets/` files for a year, since a change always means a new name. Every other file is copied as it is, and the build rewrites `SHELL` and `CACHE` in `dist/sw.js` to match, so the offline copy updates with each release. Wrangler runs the build before every deploy, upload and `npm run dev` (`build` in `wrangler.jsonc`). The browser tests run against a build (`npm run test:browser` builds first, in test mode, which also exposes `globalThis.hintsTest` for tests that call app code). The API tests don't load the page. The local demo scripts (`scripts/dev-*.mjs`) serve `dist/`, so run `npm run build` first. Tags with `vite-ignore` in `index.html` are left alone (the manifest, icons and the classic `theme.js`, `boot.js` and `giftcards.js`).

Rules, checked by `npm run check` (`scripts/check-scripts.mjs`):
- Files import each other in circles, which is fine inside functions. But code that runs while a file loads (anything outside a function, and the functions it calls right away) may only use a `const` or `let` from a file that has already run. The check works out the order the browser runs them in and names the problem. The fix is usually to move that constant to `base.js`, or use it inside a function.
- Another file can't assign a name it imported. Export a small setter instead (`setDoneTap`, `markGuided`, `clearInvite`).
- A new file is imported from `app.js` (before `start.js`) and listed in `SHELL` in `public/sw.js`. Bump `CACHE` in `sw.js` when that list changes.
- Tests that call app code from the page use `globalThis.hintsTest` (add to it in `js/app.js`).

## Screens with lit-html

Screens move from HTML strings (`innerHTML` with `esc()` on every value) to lit-html templates, one screen per PR (launch plan, C2). Done so far: Settings (the menu, side list and every section's frame; the sign-in link, passkeys, notifications and Add to Hints cards, and the notifications nudge, the household card and its Add someone sheet, and the owner's inbox), your own Profile page and its preview, the profiles of people you look after and of pets, and the hints and good-to-know cards, the Activity feed (cards, comments preview and the shared card in the composer; and the comments and reactions sheets), My list (the page, toolbar and wish cards in every layout; the gift card and Ideas cards and the Sort and view sheet are still strings), a person's page (the page, toolbar and wish cards; and the chat about them; its idea cards, hints and good-to-know cards and chat bar too; and the card for a list you look after with its More sheet; the gift cards held for them and its other sheets are still strings), and Circles (the home, people and household cards, Fresh wishes, Still need a gift for, join requests and My people; the invite ticket, Invite to a circle and personal invite sheets, Manage circle and Manage households with their sheets, the post menu and composer, the no-circle page, Start or join a circle, the circle picker, How circles work and Done shopping checks, plus Budget's empty page, Set budgets, Who I'm buying for, the sheet for someone only you shop for, a gift's sheet and its copy sheet, a budget and its split per person, an idea's nopes warning and Also for, the signed-out join flow (invite, find your name, PIN, personal link, Is this you?, waiting to be let in) the Join and Pick a PIN sheets, both tours (welcome.js tourSlides), People you look after with its menu, Hand off and Add a person, a looked-after profile's sections, the nickname sheet, a household's Edit sheet, wish details, I'll get this, the group gift sheet, Share your list, the gift card picker, Give a gift card, editing your profile, a wish's menu, Link these, Add from your other circles, Delete my Hints, the ask() question box, the side nav's you button and the load error; and the add sheet's extra details, photo matches and link lookup message; the countdown, gift pile and gift of the day are still strings), the add and edit wish sheet (`editItem`; its link, photo, size and color pieces are still strings), and Gifts (the tab strip, People tab rows and To do tab, and the gift rows inside budget sheets; History, past gifts on a person's page and in budget sheets; and the budget sheets for a person and a household, with their idea rows), the gift idea sheet (`editIdea`), a household's page, and the pets card, the add and edit pet sheet and the household link on a person's page. Still plain strings, all of them the app's own words with nothing anyone typed: the landing page, the install card and its how-to sheet, the photo crop screen, Budget's coach marks, the human check box, the birthday sheet, Your circles (from `myCirclesCard()`) and icon swaps on buttons. `nameBlock()` and `simpleText()` return templates; `tile()`, `sidePrice()` and `detailChips()` still return strings.

- Import `html`, `nothing`, `raw` and `show` from `js/view.js`. `show(container, html`...`)` draws a screen into `#view` (inside a `.lit-host` wrapper with `display: contents`, so CSS like `#view > .label` also needs a `#view > .lit-host > .label` twin).
- A template escapes every `${value}` by itself, so names and notes need no `esc()`. Attributes take values directly (`data-id=${g.id}`, `aria-current=${on ? "page" : nothing}`).
- The app's own markup strings (icons like `CHEV_R`, and helpers that still return strings such as `tip()`, `seg()`, `swRow()`, `avatar()`) go in `raw()`. Never pass `raw()` anything a person typed, or a string that wasn't built with `esc()`.
- `openSheet()` takes a template as well as a string. In a form, give inputs `value=${...}` and a textarea `.value=${...}` (lit can't bind inside a textarea), and `?selected`, `?checked` and `?open` for the yes/no ones.
- To swap one part of a screen for a fresh copy (My list's toolbar after a filter), `el.replaceWith(frag(template))`.
- Wiring can stay as it was (`$("#id", v).onclick = ...` after `show()`), or move to `@click=${...}` in the template.
- Each converted screen gets a browser test that a typed name with markup in it shows as text (see `test/browser/settings.test.mjs`).

**Content security policy** (`src/lib/csp.js`, set on every page by `src/worker.js`): the browser runs only Hints' own script files (and Cloudflare's human check). So:

- No inline `<script>` blocks and no inline handlers (`onerror="..."`, `onclick="..."`) in any page or template: they're blocked. Head code lives in `public/boot.js`, the owner dashboard's in `public/admin.js`.
- A picture that should go away when it fails to load gets `data-gone="remove"` (the picture), `"parent"` (its box) or `"broken"` (adds `.broken` to its box); one listener in `js/core.js` handles them.
- Loading something from a new outside site (a script, a font, an API) needs a line in `csp.js` first. Pictures from any https site are already allowed.
- Anything blocked is reported to Settings > Inbox. In browser tests, `test/browser/server.mjs` serves the same policy and fails the test if anything gets blocked.

## The API

`src/wishlist.js` starts with the privacy rules every route must keep, then merges the routes from `src/api/` and wraps each call in `handle()`. Each file in `src/api/` exports one object of routes, keyed `"METHOD action"`:

| File | Routes |
| --- | --- |
| `account.js` | lookup, join, start, me, passkeys, PINs, sign out, Delete my Hints, shared sign-in |
| `wishes.js` | list, item/*, claim, group gifts, gift cards, link and photo lookups, nicknames, share links, quick add |
| `gifts.js` | private ideas, purchases, budgets, done shopping, history, tracker |
| `circles.js` | family/* |
| `households.js` | household/*, pet/* |
| `looked-after.js` | managed/*, looked, justme/* |
| `social.js` | peeks (newest open wishes for Circles) |
| `notifications.js` | push/*, seen, stale/ok |
| `profile.js` | profile |
| `health.js` | health (is Hints up, for the outside checks) |
| `owner.js` | problem reports, notes, owner/* (the owner dashboard) |

`src/lib/` holds what the routes share. `core.js` (ids, dates, PIN hashing, limits, shared constants) imports nothing from the other `lib` files, so its constants are ready before they load; keep it that way. The others import what they need from each other, which is fine for functions. A `const` that another file reads at load time (not inside a function) must come from `core.js`.

**Occasions** live in `occasions.js`: which kinds exist (`KINDS`), the holidays a circle can keep (`HOLIDAYS`, `circle_occasions`; load a person's with `HOLIDAYS_SQL` and read them with `holidaysOf()`), each person's upcoming occasions (`occasionsFor`), which one a mark or budget is filed under (`pickOccasion`), and which dates have one budget per household (`householdBudgetAt`). Each occasion the app gets has `code` (YYYYMMDD, the `season` columns), `kind`, `kinds`, `name` and the older `christmas` / `birthday` flags. Ask this file instead of checking for Dec 25 elsewhere; `test/occasions.test.mjs` pins how they work.

**Lists of ids in a query:** D1 fails any query with more than 100 bound values, so a list that grows (people, circles, households) goes in as one: `x IN (${ANY})` bound with `anyOf(ids)` (`core.js`). Never loop over people or wishes with a query each: load what they share once, then check in memory (`ideaViewer()` and `seesIdea()`, `giftsBy()`). `test/harness.mjs` fails a query over the limit, and `test/scale.test.mjs` fails when a main screen's query count grows with the number of people or ideas.

**Adding a route:** add it to the right file in `src/api/`, then to `ROUTES` in `test/surprise.test.mjs` (see Tests). `npm run check` fails on a route key used twice.

## Run it locally

1. `npm install`
2. `cp .dev.vars.example .dev.vars` and add a `GEMINI_API_KEY` (https://aistudio.google.com/apikey) if you want autofill and photo search.
3. `npx wrangler d1 migrations apply wishlist --local`
4. `npm run dev`

To try passkeys locally, run `npx wrangler dev --local-upstream localhost:8787` (otherwise the browser refuses the passkey). Quick demos with made-up data and an in-memory database: `node --no-warnings scripts/dev-budget-demo.mjs` (Budget, http://localhost:8790/#budget) and `node --no-warnings scripts/dev-cards-demo.mjs` (wish cards, http://localhost:8791/).

## Tests and checks

`npm run check` runs on every push and PR (`.github/workflows/checks.yml`): lint, type check, the app script check, the route check, Delete my Hints coverage, `npm test`, the browser tests, and a `wrangler deploy --dry-run` of production and the preview.

**Lint and types:** `npm run lint` is ESLint (`eslint.config.mjs`): names that don't exist, unused variables and imports, and ESLint's recommended checks, across `src/`, `public/`, `test/` and `scripts/`. The app's files in `public/js/` are linted as modules. `npm run typecheck` runs TypeScript over `src/` as plain JavaScript (`tsconfig.json`, not strict, with Cloudflare's Workers types): wrong property names on known objects, wrong argument types for built-ins. When TypeScript can't tell what something is, a JSDoc comment says so (`/** @type {CryptoKeyPair} */ (...)`). `npx eslint . --fix` fixes the simple ones.

**Accounts:** `npm test` runs everything with the shared Accounts service on (a stand-in, `test/fake-accounts.js`), `npm run test:no-accounts` without it, and `ACCOUNTS_REAL=../accounts npm test` against the real Accounts Worker. The before-and-after checklist for the switch is [accounts-move.md](accounts-move.md).

**The Accounts contract:** every call goes through `call(env, "method", ...args)` in `src/accounts.js`, which uses the shared client copied from the accounts repo into `src/lib/accounts-client/`. The type check holds each call's method name, arguments and answer to `HintsDoor` in `accounts.d.ts`, and holds the stand-in (`test/fake-accounts.js`) to the same contract, so it can't drift from the real door. When Accounts changes a door, it changes `client/` in the same PR; copy the folder here (`ACCOUNTS_REAL=../accounts node scripts/check-accounts-client.mjs` says if the copy is behind; `npm run check` runs it).

**Surprise tests (part of `npm test`)** guard Hints' trust promise: nothing marked, suggested, budgeted or given ever reaches the person it's about. They run the real Worker in Miniflare (`test/worker-harness.mjs`) with a fresh local D1 built from `migrations/`, and no network (a pretend store answers product links, and a pretend push service decrypts every notification). About 40 seconds.
- `test/surprise.test.mjs` builds two identical worlds. In the second, everyone else does every secret thing about Alexis (marks, group gifts, gift cards, suggestions, ideas, budgets, nicknames, past gifts). Then it collects everything Alexis can reach: every screen's API, her share page, the circle link, her notifications after the hourly runs, and probes that try to learn something from error messages. The two must match exactly, and nothing she can reach may contain the secret word.
- **Adding an API route** fails that test until it's listed in `ROUTES` in `test/surprise.test.mjs`: add a probe to `aliceView()`, or write down why the person a surprise is about can't learn anything from it.
- `test/handover.test.mjs`: a list someone set up, handed over by personal link or from the circle link, and a phone passed from one person to another.
- `test/harness.mjs`: `w.today(20261201)` pins the server's "today" (New York, YYYYMMDD) for occasions, marks, budgets and the dates the app shows; `w.today(null)` goes back to the real day. Each `world()` starts on the real day. Use it for anything that depends on the date, so the test passes all year. `test/occasions.test.mjs` pins how occasions work today.
- `test/worker-harness.mjs`: `w.vars({ PUSH_DEV_HOUR, PUSH_DEV_TODAY, PUSH_DEV_REMIND })` restarts the Worker with new bindings (the database is kept), `w.cron()` runs the hourly trigger, `person.pushes()` is what that person's phone got.

**Browser tests** (`npm run test:browser`, part of `npm run check`): the real app page in Chromium against a local Hints with made-up people (`test/browser/server.mjs`: the real API on the in-memory database from `test/harness.mjs`). They fail on any error thrown on the page. `test/browser/app.test.mjs` covers the landing page, every tab, adding a wish from the Add button, and "I'll get this" (the mark is saved and the owner's own screen doesn't change). About 10 seconds. They use Playwright's Chromium if it's installed (`npx playwright install chromium`), otherwise Google Chrome, which GitHub's runners already have. Every change to a screen or flow adds or updates a test here (and an API test in `test/` for any route it touches).

**Screen checks** (`test/browser/screens.test.mjs`, part of the browser tests): every main screen at phone (390px) and desktop (1280px) width fails on a page error, a page that scrolls sideways, or anything past the right edge that isn't inside something that scrolls or clips. Each screen is saved to `test/browser/screens/` (not committed), and CI keeps them with each run (Actions > the run > Artifacts > screens). A new screen goes in `screens()` there. No pixel-by-pixel comparisons: fonts differ between machines, so they fail for no reason.

Screen checks also run each screen through axe (accessibility: faint text, unnamed buttons, and the other WCAG A and AA rules a machine can check), in light and dark.

**Safari** (the `safari` job in `checks.yml`): the same browser tests in WebKit, the engine in Safari and every iPhone browser. To run them yourself: `npx playwright-core install webkit`, then `BROWSER=webkit npm run test:browser`. It isn't part of `deploy.yml`, so it never holds up a release. Every browser test gets its browser from `launch()` in `test/browser/browser.mjs`.

**Size** (`scripts/check-size.mjs`): the check fails if the app's script or styles, compressed, go over a limit. Load big parts only when they're needed instead (the way `js/sharing.js` loads `xlsx.js`), or raise the limit on purpose.

**When the app breaks for someone** it goes to Settings > Inbox (`POST report`), with no names or anything typed:
- Uncaught errors, failed promises and anything the security policy blocks (`reportProblem()` in `js/core.js`, up to 5 a page load).
- Bugs that get caught: a screen that fails to draw, or a button that shows the error with `oops(e)`. `sayError()` reports the browser's own kinds of error (`TypeError` and friends) and shows plain words; offline and API answers show their own message.
- An app that never starts: `public/boot.js` shows "Hints didn't load" with a Refresh button.
- Live code is squeezed, so a report says `index-GIvMvF_o.js:1:48213`. `npm run explain-stack` turns that into the real file and line (steps at the top of the script). `test/browser/crash.test.mjs` covers all of this.

**House rules for changes:** every screen or feature change ships with automated tests. Check the layout on a phone-sized screen. Keep the backend modular: routes in `src/api/`, shared logic in `src/lib/`. Keep queries few and indexed, and keep the existing caching. Don't over-engineer the database: reuse columns and routes before adding tables. In the app, pass a caught error itself to `oops(e)`, not `e.message`, so bugs get reported.

Before a risky budget change, `npm run compare-budgets -- backups/<file>.sql` loads a backup twice and prints how every person's Budget page changes with this checkout's code and pending migrations.

## Deploying

Everything goes through `.github/workflows/deploy.yml`:

- **Staging:** every push to `main` runs the checks, then uploads to the preview Worker as `staging`, no approval: `https://staging-wishlist-preview.<subdomain>.workers.dev`. It always shows `main` on the preview database.
- **Production:** never starts on a push. To release, go to Actions > deploy > **Run workflow** (on `main`). That one click is the approval: it runs the checks, then `npm run migrate` then `npm run deploy`, so migrations land before the code. If the checks fail, the live app and database are untouched. `main` is everything merged; live is whatever was last released.
- **By hand:** `npm run migrate && npm run deploy`.
- **PR previews** (`.github/workflows/preview.yml`): each same-repo PR gets `https://pr-<N>-wishlist-preview.<subdomain>.workers.dev`, posted as a PR comment and updated on each push. If a push came from a token that can't start workflows, use Actions > preview > Run workflow.

Previews and staging run on a separate Worker, `wishlist-preview` (`env.preview` in `wrangler.jsonc`), with its own D1 database, `wishlist-preview`, shared by all PRs. The workflows refuse to run if that database is the live one. No custom domains, no hourly notifications, lower Gemini caps, and production has preview URLs turned off (`preview_urls: false`), so no preview can reach live data. A preview installed on a phone is a separate app with its own sign-in.

**Real data on staging** (`scripts/refresh-staging.mjs`): Actions > refresh staging > **Run workflow** swaps the preview database for a fresh copy of the live one, with `main`'s newer migrations applied. Or `npm run refresh-staging` on your computer, which also keeps the old staging data in `backups/` (`-- --dry-run` changes nothing).
- Whatever was on staging is replaced. The live database is only read; it pauses for a moment during the export, same as a backup.
- Nobody else can sign in to the copy: other people's devices, PINs, passkeys, personal, share and Shortcut links are made useless, and circles get their own codes. No push subscriptions come over, so it can't notify anyone.
- Whoever runs Hints signs in with their staging link (`/?hi=...`, works on staging and every PR preview) and their PIN. The link, PIN and signed-in devices survive each refresh. `npm run refresh-staging -- --new-link` makes a new link; it's never printed on GitHub because the logs are public.
- It stops before changing anything if the copy would write over 40,000 rows: D1's free 100,000 a day is shared with the live app.
- A new column or table that holds a sign-in, link or subscription must be cleared in `makeSafe()`.

**One-time setup** (already done for the live app):
1. `npx wrangler login`, then `npx wrangler secret put GEMINI_API_KEY` (and `--env preview` for previews).
2. Repository secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit, D1 Edit, and Workers Routes Edit on the zone) and `CLOUDFLARE_ACCOUNT_ID`. The backup workflow uses the same two.
3. Keep Cloudflare Workers Builds disconnected (Workers > wishlist > Settings > Build), or it deploys `main` without asking.

**Optional secrets** (each turns a protection on, see Abuse limits):
- `PIN_PEPPER`: a long random string (`openssl rand -hex 32`), kept in a password manager. Never change or remove it once set.
- Turnstile: make a widget (Turnstile > Add widget, hostname `hints.alexisdavidson.org`, Managed), put its site key in `wrangler.jsonc` vars as `TURNSTILE_SITE_KEY`, and `npx wrangler secret put TURNSTILE_SECRET`.
- `OWNER_ID` (var): who gets owner tools. Without it, the first person who ever joined.

## Abuse limits

All the numbers live in `src/limits.js` (`LIMITS`), counted in the `rate_limits` table (migration 0024) plus a per-IP burst cap from the `BURST` rate limit binding in `wrangler.jsonc` (240 API calls a minute per IP).
- **Sign-up:** per IP, 4 new circles and 8 new people a day; whole app, 100 new circles and 300 new people a day. Invite code lookups (including `/join/CODE` previews) 40 an hour per IP, sign-in attempts 30 an hour.
- **PINs:** 8 tries per 15 minutes and 20 a day per person, 30 an hour per IP. A 4-digit PIN would take over a year to guess. After 3 wrong PINs in 15 minutes the person gets "Someone tried to sign in as you" (once an hour). Over 60 wrong PINs an hour across the app (someone trying a few PINs on everyone), it's 3 tries per person for the rest of the hour and whoever runs Hints gets a push (`checkPin()`, `pinMissed()`).
- **Turnstile (optional):** with `TURNSTILE_SITE_KEY` (var) and `TURNSTILE_SECRET` (secret) set, a person with 3 recent wrong PINs, or anyone during the lockdown above, passes a Cloudflare Turnstile check before their PIN is tried. The API answers 403 with `turnstile: siteKey`; `api()` in the app shows the check and retries. Without the keys it's skipped; if Turnstile can't be reached, sign-in goes ahead (the try limits still apply).
- **PIN hashes:** with `PIN_PEPPER` set (Worker secret), stored hashes are `p1:` + HMAC of the old SHA-256 hash, so a leaked database or backup doesn't give PINs away. The nightly run wraps old hashes (`pepperPins()`), no PINs needed. **Never change or delete `PIN_PEPPER` once set**: every PIN would stop matching (people already signed in stay signed in).
- **Set-up lists in new circles:** circles started after migration 0049 (`groups.link_claims = 0`) don't hand a "Ready for you" list over from the circle link, since anyone with the code could take it. Tapping the name says to ask the admin for their own link and pushes the admin. Older circles keep the old behavior.
- **Caps:** 300 wishes and 500 gift ideas per person, 20 circles per person, 100 people per circle, 40 people you look after (40 new a day, 80 invite links a day), 15 signed-in devices per person (the least recently used is signed out). Request bodies over 400 KB (6 MB for photo search) are refused.
- **Cost:** per person, link fills 80 an hour and 300 a day, photo searches 15 an hour and 40 a day, plus hourly caps on live prices, details refresh and photo lookups (those quietly return nothing when over).
- **Gemini** (`geminiAllowed()` and `geminiCount()` in `src/limits.js`, called by `callGemini()`): every request to Google counts, retries included.
  - Whole app: `GEMINI_DAILY_CAP` a day (1,500). Of those, `GEMINI_GROUNDED_CAP` (150) may use Google Search, which is billed per search after 5,000 free a month; past it, calls run without search (link lookups keep URL context, photo search falls back to a plain guess).
  - Per person per day across features: 60 for things they tap (Fill, ✨, photo search, the Share button) and 100 for things the app does while they use it (price guesses, missing photos and prices, details refresh). Accounts under 7 days old: 25 and 40, and they stop at 80% of the daily cap so the rest is kept for everyone else. The hourly schedule only counts toward the whole-app cap.
  - **Trusted accounts** (`members.ai_trusted`, migration 0049) skip the per-person and new-account limits; only the whole-app cap applies. Everyone on Hints when 0049 ran is trusted. Whoever runs Hints can raise or lower anyone in Settings > Inbox > Find someone (`owner/trust`).
  - Google Search: background work (anything not tapped, including price checks when a list is opened) stops using search when 50 of the day's grounded calls are left (`geminiGroundedForTaps`), so Fill always has some.
  - Who a request is for comes from an AsyncLocalStorage scope opened per API call (`handle()`, filled by `auth()`), hence the `nodejs_als` compatibility flag.
  - Fails closed: if the counters can't be read, no Gemini call.
  - Outside the app, set a daily request quota on the Generative Language API in Google Cloud (a bit above the cap) and a billing budget with alerts, so a bug in the counting can't run up a bill.
- **Outbound fetches** (store pages, photos) only go to normal public sites: no IP addresses, internal names or odd ports, every redirect checked, at most 1.5 MB read.
- **Headers:** every response gets nosniff, no framing, HSTS, a strict referrer policy and a locked-down permissions policy.
- Over a limit, the API answers 429 with a friendly message the app shows as is.

## Knowing when something breaks

- **Settings > Inbox** (whoever runs Hints) collects API errors, errors the app reports, share pages that fail, and jobs that fail in the hourly run (`job()` in `src/lib/notify.js`). The 9 am run sends one notification if anything came up in the last day.
- **`GET /api/health`** (`src/api/health.js`): 200 when the database answers and an hourly run has finished in the last 3 hours, 503 when the run is late, 500 when the database can't be read.
- **Uptime check** (`.github/workflows/uptime.yml`): asks for it every hour from outside Cloudflare. A red run means GitHub emails about it. The release workflow asks too, right after deploying.
- **Logs:** Cloudflare > Workers > wishlist > Observability keeps what the Worker logs for a few days (`observability` in `wrangler.jsonc`). Visited addresses aren't logged (`invocation_logs: false`), because invite and share links are private; don't log them.
- **Undo a release:** Cloudflare > Workers > wishlist > Deployments > roll back. Migrations stay applied, so check what the new ones changed first: indexes and new tables are fine to leave, but one that moved data (0073_life_dates moves household anniversaries) means the older version won't find it.

## Backups and restore

Three layers, all free:

1. **Time Travel (built into D1).** Restore the live database to any minute in the last 7 days (Workers Free; 30 on Workers Paid). Nothing to set up.
   - `npx wrangler d1 time-travel info wishlist --timestamp=2026-12-01T09:00:00-05:00` shows the restore point for a moment.
   - `npx wrangler d1 time-travel restore wishlist --timestamp=...` puts the database back to it. It overwrites everything after that moment, so take a fresh `npm run backup` first.
2. **`npm run backup` (your computer).** Saves the whole database as SQL to `backups/hints-YYYY-MM-DD-HH-MM.sql` (gitignored, newest 12 kept). Needs `npx wrangler login` once.
3. **Weekly encrypted backup (GitHub Actions, `.github/workflows/backup.yml`).** Sundays around 3 am New York, and on demand from the Actions tab (Run workflow). The export is gzipped and encrypted with a passphrase before upload, then kept 90 days as a workflow artifact. The repo is public, so it's only ever stored encrypted. Turn it on with three repository secrets (Settings > Secrets and variables > Actions):
   - `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with Account > D1 > Edit.
   - `CLOUDFLARE_ACCOUNT_ID`: from the Cloudflare dashboard (Workers & Pages, right side).
   - `BACKUP_PASSPHRASE`: a long random passphrase. Keep it in a password manager; without it the backups can't be opened.
   Until all three are set, the workflow fails (red, and GitHub emails about it), so missing backups get noticed.
   GitHub turns scheduled workflows off in a public repo after 60 days with no activity and emails when it does; turn it back on from the Actions tab.
   Before relying on it, do one practice restore (below) into `wishlist-restore` and delete it afterward.

**Restoring from a file** (older than Time Travel reaches, or the database is gone):
1. Weekly backup only: download the artifact from the run's page, unzip it, then `gpg -d hints.sql.gz.gpg | gunzip > hints.sql`.
2. `npx wrangler d1 create wishlist-restore`, then `npx wrangler d1 execute wishlist-restore --remote --file hints.sql`.
3. Check it looks right (`npx wrangler d1 execute wishlist-restore --remote --command "SELECT COUNT(*) FROM items"`), then point `database_id` in `wrangler.jsonc` at the new database and deploy. The export includes the `d1_migrations` table, so future migrations carry on from the right number.

## Schema and data changes

Add a new numbered file in `migrations/`. The production deploy applies it before the new code goes live; staging and previews apply it to the preview database first. New code must not go live before its migration.

Gift history from before Hints (spreadsheets) is imported with `scripts/import-history.mjs`; the steps are at the top of the file.
