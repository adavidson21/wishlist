// API routes: People you look after and Just me lists.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { LIMITS as ABUSE, hit } from "../limits.js";
import { isAdmin } from "../lib/circles.js";
import {
  LIMITS, SAME_SLOT, circleRoom, clashMsg, fail, lastNameOf, newId, nicknamesFor, now, rateLimit, text,
} from "../lib/core.js";
import { deleteMember } from "../lib/delete-member.js";
import { budgetsOnJoin, householdOf, leaveHousehold, manageableHousehold, nameClash, petsInto } from "../lib/households.js";
import { canManage, newLinkToken, sha256, surpriseModes } from "../lib/looked-after.js";
import { addJustMe, auth, body, justMe, sharesGroup } from "../lib/members.js";
import { onceOnly, pushTo } from "../lib/notify.js";
import { JOIN_DIRECT, myGroupIds } from "../lib/social.js";

export default {


  // Add someone who doesn't use the app (a kid, a grandparent), or isn't on it yet. groupIds: which of your
  // circles they're in (absent = all of them). They join your household too if you have one, so everyone in it
  // can run their list. householdId: put them in that household instead (one you can organize, see
  // manageableHousehold); then they're only in its circles unless groupIds says more.
  async "POST managed/add"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const name = text(b.name, LIMITS.name, "Their first name", true);
    const lastName = lastNameOf(b.lastName);
    if (b.justMe) return addJustMe(env, me, name, lastName, b);
    const mine = await myGroupIds(env, me.id);
    // Your household only when you add them to it (joinHousehold); older apps don't send it and keep the old default.
    const hh = b.householdId ? await manageableHousehold(env, me.id, b.householdId) : b.joinHousehold === false ? null : await householdOf(env, me.id);
    const picked = Array.isArray(b.groupIds) ? [...new Set(b.groupIds.map(String))].filter((g) => mine.includes(g)) : b.householdId ? [] : mine;
    const hhCircles = hh ? (await env.DB.prepare("SELECT group_id FROM group_households WHERE household_id = ?").bind(hh).all()).results.map((r) => r.group_id) : [];
    if (!picked.length && !hhCircles.length) fail(400, "Pick at least one circle.");
    for (const g of new Set([...picked, ...hhCircles])) {
      const clash = await env.DB.prepare(
        `SELECT g.name FROM group_members gm JOIN members m ON m.id = gm.member_id JOIN groups g ON g.id = gm.group_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
      ).bind(g, name, lastName, hh).first();
      if (clash) fail(409, clashMsg(name, lastName, clash.name));
      await circleRoom(env, g);
    }
    const { n: managedCount } = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE managed_by = ?").bind(me.id).first();
    if (managedCount >= ABUSE.managedPerMember) fail(409, `You look after ${managedCount} people, the most allowed.`);
    await rateLimit(env, `managed:${me.id}`, ABUSE.managedAddsPerMemberDay, "That's a lot of new people today. Try again tomorrow.");
    if ((await hit(env, "newmember:all", 86400)) > ABUSE.newMembersPerDay) fail(429, "Hints isn't taking new people right now. Try again tomorrow.");
    const id = newId();
    const t = now();
    await env.DB.batch([
      // onboarded_at: there's no welcome tour for someone who never opens the app.
      env.DB.prepare("INSERT INTO members (id, name, last_name, created_at, managed_by, household_id, onboarded_at, is_kid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, name, lastName, t, me.id, hh, t, b.kid ? 1 : 0),
      ...picked.map((g) => env.DB.prepare(JOIN_DIRECT).bind(g, id, t)),
      ...hhCircles.map((g) => env.DB.prepare(
        "INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 0) ON CONFLICT DO NOTHING",
      ).bind(g, id, t)),
    ]);
    return { id };
  },

  // People you look after, for Settings > People you look after: everyone not on Hints whose list you can run
  // (canManage: you added them, you share their household, or you run one of their circles) and the people only
  // you or your household shop for (just_me). Per person: how many wishes are up, when the list last changed,
  // whether an invite is out, and why you can edit it. Nothing here that their page doesn't already show you.
  async "GET looked"(req, env) {
    const me = await auth(req, env);
    const myHh = await householdOf(env, me.id);
    const nicks = await nicknamesFor(env, me.id);
    const adminOfIds = [];
    for (const g of await myGroupIds(env, me.id)) if (await isAdmin(env, g, me.id)) adminOfIds.push(g);
    const marks = adminOfIds.map(() => "?").join(",");
    const { results } = await env.DB.prepare(
      `SELECT m.id, m.name, m.photo_at, m.is_kid, m.just_me, m.just_me_hh, m.managed_by, m.household_id, m.claim_hash IS NOT NULL AS has_link,
              (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND i.removed_at IS NULL AND i.draft = 0 AND i.received_at IS NULL AND (i.held_season IS NULL OR i.held_secret = 1)) AS wishes,
              (SELECT MAX(MAX(i.created_at, COALESCE(i.updated_at, i.created_at))) FROM items i WHERE i.owner_id = m.id AND i.draft = 0) AS updated
         FROM members m
        WHERE m.managed_by IS NOT NULL AND m.id != ?1 AND (
              m.managed_by = ?1
           OR (m.just_me = 1 AND m.just_me_hh IS NOT NULL AND m.just_me_hh = ?2)
           OR (m.just_me = 0 AND m.household_id IS NOT NULL AND m.household_id = ?2)
           ${adminOfIds.length ? `OR (m.just_me = 0 AND m.id IN (SELECT member_id FROM group_members WHERE group_id IN (${marks})))` : ""})
        ORDER BY m.name COLLATE NOCASE`,
    ).bind(me.id, myHh || "", ...adminOfIds).all();
    // Removed people (in no circle and not just_me) have nothing left to look after.
    const ids = results.map((r) => r.id);
    const circles = new Map();
    if (ids.length) {
      const { results: gm } = await env.DB.prepare(
        `SELECT gm.member_id, g.name FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id IN (${ids.map(() => "?").join(",")}) ORDER BY gm.joined_at`,
      ).bind(...ids).all();
      for (const r of gm) circles.set(r.member_id, [...(circles.get(r.member_id) || []), r.name]);
    }
    const keepers = new Map();
    for (const r of results) {
      if (r.managed_by === me.id || keepers.has(r.managed_by)) continue;
      const k = await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(r.managed_by).first();
      keepers.set(r.managed_by, k ? nicks.get(r.managed_by) || k.name : null);
    }
    const people = results.filter((r) => r.just_me || circles.has(r.id)).map((r) => ({
      id: r.id, name: nicks.get(r.id) || r.name, photo: r.photo_at || null, kid: !!r.is_kid,
      justMe: !!r.just_me, shared: !!r.just_me_hh,
      mine: r.managed_by === me.id, keeper: r.managed_by === me.id ? null : keepers.get(r.managed_by) || null,
      why: r.managed_by === me.id ? "added" : myHh && (r.just_me ? r.just_me_hh : r.household_id) === myHh ? "household" : "circle",
      wishes: r.wishes || 0, updated: r.updated || null, inviteSent: !r.just_me && !!r.has_link,
      circles: circles.get(r.id) || [],
    }));
    return { people };
  },

  // "Ask Kendall for wishes" on the list of someone who isn't on Hints: tells whoever looks after them that people
  // are shopping and the list could use more. Once a week per shopper per person. { memberId } -> { keeper }
  async "POST managed/ask"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    const id = String(memberId || "");
    const them = await env.DB.prepare("SELECT id, name, managed_by, just_me FROM members WHERE id = ?").bind(id).first();
    if (!them?.managed_by || them.just_me || id === me.id || !(await sharesGroup(env, me.id, id))) fail(404, "Person not found.");
    if (await canManage(env, me.id, id)) fail(400, `You can add wishes for ${them.name} yourself.`);
    const keeper = await env.DB.prepare("SELECT id, name FROM members WHERE id = ?").bind(them.managed_by).first();
    if (!keeper) fail(404, "Nobody looks after this list right now.");
    // Their name as the keeper knows them (a nickname the keeper gave them, if any).
    const asKeeper = async (mid, fallback) => (await nicknamesFor(env, keeper.id)).get(mid) || fallback;
    if (await onceOnly(env, `keeperask:${me.id}:${id}:${Math.floor(Date.now() / (7 * 86_400_000))}`)) {
      const name = await asKeeper(id, them.name);
      const { n } = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM items WHERE owner_id = ? AND removed_at IS NULL AND draft = 0 AND received_at IS NULL AND (held_season IS NULL OR held_secret = 1)",
      ).bind(id).first();
      await pushTo(env, keeper.id, {
        title: `${await asKeeper(me.id, me.name)} is shopping for ${name}`,
        body: n ? `${name}'s list could use a few more wishes. Add some?` : `${name}'s list is empty. Add a few wishes so everyone knows what to get?`,
        url: `/#person/${id}`, tag: `keeperask:${id}`,
      }).catch((err) => console.error("keeper ask push", err));
    }
    return { keeper: (await nicknamesFor(env, me.id)).get(keeper.id) || keeper.name };
  },

  // Take someone out who only you shop for: they're gone, with their budgets, ideas and purchases.
  // Only whoever added them can take them out or change who sees them.
  async "POST justme/remove"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    const row = await env.DB.prepare("SELECT 1 FROM members WHERE id = ? AND just_me = 1 AND managed_by = ?").bind(String(memberId || ""), me.id).first();
    if (!row) fail(404, "Person not found.");
    await deleteMember(env, String(memberId));
    return { ok: true };
  },

  // Share someone only you shop for with your household (on), or keep them just yours. { memberId, on }
  async "POST justme/share"(req, env) {
    const me = await auth(req, env);
    const { memberId, on } = await body(req);
    const row = await env.DB.prepare("SELECT 1 FROM members WHERE id = ? AND just_me = 1 AND managed_by = ?").bind(String(memberId || ""), me.id).first();
    if (!row) fail(404, "Person not found.");
    const hh = on ? await householdOf(env, me.id) : null;
    if (on && !hh) fail(400, "You're not in a household yet.");
    await env.DB.prepare("UPDATE members SET just_me_hh = ? WHERE id = ?").bind(hh, String(memberId)).run();
    return { ok: true, shared: !!hh };
  },

  // Move someone only you shop for into circles you're in: from then on they're like anyone you look after (a list
  // others see, Invite, households). Their budgets, ideas and purchases stay. Only whoever added them.
  async "POST justme/circles"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const memberId = String(b.memberId || "");
    const row = await env.DB.prepare("SELECT name, last_name FROM members WHERE id = ? AND just_me = 1 AND managed_by = ?").bind(memberId, me.id).first();
    if (!row) fail(404, "Person not found.");
    const mine = await myGroupIds(env, me.id);
    const ids = [...new Set((Array.isArray(b.groupIds) ? b.groupIds : []).map(String))].filter((g) => mine.includes(g));
    if (!ids.length) fail(400, "Pick at least one circle.");
    for (const g of ids) {
      const clash = await env.DB.prepare(
        `SELECT g.name FROM group_members gm JOIN members m ON m.id = gm.member_id JOIN groups g ON g.id = gm.group_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
      ).bind(g, row.name, row.last_name || null, null).first();
      if (clash) fail(409, clashMsg(row.name, row.last_name, clash.name));
      await circleRoom(env, g);
    }
    const t = now();
    await env.DB.batch([
      env.DB.prepare("UPDATE members SET just_me = 0, just_me_hh = NULL WHERE id = ?").bind(memberId),
      ...ids.map((g) => env.DB.prepare(JOIN_DIRECT).bind(g, memberId, t)),
    ]);
    return { ok: true };
  },

  // Hand someone's list over to them: they can now pick their name on the sign-in screen, and from then on
  // they never see purchased marks, like everyone else. Their managers can no longer edit it.
  // "Show what's been bought" on a list you look after (surpriseModes). show: true to see what's taken (never who
  // took it), false to hide other people's purchases again.
  async "POST managed/peek"(req, env) {
    const me = await auth(req, env);
    const { memberId, show } = await body(req);
    const id = String(memberId || "");
    if (!(await surpriseModes(env, me.id)).has(id)) fail(404, "Person not found.");
    await env.DB.prepare(show
      ? "INSERT INTO purchase_peeks (viewer_id, subject_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
      : "DELETE FROM purchase_peeks WHERE viewer_id = ? AND subject_id = ?").bind(me.id, id, ...(show ? [now()] : [])).run();
    return { ok: true, show: !!show };
  },
  async "POST managed/release"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    if (!(await canManage(env, me.id, memberId))) fail(404, "Person not found.");
    if (await justMe(env, memberId)) fail(400, "This is someone only you shop for. They can't sign in to Hints.");
    await env.DB.prepare("UPDATE members SET managed_by = NULL, claim_hash = NULL, claim_expires = NULL WHERE id = ?").bind(String(memberId)).run();
    return { ok: true };
  },

  // Hand someone you look after to another person in their circle, who uses the app (a cousin takes over her
  // baby's list). They become the one who added them, and the person moves into their household (or out of
  // yours, if they have none) so their household can run the list too. They stay in every circle they share
  // with the new manager. Any pending personal invite link stops working. { memberId, toId }
  async "POST managed/handoff"(req, env) {
    const me = await auth(req, env);
    const { memberId, toId } = await body(req);
    if (!(await canManage(env, me.id, memberId))) fail(404, "Person not found.");
    if (await justMe(env, memberId)) fail(400, "This is someone only you shop for. They can't sign in to Hints.");
    const id = String(memberId);
    const [them, to] = await Promise.all([
      env.DB.prepare("SELECT id, name, household_id FROM members WHERE id = ?").bind(id).first(),
      env.DB.prepare("SELECT id, name, managed_by, household_id FROM members WHERE id = ?").bind(String(toId || "")).first(),
    ]);
    if (!to || to.id === id || to.managed_by) fail(400, "Pick someone who uses the app.");
    if (!(await sharesGroup(env, to.id, id))) fail(400, `${to.name} isn't in a circle with ${them.name}.`);
    if (them.household_id !== to.household_id) {
      if (to.household_id) {
        const { results } = await env.DB.prepare("SELECT group_id FROM group_households WHERE household_id = ?").bind(to.household_id).all();
        const fresh = [];
        for (const r of results) {
          const inIt = await env.DB.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_id = ?").bind(r.group_id, id).first();
          if (!inIt) fresh.push(r.group_id);
        }
        const clash = await nameClash(env, fresh, [id], to.household_id);
        if (clash) fail(409, `Someone named ${them.name} is already in ${clash}. Add their last name first.`);
        for (const g of fresh) await circleRoom(env, g);
      }
      // Keep them in every circle they share with the new manager, even ones they were only in through the old household.
      await env.DB.prepare(
        "UPDATE group_members SET direct = 1 WHERE member_id = ? AND group_id IN (SELECT group_id FROM group_members WHERE member_id = ?)",
      ).bind(id, to.id).run();
      await leaveHousehold(env, id);
      if (to.household_id) {
        await env.DB.batch([
          env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(to.household_id, id),
          petsInto(env, id, to.household_id),
          env.DB.prepare(
            "INSERT INTO group_members (group_id, member_id, joined_at, direct) SELECT group_id, ?, ?, 0 FROM group_households WHERE household_id = ? ON CONFLICT DO NOTHING",
          ).bind(id, now(), to.household_id),
        ]);
        await budgetsOnJoin(env, id, to.household_id);
      }
    }
    await env.DB.prepare("UPDATE members SET managed_by = ?, claim_hash = NULL, claim_expires = NULL WHERE id = ?").bind(to.id, id).run();
    // Let the new keeper know it's theirs now (their list opens from the notification).
    await pushTo(env, to.id, {
      title: `You look after ${them.name}'s list now`,
      body: `${me.name} handed it to you. Add ${them.name}'s wishes, or send ${them.name} an invite when they're ready.`,
      url: `/#person/${id}`, tag: `handoff:${id}`,
    }).catch((err) => console.error("handoff push", err));
    return { ok: true, name: to.name };
  },

  // A personal link for someone who isn't on Hints yet. Opening it signs them in as themselves and hands the list
  // over (invite/claim), so there's no shared PIN and they don't pick their name. It keeps working as their
  // sign-in link on new phones. A new link replaces the old one. Returns { token }; the app builds
  // /join/CODE?from=ME&hi=TOKEN.
  async "POST managed/invite"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    if (!(await canManage(env, me.id, memberId))) fail(404, "Person not found.");
    if (await justMe(env, memberId)) fail(400, "This is someone only you shop for. They can't sign in to Hints.");
    await rateLimit(env, `invite:m:${me.id}`, ABUSE.invitesPerMemberDay, "That's a lot of invites today. Try again tomorrow.");
    const token = newLinkToken();
    await env.DB.prepare("UPDATE members SET claim_hash = ?, claim_expires = NULL WHERE id = ?").bind(await sha256(token), String(memberId)).run();
    return { token, expires: null };
  },

  // Turn off someone's personal invite link (it stops working).
  async "POST managed/uninvite"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    if (!(await canManage(env, me.id, memberId))) fail(404, "Person not found.");
    await env.DB.prepare("UPDATE members SET claim_hash = NULL, claim_expires = NULL WHERE id = ?").bind(String(memberId)).run();
    return { ok: true };
  },

  // Take someone you look after out of every circle (and their household). Nobody can see their list after that.
  async "POST managed/remove"(req, env) {
    const me = await auth(req, env);
    const { memberId } = await body(req);
    if (!(await canManage(env, me.id, memberId))) fail(404, "Person not found.");
    const id = String(memberId);
    await leaveHousehold(env, id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM item_hidden WHERE item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(id),
      env.DB.prepare("DELETE FROM group_members WHERE member_id = ?").bind(id),
      env.DB.prepare("DELETE FROM devices WHERE member_id = ?").bind(id),
    ]);
    return { ok: true };
  },
};
