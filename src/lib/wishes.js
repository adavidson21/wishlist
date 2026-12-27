// How wishes, ideas, gift cards and group gifts are shaped for whoever is looking (giftOut, itemOut, ideaOut, canSeeIdea), plus wish extras like sizes and colors.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import {
  ACTIVE_CLAIM, GIFT_CARD_NAMES, IDEA_PHOTO_URL, LIMITS, PAY_APPS, WISH_PHOTO_URL, fail, nicknamesFor, now,
  startStage, text, today,
} from "./core.js";
import { occasionLabel, pickOccasion } from "./occasions.js";
import { householdOf } from "./households.js";
import { cents, sharesGroup } from "./members.js";
import { pushRecipients, pushTo } from "./notify.js";

// Someone's gift cards as another person sees them: the brands they picked, plus any brand you're
// giving them for an upcoming occasion that they've since removed (flagged "removed").
// mine: your gifts for upcoming occasions, [{ occasion, amount_cents }]. others: how many other people
// are giving that brand for an upcoming occasion. Gifts reset after their occasion; brands stay.
export async function giftCardsFor(env, memberId, meId) {
  const t = today();
  const [{ results: cards }, { results: gifts }] = await Promise.all([
    env.DB.prepare("SELECT brand, created_at FROM gift_cards WHERE member_id = ? ORDER BY created_at, brand").bind(memberId).all(),
    env.DB.prepare("SELECT brand, season, buyer_id, amount_cents FROM gift_card_gifts WHERE member_id = ? AND season >= ? ORDER BY season")
      .bind(memberId, t)
      .all(),
  ]);
  const picked = new Set(cards.map((c) => c.brand));
  const extra = new Set(gifts.filter((g) => g.buyer_id === meId && !picked.has(g.brand)).map((g) => g.brand));
  return [...cards.map((c) => c.brand), ...extra].filter((b) => GIFT_CARD_NAMES.has(b)).map((brand) => {
    const forBrand = gifts.filter((g) => g.brand === brand);
    return {
      brand,
      removed: !picked.has(brand),
      mine: forBrand.filter((g) => g.buyer_id === meId).map((g) => ({ occasion: g.season, amount_cents: g.amount_cents })),
      others: new Set(forBrand.filter((g) => g.buyer_id !== meId).map((g) => g.buyer_id)).size,
    };
  });
}

// How many of a wish someone wants: 1 to 99, or 0 for "as many as you like".
export function quantityValue(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 99) fail(400, "How many should be a number from 1 to 99.");
  return n;
}
export const peopleList = (names) => (names.length < 2 ? names.join("") : names.length === 2 ? `${names[0]} and ${names[1]}`
  : names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`);
// A group gift always has exactly one buyer (claims.lead): when the buyer leaves, or a group from before buyers
// existed, the earliest person still in it takes over. Rows that aren't a group share never have the flag.
export async function fixGroupBuyer(env, itemId) {
  await env.DB.batch([
    env.DB.prepare("UPDATE claims SET lead = 0, bought_at = NULL, total_cents = NULL WHERE item_id = ? AND chip_in = 0 AND lead = 1").bind(itemId),
    env.DB.prepare(
      `UPDATE claims SET lead = 1, paid_at = NULL WHERE item_id = ?1 AND chip_in = 1
          AND buyer_id = (SELECT c.buyer_id FROM claims c WHERE c.item_id = ?1 AND c.season = claims.season AND c.chip_in = 1 ORDER BY c.created_at, c.buyer_id LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.item_id = ?1 AND c.season = claims.season AND c.chip_in = 1 AND c.lead = 1)`,
    ).bind(itemId),
  ]);
}
// The upcoming group gift on a wish that you're in: { item, group (its rows, oldest first), mine (your row) }.
export async function myGroup(env, me, itemId) {
  // One answer whether the wish exists or not: a removed wish only still exists if someone bought it, so a
  // different answer would tell its owner (surprise.test.mjs).
  const item = await env.DB.prepare("SELECT id, owner_id, title FROM items WHERE id = ?").bind(String(itemId || "")).first();
  if (!item) fail(404, "You're not in this group gift.");
  await fixGroupBuyer(env, item.id);
  const { results } = await env.DB.prepare(
    "SELECT buyer_id, season, price_cents, lead, bought_at, paid_at FROM claims WHERE item_id = ? AND season >= ? AND chip_in = 1 ORDER BY created_at, buyer_id",
  ).bind(item.id, today()).all();
  const mine = results.find((r) => r.buyer_id === me.id);
  if (!mine) fail(404, "You're not in this group gift.");
  return { item, group: results.filter((r) => r.season === mine.season), mine };
}
// A notification about a group gift to some of the people in it (ids), if they have group gift alerts on.
// text(name of the person it's for, as they know them, recipient id, their nicknames) => { title, body }.
export async function groupGiftPush(env, item, ids, text) {
  if (!ids.length) return;
  const on = new Set((await pushRecipients(env, "groupGifts")).map((r) => r.id));
  const owner = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(item.owner_id).first();
  for (const id of ids) {
    if (!on.has(id) || id === item.owner_id) continue;
    const nicks = await nicknamesFor(env, id);
    await pushTo(env, id, { ...text(nicks.get(item.owner_id) || owner?.name || "someone", id, nicks), url: `/#person/${item.owner_id}`, tag: `groupbuy:${item.id}` });
  }
}
// A wish's purchases as someone other than its owner sees them (never sent to the owner).
// rows: its active claims, oldest first, with buyer_name. A wish can have several buyers (qty each) plus one
// group gift (chip_in rows, which together count as one).
// gift: { quantity, taken, left (null = no limit), buyers: [{ name, qty, mine }], group }.
// group: { people: [{ name, mine, buyer }], pledged_cents, occasion, buyer: { name, mine }, bought, startedBy }.
//   People in the group also get settle-up details: each person's id, share_cents and paid, the total, and the
//   buyer's pay handle (pay: { app, handle }). detail: false (someone you look after) leaves the ids out.
// claim: your own mark, or (when nothing is left and there's no group gift to join) a summary, so "still
// available" is simply !claim.
export function giftOut(item, rows, meId, nicks, detail = true) {
  const name = (r) => nicks.get(r.buyer_id) || r.buyer_name;
  const quantity = item.quantity ?? 1;
  const solo = rows.filter((r) => !r.chip_in), group = rows.filter((r) => r.chip_in);
  const taken = solo.reduce((n, r) => n + (r.qty || 1), 0) + (group.length ? 1 : 0);
  const left = quantity === 0 ? null : Math.max(0, quantity - taken);
  // The buyer: marked as lead, else (a group started before buyers existed) whoever started it.
  const lead = group.find((r) => r.lead) || group[0];
  const inGroup = group.some((r) => r.buyer_id === meId);
  const gift = {
    quantity, taken, left,
    buyers: solo.map((r) => ({ name: name(r), qty: r.qty || 1, mine: r.buyer_id === meId })),
    group: group.length ? {
      people: group.map((r) => ({
        name: name(r), mine: r.buyer_id === meId, buyer: r === lead,
        ...(inGroup ? { share_cents: r.price_cents ?? null, paid: !!r.paid_at } : {}),
        ...(inGroup && (detail || r.buyer_id === meId) ? { id: r.buyer_id } : {}),
      })),
      pledged_cents: group.reduce((n, r) => n + (r.price_cents || 0), 0),
      occasion: group[0].season,
      buyer: { name: name(lead), mine: lead.buyer_id === meId },
      bought: !!lead.bought_at,
      startedBy: name(lead),
      ...(inGroup ? {
        total_cents: lead.total_cents ?? null,
        pay: lead.pay_handle && PAY_APPS.has(lead.pay_app) ? { app: lead.pay_app, handle: lead.pay_handle } : null,
      } : {}),
    } : null,
  };
  const mine = rows.find((r) => r.buyer_id === meId);
  let claim = null;
  if (mine) {
    claim = { buyerId: meId, buyerName: name(mine), mine: true, price_cents: mine.price_cents, occasion: mine.season, qty: mine.qty || 1, chipIn: !!mine.chip_in };
  } else if (left === 0 && rows.length && !group.length) {
    // A group gift is never "taken": anyone can still chip in. The app shows only Chip in once nothing else is left.
    claim = { buyerId: rows[0].buyer_id, buyerName: peopleList([...new Set(rows.map(name))]), mine: false, occasion: rows[0].season, many: new Set(rows.map((r) => r.buyer_id)).size > 1 };
  }
  return { gift, claim };
}

// Received wishes, newest first. Never says who gave them. bday: the owner's ({ month, day }), so a just-because
// gift says so (occasion: christmas, birthday or justbecause).
export const receivedOut = (rows, bday = null, holidays = undefined) => rows.filter((r) => r.received_at)
  .sort((a, b) => (b.received_season - a.received_season) || b.received_at.localeCompare(a.received_at))
  .map((r) => ({ id: r.id, title: r.title, url: r.url, image_url: r.image_url, price_cents: r.price_cents, season: r.received_season, ...(r.got_self_at ? { occasion: null } : occasionLabel(r.received_season, bday, holidays)), thanked: !!r.thanked_at, ...(r.got_self_at ? { self: true } : {}) }));

export const itemOut = (r) => ({
  id: r.id,
  title: r.title,
  url: r.url,
  price_cents: r.price_cents,
  notes: r.notes,
  size: r.size || null,
  color: r.color || null,
  extras: extrasOut(r.extras), // other details that make it this exact one: [{ label, value }]
  brand: r.brand || null,
  priority: r.priority,
  pos: r.sort_pos ?? null, // the owner's own order (drag to reorder); null = not placed yet
  category: r.category || null,
  category_auto: r.category_auto || null, // Gemini's guess, used when the owner didn't pick one
  quantity: r.quantity ?? 1, // how many they want; 0 = as many as you like
  held: r.held_season || null, // waiting on "Did you get this?" for this occasion (owner only sees it)
  draft: !!r.draft,
  ...(r.details_v < 0 ? { filling: true } : {}), // saved before the store gave its name; the refresh fills it in
  created_at: r.created_at,
  updated_at: r.updated_at,
  image_url: r.image_url || null,
  own_photo: String(r.image_url || "").startsWith(WISH_PHOTO_URL), // your own photo (Add a photo), not the store's
  image_checked: !!r.image_checked_at,
  price_checked: !!r.price_checked_at,
  price_auto: !!r.price_auto,
  price_guess: r.price_auto === 2,
  price_est: r.price_est_cents > 0 ? r.price_est_cents : null, // rough guess when there's no price ("~$40")
  price_range: r.price_range || null, // a ballpark the owner picked instead of an exact price (u25, 25-50, 50-100, 100+)
  flex: r.flex || null, // how picky: exact, similar (something like this is fine), surprise
  est_checked: r.price_est_cents != null,
});

// Expects the idea row joined with its claim (buyer_id, buyer_name, paid_cents) and author_name.
// Who a gift idea is for: the person it was added for first, then anyone else in their household it's also for
// (private_ideas.also_for, migration 0047). Its price counts evenly against each of them.
export function ideaFor(row) {
  let more = [];
  try { more = JSON.parse(row?.also_for || "[]"); } catch {}
  return [row.subject_id, ...(Array.isArray(more) ? more : []).filter((x) => typeof x === "string" && x !== row.subject_id)];
}
// alsoFor from the app: others in the same household as `subjectId` that you share a circle with. JSON or null.
export async function alsoForValue(env, meId, subjectId, v) {
  const ids = [...new Set((Array.isArray(v) ? v : []).map(String))].filter((x) => x && x !== subjectId && x !== meId);
  if (!ids.length) return null;
  if (ids.length > 12) fail(400, "That's a lot of people for one gift.");
  const hh = await householdOf(env, subjectId);
  if (!hh) fail(400, "A gift for several people has to be for one household.");
  for (const id of ids) {
    if ((await householdOf(env, id)) !== hh || !(await sharesGroup(env, meId, id))) fail(400, "A gift for several people has to be for one household.");
  }
  return JSON.stringify(ids);
}
export const ideaOut = (r, meId) => ({
  id: r.id,
  subject_id: r.subject_id,
  author_id: r.author_id,
  author_name: r.author_name,
  mine: r.author_id === meId,
  title: r.title,
  url: r.url,
  price_cents: r.price_cents,
  note: r.note,
  shared: !!r.shared,
  household: r.hh_share !== 0, // your household sees it too (the default)
  image_url: r.image_url || null,
  own_photo: String(r.image_url || "").startsWith(IDEA_PHOTO_URL), // your own photo, not the store's
  size: r.size || null,
  color: r.color || null,
  image_checked: !!r.image_checked_at,
  price_checked: !!r.price_checked_at,
  price_auto: !!r.price_auto,
  price_guess: r.price_auto === 2,
  price_est: r.price_est_cents > 0 ? r.price_est_cents : null,
  est_checked: r.price_est_cents != null,
  category: r.category || null, // picked by the giver (migration 0056)
  price_range: r.price_range || null, // a ballpark instead of an exact price (u25, 25-50, 50-100, 100+)
  updated_at: r.updated_at,
  // Everyone it's for, when it's for more than one person.
  ...(r.also_for ? { for_ids: ideaFor(r) } : {}),
  claim: r.buyer_id
    ? { buyerId: r.buyer_id, buyerName: r.buyer_name, mine: r.buyer_id === meId, price_cents: r.paid_cents, occasion: r.claim_season }
    : null,
});

// Ideas joined with author name and their active claim. Bind today first.
export const IDEA_SELECT = `SELECT p.*, a.name AS author_name, c.buyer_id, b.name AS buyer_name, c.price_cents AS paid_cents, c.season AS claim_season
   FROM private_ideas p
   JOIN members a ON a.id = p.author_id
   LEFT JOIN idea_claims c ON c.idea_id = p.id AND ${ACTIVE_CLAIM("idea_claims", "idea_id", "p.id")}
   LEFT JOIN members b ON b.id = c.buyer_id`;

// Can `viewer` see this idea? Author always; never the person it's for. Others when it's shared with everyone (or
// they already bought it) and they share a group with both people; or when it's shared with the author's household
// (hh_share, the default) and they're in it, use the app themselves (not looked after) and can see the person it's for.
export async function canSeeIdea(env, viewerId, idea) {
  if (idea.author_id === viewerId) return true;
  if (idea.subject_id === viewerId) return false;
  return seesIdea(await ideaViewer(env, viewerId), idea);
}
// The same rule for a whole list of ideas: load the viewer once (ideaViewer), then check each idea with no more queries.
export function seesIdea(viewer, idea) {
  if (idea.author_id === viewer.id) return true;
  if (idea.subject_id === viewer.id || !viewer.shares.has(idea.subject_id)) return false;
  if (idea.hh_share && viewer.mates.has(idea.author_id)) return true;
  return !!(idea.shared || idea.buyer_id === viewer.id) && viewer.shares.has(idea.author_id);
}
// shares: everyone sharesGroup() says yes to for this viewer (keep the two the same).
// mates: their household, if they use the app themselves (not someone looked after).
export async function ideaViewer(env, viewerId) {
  const [shares, mates] = await env.DB.batch([
    env.DB.prepare(
      `SELECT y.member_id AS id FROM group_members x JOIN group_members y ON y.group_id = x.group_id WHERE x.member_id = ?1
       UNION SELECT id FROM members WHERE just_me = 1 AND managed_by = ?1
       UNION SELECT t.id FROM members v JOIN members t ON t.just_me = 1 AND t.just_me_hh = v.household_id WHERE v.id = ?1
       UNION SELECT managed_by FROM members WHERE id = ?1 AND just_me = 1 AND managed_by IS NOT NULL`,
    ).bind(viewerId),
    env.DB.prepare(
      "SELECT o.id FROM members v JOIN members o ON o.household_id = v.household_id WHERE v.id = ? AND v.managed_by IS NULL",
    ).bind(viewerId),
  ]);
  const ids = (r) => new Set(r.results.map((x) => x.id));
  return { id: viewerId, shares: ids(shares).add(viewerId), mates: ids(mates) };
}

// occasion: which of the person's occasions it's for (absent = keep the current one, or the soonest).
// status: where a new purchase starts (startStage: "tobuy", or "home" = you have it already, like a gift card bought
// at the store); absent or anything else = ordered. Only a new claim takes it; re-marking an idea you already bought keeps its progress.
export async function setIdeaClaim(env, me, ideaId, on, price, occasion, status = null) {
  const idea = await env.DB.prepare(
    `SELECT p.*, c.buyer_id, c.season AS claim_season FROM private_ideas p
       LEFT JOIN idea_claims c ON c.idea_id = p.id AND ${ACTIVE_CLAIM("idea_claims", "idea_id", "p.id")} WHERE p.id = ?`,
  )
    .bind(today(), ideaId)
    .first();
  if (!idea || !(await canSeeIdea(env, me.id, idea))) fail(404, "Idea not found.");
  const paid = cents(price);
  if (on) {
    if (idea.buyer_id && idea.buyer_id !== me.id) fail(409, "Someone already marked this as purchased.");
    const s = await pickOccasion(env, idea.subject_id, occasion, idea.claim_season ?? undefined, { justBecause: true, viewer: me.id });
    if (idea.buyer_id) {
      await env.DB.prepare("UPDATE idea_claims SET price_cents = ?, season = ? WHERE idea_id = ? AND season = ?")
        .bind(paid, s, ideaId, idea.claim_season).run();
    } else {
      const t = now();
      await env.DB.prepare("INSERT INTO idea_claims (idea_id, season, buyer_id, price_cents, created_at, status, stage_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(ideaId, s, me.id, paid, t, ...startStage(status, t))
        .run();
    }
  } else if (idea.buyer_id) {
    if (idea.buyer_id !== me.id) fail(403, "Only the person who marked it can undo that.");
    await env.DB.prepare("DELETE FROM idea_claims WHERE idea_id = ? AND season = ?").bind(ideaId, idea.claim_season).run();
  }
}

// Size, color and brand on a wish: separate UPDATEs so a save without them (the Top pick toggle) leaves them alone.
// A ballpark price and how picky someone is about a wish (migration 0055). Absent = unchanged; anything else unknown = cleared.
export const PRICE_RANGES = new Set(["u25", "25-50", "50-100", "100+"]);
const FLEX = new Set(["exact", "similar", "surprise"]);
// What a range counts toward a budget when there is no price: the low end (under $25 has none, so $25).
export const RANGE_LOW = { u25: 2500, "25-50": 2500, "50-100": 5000, "100+": 10000 };
// Details past size and color ("Storage" / "256 GB"), stored as JSON [label, value] pairs (migration 0062).
const EXTRAS_MAX = 6;
function extrasOut(raw) {
  let list = [];
  try { list = JSON.parse(raw || "[]"); } catch {}
  return Array.isArray(list) ? list.filter((p) => Array.isArray(p) && p[0] && p[1]).map(([label, value]) => ({ label: String(label), value: String(value) })) : [];
}
function extrasIn(v) {
  if (!Array.isArray(v)) return null;
  const seen = new Set();
  const out = [];
  for (const p of v) {
    const label = text(p?.label, LIMITS.extraLabel, "Detail name") || "", value = text(p?.value, LIMITS.color, "Detail") || "";
    const key = label.toLowerCase();
    if (!label || !value || /^(size|colou?r)$/i.test(label) || seen.has(key)) continue;
    seen.add(key);
    out.push([label, value]);
  }
  if (out.length > EXTRAS_MAX) fail(400, `Up to ${EXTRAS_MAX} details.`);
  return out.length ? JSON.stringify(out) : null;
}
export function sizeColorRows(env, id, b) {
  const rows = [];
  if (b.extras !== undefined) rows.push(env.DB.prepare("UPDATE items SET extras = ? WHERE id = ?").bind(extrasIn(b.extras), id));
  if (b.brand !== undefined) rows.push(env.DB.prepare("UPDATE items SET brand = ? WHERE id = ?").bind(text(b.brand, LIMITS.brand, "Brand"), id));
  if (b.size !== undefined) rows.push(env.DB.prepare("UPDATE items SET size = ? WHERE id = ?").bind(text(b.size, LIMITS.size, "Size"), id));
  if (b.color !== undefined) rows.push(env.DB.prepare("UPDATE items SET color = ? WHERE id = ?").bind(text(b.color, LIMITS.color, "Color"), id));
  if (b.priceRange !== undefined) rows.push(env.DB.prepare("UPDATE items SET price_range = ? WHERE id = ?").bind(PRICE_RANGES.has(b.priceRange) ? b.priceRange : null, id));
  if (b.flex !== undefined) rows.push(env.DB.prepare("UPDATE items SET flex = ? WHERE id = ?").bind(FLEX.has(b.flex) ? b.flex : null, id));
  return rows;
}
