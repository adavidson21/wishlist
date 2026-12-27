// API routes: Households and pets.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { LIMITS as ABUSE, hit } from "../limits.js";
import { isAdmin } from "../lib/circles.js";
import { LIMITS, circleRoom, fail, newId, now, photoValue, rateLimit, text } from "../lib/core.js";
import {
  PETS_MAX, PET_KINDS, adminOver, askToJoinHousehold, budgetsOnJoin, dropIfEmpty, dropViaHousehold,
  householdLabel, householdOf, joinHousehold, leaveHousehold, manageableHousehold, nameClash, petOwner, petsInto,
  toldAddedToHousehold, usesApp,
} from "../lib/households.js";
import { canManage, ownerFor } from "../lib/looked-after.js";
import { askedToJoin, auth, birthdayValue, body, justMe, sharesGroup } from "../lib/members.js";
import { pushTo } from "../lib/notify.js";
import { appOwner } from "../lib/owner.js";
import { myGroupIds } from "../lib/social.js";

export default {

  // You can always organize your own household. A circle's admin can also organize any household with
  // someone in that circle. Every action takes an optional householdId; without one it's your own household.

  // Make a household out of people in one of your circles, and put it in that circle.
  async "POST household/create"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const groupId = b.groupId;
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can make households here.");
    const ids = [...new Set((Array.isArray(b.memberIds) ? b.memberIds : []).map(String))];
    if (!ids.length) fail(400, "Pick who's in the household.");
    if (ids.length > 30) fail(400, "That's a lot of people for one household.");
    const name = text(b.name, LIMITS.household, "Household name");
    for (const id of ids) {
      const row = await env.DB.prepare(
        "SELECT m.name, m.household_id FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.id = ?",
      ).bind(groupId, id).first();
      if (!row) fail(404, "Someone you picked isn't in this circle.");
      if (row.household_id) fail(409, `${row.name} is already in a household. Take them out of it first.`);
    }
    const hh = newId();
    const t = now();
    // You're this circle's admin, so everyone goes straight in. People who use Hints are told, and can leave anytime.
    const ask = [], direct = ids;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)").bind(hh, name, t),
      env.DB.prepare("INSERT INTO group_households (group_id, household_id, added_at) VALUES (?, ?, ?)").bind(groupId, hh, t),
      ...direct.flatMap((id) => [env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(hh, id), petsInto(env, id, hh)]),
    ]);
    for (const id of direct) await budgetsOnJoin(env, id, hh);
    for (const id of direct) if (id !== me.id && (await usesApp(env, id))) await toldAddedToHousehold(env, me, id, hh);
    for (const id of ask) await askToJoinHousehold(env, me, id, hh);
    return { household: { id: hh }, asked: ask.length };
  },

  // Set up a household of people who aren't on Hints yet, in a circle you're the admin of. Each one is someone
  // you look after (managed) until they open their personal invite link. { groupId, name?, people: [names] }
  async "POST household/new"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const groupId = b.groupId;
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can set up households here.");
    const hhName = text(b.name, LIMITS.household, "Household name");
    // people: [{ name, lastName?, kid? }]. It's a new household, so only two of the same name in this list clash.
    const ppl = (Array.isArray(b.people) ? b.people : [])
      .map((p) => ({ name: text(p?.name, LIMITS.name, "First name"), lastName: text(p?.lastName, LIMITS.lastName, "Last name"), kid: p?.kid ? 1 : 0 }))
      .filter((p) => p.name || p.lastName);
    if (!ppl.length) fail(400, "Add at least one person.");
    if (ppl.length > 12) fail(400, "That's a lot of people for one household.");
    for (const p of ppl) if (!p.name) fail(400, `Add a first name for ${p.lastName}.`);
    const names = ppl.map((p) => p.name);
    const keys = ppl.map((p) => `${p.name}\n${p.lastName || ""}`.toLowerCase());
    const dupe = ppl.find((p, i) => keys.indexOf(keys[i]) !== i);
    if (dupe) fail(409, dupe.lastName ? `${dupe.name} ${dupe.lastName} is in the list twice.` : `${dupe.name} is in the list twice. Add a last name to tell them apart.`);
    await circleRoom(env, groupId, names.length);
    const { n: managedCount } = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE managed_by = ?").bind(me.id).first();
    if (managedCount + names.length > ABUSE.managedPerMember) fail(409, `You can set up ${ABUSE.managedPerMember} people at a time. Send some invites first.`);
    for (let i = 0; i < names.length; i++) await rateLimit(env, `managed:${me.id}`, ABUSE.managedAddsPerMemberDay, "That's a lot of new people today. Try again tomorrow.");
    if ((await hit(env, "newmember:all", 86400)) > ABUSE.newMembersPerDay) fail(429, "Hints isn't taking new people right now. Try again tomorrow.");
    const hh = newId();
    const t = now();
    const ids = names.map(() => newId());
    await env.DB.batch([
      env.DB.prepare("INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)").bind(hh, hhName, t),
      env.DB.prepare("INSERT INTO group_households (group_id, household_id, added_at) VALUES (?, ?, ?)").bind(groupId, hh, t),
      ...ppl.flatMap((p, i) => [
        env.DB.prepare("INSERT INTO members (id, name, last_name, created_at, managed_by, household_id, onboarded_at, is_kid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(ids[i], p.name, p.lastName, t, me.id, hh, t, p.kid),
        env.DB.prepare("INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 0)").bind(groupId, ids[i], t),
      ]),
    ]);
    return { household: { id: hh }, people: names.map((n, i) => ({ id: ids[i], name: n })) };
  },

  // Add someone you share a circle with to a household (yours by default, starting one if you don't have one).
  // They join every circle the household is in.
  async "POST household/add"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const memberId = b.memberId;
    if (!memberId) fail(400, "Pick someone to add.");
    if (!(await sharesGroup(env, me.id, memberId))) fail(404, "Person not found.");
    if (await justMe(env, memberId)) fail(400, "People only you shop for stay out of households.");
    const them = await env.DB.prepare("SELECT name, household_id, managed_by FROM members WHERE id = ?").bind(memberId).first();
    if (!them) fail(404, "Person not found.");
    const myHh = await householdOf(env, me.id);
    let hh = b.householdId ? await manageableHousehold(env, me.id, b.householdId) : myHh;
    if (them.household_id && them.household_id === hh) fail(409, `${them.name} is already in this household.`);
    if (them.household_id) fail(409, `${them.name} is already in another household. Take them out of it first.`);
    if (!hh && memberId === me.id) fail(400, "Pick someone to add.");
    if (memberId === me.id && hh !== myHh) {
      // Moving yourself into someone else's household would show you their shopping: they add you instead.
      const others = await env.DB.prepare("SELECT 1 FROM members WHERE household_id = ? AND managed_by IS NULL LIMIT 1").bind(hh).first();
      if (others) fail(403, "Ask someone in that household to add you.");
    }
    // Someone who uses Hints says yes first (they'd share budgets and purchases with this household), unless you're
    // the admin of a circle they're in: then they go straight in, are told, and can leave in Settings > Household.
    const told = memberId !== me.id && !them.managed_by && (await adminOver(env, me.id, memberId));
    if (memberId !== me.id && !them.managed_by && !told) {
      const asked = await askToJoinHousehold(env, me, memberId, hh || null);
      return { ok: true, asked: true, again: !asked };
    }
    if (!hh) {
      hh = newId();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO households (id, name, created_at) VALUES (?, NULL, ?)").bind(hh, now()),
        env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(hh, me.id),
        petsInto(env, me.id, hh),
      ]);
    }
    await joinHousehold(env, memberId, hh);
    if (told) await toldAddedToHousehold(env, me, memberId, hh);
    return { ok: true };
  },

  // Answer a request to join a household: { id, accept }. Yes puts you in it (or starts it with whoever asked).
  async "POST household/answer"(req, env) {
    const me = await auth(req, env);
    const { id, accept } = await body(req);
    const r = await env.DB.prepare("SELECT * FROM household_requests WHERE id = ? AND member_id = ?").bind(String(id || ""), me.id).first();
    if (!r) fail(404, "That request is gone. They may have taken it back.");
    if (!accept) {
      await env.DB.prepare("DELETE FROM household_requests WHERE id = ?").bind(r.id).run();
      await dropIfEmpty(env, r.household_id);
      return { ok: true };
    }
    if (await householdOf(env, me.id)) fail(409, "You're already in a household. Leave it first (Settings > Household).");
    const inviter = await env.DB.prepare("SELECT id, name, household_id FROM members WHERE id = ?").bind(r.invited_by).first();
    let hh = r.household_id;
    if (hh && !(await env.DB.prepare("SELECT 1 FROM households WHERE id = ?").bind(hh).first())) hh = null;
    if (!hh) {
      // "Start a household with me": theirs if they've made one since, else a new one with them in it.
      if (!inviter || !(await sharesGroup(env, me.id, inviter.id))) {
        await env.DB.prepare("DELETE FROM household_requests WHERE id = ?").bind(r.id).run();
        fail(404, "That request is gone. They may have taken it back.");
      }
      hh = inviter.household_id;
      if (!hh) {
        hh = newId();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO households (id, name, created_at) VALUES (?, NULL, ?)").bind(hh, now()),
          env.DB.prepare("UPDATE members SET household_id = ? WHERE id = ?").bind(hh, inviter.id),
          petsInto(env, inviter.id, hh),
        ]);
      }
    }
    const kept = await joinHousehold(env, me.id, hh);
    // Tell the people already in it (the sharing sheet in the app explains the rest).
    const { results: mates } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ? AND id != ? AND managed_by IS NULL").bind(hh, me.id).all();
    for (const m of mates) {
      const nick = (await env.DB.prepare("SELECT nickname FROM nicknames WHERE author_id = ? AND subject_id = ?").bind(m.id, me.id).first())?.nickname;
      await pushTo(env, m.id, { title: `${nick || me.name} joined your household`, body: "You'll plan gifts together for everyone outside it.", url: "/#budget", tag: `hhjoin:${me.id}` })
        .catch((err) => console.error("household join push", err));
    }
    // Your budgets for people outside it moved in, except where the household already had one: say which.
    const keptFor = [];
    for (const k of kept) {
      const [kind, id] = [k.target.slice(0, 2), k.target.slice(2)];
      if (kind === "m:") keptFor.push((await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(id).first())?.name);
      else {
        const h = await env.DB.prepare("SELECT name FROM households WHERE id = ?").bind(id).first();
        const { results } = await env.DB.prepare("SELECT name FROM members WHERE household_id = ? ORDER BY name COLLATE NOCASE").bind(id).all();
        keptFor.push(householdLabel(h?.name, results.map((r) => r.name)));
      }
    }
    return { ok: true, household: { id: hh }, kept: [...new Set(keptFor.filter(Boolean))] };
  },

  // Take back a request to join a household: whoever asked, anyone in that household, or a circle admin who
  // can manage it. { id }
  async "POST household/uninvite"(req, env) {
    const me = await auth(req, env);
    const { id } = await body(req);
    const r = await env.DB.prepare("SELECT * FROM household_requests WHERE id = ?").bind(String(id || "")).first();
    if (!r) return { ok: true };
    if (r.invited_by !== me.id) {
      if (!r.household_id) fail(404, "Request not found.");
      await manageableHousehold(env, me.id, r.household_id);
    }
    await env.DB.prepare("DELETE FROM household_requests WHERE id = ?").bind(r.id).run();
    await dropIfEmpty(env, r.household_id);
    return { ok: true };
  },

  // Take someone out of a household (yours by default), or yourself (leave it). They drop out of circles
  // they were only in through the household. A household nobody is left in goes away.
  async "POST household/remove"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const memberId = b.memberId || me.id;
    const hh = b.householdId ? await manageableHousehold(env, me.id, b.householdId) : await householdOf(env, me.id);
    if (!hh || (await householdOf(env, memberId)) !== hh) fail(404, "They aren't in that household.");
    // Someone who doesn't use the app can't rejoin a circle themselves, so they keep the ones they're in.
    if (memberId !== me.id && (await canManage(env, me.id, memberId))) {
      await env.DB.prepare("UPDATE group_members SET direct = 1 WHERE member_id = ?").bind(String(memberId)).run();
    }
    await leaveHousehold(env, memberId);
    return { ok: true };
  },

  // Name a household (yours by default). "" goes back to the automatic name from its people.
  async "POST household/rename"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const hh = b.householdId ? await manageableHousehold(env, me.id, b.householdId) : await householdOf(env, me.id);
    if (!hh) fail(404, "You're not in a household.");
    const name = text(b.name, LIMITS.household, "Household name");
    await env.DB.prepare("UPDATE households SET name = ? WHERE id = ?").bind(name, hh).run();
    // Optional: the household's anniversary as MM-DD ("" removes it). Left out: unchanged.
    if (b.anniversary !== undefined) {
      const a = String(b.anniversary || "");
      const [mm, dd] = a.split("-").map(Number);
      if (a && !(/^\d{2}-\d{2}$/.test(a) && mm >= 1 && mm <= 12 && dd >= 1 && dd <= new Date(2024, mm, 0).getDate())) fail(400, "Pick a real date for the anniversary.");
      // Kept as the household's anniversary life date (migration 0073): changed in place, added (just the
      // household gives gifts, every year) or removed.
      const cur = await env.DB.prepare("SELECT id FROM life_dates WHERE household_id = ? AND kind = 'anniversary' ORDER BY created_at LIMIT 1").bind(hh).first();
      if (!a) await env.DB.prepare("DELETE FROM life_dates WHERE household_id = ? AND kind = 'anniversary'").bind(hh).run();
      else if (cur) await env.DB.prepare("UPDATE life_dates SET month = ?, day = ?, year = NULL WHERE id = ?").bind(mm, dd, cur.id).run();
      else await env.DB.prepare("INSERT INTO life_dates (id, household_id, kind, month, day, audience, created_at) VALUES (?, ?, 'anniversary', ?, ?, 'household', ?)").bind(newId(), hh, mm, dd, now()).run();
    }
    return { ok: true };
  },

  // Set or remove a household's photo (yours by default). "" removes it.
  async "POST household/photo"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const hh = b.householdId ? await manageableHousehold(env, me.id, b.householdId) : await householdOf(env, me.id);
    if (!hh) fail(404, "You're not in a household.");
    const photo = photoValue(b.photo);
    await env.DB.prepare("UPDATE households SET photo = ?, photo_at = ? WHERE id = ?").bind(photo, photo ? now() : null, hh).run();
    return { ok: true };
  },

  // Put a whole household (yours by default) in one of your circles (on), or take it out (off). In: everyone
  // in it, including people added later. Out: people who were only there through the household leave that circle.
  async "POST household/circle"(req, env) {
    const me = await auth(req, env);
    const { groupId, on, householdId } = await body(req);
    const hh = householdId ? await manageableHousehold(env, me.id, householdId) : await householdOf(env, me.id);
    if (!hh) fail(404, "You're not in a household.");
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    // Someone else's household (managed as a circle's admin) can only be moved in or out of a circle you're the admin of,
    // so an admin of one circle can't pull other people into a different circle.
    if (hh !== (await householdOf(env, me.id)) && !(await isAdmin(env, groupId, me.id))) fail(403, "Only that circle's admin can do that.");
    const { results: ppl } = await env.DB.prepare("SELECT id FROM members WHERE household_id = ?").bind(hh).all();
    const ids = ppl.map((p) => p.id);
    const t = now();
    // Bringing your household into a circle you don't run asks its admins: everyone not in it yet waits under
    // "Waiting to join", like Ask to join. Whoever runs Hints doesn't need to ask.
    if (on && !(await isAdmin(env, groupId, me.id)) && (await appOwner(env))?.id !== me.id) {
      const { results: out } = await env.DB.prepare(
        "SELECT id, name FROM members WHERE household_id = ? AND id NOT IN (SELECT member_id FROM group_members WHERE group_id = ?)",
      ).bind(hh, groupId).all();
      if (!out.length) return { ok: true };
      await env.DB.batch(out.map((p) => env.DB.prepare("INSERT OR IGNORE INTO join_requests (group_id, member_id, created_at) VALUES (?, ?, ?)").bind(groupId, p.id, t)));
      const group = await env.DB.prepare("SELECT id, name FROM groups WHERE id = ?").bind(groupId).first();
      await askedToJoin(env, group, me.name, `${me.name} wants to bring ${out.map((p) => p.name).join(" and ")} into ${group.name}`);
      return { ok: true, asked: out.map((p) => p.name) };
    }
    if (on) {
      const { n: already } = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.household_id = ?",
      ).bind(groupId, hh).first();
      await circleRoom(env, groupId, ids.length - already);
      const clash = await nameClash(env, [groupId], ids, hh);
      if (clash) fail(409, `Someone in that household has the same name as someone already in ${clash}. One of them can add their last name first.`);
      await env.DB.batch([
        env.DB.prepare("INSERT INTO group_households (group_id, household_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(groupId, hh, t),
        ...ids.map((id) => env.DB.prepare(
          "INSERT INTO group_members (group_id, member_id, joined_at, direct) VALUES (?, ?, ?, 0) ON CONFLICT DO NOTHING",
        ).bind(groupId, id, t)),
      ]);
    } else {
      const rows = [env.DB.prepare("DELETE FROM group_households WHERE group_id = ? AND household_id = ?").bind(groupId, hh)];
      for (const id of ids) rows.push(...(await dropViaHousehold(env, id, groupId)));
      await env.DB.batch(rows);
    }
    return { ok: true };
  },

  // Add or change a pet. New: { householdId? | as?, name, kind, notes?, birthday?, favorites? } (your household by default,
  // or yours if you aren't in one; as: someone you look after). Existing: { id, name?, kind?, notes?, birthday?, favorites? }.
  // birthday: "MM-DD" or "" to clear. favorites: one short line. photo: data URL, "" removes, absent keeps.
  async "POST pet/save"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const kind = b.kind === undefined ? undefined : PET_KINDS.has(b.kind) ? b.kind : fail(400, "Pick what kind of pet.");
    const name = b.name === undefined ? undefined : text(b.name, LIMITS.petName, "Name", true);
    const notes = b.notes === undefined ? undefined : text(b.notes, LIMITS.petNotes, "Notes");
    const birthday = b.birthday === undefined ? undefined : birthdayValue(b.birthday);
    const favorites = b.favorites === undefined ? undefined : text(b.favorites, LIMITS.petFavorites, "Favorites");
    const photo = b.photo === undefined ? undefined : photoValue(b.photo);
    const t = now();
    if (b.id) {
      const pet = await env.DB.prepare("SELECT * FROM pets WHERE id = ?").bind(String(b.id)).first();
      if (!pet) fail(404, "Pet not found.");
      if (pet.household_id) await manageableHousehold(env, me.id, pet.household_id);
      else await ownerFor(env, me, pet.member_id);
      await env.DB.prepare(
        `UPDATE pets SET name = ?, kind = ?, notes = ?, birthday = ?, favorites = ?, photo = ?, photo_at = ? WHERE id = ?`,
      ).bind(name ?? pet.name, kind ?? pet.kind, notes === undefined ? pet.notes : notes,
        birthday === undefined ? pet.birthday : birthday, favorites === undefined ? pet.favorites : favorites,
        photo === undefined ? pet.photo : photo, photo === undefined ? pet.photo_at : photo ? t : null, pet.id).run();
      return { pet: { id: pet.id } };
    }
    if (!name) fail(400, "Name is required.");
    const owner = await petOwner(env, me, b);
    const col = owner.household ? "household_id" : "member_id";
    const key = owner.household || owner.member;
    const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM pets WHERE ${col} = ?`).bind(key).first();
    if (n >= PETS_MAX) fail(409, `That's ${PETS_MAX} pets already.`);
    const id = newId();
    await env.DB.prepare(
      `INSERT INTO pets (id, ${col}, name, kind, notes, birthday, favorites, photo, photo_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, key, name, kind || "other", notes ?? null, birthday ?? null, favorites ?? null, photo ?? null, photo ? t : null, t).run();
    return { pet: { id } };
  },

  async "POST pet/delete"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const pet = await env.DB.prepare("SELECT id, household_id, member_id FROM pets WHERE id = ?").bind(String(b.id || "")).first();
    if (!pet) fail(404, "Pet not found.");
    if (pet.household_id) await manageableHousehold(env, me.id, pet.household_id);
    else await ownerFor(env, me, pet.member_id);
    await env.DB.prepare("DELETE FROM pets WHERE id = ?").bind(pet.id).run();
    return { ok: true };
  },
};
