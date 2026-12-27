// API routes: Circles: join, start, edit, admins, add and remove people, invite codes and requests to join.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { ipOf, LIMITS as ABUSE, hit } from "../limits.js";
import { adminIds, adminOf, groupByCode, isAdmin, newUniqueJoinCode } from "../lib/circles.js";
import { LIMITS, SAME_SLOT, circleRoom, circleSlot, clashMsg, fail, newId, now, photoValue, rateLimit, text } from "../lib/core.js";
import { householdOf } from "../lib/households.js";
import { askedToJoin, auth, body, newLookalikeJoined, waitingDetail, waitingLookalikes } from "../lib/members.js";
import { pushTo } from "../lib/notify.js";
import { appOwner } from "../lib/owner.js";
import { JOIN_DIRECT, myGroupIds } from "../lib/social.js";
import { CUSTOM_HOLIDAYS_MAX, HOLIDAYS, newCircleHolidays } from "../lib/occasions.js";

export default {

  // Join another family while signed in, so the same you (and the same list) is in both.
  async "POST family/join"(req, env) {
    const me = await auth(req, env);
    await rateLimit(env, `lookup:ip:${ipOf(req)}`, ABUSE.lookupPerIp, "Too many tries. Wait a bit, then check the code and try again.");
    const b = await body(req);
    const group = await groupByCode(env, b.code);
    const already = await env.DB.prepare("SELECT direct FROM group_members WHERE group_id = ? AND member_id = ?").bind(group.id, me.id).first();
    if (already?.direct) fail(409, `You're already in ${group.name}.`);
    if (already) {
      // In it through your household: joining yourself means you stay even if you leave the household.
      await env.DB.prepare("UPDATE group_members SET direct = 1 WHERE group_id = ? AND member_id = ?").bind(group.id, me.id).run();
      return { group: { id: group.id, name: group.name } };
    }
    const clash = await env.DB.prepare(
      `SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
    )
      .bind(group.id, me.name, me.lastName, await householdOf(env, me.id))
      .first();
    // Someone in this circle set up a list that looks like yours (you signed up on your own first): "Is this you?"
    const alike = await waitingLookalikes(env, [group.id], me.name, me.lastName, me.id);
    if (alike.length && !b.notThem) fail(409, `${alike[0].by || "Someone"} already set up a list for ${alike[0].name} in ${group.name}. Is that you?`, waitingDetail(alike));
    if (clash) fail(409, me.lastName ? `${me.name} ${me.lastName} is already in ${group.name}.` : `Someone named ${me.name} is already in ${group.name}. Add your last name in Profile, then join.`);
    if (alike.length) await newLookalikeJoined(env, group, me.name, alike);
    await circleSlot(env, me.id);
    await circleRoom(env, group.id);
    if (group.ask_to_join) {
      await env.DB.prepare("INSERT OR IGNORE INTO join_requests (group_id, member_id, created_at) VALUES (?, ?, ?)").bind(group.id, me.id, now()).run();
      await askedToJoin(env, group, me.name);
      return { group: { id: group.id, name: group.name }, pending: true };
    }
    await env.DB.prepare(JOIN_DIRECT).bind(group.id, me.id, now()).run();
    return { group: { id: group.id, name: group.name } };
  },

  // Start another family while signed in.
  async "POST family/start"(req, env) {
    const me = await auth(req, env);
    const name = text((await body(req)).groupName, LIMITS.group, "Circle name", true);
    await circleSlot(env, me.id);
    await rateLimit(env, `start:m:${me.id}`, ABUSE.circlesStartedPerMemberDay, "That's a lot of new circles today. Try again tomorrow.");
    if ((await hit(env, "newcircle:all", 86400)) > ABUSE.newCirclesPerDay) fail(429, "Hints isn't taking new circles right now. Try again tomorrow.");
    const id = newId();
    const t = now();
    const code = await newUniqueJoinCode(env);
    await env.DB.batch([
      // New circles start with Ask to join on (the admin can turn it off in Manage).
      env.DB.prepare("INSERT INTO groups (id, name, join_code, created_at, created_by, link_claims, ask_to_join) VALUES (?, ?, ?, ?, ?, 0, 1)").bind(id, name, code, t, me.id),
      env.DB.prepare(JOIN_DIRECT).bind(id, me.id, t),
      ...newCircleHolidays(env, id, t),
    ]);
    return { group: { id, name, code } };
  },

  // Rename a circle, or set or remove its photo. Only the circle's admin.
  // photo: a small JPEG data URL (the app squares it first), "" removes it, absent leaves it alone.
  async "POST family/edit"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const g = await env.DB.prepare(
      "SELECT g.id, g.created_by FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE g.id = ? AND gm.member_id = ?",
    ).bind(String(b.groupId || ""), me.id).first();
    if (!g) fail(404, "Circle not found.");
    if (!(await isAdmin(env, g.id, me.id))) fail(403, "Only the circle's admin can change it.");
    const rows = [];
    if (b.name !== undefined) rows.push(env.DB.prepare("UPDATE groups SET name = ? WHERE id = ?").bind(text(b.name, LIMITS.group, "Circle name", true), g.id));
    if (b.photo !== undefined) {
      const photo = photoValue(b.photo);
      rows.push(env.DB.prepare("UPDATE groups SET photo = ?, photo_at = ? WHERE id = ?").bind(photo, photo ? now() : null, g.id));
    }
    if (b.askToJoin !== undefined) rows.push(env.DB.prepare("UPDATE groups SET ask_to_join = ? WHERE id = ?").bind(b.askToJoin ? 1 : 0, g.id));
    if (rows.length) await env.DB.batch(rows);
    return { ok: true };
  },

  // Turn a holiday on or off for a circle (circle_occasions). Admins only.
  // { groupId, kind, on }: a built-in (HOLIDAYS) or an existing "custom:<id>" (on: false removes it).
  // { groupId, custom: { name, month, day } }: add a day of the circle's own. -> { ok, kind }
  async "POST family/holiday"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const groupId = String(b.groupId || "");
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can change its holidays.");
    if (b.custom) {
      const name = text(b.custom.name, LIMITS.holiday, "Name", true);
      const month = Number(b.custom.month), day = Number(b.custom.day);
      const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > days[month - 1]) fail(400, "Pick a day.");
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM circle_occasions WHERE group_id = ? AND kind LIKE 'custom:%'").bind(groupId).first("n");
      if (n >= CUSTOM_HOLIDAYS_MAX) fail(400, `A circle can have ${CUSTOM_HOLIDAYS_MAX} days of its own.`);
      const kind = `custom:${newId()}`;
      await env.DB.prepare("INSERT INTO circle_occasions (group_id, kind, name, month, day, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(groupId, kind, name, month, day, now()).run();
      return { ok: true, kind };
    }
    const kind = String(b.kind || "");
    if (!HOLIDAYS[kind] && !/^custom:[\w-]+$/.test(kind)) fail(400, "Pick a holiday.");
    if (b.on && HOLIDAYS[kind]) {
      await env.DB.prepare("INSERT OR IGNORE INTO circle_occasions (group_id, kind, created_at) VALUES (?, ?, ?)").bind(groupId, kind, now()).run();
    } else if (!b.on) {
      await env.DB.prepare("DELETE FROM circle_occasions WHERE group_id = ? AND kind = ?").bind(groupId, kind).run();
    }
    return { ok: true, kind };
  },

  // Who runs a circle. on: true makes them an admin too (co-admin), on: false takes it away (yourself included, as
  // long as someone else still runs it). No `on`: hand the main admin over (older apps). Admins only.
  async "POST family/admin"(req, env) {
    const me = await auth(req, env);
    const { groupId, memberId, on } = await body(req);
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can pick a new admin.");
    if (on === false) {
      const admins = await adminIds(env, groupId);
      const id = String(memberId || "");
      if (!admins.includes(id)) return { ok: true };
      const rest = admins.filter((a) => a !== id);
      if (!rest.length) fail(409, "A circle needs an admin. Make someone else an admin first.");
      await env.DB.batch([
        env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(groupId, id),
        // Taking away the main admin: the next one becomes the main admin.
        ...(admins[0] === id ? [
          env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(rest[0], groupId),
          env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(groupId, rest[0]),
        ] : []),
      ]);
      return { ok: true };
    }
    if (!memberId || memberId === me.id) fail(400, "Pick someone else.");
    const them = await env.DB.prepare(
      "SELECT m.managed_by FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND gm.member_id = ?",
    ).bind(groupId, String(memberId)).first();
    if (!them) fail(404, "They aren't in this circle.");
    if (them.managed_by) fail(400, "Pick someone who uses the app.");
    if (on === true) {
      await env.DB.prepare("INSERT INTO group_admins (group_id, member_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(groupId, String(memberId), me.id, now()).run();
      const g = await env.DB.prepare("SELECT name FROM groups WHERE id = ?").bind(groupId).first();
      await pushTo(env, String(memberId), { title: `${me.name} made you an admin of ${g.name}`, body: "You can let people in, add people and set up households there.", url: "/#family", tag: `admin:${groupId}` })
        .catch((err) => console.error("admin push", err));
      return { ok: true };
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(String(memberId), groupId),
      env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(groupId, String(memberId)),
    ]);
    return { ok: true };
  },

  // Take someone out of a circle. Only the circle's admin, and not themselves (they use Leave).
  // Someone whose household is in the circle comes out with the household instead (Manage households).
  // If it was their only circle they keep their list on their own (no circle), still signed in.
  async "POST family/remove"(req, env) {
    const me = await auth(req, env);
    const { groupId, memberId } = await body(req);
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can take people out.");
    if (!memberId || memberId === me.id) fail(400, "To take yourself out, leave the circle instead.");
    const them = await env.DB.prepare(
      "SELECT m.name, m.household_id FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.id = ?",
    ).bind(groupId, String(memberId)).first();
    if (!them) fail(404, "They aren't in this circle.");
    if (them.household_id) {
      const viaHousehold = await env.DB.prepare("SELECT 1 FROM group_households WHERE group_id = ? AND household_id = ?").bind(groupId, them.household_id).first();
      if (viaHousehold) fail(409, `${them.name}'s household is in this circle. Take them out of the household first, or take the whole household out.`);
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(groupId, memberId),
      env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(groupId, memberId),
      env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(groupId, memberId),
    ]);
    return { ok: true };
  },

  // Put people from your other circles straight into this one (the admin only), so a smaller circle like
  // "just immediate family" can be made from people already on Hints without everyone joining by code.
  // Only people you already share a circle with. Each one is in on their own (direct), so adding Richie never
  // brings his household along. People who use the app get a push saying who added them. { groupId, memberIds }
  async "POST family/add"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const groupId = String(b.groupId || "");
    const mine = await myGroupIds(env, me.id);
    if (!mine.includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can add people.");
    const ids = [...new Set((Array.isArray(b.memberIds) ? b.memberIds : []).map(String))].filter((id) => id !== me.id);
    if (!ids.length) fail(400, "Pick who to add.");
    if (ids.length > ABUSE.membersPerCircle) fail(400, "That's a lot of people at once.");
    const group = await env.DB.prepare("SELECT id, name FROM groups WHERE id = ?").bind(groupId).first();
    const others = mine.filter((g) => g !== groupId);
    const owner = (await appOwner(env))?.id === me.id;
    const people = [];
    for (const id of ids) {
      const row = others.length
        ? await env.DB.prepare(
          `SELECT m.id, m.name, m.last_name, m.household_id, m.managed_by FROM members m
            WHERE m.id = ? AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.member_id = m.id AND gm.group_id IN (${others.map(() => "?").join(",")}))`,
        ).bind(id, ...others).first()
        : null;
      if (!row) fail(404, "You can only add people from your other circles.");
      const already = await env.DB.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_id = ?").bind(groupId, id).first();
      if (already) fail(409, `${row.name} is already in ${group.name}.`);
      const clash = await env.DB.prepare(
        `SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
      ).bind(groupId, row.name, row.last_name || null, row.household_id || null).first();
      if (clash) fail(409, clashMsg(row.name, row.last_name, group.name));
      const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member_id = ?").bind(id).first();
      if (n >= ABUSE.circlesPerMember) fail(409, `${row.name} is already in ${n} circles, the most allowed.`);
      // Someone who doesn't use the app goes where whoever looks after them decides (or whoever runs Hints).
      if (row.managed_by && row.managed_by !== me.id && !owner) {
        const keeper = (await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(row.managed_by).first())?.name;
        fail(403, `Only ${keeper || "whoever looks after them"} can add ${row.name} to another circle.`);
      }
      people.push(row);
    }
    // People who use Hints are asked first (Join / No thanks), unless you run Hints. People who don't go straight in.
    const ask = owner ? [] : people.filter((p) => !p.managed_by);
    const direct = people.filter((p) => !ask.includes(p));
    await circleRoom(env, groupId, direct.length);
    const t = now();
    await env.DB.batch([
      ...direct.map((p) => env.DB.prepare(JOIN_DIRECT).bind(groupId, p.id, t)),
      // Anyone they'd asked to join with is simply in now.
      ...direct.map((p) => env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(groupId, p.id)),
      ...direct.map((p) => env.DB.prepare("DELETE FROM circle_invites WHERE group_id = ? AND member_id = ?").bind(groupId, p.id)),
      ...ask.map((p) => env.DB.prepare("INSERT INTO circle_invites (id, group_id, member_id, invited_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(newId(), groupId, p.id, me.id, t)),
    ]);
    for (const p of people) {
      if (p.managed_by) continue;
      const asked = ask.includes(p);
      await pushTo(env, p.id, asked
        ? { title: `${me.name} wants to add you to ${group.name}`, body: "Everyone there would see your list. Tap to answer.", url: "/", tag: `cinv:${groupId}` }
        : { title: `${me.name} added you to ${group.name}`, body: "Tap to see everyone's lists there.", url: "/#family", tag: `joined:${groupId}` })
        .catch((err) => console.error("add push", err));
    }
    return { added: direct.length, asked: ask.length };
  },

  // Answer a circle invite (family/add asked you): accept joins that circle, otherwise it's dropped.
  async "POST family/answer"(req, env) {
    const me = await auth(req, env);
    const { id, accept } = await body(req);
    const r = await env.DB.prepare("SELECT ci.group_id, g.name FROM circle_invites ci JOIN groups g ON g.id = ci.group_id WHERE ci.id = ? AND ci.member_id = ?")
      .bind(String(id || ""), me.id).first();
    if (!r) fail(404, "That invite is gone. They may have taken it back.");
    if (accept) {
      const clash = await env.DB.prepare(
        `SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
      ).bind(r.group_id, me.name, me.lastName || null, await householdOf(env, me.id)).first();
      if (clash) fail(409, clashMsg(me.name, me.lastName, r.name));
      await circleSlot(env, me.id);
      await circleRoom(env, r.group_id);
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM circle_invites WHERE group_id = ? AND member_id = ?").bind(r.group_id, me.id),
      ...(accept ? [
        env.DB.prepare(JOIN_DIRECT).bind(r.group_id, me.id, now()),
        env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(r.group_id, me.id),
      ] : []),
    ]);
    return { ok: true, group: accept ? { id: r.group_id, name: r.name } : null };
  },

  // Leave a circle (your last one too). Your list stays; that circle just stops seeing it.
  async "POST family/leave"(req, env) {
    const me = await auth(req, env);
    const { groupId } = await body(req);
    const mine = await myGroupIds(env, me.id);
    if (!mine.includes(groupId)) fail(404, "Circle not found.");
    const viaHousehold = await env.DB.prepare(
      "SELECT 1 FROM group_households gh JOIN members m ON m.household_id = gh.household_id WHERE gh.group_id = ? AND m.id = ?",
    ).bind(groupId, me.id).first();
    if (viaHousehold) fail(409, "Your whole household is in this circle. Take your household out of it in Settings, or leave your household first.");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?").bind(groupId, me.id),
      env.DB.prepare("DELETE FROM group_admins WHERE group_id = ? AND member_id = ?").bind(groupId, me.id),
      env.DB.prepare("DELETE FROM item_hidden WHERE group_id = ? AND item_id IN (SELECT id FROM items WHERE owner_id = ?)").bind(groupId, me.id),
    ]);
    await adminOf(env, groupId);
    return { ok: true };
  },

  // A new invite link for a circle (the admin only). Old links and the old code stop working at once, so a
  // forwarded link or someone who was taken out can't use it to come back. Personal links keep working.
  async "POST family/code"(req, env) {
    const me = await auth(req, env);
    const { groupId } = await body(req);
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can reset its invite link.");
    await rateLimit(env, `code:m:${me.id}`, ABUSE.invitesPerMemberDay, "That's a lot of new links today. Try again tomorrow.");
    const code = await newUniqueJoinCode(env);
    await env.DB.prepare("UPDATE groups SET join_code = ? WHERE id = ?").bind(code, groupId).run();
    return { code };
  },

  // Let someone who asked to join in (allow: true), or turn them away. The admin only.
  async "POST family/request"(req, env) {
    const me = await auth(req, env);
    const { groupId, memberId, allow } = await body(req);
    if (!(await myGroupIds(env, me.id)).includes(groupId)) fail(404, "Circle not found.");
    if (!(await isAdmin(env, groupId, me.id))) fail(403, "Only the circle's admin can let people in.");
    const r = await env.DB.prepare("SELECT r.member_id, m.name, g.name AS group_name FROM join_requests r JOIN members m ON m.id = r.member_id JOIN groups g ON g.id = r.group_id WHERE r.group_id = ? AND r.member_id = ?")
      .bind(groupId, String(memberId || "")).first();
    if (!r) fail(404, "That request is gone. Someone may have answered it already.");
    if (allow) {
      const clash = await env.DB.prepare(
        `SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_SLOT}`,
      ).bind(groupId, r.name, (await env.DB.prepare("SELECT last_name FROM members WHERE id = ?").bind(r.member_id).first())?.last_name || null, await householdOf(env, r.member_id)).first();
      if (clash) fail(409, `Someone named ${r.name} is already in ${r.group_name}. Ask them to add a last name, then let them in.`);
      await circleSlot(env, r.member_id);
      await circleRoom(env, groupId);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(groupId, r.member_id),
        env.DB.prepare(JOIN_DIRECT).bind(groupId, r.member_id, now()),
      ]);
      await pushTo(env, r.member_id, { title: `You're in ${r.group_name}!`, body: "Tap to see everyone's lists.", url: "/#family", tag: `joined:${groupId}` })
        .catch((err) => console.error("join push", err));
      return { ok: true };
    }
    await env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND member_id = ?").bind(groupId, r.member_id).run();
    return { ok: true };
  },
};
