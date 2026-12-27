// API routes: Signing in, joining and your account: lookup, join, start, me, passkeys, PINs, sign out, delete, shared sign-in.
// Each key is "METHOD action", served at /api/action (src/wishlist.js merges these and routes them).
import { ipOf, LIMITS as ABUSE, hit } from "../limits.js";
import { call as accounts, accountsOn, readCookie } from "../accounts.js";
import {
  generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { adminOf, adminsFor, groupByCode, inviteInfo, isAdmin, newUniqueJoinCode, startSolo } from "../lib/circles.js";
import {
  LIMITS, SAME_NAME, byName, circleRoom, fail, hashPin, lastNameOf, newId, newMemberAllowed, nicknamesFor, now,
  rateLimit, text, today,
} from "../lib/core.js";
import { HOLIDAYS_SQL, forViewer, holidayChoices, lifeDatesOf, newCircleHolidays, occasionsFor } from "../lib/occasions.js";
import { deleteMember } from "../lib/delete-member.js";
import { householdLabel, householdOf, petsFor } from "../lib/households.js";
import { claimFor, newLinkToken, sha256 } from "../lib/looked-after.js";
import {
  askForLink, askedToJoin, auth, body, checkPin, linkSender, newLookalikeJoined, openShared, pinValue,
  profileOf, setCookie, setFirstPin, signIn, tagsOut, tellKeeperJoined, waitingDetail, waitingLookalikes,
} from "../lib/members.js";
import { LIVE_SUB, notManaged, notifyPrefs } from "../lib/notify.js";
import { appOwner } from "../lib/owner.js";
import { b64u, newChallenge, passkeyLabel, passkeysOf, rpOf, takeChallenge } from "../lib/passkeys.js";
import { JOIN_DIRECT } from "../lib/social.js";

export default {
  // Step 1 of joining: show the family name and who is already in it.
  // `from` (optional) is the id of whoever sent the invite link; their name comes back as `inviter`.
  async "POST lookup"(req, env) {
    const b = await body(req);
    // Shared with /join/CODE previews (src/worker.js), so invite codes can't be guessed in bulk.
    await rateLimit(env, `lookup:ip:${ipOf(req)}`, ABUSE.lookupPerIp, "Too many tries. Wait a bit, then check the code and try again.");
    const group = await groupByCode(env, b.code);
    const info = b.from ? await inviteInfo(env, b.code, b.from) : null;
    const { results } = await env.DB.prepare(
      // People set up by someone else (managed) show as waiting: tapping their name takes the list over. Kids
      // someone looks after never show: they stay looked after until a manager hands them over.
      "SELECT m.id, m.name, m.last_name, m.household_id, m.pin_hash, m.photo_at, m.managed_by FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND (m.managed_by IS NULL OR m.is_kid = 0) ORDER BY m.name COLLATE NOCASE",
    )
      .bind(group.id)
      .all();
    const adminId = await adminOf(env, group.id);
    // Only for first names that show up twice: a last initial ("Maria L."), or else their household's name.
    const firsts = results.map((m) => m.name.toLowerCase());
    const twice = (m) => firsts.indexOf(m.name.toLowerCase()) !== firsts.lastIndexOf(m.name.toLowerCase());
    const hhTag = new Map();
    for (const m of results) {
      if (!twice(m) || m.last_name || !m.household_id || hhTag.has(m.household_id)) continue;
      const h = await env.DB.prepare("SELECT name FROM households WHERE id = ?").bind(m.household_id).first();
      const { results: ppl } = await env.DB.prepare("SELECT name FROM members WHERE household_id = ? ORDER BY name COLLATE NOCASE").bind(m.household_id).all();
      hhTag.set(m.household_id, householdLabel(h?.name, ppl.map((p) => p.name)));
    }
    return {
      group: { name: group.name, admin: results.find((m) => m.id === adminId)?.name || null, askToJoin: !!group.ask_to_join, linkClaims: !!group.link_claims },
      inviter: info?.inviter || null,
      members: results.map((m) => ({
        id: m.id, name: m.name, hasPin: !!m.pin_hash && !m.managed_by, photo: m.photo_at || null,
        // Set up by someone else and not claimed yet: tapping it makes the list theirs.
        waiting: !!m.managed_by, by: m.managed_by ? results.find((x) => x.id === m.managed_by)?.name || null : null,
        lastInitial: twice(m) && m.last_name ? m.last_name[0].toUpperCase() : null,
        household: twice(m) && !m.last_name ? hhTag.get(m.household_id) || null : null,
      })),
    };
  },

  // Step 2: sign in as an existing member (memberId + PIN) or add yourself (name + a new PIN).
  // Every person who signs in has a PIN, so the circle link alone never signs anyone in as someone else:
  // - Someone with a PIN: their PIN.
  // - A list set up for you ("Ready for you"), or someone whose PIN was cleared or who has never signed in: pick a
  //   new PIN now (428 until one is sent).
  // - Someone with no PIN who is already signed in somewhere else: refused (423). They set a PIN on that device
  //   first (the app asks everyone without one), or use their personal sign-in link.
  // A circle with Ask to join on puts new people on its admin's waiting list instead of straight in.
  async "POST join"(req, env) {
    const b = await body(req);
    await rateLimit(env, `join:ip:${ipOf(req)}`, ABUSE.joinPerIp, "Too many sign-in tries. Wait a bit and try again.");
    const group = await groupByCode(env, b.code);
    if (b.memberId) {
      const member = await env.DB.prepare(
        "SELECT m.id, m.name, m.pin_hash, m.pin_cleared_at, m.managed_by, m.is_kid FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND m.id = ?",
      )
        .bind(group.id, b.memberId)
        .first();
      if (!member) fail(404, "That person isn't in this circle.");
      // A list someone set up for you, opened from the circle link: it becomes yours (like a personal link), with
      // the PIN you pick now. Kids someone looks after can't be taken over this way.
      // Circles started after public sign-ups opened (groups.link_claims = 0) don't allow this: anyone holding the
      // circle code could take over a list that isn't theirs. The admin gets a nudge to send that person their own
      // link (the admin's OK, without a new approval flow). Older circles (link_claims = 1) work as before.
      if (member.managed_by && !member.is_kid && !group.link_claims) {
        await askForLink(env, group, member);
        const by = await linkSender(env, group, member);
        fail(403, `${by || "The circle's admin"} needs to send you your own link to get your list. We let them know.`);
      }
      if (member.managed_by && !member.is_kid) {
        const pin = pinValue(b.pin);
        if (!pin) fail(428, "Pick a 4-digit PIN so only you can sign in as you.");
        const done = await env.DB.prepare("UPDATE members SET managed_by = NULL, claim_expires = NULL, onboarded_at = NULL, pin_hash = ? WHERE id = ? AND managed_by IS NOT NULL")
          .bind(await hashPin(env, member.id, pin), member.id).run();
        if (!done.meta?.changes) fail(409, `${member.name} just joined. Go back and tap your name again.`);
        await tellKeeperJoined(env, member.managed_by, member);
        return { token: await signIn(env, member.id), claimed: true };
      }
      await notManaged(env, member);
      if (member.pin_hash) {
        await checkPin(env, req, member, b.pin, b.turnstile);
        return { token: await signIn(env, member.id) };
      }
      await setFirstPin(env, req, member, b.pin);
      return { token: await signIn(env, member.id) };
    }
    const name = text(b.name, LIMITS.name, "First name", true);
    const lastName = lastNameOf(b.lastName);
    // Someone set up a list that looks like this name: ask "Is this you?" first (notThem: true once they say no).
    const alike = await waitingLookalikes(env, [group.id], name, lastName);
    if (alike.length && !b.notThem) fail(409, `${alike[0].by || "Someone"} already set up a list for ${alike[0].name}. Is that you?`, waitingDetail(alike));
    // "Yes, add me" always makes someone new. Typing a name that's taken never signs you in as them: returning
    // people tap their name instead, and a different person with the same name adds a last name.
    const taken = await env.DB.prepare(
      `SELECT 1 FROM group_members gm JOIN members m ON m.id = gm.member_id WHERE gm.group_id = ? AND ${SAME_NAME}`,
    )
      .bind(group.id, name, lastName)
      .first();
    if (taken) {
      fail(409, lastName
        ? `${name} ${lastName} is already in ${group.name}. If that's you, go back and tap your name.`
        : `Someone named ${name} is already in ${group.name}. If that's you, go back and tap your name. If not, add your last name.`);
    }
    const pin = pinValue(b.pin);
    if (!pin) fail(428, "Pick a 4-digit PIN. You'll use it to sign in on a new phone.");
    await circleRoom(env, group.id);
    await newMemberAllowed(env, req);
    const id = newId();
    const t = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO members (id, name, last_name, pin_hash, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, name, lastName, await hashPin(env, id, pin), t),
      group.ask_to_join
        ? env.DB.prepare("INSERT INTO join_requests (group_id, member_id, created_at) VALUES (?, ?, ?)").bind(group.id, id, t)
        : env.DB.prepare(JOIN_DIRECT).bind(group.id, id, t),
    ]);
    if (group.ask_to_join) await askedToJoin(env, group, name);
    if (alike.length) await newLookalikeJoined(env, group, name, alike);
    return { token: await signIn(env, id), pending: !!group.ask_to_join };
  },

  // Start on Hints. With groupName: a new circle, its join code, and you as its first member. Without it: just you
  // and your list (no circle yet), plus your personal sign-in link, since there's no circle to tap your name in on a
  // new phone. Returns { token, link? }.
  async "POST start"(req, env) {
    const b = await body(req);
    if (!String(b.groupName || "").trim()) return startSolo(req, env, b);
    const groupName = text(b.groupName, LIMITS.group, "Circle name", true);
    const name = text(b.name, LIMITS.name, "Your first name", true);
    const lastName = lastNameOf(b.lastName);
    const pin = pinValue(b.pin);
    if (!pin) fail(428, "Pick a 4-digit PIN. You'll use it to sign in on a new phone.");
    await rateLimit(env, `start:ip:${ipOf(req)}`, ABUSE.startPerIp, "Too many new circles from here today. Try again tomorrow.");
    if ((await hit(env, "newcircle:all", 86400)) > ABUSE.newCirclesPerDay) fail(429, "Hints isn't taking new circles right now. Try again tomorrow.");
    await newMemberAllowed(env, req);
    const groupId = newId();
    const memberId = newId();
    const t = now();
    const code = await newUniqueJoinCode(env);
    await env.DB.batch([
      // New circles start with Ask to join on (the admin can turn it off in Manage).
      env.DB.prepare("INSERT INTO groups (id, name, join_code, created_at, link_claims, ask_to_join) VALUES (?, ?, ?, ?, 0, 1)").bind(groupId, groupName, code, t),
      ...newCircleHolidays(env, groupId, t),
      env.DB.prepare("INSERT INTO members (id, name, last_name, pin_hash, created_at) VALUES (?, ?, ?, ?, ?)").bind(
        memberId,
        name,
        lastName,
        await hashPin(env, memberId, pin),
        t,
      ),
      env.DB.prepare(JOIN_DIRECT).bind(groupId, memberId, t),
      env.DB.prepare("UPDATE groups SET created_by = ? WHERE id = ?").bind(memberId, groupId),
    ]);
    return { token: await signIn(env, memberId) };
  },

  // Who you are, your groups, and everyone in them with their item counts.
  async "GET me"(req, env) {
    const me = await auth(req, env);
    // item_count keeps wishes held in secret for the person themselves and whoever looks after them (settleReceived).
    // Everything below is reads that don't depend on each other, so they run together (one wait, not 25).
    const [{ results: groups }, { results: people }, nicks, myHh] = await Promise.all([env.DB.prepare(
      `SELECT g.id, g.name, g.join_code, g.created_by, g.photo_at, g.ask_to_join,
        (SELECT json_group_array(json_object('kind', co.kind, 'name', co.name, 'month', co.month, 'day', co.day)) FROM circle_occasions co WHERE co.group_id = g.id) AS holidays
       FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id = ? ORDER BY gm.joined_at`,
    )
      .bind(me.id)
      .all(), env.DB.prepare(
      `SELECT gm.group_id, m.id, m.name, m.last_name, m.photo_at, m.birthday, m.household_id, m.dislikes, m.owns, m.is_kid, m.managed_by, m.claim_hash IS NOT NULL AS has_link, m.pin_hash IS NOT NULL AS has_pin, m.holidays_asked, ${HOLIDAYS_SQL("m.id")},
              (SELECT COUNT(*) FROM items i WHERE i.owner_id = m.id AND i.removed_at IS NULL AND i.draft = 0 AND i.received_at IS NULL
                  AND (i.held_season IS NULL OR (i.held_secret = 1 AND (m.id = ?1 OR m.managed_by = ?1
                    OR (m.managed_by IS NOT NULL AND m.household_id = (SELECT household_id FROM members WHERE id = ?1)))))
                  AND NOT EXISTS (SELECT 1 FROM item_hidden h WHERE h.item_id = i.id AND h.group_id = gm.group_id)) AS item_count
         FROM group_members gm JOIN members m ON m.id = gm.member_id
        WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE member_id = ?1)
        ORDER BY m.name COLLATE NOCASE`,
    )
      .bind(me.id)
      .all(), nicknamesFor(env, me.id), householdOf(env, me.id)]);
    const t = today();
    const admins = await adminsFor(env, groups.map((g) => g.id));
    for (const g of groups) { g.created_by = admins.get(g.id)?.main ?? null; g.admins = admins.get(g.id)?.ids || []; }
    // People not on Hints yet in a circle you're an admin of: you can run their list too (canManage).
    const adminCircles = new Set(groups.filter((g) => g.admins.includes(me.id)).map((g) => g.id));
    // For circle admins only: who's signed in somewhere and who has notifications on, so Manage can show who
    // still needs a hand getting set up. Nothing about when or how often anyone uses the app.
    const setup = new Map();
    if (adminCircles.size) {
      const { results } = await env.DB.prepare(
        `SELECT DISTINCT gm.member_id AS id,
                EXISTS (SELECT 1 FROM devices d WHERE d.member_id = gm.member_id) AS signed_in,
                EXISTS (SELECT 1 FROM push_subs s WHERE s.member_id = gm.member_id AND ${LIVE_SUB}) AS push_on
           FROM group_members gm WHERE gm.group_id IN (${[...adminCircles].map(() => "?").join(",")})`,
      ).bind(...adminCircles).all();
      for (const r of results) setup.set(r.id, { signedIn: !!r.signed_in, push: !!r.push_on });
    }
    const adminManaged = new Set(people.filter((p) => p.managed_by && adminCircles.has(p.group_id)).map((p) => p.id));
    const manages = (p) => !!p.managed_by && p.id !== me.id
      && (p.managed_by === me.id || (!!p.household_id && p.household_id === myHh) || adminManaged.has(p.id));
    const person = (p) => ({
      id: p.id, name: nicks.get(p.id) || p.name, fullName: p.name, lastName: p.last_name || null, itemCount: p.item_count, photo: p.photo_at || null,
      // Valentine's Day only shows to their own household (forViewer).
      occasions: forViewer(occasionsFor(p, t), p.id === me.id || (!!myHh && p.household_id === myHh)), householdId: p.household_id || null, hasPin: !!p.has_pin,
      // Lists you run: the holidays they can turn on for themselves and the ones on (Profile > Holidays).
      ...(manages(p) ? { holidays: holidayChoices(p), dates: lifeDatesOf(p) } : {}),
      // Their Nopes (shown on their page anyway), so the app can warn when an idea for them matches one.
      nopes: tagsOut(p.dislikes),
      // What they already have (warns on a matching idea), and whether they're a kid.
      owns: tagsOut(p.owns),
      kid: !!p.is_kid,
      // Someone who doesn't use the app: who added them, and whether you can run their list (canManage, same rule).
      managedBy: p.managed_by || null,
      canManage: manages(p),
      // Their personal invite link is out and not used yet (only for people you can manage).
      inviteSent: manages(p) && !!p.has_link,
      // Circle admins only (see setup above): { signedIn, push }.
      ...(adminCircles.has(p.group_id) && setup.has(p.id) ? { setup: setup.get(p.id) } : {}),
    });
    // Households of anyone you can see. Labels use only people you can see (and your nicknames for them),
    // except your own household, which lists everyone in it.
    const hhIds = [...new Set(people.map((p) => p.household_id).filter(Boolean))];
    if (myHh && !hhIds.includes(myHh)) hhIds.push(myHh);
    const households = {};
    let myHousehold = null;
    if (hhIds.length) {
      const marks = hhIds.map(() => "?").join(",");
      const [{ results: hhRows }, { results: inCircles }, { results: myPeople }] = await Promise.all([
        // A household's anniversary is a life date (migration 0073). Just-us ones only show to the household itself.
        env.DB.prepare(`SELECT h.id, h.name, h.photo_at, (SELECT printf('%02d-%02d', ld.month, ld.day) FROM life_dates ld WHERE ld.household_id = h.id AND ld.kind = 'anniversary'
          AND (ld.audience = 'all' OR h.id = ?) ORDER BY ld.created_at LIMIT 1) AS anniversary FROM households h WHERE h.id IN (${marks})`).bind(myHh || "", ...hhIds).all(),
        env.DB.prepare(`SELECT group_id, household_id FROM group_households WHERE household_id IN (${marks})`).bind(...hhIds).all(),
        myHh
          ? env.DB.prepare("SELECT id, name, photo_at, pin_hash IS NOT NULL AS has_pin, managed_by IS NULL AS uses_app FROM members WHERE household_id = ? ORDER BY name COLLATE NOCASE").bind(myHh).all()
          : Promise.resolve({ results: [] }),
      ]);
      const seen = new Map();
      for (const p of people) if (p.household_id) seen.set(p.id, p);
      for (const h of hhRows) {
        const list = (h.id === myHh ? myPeople : [...seen.values()].filter((p) => p.household_id === h.id)).slice().sort(byName);
        households[h.id] = {
          id: h.id,
          name: h.name || null,
          photo: h.photo_at || null,
          anniversary: h.anniversary || null,
          label: householdLabel(h.name, list.map((p) => (p.id === me.id ? me.name : nicks.get(p.id) || p.name))),
          circles: inCircles.filter((c) => c.household_id === h.id).map((c) => c.group_id),
          // Who's in it (that you can see), you first, for the split household picture.
          memberIds: [...list.filter((p) => p.id === me.id), ...list.filter((p) => p.id !== me.id)].map((p) => p.id),
        };
        if (h.id === myHh) {
          myHousehold = {
            ...households[h.id],
            members: list.map((p) => ({ id: p.id, name: p.id === me.id ? me.name : nicks.get(p.id) || p.name, photo: p.photo_at || null, hasPin: !!p.has_pin, usesApp: !!p.uses_app })),
          };
        }
      }
    }
    // Pets of every household above, and of people (you included) who aren't in a household.
    const solo = [...new Set([...people.filter((p) => !p.household_id).map((p) => p.id), ...(myHh ? [] : [me.id])])];
    const pets = await petsFor(env, Object.keys(households), solo);
    let pinCleared = null;
    const runIds = [...adminCircles];
    const [owner, prefsRow, { results: seenRows }, { results: pendingRows }, { results: ciRows }, { results: reqRows }, { results: askRows }, { results: sentRows }, { results: jmRows }, profile, passkeys, deviceRow] = await Promise.all([
      appOwner(env),
      env.DB.prepare("SELECT notify, stale_ok_year, share_token, created_at, claim_hash IS NOT NULL AS has_link, add_key_hash IS NOT NULL AS has_add_key FROM members WHERE id = ?").bind(me.id).first(),
      env.DB.prepare("SELECT owner_id, seen_count FROM list_seen WHERE viewer_id = ?").bind(me.id).all(),
      // Circles you asked to join and are waiting on, and (for circles you run) who's waiting on you.
      env.DB.prepare(
        "SELECT g.id, g.name, g.created_by FROM join_requests r JOIN groups g ON g.id = r.group_id WHERE r.member_id = ? ORDER BY r.created_at",
      ).bind(me.id).all(),
      // Circles someone asked you to join (family/add asks people who use Hints first).
      env.DB.prepare(
      `SELECT ci.id, ci.group_id, g.name, ci.invited_by, m.name AS by_name,
              (SELECT COUNT(*) FROM group_members x WHERE x.group_id = ci.group_id) AS people
         FROM circle_invites ci JOIN groups g ON g.id = ci.group_id JOIN members m ON m.id = ci.invited_by
        WHERE ci.member_id = ? ORDER BY ci.created_at`,
      ).bind(me.id).all(),
      runIds.length
        ? env.DB.prepare(
        `SELECT r.group_id, r.created_at, m.id, m.name, m.last_name FROM join_requests r JOIN members m ON m.id = r.member_id
          WHERE r.group_id IN (${runIds.map(() => "?").join(",")}) ORDER BY r.created_at`,
        ).bind(...runIds).all()
        : Promise.resolve({ results: [] }),
      // Household requests (migration 0044): ones asking you, and ones you can see waiting on someone (that you sent,
      // for your household, or for a household in a circle you run).
      env.DB.prepare(
        `SELECT r.id, r.household_id, r.invited_by, m.name AS by_name FROM household_requests r JOIN members m ON m.id = r.invited_by
          WHERE r.member_id = ? ORDER BY r.created_at`,
      ).bind(me.id).all(),
      env.DB.prepare(
        `SELECT r.id, r.member_id, r.household_id, m.name FROM household_requests r JOIN members m ON m.id = r.member_id
          WHERE r.invited_by = ?1 OR (r.household_id IS NOT NULL AND (r.household_id = ?2
             OR r.household_id IN (SELECT gh.household_id FROM group_households gh JOIN groups g ON g.id = gh.group_id
               WHERE g.created_by = ?1 OR g.id IN (SELECT group_id FROM group_admins WHERE member_id = ?1))))
          ORDER BY r.created_at`,
      ).bind(me.id, myHh || "").all(),
      // People only you shop for (and ones your household shares with you). Budget only; never in a circle.
      env.DB.prepare(
        "SELECT id, name, managed_by, just_me_hh FROM members WHERE just_me = 1 AND (managed_by = ?1 OR (just_me_hh IS NOT NULL AND just_me_hh = ?2)) ORDER BY name COLLATE NOCASE",
      ).bind(me.id, myHh || "").all(),
      profileOf(env, me.id),
      passkeysOf(env, me.id),
      env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE member_id = ?").bind(me.id).first(),
    ]);
    const isOwner = owner?.id === me.id;
    const openReports = isOwner
      ? (await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE done_at IS NULL").first())?.n || 0
      : 0;
    // Who runs each circle you're waiting on: two statements for all of them, plus one for their names.
    const pendingAdmins = await adminsFor(env, pendingRows.map((g) => g.id));
    const adminNameIds = [...new Set([...pendingAdmins.values()].map((a) => a.main).filter(Boolean))];
    const adminNames = new Map(adminNameIds.length
      ? (await env.DB.prepare(`SELECT id, name FROM members WHERE id IN (${adminNameIds.map(() => "?").join(",")})`).bind(...adminNameIds).all()).results.map((r) => [r.id, r.name])
      : []);
    const pending = pendingRows.map((g) => ({ id: g.id, name: g.name, admin: adminNames.get(pendingAdmins.get(g.id)?.main) || null }));
    const circleInvites = ciRows.map((r) => ({ id: r.id, groupId: r.group_id, name: r.name, by: nicks.get(r.invited_by) || r.by_name, people: r.people }));
    const householdInvites = [];
    for (const r of askRows) {
      const hhId = r.household_id || (await householdOf(env, r.invited_by));
      const { results: inIt } = hhId
        ? await env.DB.prepare("SELECT id, name FROM members WHERE household_id = ? ORDER BY name COLLATE NOCASE").bind(hhId).all()
        : { results: [] };
      const hhName = hhId ? (await env.DB.prepare("SELECT name FROM households WHERE id = ?").bind(hhId).first())?.name : null;
      // A household someone set up for others that nobody is in yet: it's the people being asked, not the asker's.
      const { results: asked } = !inIt.length && r.household_id
        ? await env.DB.prepare("SELECT m.id, m.name FROM household_requests q JOIN members m ON m.id = q.member_id WHERE q.household_id = ? ORDER BY m.name COLLATE NOCASE").bind(r.household_id).all()
        : { results: [] };
      const ppl = inIt.length ? inIt : asked.length ? asked : [{ id: r.invited_by, name: r.by_name }];
      householdInvites.push({
        id: r.id,
        by: nicks.get(r.invited_by) || r.by_name,
        label: householdLabel(hhName, ppl.map((p) => nicks.get(p.id) || p.name)),
        people: ppl.map((p) => ({ id: p.id, name: nicks.get(p.id) || p.name })),
        fresh: !inIt.length && asked.length > 0,
      });
    }
    const householdAsks = sentRows.map((r) => ({ id: r.id, memberId: r.member_id, name: nicks.get(r.member_id) || r.name, householdId: r.household_id || myHh || null }));
    if (me.pinClearedAt) {
      const by = me.pinClearedBy && (await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(me.pinClearedBy).first());
      pinCleared = { by: (by && (nicks.get(me.pinClearedBy) || by.name)) || "Someone", at: me.pinClearedAt };
    }
    const justMe = jmRows.map((r) => ({ id: r.id, name: nicks.get(r.id) || r.name, shared: !!r.just_me_hh, mine: r.managed_by === me.id }));
    return {
      me: {
        id: me.id, name: me.name, lastName: me.lastName, hasPin: me.hasPin, onboarded: me.onboarded, photo: people.find((p) => p.id === me.id)?.photo_at || (await env.DB.prepare("SELECT photo_at FROM members WHERE id = ?").bind(me.id).first())?.photo_at || null,
        // Someone cleared your forgotten PIN (see "POST pin/clear"). Shown once as a notice.
        pinCleared,
        profile, household: myHousehold,
        // "Which of these do you get gifts for?": { offered, mine, asked } (Profile > Holidays and the My list card).
        holidays: holidayChoices(people.find((p) => p.id === me.id) || {}),
        // Life dates (Profile > Dates): yours and your household's, [{ id, kind, name, month, day, year, both, audience }].
        dates: lifeDatesOf(people.find((p) => p.id === me.id) || (await env.DB.prepare(`SELECT ${HOLIDAYS_SQL("members.id")} FROM members WHERE id = ?`).bind(me.id).first())),
        // Requests to join a household waiting on you, and ones you can see waiting on others.
        householdInvites, householdAsks,
        justMe,
        notify: notifyPrefs(prefsRow?.notify),
        // Year "Looks good" was tapped on the "hasn't changed since last year" card.
        staleOk: prefsRow?.stale_ok_year || null,
        // Your read-only share link (/s/TOKEN), or null when it's off.
        shareToken: prefsRow?.share_token || null,
        // You have a personal sign-in link (it can't be shown again, only replaced or turned off).
        hasLink: !!prefsRow?.has_link,
        // You have an add key for the iPhone Shortcut (also can't be shown again).
        hasAddKey: !!prefsRow?.has_add_key,
        // Passkeys (Settings) and what the "save a passkey" nudge needs: signed-in devices and account age.
        passkeys,
        devices: deviceRow?.n || 0,
        since: prefsRow?.created_at || null,
      },
      // Whoever runs Hints (appOwner): whether that's you, and for them, the Inbox's open count. Never their name:
      // Settings > Questions or problems says "the Hints team".
      owner: owner ? { you: isOwner, open: openReports } : null,
      // How many wishes each person's list had when you last opened it, for the "N new" badges (any device).
      seen: Object.fromEntries(seenRows.map((r) => [r.owner_id, r.seen_count])),
      today: t,
      households,
      pets,
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        code: g.join_code,
        createdBy: g.created_by || null, // the circle's main admin
        admins: g.admins, // everyone who runs it (co-admins, migration 0054), main admin first
        photo: g.photo_at || null,
        askToJoin: !!g.ask_to_join,
        // The holidays this circle keeps (circle_occasions): [{ kind, name?, month?, day? }]; name/month/day for custom days.
        holidays: JSON.parse(g.holidays || "[]").map((h) => (h.kind.startsWith("custom:") ? h : { kind: h.kind })),
        // People waiting to be let in (only for the circle's admin).
        requests: reqRows.filter((r) => r.group_id === g.id).map((r) => ({ id: r.id, name: r.name, lastName: r.last_name || null, at: r.created_at })),
        members: people.filter((p) => p.group_id === g.id).map(person).sort(byName),
      })),
      pending,
      circleInvites,
    };
  },

  // "That's me" on the Is-this-you question when joining a circle: tells whoever set up that list (and the circle's
  // admins) to send this person their own link. Signed in or not. { code, memberId } -> { by }
  async "POST claim/ask"(req, env) {
    const b = await body(req);
    await rateLimit(env, `lookup:ip:${ipOf(req)}`, ABUSE.lookupPerIp, "Too many tries. Wait a bit and try again.");
    const group = await groupByCode(env, b.code);
    const member = await env.DB.prepare(
      `SELECT m.id, m.name, m.managed_by FROM group_members gm JOIN members m ON m.id = gm.member_id
        WHERE gm.group_id = ? AND m.id = ? AND m.managed_by IS NOT NULL AND m.is_kid = 0 AND m.just_me = 0`,
    ).bind(group.id, String(b.memberId || "")).first();
    if (!member) fail(404, "That list isn't waiting for anyone anymore.");
    await askForLink(env, group, member);
    return { by: await linkSender(env, group, member) };
  },

  // Opening a personal invite link: who it's for and who set it up. { token }
  async "POST claim/lookup"(req, env) {
    const b = await body(req);
    await rateLimit(env, `lookup:ip:${ipOf(req)}`, ABUSE.lookupPerIp, "Too many tries. Wait a bit and try again.");
    const them = await claimFor(env, b.token);
    const by = them.managed_by ? await env.DB.prepare("SELECT name FROM members WHERE id = ?").bind(them.managed_by).first() : null;
    const { results: wishes } = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM items WHERE owner_id = ? AND removed_at IS NULL AND draft = 0 AND received_at IS NULL",
    ).bind(them.id).all();
    const { results: circles } = await env.DB.prepare(
      "SELECT g.name FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member_id = ? ORDER BY gm.joined_at",
    ).bind(them.id).all();
    // returning: they've used their link before, so this signs them in again (pin: asks for their PIN first).
    const returning = !them.managed_by;
    return { id: them.id, name: them.name, by: by?.name || null, wishes: wishes[0]?.n || 0, circles: circles.map((c) => c.name), returning, pin: returning && !!them.pin_hash, needPin: !them.pin_hash };
  },

  // Use a personal link. The first time, the list becomes theirs and they get the welcome tour (which offers a
  // PIN). After that it signs them in again on this device, asking for their PIN if they set one. The link keeps
  // working. { token, pin? } Returns { token, name, returning }.
  async "POST invite/claim"(req, env) {
    const b = await body(req);
    await rateLimit(env, `join:ip:${ipOf(req)}`, ABUSE.joinPerIp, "Too many sign-in tries. Wait a bit and try again.");
    const them = await claimFor(env, b.token);
    if (them.managed_by) {
      // Handing the list over: they pick their PIN here.
      const pin = pinValue(b.pin);
      if (!pin) fail(428, "Pick a 4-digit PIN so only you can sign in as you.");
      const done = await env.DB.prepare("UPDATE members SET managed_by = NULL, claim_expires = NULL, onboarded_at = NULL, pin_hash = ? WHERE id = ? AND managed_by IS NOT NULL")
        .bind(await hashPin(env, them.id, pin), them.id).run();
      if (!done.meta?.changes) fail(409, `${them.name} just signed in. Open the link again.`);
      await tellKeeperJoined(env, them.managed_by, them);
      return { token: await signIn(env, them.id), name: them.name, returning: false };
    }
    if (them.pin_hash) await checkPin(env, req, them, b.pin, b.turnstile);
    else await setFirstPin(env, req, them, b.pin);
    return { token: await signIn(env, them.id), name: them.name, returning: true };
  },

  // Make a passkey (step 1): options for navigator.credentials.create(). { options, id }
  async "POST passkey/new"(req, env) {
    const me = await auth(req, env);
    const rp = rpOf(env, req);
    const mine = await env.DB.prepare("SELECT id, transports FROM passkeys WHERE member_id = ?").bind(me.id).all();
    if (mine.results.length >= ABUSE.passkeysPerMember) fail(409, `You have ${mine.results.length} passkeys, the most allowed. Remove one first.`);
    const options = await generateRegistrationOptions({
      rpName: "Hints", rpID: rp.id,
      userName: me.lastName ? `${me.name} ${me.lastName}` : me.name, userID: new TextEncoder().encode(me.id),
      attestationType: "none",
      excludeCredentials: mine.results.map((r) => ({ id: r.id, transports: JSON.parse(r.transports || "[]") })),
      // Discoverable, so signing in needs no name or code: the phone offers the passkey for this site.
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    return { options, id: await newChallenge(env, options.challenge, me.id) };
  },
  // Make a passkey (step 2): checks what the phone made and keeps its public key. { id, response } -> { passkeys }
  async "POST passkey/save"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const rp = rpOf(env, req);
    const expectedChallenge = await takeChallenge(env, b.id, me.id);
    let v;
    try {
      v = await verifyRegistrationResponse({ response: b.response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: false });
    } catch (err) {
      console.log("passkey save", err?.message);
      fail(400, "That passkey didn't save. Try again.");
    }
    if (!v.verified || !v.registrationInfo) fail(400, "That passkey didn't save. Try again.");
    const c = v.registrationInfo.credential;
    await env.DB.prepare("INSERT OR IGNORE INTO passkeys (id, member_id, public_key, counter, transports, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(c.id, me.id, b64u.from(c.publicKey), c.counter || 0, JSON.stringify(c.transports || []), passkeyLabel(req), now()).run();
    return { passkeys: await passkeysOf(env, me.id) };
  },
  async "POST passkey/remove"(req, env) {
    const me = await auth(req, env);
    const { id } = await body(req);
    await env.DB.prepare("DELETE FROM passkeys WHERE id = ? AND member_id = ?").bind(String(id || ""), me.id).run();
    return { passkeys: await passkeysOf(env, me.id) };
  },
  // Sign in with a passkey (step 1, signed out): options for navigator.credentials.get(). { options, id }
  async "POST passkey/start"(req, env) {
    await rateLimit(env, `passkey:ip:${ipOf(req)}`, ABUSE.passkeyPerIp, "Too many tries. Wait a bit and try again.");
    const options = await generateAuthenticationOptions({ rpID: rpOf(env, req).id, userVerification: "preferred" });
    return { options, id: await newChallenge(env, options.challenge) };
  },
  // Sign in with a passkey (step 2): { id, response } -> { token, name }
  async "POST passkey/signin"(req, env) {
    await rateLimit(env, `join:ip:${ipOf(req)}`, ABUSE.joinPerIp, "Too many sign-in tries. Wait a bit and try again.");
    const b = await body(req);
    const rp = rpOf(env, req);
    const expectedChallenge = await takeChallenge(env, b.id);
    const credId = String(b.response?.id || "");
    const pk = credId && (await env.DB.prepare("SELECT p.*, m.name FROM passkeys p JOIN members m ON m.id = p.member_id WHERE p.id = ?").bind(credId).first());
    if (!pk) fail(404, "That passkey isn't on Hints anymore. Sign in with your link or invite code instead.");
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: b.response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: false,
        credential: { id: pk.id, publicKey: b64u.to(pk.public_key), counter: pk.counter, transports: JSON.parse(pk.transports || "[]") },
      });
    } catch (err) {
      console.log("passkey signin", err?.message);
      fail(403, "That passkey didn't work. Try again.");
    }
    if (!v.verified) fail(403, "That passkey didn't work. Try again.");
    await env.DB.prepare("UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?").bind(v.authenticationInfo.newCounter || 0, now(), pk.id).run();
    return { token: await signIn(env, pk.member_id), name: pk.name };
  },

  // Your own sign-in link, for a new phone or computer. on: true makes a new one (the old one stops working),
  // false turns it off. Returns { token } (null when off). Only a hash is kept, so it can't be shown again.
  async "POST me/link"(req, env) {
    const me = await auth(req, env);
    const { on } = await body(req);
    await rateLimit(env, `invite:m:${me.id}`, ABUSE.invitesPerMemberDay, "That's a lot of new links today. Try again tomorrow.");
    const token = on ? newLinkToken() : null;
    await env.DB.prepare("UPDATE members SET claim_hash = ?, claim_expires = NULL WHERE id = ?").bind(token ? await sha256(token) : null, me.id).run();
    return { token };
  },

  // Clear someone's forgotten PIN so they can sign in again. There's no email to reset it with, so someone who
  // knows them vouches instead: anyone in their household, or the admin of a circle they're in. They see who did
  // it the next time they open the app (members.pin_cleared_by, migration 0024). Your own PIN is in POST profile.
  async "POST pin/clear"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const id = String(b.memberId || "");
    if (!id || id === me.id) fail(400, "Change your own PIN in Settings.");
    const them = await env.DB.prepare("SELECT id, pin_hash, household_id FROM members WHERE id = ?").bind(id).first();
    if (!them) fail(404, "Person not found.");
    const myHh = await householdOf(env, me.id);
    let ok = !!myHh && them.household_id === myHh;
    if (!ok) {
      const { results } = await env.DB.prepare(
        "SELECT a.group_id FROM group_members a JOIN group_members b ON b.group_id = a.group_id WHERE a.member_id = ? AND b.member_id = ?",
      ).bind(id, me.id).all();
      if (!results.length) fail(404, "Person not found.");
      for (const r of results) if ((await isAdmin(env, r.group_id, me.id))) { ok = true; break; }
    }
    if (!ok) fail(403, "Only someone in their household or their circle's admin can clear their PIN.");
    if (!them.pin_hash) return { ok: true };
    await env.DB.prepare("UPDATE members SET pin_hash = NULL, pin_cleared_by = ?, pin_cleared_at = ? WHERE id = ?")
      .bind(me.id, now(), id)
      .run();
    return { ok: true };
  },

  // Dismiss the "your PIN was cleared" notice without setting a new PIN.
  async "POST pin/seen"(req, env) {
    const me = await auth(req, env);
    await env.DB.prepare("UPDATE members SET pin_cleared_by = NULL, pin_cleared_at = NULL WHERE id = ?").bind(me.id).run();
    return { ok: true };
  },

  // Finished (or skipped) the welcome tour. Stored per person so it doesn't come back on a new phone.
  async "POST onboarded"(req, env) {
    const me = await auth(req, env);
    await env.DB.prepare("UPDATE members SET onboarded_at = ? WHERE id = ? AND onboarded_at IS NULL").bind(now(), me.id).run();
    return { ok: true };
  },

  // Take back your own request to join (all of them without groupId). Your list stays, circle or not.
  async "POST join/cancel"(req, env) {
    const me = await auth(req, env);
    const { groupId } = await body(req);
    await env.DB.prepare(groupId ? "DELETE FROM join_requests WHERE member_id = ? AND group_id = ?" : "DELETE FROM join_requests WHERE member_id = ?")
      .bind(...(groupId ? [me.id, groupId] : [me.id])).run();
    return { ok: true };
  },

  // Sign out every other phone and computer (this one stays signed in), with their notifications.
  async "POST signout/others"(req, env) {
    const me = await auth(req, env);
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE member_id = ? AND token != ?").bind(me.id, me.token).first();
    const dev = await env.DB.prepare("SELECT account_session FROM devices WHERE token = ?").bind(me.token).first();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM push_subs WHERE member_id = ? AND (device_token IS NULL OR device_token != ?)").bind(me.id, me.token),
      env.DB.prepare("DELETE FROM devices WHERE member_id = ? AND token != ?").bind(me.id, me.token),
    ]);
    // Every other browser and app too (Kitch included). Keeps this device's shared session.
    await accounts(env, "closeOthers", me.id, dev?.account_session || "");
    return { ok: true, signedOut: n };
  },

  // Delete my Hints: your profile, list, ideas, budgets, purchases, photos and sign-ins, for good.
  // Asks for your PIN. The people you look after go to someone else who can (your household, else a circle admin).
  // A circle you're alone in goes with you; any other circle gets a new admin.
  async "POST account/delete"(req, env) {
    const me = await auth(req, env);
    const b = await body(req);
    const row = await env.DB.prepare("SELECT id, name, pin_hash FROM members WHERE id = ?").bind(me.id).first();
    if (row.pin_hash) await checkPin(env, req, row, b.pin, b.turnstile);
    await deleteMember(env, me.id);
    // Gone from every app right away, signed out everywhere.
    await accounts(env, "removePerson", me.id);
    const closed = await accounts(env, "close", { cookieHeader: req.headers.get("cookie") });
    if (closed?.ok) setCookie(closed.cookie);
    return { ok: true };
  },

  async "POST signout"(req, env) {
    const me = await auth(req, env);
    const dev = await env.DB.prepare("SELECT account_session FROM devices WHERE token = ?").bind(me.token).first();
    // This device's notifications end with its sign-in, so the next person on it never gets yours.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM push_subs WHERE device_token = ?").bind(me.token),
      env.DB.prepare("DELETE FROM devices WHERE token = ?").bind(me.token),
    ]);
    // Signing out here signs this browser out of the other apps too.
    const closed = await accounts(env, "close", { sessionId: dev?.account_session || null, cookieHeader: req.headers.get("cookie") });
    if (closed?.ok) setCookie(closed.cookie);
    return { ok: true };
  },

  // A device signed in before Accounts (or whose shared session ended) gets one, so Kitch knows who it is.
  // The app calls this on start. { linked: true } when it opened one.
  async "POST session/link"(req, env) {
    const me = await auth(req, env);
    if (!accountsOn(env)) return { linked: false };
    const dev = await env.DB.prepare("SELECT account_session FROM devices WHERE token = ?").bind(me.token).first();
    const cur = readCookie(req) ? await accounts(env, "session", req.headers.get("cookie")) : null;
    if (cur?.session?.person?.id === me.id) {
      if (cur.session.refresh) setCookie(cur.session.refresh);
      if (dev?.account_session !== cur.session.sessionId) {
        await env.DB.prepare("UPDATE devices SET account_session = ? WHERE token = ?").bind(cur.session.sessionId, me.token).run();
      }
      return { linked: false };
    }
    return { linked: await openShared(env, me.id, me.token) };
  },
  // A browser signed in on another app (it has the shared cookie) but not on Hints: a device token for that
  // person, no PIN, since Accounts already knows who they are. { token, name } or 401.
  async "POST session/adopt"(req, env) {
    if (!accountsOn(env) || !readCookie(req)) fail(401, "Not signed in.");
    await rateLimit(env, `adopt:ip:${ipOf(req)}`, ABUSE.joinPerIp, "Too many tries. Wait a while and try again.");
    const cur = await accounts(env, "session", req.headers.get("cookie"));
    const pid = cur?.session?.person?.id;
    const m = pid ? await env.DB.prepare("SELECT id, name, managed_by FROM members WHERE id = ?").bind(pid).first() : null;
    if (!m || m.managed_by) fail(401, "Not signed in.");
    if (cur.session.refresh) setCookie(cur.session.refresh);
    return { token: await signIn(env, m.id, { adoptSession: cur.session.sessionId }), name: m.name };
  },
};
