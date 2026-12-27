// Households, shared budgets (migration 0029), household requests (0044) and pets.
// Part of the Hints API (src/wishlist.js has the privacy rules overview and the router).
import { json } from "../gemini.js";
import { isAdmin } from "./circles.js";
import { circleRoom, fail, newId, now, today } from "./core.js";
import { ownerFor } from "./looked-after.js";
import { householdBudgetAt } from "./occasions.js";
import { pushTo } from "./notify.js";

// ---------- households ----------
// A household's display name: the name someone gave it, or its people's first names
// ("Alexis & Sam", "Jen, Mike & Ella", "Jen, Mike & 3 more"). `people` are display names (nicknames welcome).
export function householdLabel(name, people) {
  if (name) return name;
  const first = people.map((p) => String(p || "").trim().split(/\s+/)[0]).filter(Boolean);
  if (!first.length) return "Household";
  if (first.length === 1) return `${first[0]}'s household`;
  if (first.length <= 3) return `${first.slice(0, -1).join(", ")} & ${first.at(-1)}`;
  return `${first.slice(0, 2).join(", ")} & ${first.length - 2} more`;
}

export async function householdOf(env, memberId) {
  const row = await env.DB.prepare("SELECT household_id FROM members WHERE id = ?").bind(memberId).first();
  return row?.household_id || null;
}

// ---------- shared budgets (migration 0029) ----------
// A household gives together: when you're in a household and the person you're shopping for isn't in it, your
// whole household shares one budget for them and sees everything any of you bought for them. At Christmas the
// budget covers their whole household (if they have one); birthdays stay per person. Inside your own household,
// or when you have no household, budgets and purchases stay personal.
export const sharesBudget = (myHh, subject) => !!myHh && subject.household_id !== myHh;
export const budgetTarget = (subject, code) => (householdBudgetAt(code) && subject.household_id ? `h:${subject.household_id}` : `m:${subject.id}`);
// You plus everyone in your household who uses the app (the people whose purchases count toward shared budgets).
export async function givers(env, me, myHh) {
  if (!myHh) return [{ id: me.id, name: me.name }];
  const { results } = await env.DB.prepare("SELECT id, name FROM members WHERE household_id = ? AND managed_by IS NULL").bind(myHh).all();
  return results.some((r) => r.id === me.id) ? results : [{ id: me.id, name: me.name }, ...results];
}

// Everyone someone else in your household (who uses the app) shares a circle with. A budget is only shared when
// one of them can see the person it's for; otherwise it would say "shared with Mike" about someone Mike can't see
// (household budgets plan, rule 1).
export async function mateSees(env, meId, myHh) {
  if (!myHh) return new Set();
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT y.member_id AS id FROM members t JOIN group_members x ON x.member_id = t.id JOIN group_members y ON y.group_id = x.group_id
      WHERE t.household_id = ?1 AND t.id != ?2 AND t.managed_by IS NULL
     UNION SELECT id FROM members WHERE just_me = 1 AND just_me_hh = ?1`,
  ).bind(myHh, meId).all();
  return new Set(results.map((r) => r.id));
}
export const sharedFor = (myHh, seen, subject) => sharesBudget(myHh, subject) && seen.has(subject.id);
// `total` cents across `n` people in whole dollars, the leftover dollars to the first ones (and any odd cents to the
// first): 10000 across 3 is [3400, 3300, 3300].
export function splitEvenly(total, n) {
  if (!n) return [];
  const dollars = Math.floor(total / 100), cents = total - dollars * 100;
  const base = Math.floor(dollars / n), extra = dollars - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < extra ? 1 : 0)) * 100 + (i === 0 ? cents : 0));
}
// One person's amount in a split household budget (null clears it), with the conflict check, then the total
// becomes the sum again. Returns the API answer.
export async function setSplitAmount(env, me, myHh, target, season, memberId, value, b) {
  const row = await env.DB.prepare("SELECT amount_cents, updated_by FROM household_budget_people WHERE household_id = ? AND target = ? AND season = ? AND member_id = ?")
    .bind(myHh, target, season, memberId).first();
  if ("was" in b) {
    const was = b.was == null ? null : Number(b.was);
    const cur = row?.amount_cents ?? null;
    if (cur !== was && row?.updated_by && row.updated_by !== me.id) {
      return json({ error: "Someone changed this budget.", detail: { conflict: { amount_cents: cur, by: await setterName(env, me.id, row.updated_by) || "Someone" } } }, 409);
    }
  }
  const stamp = now();
  await env.DB.batch([
    value === null
      ? env.DB.prepare("DELETE FROM household_budget_people WHERE household_id = ? AND target = ? AND season = ? AND member_id = ?").bind(myHh, target, season, memberId)
      : env.DB.prepare(
        `INSERT INTO household_budget_people (household_id, target, season, member_id, amount_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (household_id, target, season, member_id) DO UPDATE SET amount_cents = excluded.amount_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(myHh, target, season, memberId, value, me.id, stamp),
    env.DB.prepare(
      `UPDATE household_budgets SET amount_cents = (SELECT COALESCE(SUM(amount_cents), 0) FROM household_budget_people p
         WHERE p.household_id = household_budgets.household_id AND p.target = household_budgets.target AND p.season = household_budgets.season),
         updated_by = ?, updated_at = ? WHERE household_id = ? AND target = ? AND season = ?`,
    ).bind(me.id, stamp, myHh, target, season),
  ]);
  return { ok: true };
}
// "Mike" for a household budget someone else last set (null when it was you or nobody's recorded).
export async function setterName(env, meId, id) {
  if (!id || id === meId) return null;
  const nick = (await env.DB.prepare("SELECT nickname FROM nicknames WHERE author_id = ? AND subject_id = ?").bind(meId, id).first())?.nickname;
  return nick || (await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(id).first())?.name || null;
}

// Two people with the same name can share a circle only if they're in different households (see SAME_SLOT).
// Returns the circle name where `memberIds`, once in household `hh` (null = none), would clash, or null.
export async function nameClash(env, groupIds, memberIds, hh) {
  for (const g of groupIds) {
    for (const m of memberIds) {
      const row = await env.DB.prepare(
        `SELECT g.name FROM groups g JOIN group_members gm ON gm.group_id = g.id JOIN members o ON o.id = gm.member_id
           JOIN members me ON me.id = ?
          WHERE g.id = ? AND o.id != me.id AND o.name = me.name COLLATE NOCASE
            AND COALESCE(o.last_name, '') = COALESCE(me.last_name, '') COLLATE NOCASE
            AND COALESCE(o.household_id, '') = COALESCE(?, '') LIMIT 1`,
      ).bind(m, g, hh || null).first();
      if (row) return row.name;
    }
  }
  return null;
}

// Takes someone out of a circle they were in only through their household. If it was their last circle,
// they stay in it on their own instead, so nobody ends up in no circle at all.
export async function dropViaHousehold(env, memberId, groupId) {
  const row = await env.DB.prepare("SELECT direct FROM group_members WHERE group_id = ? AND member_id = ?").bind(groupId, memberId).first();
  if (!row || row.direct) return [];
  const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ? AND group_id != ?").bind(memberId, groupId).first();
  if (!others.n) return [env.DB.prepare("UPDATE group_members SET direct = 1 WHERE group_id = ? AND member_id = ?").bind(groupId, memberId)];
  return [
    env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(groupId, memberId),
    env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(groupId, memberId),
  ];
}

// Someone leaves their household (or is taken out of it): they drop out of the circles they were in only
// through it, and a household nobody is left in goes away.
export async function leaveHousehold(env, memberId) {
  const hh = await householdOf(env, memberId);
  if (!hh) return;
  // People only they shop for go back to being just theirs.
  await env.DB.prepare("UPDATE members SET just_me_hh = NULL WHERE managed_by = ? AND just_me = 1").bind(memberId).run();
  const { results } = await env.DB.prepare(
    "SELECT gm.group_id FROM group_members gm JOIN group_households gh ON gh.group_id = gm.group_id WHERE gm.member_id = ? AND gh.household_id = ? AND gm.direct = 0",
  ).bind(memberId, hh).all();
  const rows = [];
  // One at a time, so "last circle" is judged after the ones before it are gone.
  let left = (await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?").bind(memberId).first()).n;
  for (const r of results) {
    if (left > 1) {
      rows.push(
        env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(r.group_id, memberId),
        env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(r.group_id, memberId),
      );
      left--;
    } else {
      rows.push(env.DB.prepare("UPDATE group_members SET direct = 1 WHERE group_id = ? AND member_id = ?").bind(r.group_id, memberId));
    }
  }
  rows.push(env.DB.prepare("UPDATE members SET household_id = NULL WHERE id = ?").bind(memberId));
  // Requests they sent for this household go with them.
  rows.push(env.DB.prepare("DELETE FROM household_requests WHERE household_id = ? AND invited_by = ?").bind(hh, memberId));
  // Split budgets other households have for this one: their amount goes with them (their own Christmas budget
  // from then on), and the household's total drops by it.
  rows.push(
    env.DB.prepare(
      `INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at)
       SELECT household_id, 'm:' || member_id, season, amount_cents, updated_by, updated_at FROM household_budget_people WHERE target = 'h:' || ? AND member_id = ?
       ON CONFLICT (household_id, target, season) DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents`,
    ).bind(hh, memberId),
    env.DB.prepare(
      `UPDATE household_budgets SET amount_cents = amount_cents - COALESCE((SELECT p.amount_cents FROM household_budget_people p
         WHERE p.household_id = household_budgets.household_id AND p.target = household_budgets.target AND p.season = household_budgets.season AND p.member_id = ?), 0)
        WHERE target = 'h:' || ? AND split = 1`,
    ).bind(memberId, hh),
    env.DB.prepare("DELETE FROM household_budget_people WHERE target = 'h:' || ? AND member_id = ?").bind(hh, memberId),
  );
  // Anyone not doing gifts with this household still isn't doing gifts with them.
  rows.push(env.DB.prepare(
    "INSERT INTO budget_skips (author_id, target, created_at) SELECT author_id, 'm:' || ?, ? FROM budget_skips WHERE target = 'h:' || ? AND author_id != ? ON CONFLICT DO NOTHING",
  ).bind(memberId, now(), hh, memberId));
  await env.DB.batch(rows);
  const still = await env.DB.prepare("SELECT 1 FROM members WHERE household_id = ? LIMIT 1").bind(hh).first();
  if (!still) {
    await env.DB.batch([
      // The last one out takes the pets.
      env.DB.prepare("UPDATE pets SET member_id = ?, household_id = NULL WHERE household_id = ?").bind(memberId, hh),
      // Budgets other households set for this household's Christmas now belong to the last one out.
      env.DB.prepare(
        `INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at)
         SELECT household_id, 'm:' || ?, season, amount_cents, updated_by, updated_at FROM household_budgets WHERE target = 'h:' || ?
         ON CONFLICT (household_id, target, season) DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents`,
      ).bind(memberId, hh),
      env.DB.prepare("DELETE FROM household_budgets WHERE target = 'h:' || ?").bind(hh),
      ...dropHousehold(env, hh),
    ]);
  }
}

// Statements that delete a household nobody is in, with everything that points at it (foreign keys).
function dropHousehold(env, hh) {
  return [
    env.DB.prepare("DELETE FROM household_requests WHERE household_id = ?").bind(hh),
    // Nobody's left to share these. (Leaving starts you fresh, so nothing is copied out.)
    env.DB.prepare("DELETE FROM household_budget_people WHERE household_id = ?1 OR target = 'h:' || ?1").bind(hh),
    env.DB.prepare("DELETE FROM household_budgets WHERE household_id = ?").bind(hh),
    env.DB.prepare("DELETE FROM budget_skips WHERE target = 'h:' || ?").bind(hh),
    env.DB.prepare("DELETE FROM group_households WHERE household_id = ?").bind(hh),
    // Its "Both of us" dates (an anniversary, a wedding) go with it.
    env.DB.prepare("DELETE FROM life_dates WHERE household_id = ?").bind(hh),
    env.DB.prepare("DELETE FROM households WHERE id = ?").bind(hh),
  ];
}

// Puts someone with no household into household `hh`: their pets come along and they join every circle the
// household is in. Throws on a same-name clash or a full circle. Callers check who may do this.
export async function joinHousehold(env, memberId, hh) {
  const them = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(memberId).first();
  const { results } = await env.DB.prepare("SELECT group_id FROM group_households WHERE household_id = ?").bind(hh).all();
  const clash = await nameClash(env, results.map((r) => r.group_id), [memberId], hh);
  if (clash) fail(409, `Someone named ${them?.name} with the same last name is already in ${clash}, which this household is in.`);
  for (const r of results) {
    const inIt = await env.DB.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_id = ?").bind(r.group_id, memberId).first();
    if (!inIt) await circleRoom(env, r.group_id);
  }
  const t = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(hh, memberId),
    petsInto(env, memberId, hh),
    env.DB.prepare(
      "INSERT INTO group_members (group_id, member_id, joined_at, direct) SELECT group_id, ?, ?, 0 FROM group_households WHERE household_id = ? ON CONFLICT DO NOTHING",
    ).bind(memberId, t, hh),
    // Joined: any other household they were asked to join is moot.
    env.DB.prepare("DELETE FROM household_requests WHERE member_id = ?").bind(memberId),
  ]);
  return budgetsOnJoin(env, memberId, hh);
}

// Budgets follow people (household budgets plan, rule 4). `memberId` just joined household `hh` (from none):
//   - Their personal budgets for people outside it move into the household's shared ones. Where the household
//     already has one for that person and occasion, the household's stays. Returns those: [{ target, season }].
//   - Budgets the household had for them as an outsider become the personal budget of whoever set them.
//   - Other households' Christmas budgets for them add into the one for their new household.
export async function budgetsOnJoin(env, memberId, hh) {
  const t = today();
  const stamp = now();
  const { results: mine } = await env.DB.prepare(
    `SELECT b.subject_id, b.season, b.amount_cents, s.household_id FROM budgets b JOIN members s ON s.id = b.subject_id
      WHERE b.author_id = ? AND b.season >= ? AND (s.household_id IS NULL OR s.household_id != ?)`,
  ).bind(memberId, t, hh).all();
  const moved = new Map();
  for (const r of mine) {
    const key = `${budgetTarget({ id: r.subject_id, household_id: r.household_id }, r.season)}|${r.season}`;
    moved.set(key, (moved.get(key) || 0) + r.amount_cents);
  }
  const kept = [];
  for (const [key, amount] of moved) {
    const [target, season] = key.split("|");
    const res = await env.DB.prepare(
      "INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    ).bind(hh, target, Number(season), amount, memberId, stamp).run();
    if (!res.meta?.changes) kept.push({ target, season: Number(season) });
  }
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM budgets WHERE author_id = ? AND season >= ? AND subject_id IN (SELECT id FROM members WHERE household_id IS NULL OR household_id != ?)",
    ).bind(memberId, t, hh),
    // They're family now: what the household had set for them becomes the setter's own budget.
    env.DB.prepare(
      `INSERT INTO budgets (author_id, subject_id, season, amount_cents)
       SELECT hb.updated_by, ?, hb.season, hb.amount_cents FROM household_budgets hb JOIN members u ON u.id = hb.updated_by AND u.household_id = ?
        WHERE hb.household_id = ? AND hb.target = 'm:' || ? AND hb.updated_by != ? ON CONFLICT DO NOTHING`,
    ).bind(memberId, hh, hh, memberId, memberId),
    env.DB.prepare("DELETE FROM household_budgets WHERE household_id = ? AND target = 'm:' || ?").bind(hh, memberId),
    // Other households planned their Christmas as one person; now it's their household's. Where that household's
    // budget is split, it's their own amount in it (the total below still adds up).
    env.DB.prepare(
      `INSERT INTO household_budget_people (household_id, target, season, member_id, amount_cents, updated_by, updated_at)
       SELECT m.household_id, 'h:' || ?1, m.season, ?2, m.amount_cents, m.updated_by, m.updated_at FROM household_budgets m
         JOIN household_budgets h ON h.household_id = m.household_id AND h.target = 'h:' || ?1 AND h.season = m.season AND h.split = 1
        WHERE m.target = 'm:' || ?2 AND m.season % 10000 = 1225
       ON CONFLICT (household_id, target, season, member_id) DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents`,
    ).bind(hh, memberId),
    env.DB.prepare(
      `INSERT INTO household_budgets (household_id, target, season, amount_cents, updated_by, updated_at)
       SELECT household_id, 'h:' || ?, season, amount_cents, updated_by, updated_at FROM household_budgets
        WHERE target = 'm:' || ? AND season % 10000 = 1225
       ON CONFLICT (household_id, target, season) DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents`,
    ).bind(hh, memberId),
    env.DB.prepare("DELETE FROM household_budgets WHERE target = 'm:' || ? AND season % 10000 = 1225").bind(memberId),
  ]);
  return kept;
}

// ---------- household requests (migration 0044) ----------
// Joining a household shares its budgets and purchases both ways, so someone who uses Hints is asked first.
// People who don't use the app (managed) are added directly, and so is anyone a circle admin of theirs adds
// (Alexis's call: they're told, and can leave in Settings > Household).
export const usesApp = async (env, memberId) => !!(await env.DB.prepare("SELECT 1 FROM members WHERE id = ? AND managed_by IS NULL").bind(memberId).first());

// Asks `memberId` to join household `hh` (null: start one with `meId`). Returns false if they were already asked.
export async function askToJoinHousehold(env, me, memberId, hh) {
  const res = await env.DB.prepare(
    "INSERT INTO household_requests (id, member_id, household_id, invited_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
  ).bind(newId(), memberId, hh, me.id, now()).run();
  if (!res.meta?.changes) return false;
  const nick = (await env.DB.prepare("SELECT nickname FROM nicknames WHERE author_id = ? AND subject_id = ?").bind(memberId, me.id).first())?.nickname;
  await pushTo(env, memberId, {
    title: `${nick || me.name} wants to add you to a household`,
    body: "You'd plan gifts together for everyone outside it. Tap to answer.",
    url: "/", tag: `hhreq:${me.id}`,
  }).catch((err) => console.error("household request push", err));
  return true;
}

// Is `meId` the admin of a circle `memberId` is in? A circle's admin can put its people in households without
// asking (they're told, and can leave in Settings > Household anytime).
export async function adminOver(env, meId, memberId) {
  const { results } = await env.DB.prepare("SELECT group_id FROM group_members WHERE member_id = ?").bind(memberId).all();
  for (const r of results) if ((await isAdmin(env, r.group_id, meId))) return true;
  return false;
}

// Tell someone a circle admin put them in household `hh`, and how to undo it.
export async function toldAddedToHousehold(env, me, memberId, hh) {
  const nick = (await env.DB.prepare("SELECT nickname FROM nicknames WHERE author_id = ? AND subject_id = ?").bind(memberId, me.id).first())?.nickname;
  await pushTo(env, memberId, {
    title: `${nick || me.name} added you to a household`,
    body: "You'll plan gifts together for everyone outside it. Not right? Leave it in Settings > Household.",
    url: "/#settings/household", tag: `hhadd:${hh}`,
  }).catch((err) => console.error("household added push", err));
}

// A household nobody is in and nobody is still being asked to join (made by household/create) goes away.
export async function dropIfEmpty(env, hh) {
  if (!hh) return;
  const used = await env.DB.prepare(
    "SELECT 1 FROM members WHERE household_id = ?1 UNION ALL SELECT 1 FROM household_requests WHERE household_id = ?1 LIMIT 1",
  ).bind(hh).first();
  if (!used) await env.DB.batch(dropHousehold(env, hh));
}

// A household you can organize: your own, or one with someone in a circle you're the admin of.
// Returns its id, or throws 404 (can't see it) / 403 (can see it, not yours to change).
export async function manageableHousehold(env, meId, householdId) {
  const hh = String(householdId);
  if ((await householdOf(env, meId)) === hh) return hh;
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT a.group_id FROM members m JOIN group_members a ON a.member_id = m.id JOIN group_members b ON b.group_id = a.group_id
      WHERE m.household_id = ? AND b.member_id = ?`,
  ).bind(hh, meId).all();
  if (!results.length) fail(404, "Household not found.");
  for (const r of results) if ((await isAdmin(env, r.group_id, meId))) return hh;
  fail(403, "Only the circle's admin can change someone else's household.");
}

// ---------- pets ----------
// Not people: no list or login, just info for gift-givers (migration 0037), plus a birthday and favorites for fun
// (migration 0048; a pet's birthday is never an occasion, so no budgets, marks or reminders). A pet belongs to a household,
// or to someone who isn't in one. Same visibility as the household or person; edited by the household (or the
// circle's admin, like the rest of the household), or by the person and whoever looks after them.
export const PET_KINDS = new Set(["dog", "cat", "bird", "fish", "bunny", "reptile", "horse", "other"]);
export const PETS_MAX = 12;
const petOut = (r) => ({ id: r.id, name: r.name, kind: r.kind, notes: r.notes || null, birthday: r.birthday || null, favorites: r.favorites || null, photo: r.photo_at || null });
// Someone joins household `hh`: their own pets come with them.
export const petsInto = (env, memberId, hh) => env.DB.prepare("UPDATE pets SET household_id = ?, member_id = NULL WHERE member_id = ?").bind(hh, memberId);
// Pets of these households and people: { "h:<id>": [...], "m:<id>": [...] }, oldest first.
export async function petsFor(env, householdIds, memberIds) {
  const out = {};
  const run = async (col, prefix, ids) => {
    if (!ids.length) return;
    const { results } = await env.DB.prepare(
      `SELECT id, household_id, member_id, name, kind, notes, birthday, favorites, photo_at FROM pets WHERE ${col} IN (${ids.map(() => "?").join(",")}) ORDER BY created_at`,
    ).bind(...ids).all();
    for (const r of results) (out[`${prefix}:${r[col]}`] ||= []).push(petOut(r));
  };
  await Promise.all([run("household_id", "h", householdIds), run("member_id", "m", memberIds)]);
  return out;
}
// Whose pets a write is for: { household } or { member }. Throws when it isn't yours to change.
export async function petOwner(env, me, { householdId, as }) {
  if (householdId) return { household: await manageableHousehold(env, me.id, householdId) };
  const who = await ownerFor(env, me, as);
  // In a household: pets live there, not on the person.
  const hh = await householdOf(env, who);
  return hh ? { household: hh } : { member: who };
}
