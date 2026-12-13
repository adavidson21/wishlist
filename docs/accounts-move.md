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
