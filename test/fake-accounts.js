// A stand-in for the shared Accounts service (the accounts repo), with the same RPC methods and answers Hints
// uses (src/accounts.js), kept in memory. The test harnesses bind it as ACCOUNTS. To run Hints' tests against the
// real Accounts Worker instead, set ACCOUNTS_REAL to a checkout of the accounts repo (test/worker-harness.mjs).
//
// Wave 3 (accounts repo docs/circles-contract.md): circles, households (homes), joining apps, the change log and
// adopt(), kept simply. Wave 3c (section 8): adopt's pending and photos, unadopt, homeBuild, homeAdd, homeUninvite,
// circleRequestCancel, people (personEdit, personPin, personPinClear, personLink, managed*), photoSet and photo,
// lookupCode, and world circles' homeIds and photo versions. Rows copied by sync are owner 'hints' (read only through the new methods until adopt()).
// refuse.<method> = { status, error }: that method answers that once, so tests can check Hints changes nothing.
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
const no = (status, error) => ({ ok: false, status, error });
// Like Accounts' photoUrl (src/util.js): the version rides on the URL.
const photoUrl = (kind, id, v) => (v ? `https://hints.test/api/photo?${kind}=${encodeURIComponent(id)}&v=${encodeURIComponent(v)}` : null);

export class FakeAccounts {
  constructor() {
    this.people = new Map(); // id -> person from sync or signUp (+ apps: Set)
    this.sessions = new Map(); // token -> { id, personId }
    this.calls = []; // [method, ...args] for tests that check what Hints sent
    this.down = false; // true: every call fails, like Accounts being unreachable
    this.circles = new Map(); // id -> { id, name, code, askToJoin, owner, members: Map(personId -> { direct, joinedAt }), admins: [main, ...] }
    this.homes = new Map(); // id -> { id, name, photoV, owner, circles: Set(circleId) }
    this.requests = new Map(); // circleId -> Set(personId): waiting to join
    this.invites = new Map(); // circleId -> Map(personId -> fromId): circleAdd asks
    this.homeAsks = []; // [{ from, to, homeId }]
    this.changes = []; // [{ seq, at, kind, circle_id, home_id, person_id, actor }]
    this.adopted = false;
    this.adoptedIds = null; // { circles, homes } that were 'hints' before adopt (unadopt puts them back)
    this.imported = { joinRequests: [], circleInvites: [], homeAsks: [] };
    this.photos = new Map(); // "kind:id" -> { data, v }
    this.refuse = {};
    this.n = 0;
  }
  #cookie(token, maxAge = 34560000) {
    return `ad_session=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
  }
  #token(header) {
    const m = /(?:^|;\s*)ad_session=([A-Za-z0-9]+)/.exec(String(header || ""));
    return m ? m[1] : null;
  }
  #log(method, args) {
    this.calls.push([method, ...args]);
    if (this.down) throw new Error("Accounts is down");
  }
  // Writes made through the contract methods (not sync, sessions or reads), for tests that count them.
  get writes() {
    return this.calls.filter((c) => WRITES.includes(c[0]));
  }
  async open(personId, app, label) {
    this.#log("open", [personId, app, label]);
    const p = this.people.get(personId);
    if (!p) return { ok: false, status: 404, error: "Unknown person." };
    if (p.managedBy) return { ok: false, status: 403, error: "Looked after." };
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    const id = `s${this.sessions.size + 1}x${token.slice(0, 8)}`;
    this.sessions.set(token, { id, personId });
    return { ok: true, sessionId: id, cookie: this.#cookie(token), personId, name: p.name };
  }
  async session(cookieHeader, app) {
    this.#log("session", [cookieHeader, app]);
    const s = this.sessions.get(this.#token(cookieHeader));
    const p = s && this.people.get(s.personId);
    return { ok: true, session: p ? { sessionId: s.id, refresh: null, person: { id: p.id, name: p.name }, joined: this.#apps(p).has(app) } : null };
  }
  async close({ sessionId, cookieHeader } = {}) {
    this.#log("close", [{ sessionId, cookieHeader }]);
    for (const [t, s] of this.sessions) if (s.id === sessionId) this.sessions.delete(t);
    this.sessions.delete(this.#token(cookieHeader));
    return { ok: true, cookie: this.#cookie("", 0) };
  }
  async closeOthers(personId, keep) {
    this.#log("closeOthers", [personId, keep]);
    let n = 0;
    for (const [t, s] of this.sessions) if (s.personId === personId && s.id !== keep) { this.sessions.delete(t); n++; }
    return { ok: true, signedOut: n };
  }
  async sync(snapshot, opts = {}) {
    this.#log("sync", [snapshot, opts]);
    if (this.adopted) return { ok: true, ignored: true };
    if (opts.full) {
      for (const [id, p] of this.people) if (p.owner !== "accounts") this.people.delete(id);
      for (const [id, c] of this.circles) if (c.owner === "hints") this.circles.delete(id);
    }
    for (const p of snapshot.people || []) this.people.set(p.id, { ...p, owner: "hints", apps: new Set([...this.#apps(this.people.get(p.id)), "hints"]) });
    for (const h of snapshot.homes || []) {
      if (this.homes.get(h.id)?.owner === "accounts") continue;
      this.homes.set(h.id, { id: h.id, name: h.name || null, photoV: h.photoV || null, owner: "hints", circles: this.homes.get(h.id)?.circles || new Set() });
    }
    for (const c of snapshot.circles || []) {
      if (this.circles.get(c.id)?.owner === "accounts") continue;
      if (Array.isArray(c.homeIds)) for (const hid of c.homeIds) this.homes.get(hid)?.circles.add(c.id);
      this.circles.set(c.id, {
        id: c.id, name: c.name, code: null, codeHash: c.codeHash, askToJoin: !!c.askToJoin, owner: "hints", photoV: c.photoV || null,
        members: new Map((c.members || []).map((m) => [m.personId, { direct: !!m.direct, joinedAt: m.joinedAt }])),
        admins: [...new Set([c.createdBy, ...(c.admins || [])].filter(Boolean))],
      });
    }
    return { ok: true };
  }

  // ---------- wave 3 ----------
  #apps(p) {
    return p?.apps instanceof Set ? p.apps : new Set(p?.apps || []);
  }
  #id(prefix) {
    return `${prefix}${++this.n}${Math.random().toString(36).slice(2, 8)}`;
  }
  #change(kind, { circle = null, home = null, person = null, actor = null } = {}) {
    this.changes.push({ seq: this.changes.length + 1, at: new Date().toISOString(), kind, circleId: circle, homeId: home, personId: person, actor });
  }
  // Every write: logged, maybe refused (tests), and only on 'accounts' rows.
  #write(method, args) {
    this.#log(method, args);
    const r = this.refuse[method];
    if (r) { delete this.refuse[method]; return no(r.status || 409, r.error || "No."); }
    return null;
  }
  #circle(id, actor, { admin = false } = {}) {
    const c = this.circles.get(String(id));
    if (!c || (actor && !c.members.has(actor))) return [null, no(404, "Circle not found.")];
    if (c.owner !== "accounts") return [null, no(409, "This circle is managed in Hints for now.")];
    if (admin && !c.admins.includes(actor)) return [null, no(403, "Only the circle's admin can do that.")];
    return [c, null];
  }
  #home(id) {
    const h = this.homes.get(String(id));
    if (!h) return [null, no(404, "Household not found.")];
    if (h.owner !== "accounts") return [null, no(409, "This household is managed in Hints for now.")];
    return [h, null];
  }
  // By readable code ('accounts' circles) or by the hash sync copied (circles that came from Hints).
  async #byCode(code) {
    const up = String(code || "").toUpperCase();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(up))), (b) => b.toString(16).padStart(2, "0")).join("");
    return [...this.circles.values()].find((x) => (x.code && x.code === up) || x.codeHash === hash) || null;
  }
  #addMember(c, personId, direct = true) {
    const cur = c.members.get(personId);
    c.members.set(personId, { direct: direct || !!cur?.direct, joinedAt: cur?.joinedAt || new Date().toISOString() });
  }

  async signUp({ name, lastName = null, pin, code, app } = {}) {
    const refused = this.#write("signUp", [{ name, lastName, pin: pin ? "****" : null, code, app }]);
    if (refused) return refused;
    const c = code ? await this.#byCode(code) : null;
    if (code && !c) return no(404, "No circle found with that code. Check it and try again.");
    if (c && c.owner !== "accounts") return no(409, "This circle is managed in Hints for now.");
    const id = this.#id("p");
    this.people.set(id, { id, name, lastName, homeId: null, owner: "accounts", apps: new Set([app]), createdAt: new Date().toISOString() });
    this.#change("person.signUp", { person: id, actor: id });
    // Signed in right away, like Accounts (a shared session for the new person).
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    const sessionId = `s${this.sessions.size + 1}x${token.slice(0, 8)}`;
    this.sessions.set(token, { id: sessionId, personId: id });
    const out = { ok: true, personId: id, name, sessionId, cookie: this.#cookie(token) };
    {
      if (c) {
        if (c.askToJoin) { (this.requests.get(c.id) || this.requests.set(c.id, new Set()).get(c.id)).add(id); out.pending = true; }
        else this.#addMember(c, id);
        out.circleId = c.id;
        this.#change("circle.join", { circle: c.id, person: id, actor: id });
      }
    }
    return out;
  }
  async joinApp(personId, app) {
    const refused = this.#write("joinApp", [personId, app]);
    if (refused) return refused;
    const p = this.people.get(personId);
    if (!p) return no(404, "Unknown person.");
    p.apps = new Set([...this.#apps(p), app]);
    this.#change("person.app", { person: personId, actor: personId });
    return { ok: true, joined: true };
  }
  // One call (contract 8.6): a second answers { already: true } and imports nothing.
  async adopt(opts = {}) {
    const refused = this.#write("adopt", [opts]);
    if (refused) return refused;
    if (this.adopted) return { ok: true, already: true };
    const photos = Array.isArray(opts.photos) ? opts.photos : [];
    for (const c of opts.circles || []) {
      const row = this.circles.get(c.id);
      if (!row || row.owner === "accounts") continue;
      if (Array.isArray(c.homeIds)) {
        for (const h of this.homes.values()) h.circles.delete(c.id);
        for (const hid of c.homeIds) this.homes.get(hid)?.circles.add(c.id);
      }
      if (c.code) row.code = String(c.code).toUpperCase();
    }
    for (const ph of photos) {
      const row = this.#photoRow(ph.kind, ph.id);
      const v = row?.photoV || this.#id("v");
      this.photos.set(`${ph.kind}:${ph.id}`, { data: ph.data, v });
      if (row) row.photoV = v;
    }
    this.adoptedIds = { circles: [], homes: [] };
    for (const c of this.circles.values()) if (c.owner !== "accounts") { c.owner = "accounts"; this.adoptedIds.circles.push(c.id); }
    for (const h of this.homes.values()) if (h.owner !== "accounts") { h.owner = "accounts"; this.adoptedIds.homes.push(h.id); }
    const p = opts.pending || {};
    for (const r of p.joinRequests || []) (this.requests.get(r.circleId) || this.requests.set(r.circleId, new Set()).get(r.circleId)).add(r.personId);
    for (const r of p.circleInvites || []) (this.invites.get(r.circleId) || this.invites.set(r.circleId, new Map()).get(r.circleId)).set(r.personId, r.from);
    // Asks with no household don't carry over.
    for (const r of p.homeAsks || []) if (r.homeId) this.homeAsks.push({ from: r.from, to: r.personId, homeId: r.homeId });
    this.imported = { joinRequests: [...(p.joinRequests || [])], circleInvites: [...(p.circleInvites || [])], homeAsks: [...(p.homeAsks || [])] };
    this.adopted = true;
    return {
      ok: true, adopted: { circles: this.adoptedIds.circles.length, homes: this.adoptedIds.homes.length, people: this.people.size },
      imported: { joinRequests: this.imported.joinRequests.length, circleInvites: this.imported.circleInvites.length, homeAsks: this.imported.homeAsks.length, photos: photos.length },
    };
  }
  async unadopt(opts = {}) {
    const refused = this.#write("unadopt", [opts]);
    if (refused) return refused;
    if (!this.adopted) return { ok: true, restored: 0 };
    const ids = this.adoptedIds || { circles: [], homes: [] };
    for (const id of ids.circles) { const c = this.circles.get(id); if (c) c.owner = "hints"; }
    for (const id of ids.homes) { const h = this.homes.get(id); if (h) h.owner = "hints"; }
    this.adopted = false;
    return { ok: true, restored: ids.circles.length + ids.homes.length };
  }
  async circleStart(actor, { name }) {
    const refused = this.#write("circleStart", [actor, { name }]);
    if (refused) return refused;
    const id = this.#id("c");
    const c = { id, name, code: randomCode(), askToJoin: true, owner: "accounts", members: new Map(), admins: [actor] };
    this.#addMember(c, actor);
    this.circles.set(id, c);
    this.#change("circle.start", { circle: id, actor });
    return { ok: true, circle: { id, name, code: c.code, askToJoin: true, owner: "accounts" } };
  }
  async circleEdit(actor, { circleId, name, photoV }) {
    const refused = this.#write("circleEdit", [actor, { circleId, name, photoV }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    if (name !== undefined) c.name = name;
    if (photoV !== undefined) c.photoV = photoV;
    this.#change("circle.edit", { circle: c.id, actor });
    return { ok: true };
  }
  async circleCode(actor, { circleId }) {
    this.#log("circleCode", [actor, { circleId }]);
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    return err || { ok: true, code: c.code };
  }
  async circleCodeReset(actor, { circleId }) {
    const refused = this.#write("circleCodeReset", [actor, { circleId }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    c.code = randomCode();
    c.codeHash = null;
    this.#change("circle.code", { circle: c.id, actor });
    return { ok: true, code: c.code };
  }
  async circleJoin(actor, { code }) {
    const refused = this.#write("circleJoin", [actor, { code }]);
    if (refused) return refused;
    const c = await this.#byCode(code);
    if (!c) return no(404, "No circle found with that code. Check it and try again.");
    if (c.members.has(actor)) { this.#addMember(c, actor); return { ok: true, circleId: c.id, name: c.name, already: true }; }
    if (c.askToJoin) {
      (this.requests.get(c.id) || this.requests.set(c.id, new Set()).get(c.id)).add(actor);
      this.#change("circle.ask", { circle: c.id, person: actor, actor });
      return { ok: true, pending: true, circleId: c.id, name: c.name };
    }
    this.#addMember(c, actor);
    this.#change("circle.join", { circle: c.id, person: actor, actor });
    return { ok: true, circleId: c.id };
  }
  async circleAskToJoin(actor, { circleId, on }) {
    const refused = this.#write("circleAskToJoin", [actor, { circleId, on }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    c.askToJoin = !!on;
    this.#change("circle.edit", { circle: c.id, actor });
    return { ok: true };
  }
  async circleAnswer(actor, { circleId, personId, letIn }) {
    const refused = this.#write("circleAnswer", [actor, { circleId, personId, letIn }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    this.requests.get(c.id)?.delete(personId);
    if (letIn) this.#addMember(c, personId);
    this.#change("circle.answer", { circle: c.id, person: personId, actor });
    return { ok: true };
  }
  async circleAdd(actor, { circleId, personIds }) {
    const refused = this.#write("circleAdd", [actor, { circleId, personIds }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    const invited = [], added = [];
    for (const id of personIds) {
      if (this.#apps(this.people.get(id)).size) {
        (this.invites.get(c.id) || this.invites.set(c.id, new Map()).get(c.id)).set(id, actor);
        invited.push(id);
      } else { this.#addMember(c, id); added.push(id); }
    }
    this.#change("circle.add", { circle: c.id, actor });
    return { ok: true, invited, added };
  }
  async circleInviteAnswer(actor, { circleId, yes }) {
    const refused = this.#write("circleInviteAnswer", [actor, { circleId, yes }]);
    if (refused) return refused;
    const c = this.circles.get(circleId);
    if (!c || !this.invites.get(circleId)?.has(actor)) return no(404, "That invite is gone. They may have taken it back.");
    this.invites.get(circleId).delete(actor);
    if (yes) this.#addMember(c, actor);
    this.#change("circle.invite", { circle: c.id, person: actor, actor });
    return { ok: true };
  }
  async circleRemove(actor, { circleId, personId }) {
    const refused = this.#write("circleRemove", [actor, { circleId, personId }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    c.members.delete(personId);
    c.admins = c.admins.filter((a) => a !== personId);
    this.#change("circle.remove", { circle: c.id, person: personId, actor });
    return { ok: true };
  }
  async circleLeave(actor, { circleId }) {
    const refused = this.#write("circleLeave", [actor, { circleId }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor);
    if (err) return err;
    c.members.delete(actor);
    c.admins = c.admins.filter((a) => a !== actor);
    if (!c.admins.length && c.members.size) c.admins = [[...c.members.keys()][0]];
    if (!c.members.size) this.circles.delete(c.id);
    this.#change("circle.leave", { circle: c.id, person: actor, actor });
    return { ok: true };
  }
  async circleAdmin(actor, { circleId, personId, on }) {
    const refused = this.#write("circleAdmin", [actor, { circleId, personId, on }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    if (on) { if (!c.admins.includes(personId)) c.admins.push(personId); }
    else {
      if (c.admins.length === 1 && c.admins[0] === personId) return no(409, "A circle needs an admin. Make someone else an admin first.");
      c.admins = c.admins.filter((a) => a !== personId);
    }
    this.#change("circle.admin", { circle: c.id, person: personId, actor });
    return { ok: true };
  }
  async homeStart(actor) {
    const refused = this.#write("homeStart", [actor]);
    if (refused) return refused;
    const p = this.people.get(actor);
    if (p?.homeId) return no(409, "You're already in a household.");
    const id = this.#id("h");
    this.homes.set(id, { id, name: null, photoV: null, owner: "accounts", circles: new Set() });
    if (p) p.homeId = id;
    this.#change("home.start", { home: id, person: actor, actor });
    return { ok: true, home: { id } };
  }
  async homeAsk(actor, { personId }) {
    const refused = this.#write("homeAsk", [actor, { personId }]);
    if (refused) return refused;
    const homeId = this.people.get(actor)?.homeId || null;
    if (!homeId) return no(409, "Start a household first.");
    const [, herr] = this.#home(homeId);
    if (herr) return herr;
    if (this.people.get(personId)?.homeId) return no(409, "They're already in a household.");
    this.homeAsks.push({ from: actor, to: personId, homeId });
    this.#change("home.ask", { home: homeId, person: personId, actor });
    return { ok: true };
  }
  async homeAnswer(actor, { homeId, from, yes }) {
    const refused = this.#write("homeAnswer", [actor, { homeId, from, yes }]);
    if (refused) return refused;
    const i = this.homeAsks.findIndex((a) => a.to === actor && (homeId ? a.homeId === homeId : a.from === from));
    if (i < 0) return no(404, "That request is gone. They may have taken it back.");
    if (yes && this.people.get(actor)?.homeId) return no(409, "You're already in a household. Leave it first.");
    const [ask] = this.homeAsks.splice(i, 1);
    if (!yes) return { ok: true, homeId: ask.homeId, joined: false };
    let hid = ask.homeId || this.people.get(ask.from)?.homeId;
    if (!hid) {
      hid = this.#id("h");
      this.homes.set(hid, { id: hid, name: null, photoV: null, owner: "accounts", circles: new Set() });
      const inviter = this.people.get(ask.from);
      if (inviter) inviter.homeId = hid;
    }
    const me = this.people.get(actor);
    if (me) me.homeId = hid;
    for (const cid of this.homes.get(hid).circles) { const c = this.circles.get(cid); if (c) this.#addMember(c, actor, false); }
    this.#change("home.join", { home: hid, person: actor, actor });
    return { ok: true, homeId: hid, joined: true };
  }
  async homeRename(actor, { homeId, name }) {
    const refused = this.#write("homeRename", [actor, { homeId, name }]);
    if (refused) return refused;
    const [h, err] = this.#home(homeId);
    if (err) return err;
    h.name = name || null;
    this.#change("home.edit", { home: h.id, actor });
    return { ok: true };
  }
  async homePhoto(actor, { homeId, photoV }) {
    const refused = this.#write("homePhoto", [actor, { homeId, photoV }]);
    if (refused) return refused;
    const [h, err] = this.#home(homeId);
    if (err) return err;
    h.photoV = photoV;
    this.#change("home.edit", { home: h.id, actor });
    return { ok: true };
  }
  #leaveHome(personId) {
    const p = this.people.get(personId);
    const h = p?.homeId && this.homes.get(p.homeId);
    if (!h) return null;
    for (const cid of h.circles) {
      const c = this.circles.get(cid);
      const m = c?.members.get(personId);
      if (m && !m.direct) c.members.delete(personId);
    }
    p.homeId = null;
    return h.id;
  }
  async homeLeave(actor) {
    const refused = this.#write("homeLeave", [actor]);
    if (refused) return refused;
    const hid = this.people.get(actor)?.homeId;
    if (hid) { const [, err] = this.#home(hid); if (err) return err; }
    this.#leaveHome(actor);
    this.#change("home.leave", { home: hid, person: actor, actor });
    return { ok: true };
  }
  async homeRemove(actor, { personId }) {
    const refused = this.#write("homeRemove", [actor, { personId }]);
    if (refused) return refused;
    const hid = this.people.get(personId)?.homeId;
    if (!hid || hid !== this.people.get(actor)?.homeId) return no(404, "They aren't in that household.");
    const [, err] = this.#home(hid);
    if (err) return err;
    this.#leaveHome(personId);
    this.#change("home.remove", { home: hid, person: personId, actor });
    return { ok: true };
  }
  async homeCircle(actor, { homeId, circleId, on }) {
    const refused = this.#write("homeCircle", [actor, { homeId, circleId, on }]);
    if (refused) return refused;
    const [h, err] = this.#home(homeId);
    if (err) return err;
    const [c, cerr] = this.#circle(circleId, actor);
    if (cerr) return cerr;
    const ids = [...this.people.values()].filter((p) => p.homeId === h.id).map((p) => p.id);
    if (on) { h.circles.add(c.id); for (const id of ids) this.#addMember(c, id, false); }
    else {
      h.circles.delete(c.id);
      for (const id of ids) if (c.members.get(id) && !c.members.get(id).direct) c.members.delete(id);
    }
    this.#change("home.circle", { home: h.id, circle: c.id, actor });
    return { ok: true };
  }

  // ---------- wave 3c (contract section 8) ----------
  #person(id) {
    const p = this.people.get(String(id || ""));
    return p ? [p, null] : [null, no(404, "Person not found.")];
  }
  // Yourself, someone you look after, or someone looked after in your household.
  #mayEdit(actor, p) {
    if (p.id === actor) return true;
    if (!p.managedBy) return false;
    return p.managedBy === actor || (!!p.homeId && this.people.get(actor)?.homeId === p.homeId);
  }
  #usesApp(p) {
    return !p.managedBy && this.#apps(p).size > 0;
  }
  async homeBuild(actor, { circleId, personIds, name } = {}) {
    const refused = this.#write("homeBuild", [actor, { circleId, personIds, name }]);
    if (refused) return refused;
    const [c, err] = this.#circle(circleId, actor, { admin: true });
    if (err) return err;
    for (const id of personIds || []) {
      if (!c.members.has(id)) return no(404, "Someone you picked isn't in this circle.");
      if (this.people.get(id)?.homeId) return no(409, "They're already in a household.");
    }
    const hid = this.#id("h");
    const h = { id: hid, name: name || null, photoV: null, owner: "accounts", circles: new Set([c.id]) };
    this.homes.set(hid, h);
    const asked = [], added = [];
    for (const id of personIds || []) {
      const p = this.people.get(id);
      if (p && this.#usesApp(p)) { this.homeAsks.push({ from: actor, to: id, homeId: hid }); asked.push(id); }
      else if (p) { p.homeId = hid; added.push(id); }
    }
    this.#change("home.start", { home: hid, circle: c.id, actor });
    return { ok: true, home: { id: hid, name: h.name, owner: "accounts" }, asked, added };
  }
  async homeAdd(actor, { homeId, personId } = {}) {
    const refused = this.#write("homeAdd", [actor, { homeId, personId }]);
    if (refused) return refused;
    const [h, err] = this.#home(homeId);
    if (err) return err;
    const [p, perr] = this.#person(personId);
    if (perr) return perr;
    if (p.homeId) return no(409, "They're already in a household.");
    // Someone looked after: only whoever looks after them (keeper, keeper's or their household) or an admin over them.
    if (p.managedBy && !this.#mayEdit(actor, p) && !(this.people.get(p.managedBy)?.homeId && this.people.get(p.managedBy).homeId === this.people.get(actor)?.homeId)
      && ![...this.circles.values()].some((c) => c.members.has(p.id) && c.admins.includes(actor))) {
      return no(403, `Only ${this.people.get(p.managedBy)?.name || "whoever looks after them"} can add ${p.name} to a household.`);
    }
    if (this.#usesApp(p)) {
      this.homeAsks.push({ from: actor, to: p.id, homeId: h.id });
      this.#change("home.ask", { home: h.id, person: p.id, actor });
      return { ok: true, asked: true };
    }
    p.homeId = h.id;
    for (const cid of h.circles) { const c = this.circles.get(cid); if (c) this.#addMember(c, p.id, false); }
    this.#change("home.join", { home: h.id, person: p.id, actor });
    return { ok: true, added: true };
  }
  async homeUninvite(actor, { homeId, personId } = {}) {
    const refused = this.#write("homeUninvite", [actor, { homeId, personId }]);
    if (refused) return refused;
    const i = this.homeAsks.findIndex((a) => a.to === personId && (a.homeId || null) === (homeId || null));
    if (i < 0) return no(404, "That request is gone.");
    this.homeAsks.splice(i, 1);
    this.#change("home.askNo", { home: homeId || null, person: personId, actor });
    return { ok: true };
  }
  async circleRequestCancel(actor, { circleId } = {}) {
    const refused = this.#write("circleRequestCancel", [actor, { circleId }]);
    if (refused) return refused;
    const had = this.requests.get(circleId)?.delete(actor);
    if (had) this.#change("circle.answer", { circle: circleId, person: actor, actor });
    return { ok: true, cancelled: !!had };
  }
  async personEdit(actor, { personId, name, lastName, isKid } = {}) {
    const refused = this.#write("personEdit", [actor, { personId, name, lastName, isKid }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (!this.#mayEdit(actor, p)) return no(403, "You can't change that.");
    if (name !== undefined) p.name = name;
    if (lastName !== undefined) p.lastName = lastName || null;
    if (isKid !== undefined) p.isKid = !!isKid;
    this.#change("person.edit", { person: p.id, actor });
    return { ok: true };
  }
  async personPin(actor, { personId, pin } = {}) {
    const refused = this.#write("personPin", [actor, { personId, pin: pin ? "****" : null }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (p.id !== actor) return no(403, "Only they can set their own PIN.");
    if (!/^\d{4}$/.test(String(pin || ""))) return no(400, "Pick a 4-digit PIN.");
    p.pinSet = true;
    p.pinClearedBy = null;
    return { ok: true };
  }
  async personPinClear(actor, { personId } = {}) {
    const refused = this.#write("personPinClear", [actor, { personId }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    p.pinSet = false;
    p.pinClearedBy = actor;
    return { ok: true };
  }
  async personLink(actor, { personId, linkHash } = {}) {
    const refused = this.#write("personLink", [actor, { personId, linkHash }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (p.id !== actor && !p.managedBy) return no(403, "You can't change that.");
    p.linkHash = linkHash || null;
    return { ok: true };
  }
  async managedAdd(actor, { name, lastName = null, isKid = false, circleIds = [], homeId = null } = {}) {
    const refused = this.#write("managedAdd", [actor, { name, lastName, isKid, circleIds, homeId }]);
    if (refused) return refused;
    for (const cid of circleIds) { const [, err] = this.#circle(cid, actor); if (err) return err; }
    if (homeId) { const [, err] = this.#home(homeId); if (err) return err; }
    const id = this.#id("p");
    this.people.set(id, { id, name, lastName, isKid: !!isKid, managedBy: actor, homeId: homeId || null, owner: "accounts", apps: new Set() });
    for (const cid of circleIds) this.#addMember(this.circles.get(cid), id);
    if (homeId) for (const cid of this.homes.get(homeId).circles) { const c = this.circles.get(cid); if (c) this.#addMember(c, id, false); }
    this.#change("person.add", { person: id, home: homeId, actor });
    return { ok: true, person: { id, name } };
  }
  async managedHandoff(actor, { personId, to } = {}) {
    const refused = this.#write("managedHandoff", [actor, { personId, to }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (!p.managedBy) return no(409, "They look after their own list.");
    p.managedBy = to;
    const hid = this.people.get(to)?.homeId;
    if (hid && p.homeId !== hid) { this.#leaveHome(p.id); p.homeId = hid; }
    this.#change("person.handoff", { person: p.id, actor });
    return { ok: true };
  }
  async managedRelease(actor, { personId } = {}) {
    const refused = this.#write("managedRelease", [actor, { personId }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (!p.managedBy) return no(409, "They look after their own list already.");
    p.managedBy = null;
    p.linkHash = null;
    this.#change("person.release", { person: p.id, actor });
    return { ok: true };
  }
  async managedRemove(actor, { personId } = {}) {
    const refused = this.#write("managedRemove", [actor, { personId }]);
    if (refused) return refused;
    const [p, err] = this.#person(personId);
    if (err) return err;
    if (!p.managedBy) return no(403, "Only people someone looks after can be taken out this way.");
    for (const c of this.circles.values()) c.members.delete(p.id);
    this.people.delete(p.id);
    this.#change("person.remove", { person: p.id, actor });
    return { ok: true };
  }
  #photoRow(kind, id) {
    return kind === "circle" ? this.circles.get(id) : kind === "home" ? this.homes.get(id) : kind === "person" ? this.people.get(id) : null;
  }
  async photoSet(actor, { kind, id, data } = {}) {
    const refused = this.#write("photoSet", [actor, { kind, id, data: data ? `${String(data).slice(0, 22)}...` : null }]);
    if (refused) return refused;
    const row = this.#photoRow(kind, id);
    if (!row) return no(404, "Not found.");
    if ((kind === "circle" || kind === "home") && row.owner !== "accounts") return no(409, "This is managed in Hints for now.");
    if (data && String(data).length > 120000) return no(400, "That photo is too big.");
    const v = data ? this.#id("v") : null;
    if (data) this.photos.set(`${kind}:${id}`, { data, v }); else this.photos.delete(`${kind}:${id}`);
    row.photoV = v;
    this.#change(kind === "home" ? "home.photo" : kind === "circle" ? "circle.edit" : "person.edit",
      { circle: kind === "circle" ? id : null, home: kind === "home" ? id : null, person: kind === "person" ? id : null, actor });
    return { ok: true, v };
  }
  async photo(kind, id) {
    this.#log("photo", [kind, id]);
    const ph = this.photos.get(`${kind}:${id}`);
    return ph ? { ok: true, data: ph.data, v: ph.v } : no(404, "No photo.");
  }
  async lookupCode({ code, ip } = {}) {
    this.#log("lookupCode", [{ code, ip }]);
    const c = await this.#byCode(code);
    if (!c) return no(404, "No circle found with that code. Check it and try again.");
    const people = [...c.members.keys()].map((id) => this.people.get(id)).filter((p) => p && !p.managedBy)
      .map((p) => ({ id: p.id, name: p.name, hasPin: true, tag: null }));
    return { ok: true, circle: { id: c.id, name: c.name }, people };
  }

  // Same shape as Accounts' world(): { me, circles, people, homes }, plus owner, code (admins of 'accounts'
  // circles), askToJoin and apps (contract section 4), homeIds on circles (8.4) and photo URLs carrying the version.
  async world(personId) {
    this.#log("world", [personId]);
    const me = this.people.get(personId);
    if (!me) return no(404, "Unknown person.");
    const mine = [...this.circles.values()].filter((c) => c.members.has(personId));
    const ids = new Set([personId, ...mine.flatMap((c) => [...c.members.keys()])]);
    if (me.homeId) for (const p of this.people.values()) if (p.homeId === me.homeId) ids.add(p.id);
    const people = {};
    for (const id of ids) {
      const p = this.people.get(id);
      if (p) people[id] = { id, name: p.name, lastName: p.lastName || null, homeId: p.homeId || null, isKid: !!p.isKid, managed: !!p.managedBy, apps: [...this.#apps(p)], photo: photoUrl("m", id, p.photoV) };
    }
    const homes = {};
    for (const p of Object.values(people)) {
      const h = p.homeId && this.homes.get(p.homeId);
      if (h && !homes[h.id]) homes[h.id] = { id: h.id, name: h.name || null, owner: h.owner, photo: photoUrl("h", h.id, h.photoV), memberIds: Object.values(people).filter((x) => x.homeId === h.id).map((x) => x.id) };
    }
    const circles = mine.map((c) => ({
      id: c.id, name: c.name, owner: c.owner, askToJoin: !!c.askToJoin, adminIds: [...c.admins], photo: photoUrl("g", c.id, c.photoV),
      homeIds: [...this.homes.values()].filter((h) => h.circles.has(c.id)).map((h) => h.id),
      ...(c.owner === "accounts" && c.admins.includes(personId) ? { code: c.code } : {}),
      members: [...c.members].map(([id, m]) => ({ id, direct: !!m.direct })),
    }));
    return { ok: true, me: people[personId], circles, people, homes };
  }
  async changesSince(seq) {
    this.#log("changesSince", [seq]);
    const list = this.changes.filter((c) => c.seq > Number(seq || 0)).slice(0, 500);
    return { ok: true, seq: list.at(-1)?.seq ?? Number(seq || 0), changes: list, more: this.changes.length > (list.at(-1)?.seq ?? 0) };
  }
  async removePerson(id) {
    this.#log("removePerson", [id]);
    this.people.delete(id);
    for (const [t, s] of this.sessions) if (s.personId === id) this.sessions.delete(t);
    return { ok: true };
  }
}

// The contract's write methods (wave 3). Hints must never call one of these with ACCOUNTS_OWNER off.
export const WRITES = ["signUp", "joinApp", "adopt", "circleStart", "circleEdit", "circleCodeReset", "circleJoin", "circleAskToJoin",
  "circleAnswer", "circleAdd", "circleInviteAnswer", "circleRemove", "circleLeave", "circleAdmin", "homeStart", "homeAsk", "homeAnswer",
  "homeRename", "homePhoto", "homeLeave", "homeRemove", "homeCircle",
  // wave 3c (section 8)
  "unadopt", "homeBuild", "homeAdd", "homeUninvite", "circleRequestCancel", "personEdit", "personPin", "personPinClear", "personLink",
  "managedAdd", "managedHandoff", "managedRelease", "managedRemove", "photoSet"];
// Every method a test harness binds as ACCOUNTS (test/fake-accounts-worker.js).
export const METHODS = ["open", "session", "close", "closeOthers", "sync", "removePerson", "circleCode", "world", "changesSince", "photo", "lookupCode", ...WRITES];
