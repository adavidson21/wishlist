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

## Wave 3c: Accounts owns circles and households

Wave 3b (this branch) built it behind a switch that is **off**: `ACCOUNTS_OWNER` in `wrangler.jsonc` is `"off"` in all three places. Off, Hints behaves exactly as above (every existing test passes unchanged, and `test/accounts-owner.test.mjs` checks it makes no Accounts write calls). How it works with the switch on is at the top of `src/owner.js`. It is on only when `ACCOUNTS_OWNER` is `"on"` AND `ACCOUNTS_MODE` is `"on"` with the binding.

**The switch helper:** `POST /api/owner/adopt` with `{ "confirm": "adopt" }`, signed in as whoever runs Hints. It refuses unless the switch is on. It sends one last full copy (with each circle's Ask to join), calls Accounts `adopt()` (every Hints circle and household becomes Accounts' own, and `sync` stops), then pulls once. Run it once, right after the release that turns the switch on. Between that release and this call, circle and household changes answer "This circle is managed in Hints for now." (Accounts refusing), so keep the gap to a minute.

**Not written through yet** (the contract has no method; with the switch on these answer "That can't be changed in Hints right now."). Decide each before flipping:
- An admin making a household out of other people who use the app (`household/create`). Households of only people someone looks after still work, Hints only.
- Adding yourself to someone else's household, or an admin adding someone to a household that isn't theirs (`household/add`). An admin adding someone to their own household now asks them (Accounts never puts someone in without a yes).
- Taking back a household request (`household/uninvite`) and cancelling your own join request (`join/cancel`).
- Household requests and circle invites waiting in Hints at the switch don't exist in Accounts: answering one fails. Clear or re-send them first.
- After the switch Accounts never hears about new people someone looks after, their circles, or a looked-after person taking their list over (personal link, "Ready for you"). Names, last names, PINs, photos and personal links changed in Hints also stay in Hints (nothing sends them).

**Before flipping, on staging** (`wishlist-preview`, bound to `accounts-preview`):
- [ ] Accounts wave 3a is deployed to `accounts-preview` with `adopt()` (not built yet in the accounts repo).
- [ ] Set `ACCOUNTS_OWNER` to `"on"` in the `previews` and `env.preview` vars only. Release staging. Call `owner/adopt` once.
- [ ] Start a circle, start a solo list, join by code (new person and signed-in person), Ask to join and Let in: each shows up in Kitch (staging) with the same name and code.
- [ ] Rename a circle, change its photo, reset its link, add and remove an admin, take someone out, leave a circle, Add from your other circles (they get asked, then Join).
- [ ] Household: add someone (they're asked), they join, rename it, photo, whole household in a circle on and off, leave it.
- [ ] Make the same kinds of change in Kitch: within a minute they show in Hints.
- [ ] Someone who signed up on Kitch and opens Hints sees Join Hints with their name, taps Join, lands on the welcome tour.
- [ ] People you look after, pets, nicknames, hiding a wish from a circle: unchanged.
- [ ] Accounts unreachable: circle changes say "Circles and households can't be changed right now." and change nothing; lists, wishes and purchases work as usual.
- [ ] Everything in "By hand" above still works.

**Flip live:** set `ACCOUNTS_OWNER` to `"on"` in the top-level `vars`, release, call `owner/adopt` once. **Undo:** set it back to `"off"` and release; Hints keeps its own copy, but once `adopt()` has run Accounts no longer takes copies, so going back also needs an Accounts change (an "un-adopt"). Treat the flip as one way.
