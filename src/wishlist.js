// Hints API: shared wish lists, "purchased" marks hidden from the list owner, and private gift ideas.
// Three layers: people, optional households (a few people who live or gift together), and circles (the
// `groups` table; the app used to call them families). A circle can include whole households and single people.
// Binding (wrangler.jsonc): DB (D1 database "wishlist"). Schema: migrations/0001_wishlist.sql.
//
// Sign-in is the honor system: a family join code plus picking your name, with an optional 4-digit PIN.
// Each signed-in device gets a random token (header X-Wishlist-Token) that maps to a member.
//
// Privacy rules enforced here:
//   - An item's owner never gets its claims (purchased marks), including how many were bought and group gifts.
//   - Someone who doesn't use the app (a kid) is shopped for by the people who look after them too. Their manager and
//     anyone in their household see none of other people's purchases for them, unless they choose "Show what's been
//     bought", and even then never who bought it (surpriseModes).
//   - Ideas are private to their author unless shared as a suggestion. A shared suggestion is visible to
//     everyone in the family except the person it's for. The person it's for never gets it in any response.
//   - Budgets and the spending tracker are only returned to their author, except that a household shares
//     its budgets and purchases for people outside it (household_budgets, sharesBudget). Budgets and
//     purchases for people inside your own household stay yours alone.
//   - You only see lists of people who share a group (circle) with you. Households are synced into
//     group_members (direct = 0), so that one table still answers "do these two share a circle?".
//   - Nicknames ("Grandma" for "Jane Doe") are private to whoever set them. Every name in a response is
//     already swapped for the viewer's nickname; fullName is sent alongside where the UI needs it.
//   - Gift card gifts ("I'm giving one") are never returned to the person they're for. Any number of people
//     can give the same brand, so gift cards never show as taken.
//   - Chat about a person (chat_messages, one thread per circle) goes to everyone in that circle except the
//     person it's about. They never get a message, a count or an unread badge about their own thread.
//     Tags only point at wishes visible in that circle or at shared suggestions, so a tag can't leak a private idea.
//   - A person can be in several families. An item hidden from a family (item_hidden) is never shown through
//     that family: you see it only if you share some other family with the owner where it isn't hidden.
// Sets globalThis.GIFT_CARDS first, before any module that reads it loads.
import "../public/giftcards.js";
import { json } from "./gemini.js";
import { scope } from "./limits.js";
import { accountsOn, syncAround } from "./accounts.js";
import { BASE, HttpError } from "./lib/core.js";
import { clip, recordProblem } from "./lib/owner.js";
import account from "./api/account.js";
import social from "./api/social.js";
import wishes from "./api/wishes.js";
import gifts from "./api/gifts.js";
import circles from "./api/circles.js";
import households from "./api/households.js";
import lookedAfter from "./api/looked-after.js";
import notifications from "./api/notifications.js";
import profile from "./api/profile.js";
import owner from "./api/owner.js";
export { sharePage } from "./lib/share.js";
export { inviteInfo } from "./lib/circles.js";
export { runSchedule } from "./lib/notify.js";

// Every API route, by "METHOD action". Each area's routes live in src/api/.
export const handlers = { ...account, ...social, ...wishes, ...gifts, ...circles, ...households, ...lookedAfter, ...notifications, ...profile, ...owner };

// Actions that never change a person, household or circle, so there is nothing new to copy to Accounts after them.
// These are most of what people do (wishes, gifts, chat), and each copy costs D1 work in both apps. Anything left
// out of this list still copies, and the hourly syncAll catches anything a change missed.
const NO_SYNC = new Set([
  "POST chat/send", "POST chat/edit", "POST chat/delete", "POST feed/post", "POST feed/edit", "POST feed/delete", "POST feed/react",
  "POST feed/comment", "POST feed/comment/delete", "POST item/save", "POST item/link", "POST item/publish", "POST item/order",
  "POST item/unpublish", "POST list/opened", "POST item/got", "POST item/thanked", "POST item/unreceive", "POST item/remove", "POST claim", "POST claim/also", "POST group/buyer",
  "POST group/bought", "POST group/paid", "POST me/pay", "POST giftcards/save", "POST giftcard/give", "POST idea/save", "POST idea/remove",
  "POST idea/claim", "POST purchase/progress", "POST purchase/copy", "POST budget/skip", "POST done", "POST done/share", "POST budget/split",
  "POST budget", "POST refresh", "POST estimate", "POST image", "POST prices", "POST preview", "POST name", "POST identify", "POST recommend",
  "POST recommend/photo", "POST ideas/pref", "POST nickname", "POST push/subscribe", "POST push/unsubscribe", "POST push/prefs", "POST push/test",
  "POST seen", "POST stale/ok", "POST managed/peek", "POST pin/seen", "POST onboarded", "POST share/link", "POST addkey", "POST quickadd",
  "POST report", "POST note", "POST reports/done", "POST reports/delete", "POST owner/find", "POST owner/trust", "POST owner/unlock",
  "POST owner/lock", "POST owner/wish", "POST pet/save", "POST pet/delete",
]);

async function handle(request, env, key, ctx) {
  if (!env.DB) return json({ error: "Hints database isn't set up yet (missing DB binding)." }, 500);
  try {
    // A scope per request: auth() records who it's for, so Gemini calls count against that person (src/limits.js).
    const st = { route: key, request, cookies: [] };
    const out = await scope.run(st, () => handlers[key](request, env, new URL(request.url), ctx));
    const res = out instanceof Response ? out : json(out);
    // Shared sign-in cookies (src/accounts.js) queued by signIn(), signout and session/*.
    for (const c of st.cookies) res.headers.append("set-cookie", c);
    // Copy what changed to Accounts in the background: whoever made the change, their household and circles.
    if (request.method !== "GET" && st.member?.id && accountsOn(env) && !key.startsWith("POST session/") && !NO_SYNC.has(key)) {
      const job = syncAround(env, st.member.id);
      if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
    }
    return res;
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, ...(err.extra || {}) }, err.status);
    console.error("wishlist", key, err);
    // Shows up in Settings > Inbox for whoever runs Hints.
    const saved = recordProblem(env, { where: `API ${key}`, message: err?.message || String(err), detail: clip(err?.stack, 3000) || null })
      .catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(saved); else await saved;
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}

// One exact path per action ("POST item/save" -> /api/item/save). src/worker.js routes them.
const paths = {};
for (const key of Object.keys(handlers)) {
  const [method, action] = key.split(" ");
  (paths[BASE + action] ||= {})[method] = key;
}
export const routes = Object.fromEntries(
  Object.entries(paths).map(([path, byMethod]) => [
    path,
    (request, env, ctx) => {
      const key = byMethod[request.method];
      return key ? handle(request, env, key, ctx) : json({ error: "Method not allowed." }, 405);
    },
  ]),
);
