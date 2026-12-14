# Moving Hints onto Accounts: checklist

Hints now also signs people in to the shared Accounts service (the `accounts` repo), so one sign-in works on Kitch and every later app. How it works is at the top of `src/accounts.js`. This page is the before-and-after check for the switch.

**The fallback.** Every device keeps its own Hints token, exactly as before. Accounts only adds the shared `ad_session` cookie on top. If Accounts is down or slow (3 second limit), Hints signs people in and works the old way. To switch it off completely, set `ACCOUNTS_MODE` to `off` in `wrangler.jsonc` and release: nobody is signed out and no data changes. The old login stays the fallback until every box below is ticked on staging and on the live app.

## Automated: every test, both ways

| Run | What it proves |
| --- | --- |
| `npm run test:no-accounts` | Before: Hints exactly as it was (the 173 tests that passed before this change). |
| `npm test` | After: the same 173 tests with Accounts on (a stand-in with the same answers), plus 9 in `test/accounts.test.mjs`. |
| `ACCOUNTS_REAL=../accounts npm test` | After, against the real Accounts Worker and database, through a real service binding. |

`npm run check` (every push and PR) runs the first two. The 9 new tests cover: signing in opens a shared session and copies the person to Accounts; a browser signed in on Kitch gets into Hints with no PIN; older devices pick up the shared cookie; signing out (here, everywhere else, Delete my Hints) reaches the other apps; leaving a circle reaches Accounts; Accounts down changes nothing; `ACCOUNTS_MODE` off means no calls at all; the hourly run copies everyone.

## By hand, on staging, then live

Staging is `https://staging-wishlist-preview.<subdomain>.workers.dev` (bound to `accounts-preview`). Do each step on a phone and on a computer. Tick it on staging first, then again after the live release.

**Signing in** (the only part that changed)
- [ ] Start a solo list (name + PIN). You land on My list. Sign-in link shows in the welcome tour.
- [ ] Start a circle. Invite link preview shows the circle name.
- [ ] Join by invite link: new person, then a returning person tapping their name + PIN.
- [ ] Join by typing the code.
- [ ] Wrong PIN says "Wrong PIN."; 9 wrong tries says to wait.
- [ ] Personal link (`/?hi=...`): hands a set-up list over; opened again on another phone, asks for the PIN.
- [ ] Passkey: make one in Settings, sign out, sign in with it.
- [ ] "Ready for you" list from the circle link (older circles only).
- [ ] Ask to join: new person sees "Almost in"; admin lets them in.
- [ ] Forgot PIN: a household mate clears it; the person picks a new one.
- [ ] Sign out on this device; sign out everywhere else; Delete my Hints.
- [ ] Home screen app (iPhone) signs in once and stays signed in.
- [ ] A device signed in before the release stays signed in after it (no one is asked to sign in again).

**Shared sign-in** (new)
- [ ] After signing in to Hints in a browser, Kitch in the same browser opens signed in.
- [ ] After signing in to Kitch first, Hints in the same browser opens signed in with no PIN.
- [ ] Signing out of Hints signs Kitch out in that browser; Kitch's sign-out does the same for Hints' shared cookie only (the Hints device token stays until Hints' own Sign out).
- [ ] Leaving a circle in Hints: within a minute the circle is gone from Kitch.

**Everything else** (unchanged code, check it still works)
- [ ] My list: add a wish from a link (autofill), with a photo, Maybe, Top pick, linked wishes, size and color, gift cards.
- [ ] Someone's list: I'll get this, the owner doesn't see it; group gift; more than one.
- [ ] Ideas and suggestions, chat about a person, the Activity feed (react, comment, share a wish).
- [ ] Circles tab: switcher, households, pets, people you look after, hand off, My people, nicknames, Kid filter.
- [ ] Budget: per person and household, purchase stages, Done shopping, Excel export, gift history.
- [ ] Profile: photo, cover, sizes, loves and nopes, just for fun.
- [ ] Notifications: turn on, get the new-wish digest, birthday reminder.
- [ ] Share link outside the circle (`/s/...`).
- [ ] Owner tools: Inbox, metrics.
- [ ] Light and dark, desktop layout.

## Release order

1. Accounts: create the preview database, deploy `accounts` and `accounts-preview` (accounts repo README).
2. Merge this PR. Staging updates by itself; tick the list above on staging.
3. Actions > deploy > Run workflow. Hints' hourly run copies everyone to Accounts within the hour (or run it once: see the accounts README).
4. Tick the list again on the live app. Until every box is ticked, leave the fallback as it is (it costs nothing).

## Wave 3c: Accounts owns circles, households and people

Built behind a switch that is **off**: `ACCOUNTS_OWNER` in `wrangler.jsonc` is `"off"` in all three places. Off, Hints behaves exactly as above (every existing test passes unchanged with `npm test` and `npm run test:no-accounts`, and `test/accounts-owner.test.mjs` checks that no route makes an Accounts write call, or a `world`, `changesSince`, `photo` or `lookupCode` read). How it works with the switch on is at the top of `src/owner.js`. It is on only when `ACCOUNTS_OWNER` is `"on"` AND `ACCOUNTS_MODE` is `"on"` with the binding, and owner/adopt has run (owner/unadopt turns it back off without a release).

**What goes through Accounts with the switch on** (Accounts first; Hints changes its own tables only on a yes, and shows Accounts' words when it says no):
- Circles: start, join (code, Ask to join, Let in), rename, Ask to join, reset link, admins, take out, leave, Add from your other circles (people someone looks after too), Join / No thanks, cancelling your own join request (`circleRequestCancel`).
- Households: make one for others as a circle's admin (`homeBuild`: people who use an app are asked, others go straight in), add someone (`homeAdd`: Accounts says asked or added; an admin over someone looked after puts them straight in, people who use an app are always asked), answer, take an ask back (`homeUninvite`), rename, photo, whole household in a circle, leave, take out.
- People: name, last name and kid (`personEdit`), picking or changing a PIN (`personPin`, also the first PIN on the circle link or a personal link), Clear PIN (`personPinClear`), personal and solo sign-in links (`personLink`, the hash only), people someone looks after (`managedAdd`, `household/new`, `managedHandoff`, `managedRelease`, `managedRemove`; taking a list over with a personal link or "Ready for you" releases it as whoever looked after them, then sets their PIN).
- Photos: profile, circle and household photos (`photoSet`). Hints keeps its own copy under Accounts' version, so GET photo keeps working. Covers stay Hints only. `GET /api/accounts/photo` serves the photo URLs Accounts' `world()` gives.
- Stays Hints only: people only you shop for (just_me), pets, nicknames, wish hiding, covers, budgets and everything else on lists.

**The pull** (at most once a minute, and hourly) copies changes made elsewhere: circles, who's in them, admins, households, whole households in circles (`homeIds`), photos that changed (`photo(kind, id)`, at most 20 a pull), and new people who joined Hints. Someone moved out of a household elsewhere gets the same budget clean-up as leaving it in Hints; someone moved into one, the budget and pet moves of joining. A join request or invite for a circle they're now in goes away. A circle made in Kitch that Hints hasn't copied yet is looked up in Accounts (`lookupCode`) when someone types its code, so joining and "Almost in" work.

**The switch helper:** `POST /api/owner/adopt`, signed in as whoever runs Hints.
- `{ "confirm": "preview" }`: no Accounts call at all (switch on or off). Shows how many people, households and circles, what is waiting (join requests, circle invites, household requests), how many photos and whether they fit in one call (`fits`), and `homeAsksNoHousehold`.
- `{ "confirm": "adopt" }`: refuses unless the switch is on. Sends one last full copy (with each circle's Ask to join and its whole households), then ONE `adopt()` call with what is waiting, every circle, household and person photo, and per circle its whole households and readable code (admins keep their code). Accounts lands it whole or not at all. Until it says yes Hints stays on its old copies, so a failed switch changes nothing; run it again.
- Between the release that turns the switch on and this call, Hints keeps copying the old way (nothing is refused), so the gap doesn't matter, but keep it short.

**Roll back:** `POST /api/owner/unadopt` with `{ "confirm": "unadopt" }` (switch still on). Accounts `unadopt()` takes copies from Hints again, Hints goes back to changing its own circles and copying them (one full copy right away) and stops pulling. No release needed; run owner/adopt to switch again. To go back for good, also set `ACCOUNTS_OWNER` to `"off"` and release. Limits: circles and households made in Accounts after the switch (in Kitch, or in Hints, which used Accounts' ids) stay Accounts' own, so Hints' copies of changes to those are ignored there until the next adopt; photos and requests made after the switch stay in Accounts too (harmless).

**Before flipping, on staging** (`wishlist-preview`, bound to `accounts-preview`). Preview first:
- [ ] Accounts wave 3c is deployed to `accounts-preview` (migration `0005_wave3c.sql`, `adopt`, `unadopt`).
- [ ] Clear household requests that have no household yet ("start a household with me"): `homeAsksNoHousehold` in the preview must be 0 (Accounts can't carry them over). Ask the person to answer them, or take them back.
- [ ] Set `ACCOUNTS_OWNER` to `"on"` in the `previews` and `env.preview` vars only. Release staging. Call owner/adopt with `preview`; check the counts look right and `fits` is true. Then call it with `adopt` once.
- [ ] Hints: every circle, household, photo and invite code looks the same as before. Waiting join requests, circle invites and household requests are still there and can be answered.
- [ ] Kitch (staging): the same circles, households, codes (admins see the code), photos and people, with the same names.
- [ ] In Hints: start a circle, start a solo list (its sign-in link works), join by code (new person and signed-in person), Ask to join and Let in, cancel a join request: each shows up in Kitch.
- [ ] Rename a circle, change its photo, reset its link, add and remove an admin, take someone out, leave a circle, Add from your other circles (people who use the app get asked; someone you look after goes straight in).
- [ ] Household: make one for others as admin (Household > New), add someone you look after (straight in) and someone who uses the app (asked), take an ask back, they join, rename it, photo, whole household in a circle on and off, leave it.
- [ ] People: change your name, last name and PIN, clear someone's PIN, make a sign-in link, set up someone you look after, send them their personal link and open it on another phone (they take the list over and pick a PIN), hand someone you look after to someone else, let them run their own list, take someone out. Each change shows in Kitch.
- [ ] People only you shop for: add, rename, remove. Nothing about them shows in Kitch.
- [ ] Make the same kinds of change in Kitch: within a minute they show in Hints (photos too; someone taken out of a household there keeps their budgets right in Hints).
- [ ] A circle made in Kitch with nobody from Hints in it: type its code in Hints (signed out and signed in). You see "Almost in"; once let in from Kitch, the circle shows within a minute.
- [ ] Someone who signed up on Kitch and opens Hints sees Join Hints with their name, taps Join, lands on the welcome tour.
- [ ] Pets, nicknames, hiding a wish from a circle, covers: unchanged.
- [ ] Accounts unreachable: circle, household and people changes say "Circles and households can't be changed right now." and change nothing; lists, wishes and purchases work as usual.
- [ ] Roll back on staging: owner/unadopt, make a change in Hints, it shows in Kitch within the hour (sync). Then owner/adopt again, and tick the list once more.
- [ ] Everything in "By hand" above still works.

**Flip live:** preview, clear `homeAsksNoHousehold`, set `ACCOUNTS_OWNER` to `"on"` in the top-level `vars`, release, call owner/adopt with `adopt` once. **Undo:** owner/unadopt (above).
