// A stand-in for the shared Accounts service (the accounts repo), with the same RPC methods and answers Hints
// uses (src/accounts.js), kept in memory. The test harnesses bind it as ACCOUNTS. To run Hints' tests against the
// real Accounts Worker instead, set ACCOUNTS_REAL to a checkout of the accounts repo (test/worker-harness.mjs).
/** @typedef {import("../src/lib/accounts-client/accounts").HintsDoor} HintsDoor */
// Answers typed like the real ones (`ok` stays the literal true or false).
/** @template T @param {T} fields @returns {{ ok: true } & T} */
const yes = (fields) => ({ ok: /** @type {const} */ (true), ...fields });
/** @param {number} status @param {string} error @returns {import("../src/lib/accounts-client/accounts").Fail} */
const no = (status, error) => ({ ok: false, status, error });

/** @implements {HintsDoor} */
export class FakeAccounts {
  constructor() {
    this.people = new Map(); // id -> person from sync
    this.sessions = new Map(); // token -> { id, personId }
    this.calls = []; // [method, ...args] for tests that check what Hints sent
    this.down = false; // true: every call fails, like Accounts being unreachable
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
  async open(personId, app, label) {
    this.#log("open", [personId, app, label]);
    const p = this.people.get(personId);
    if (!p) return no(404, "Unknown person.");
    if (p.managedBy) return no(403, "Looked after.");
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    const id = `s${this.sessions.size + 1}x${token.slice(0, 8)}`;
    this.sessions.set(token, { id, personId });
    return yes({ sessionId: id, cookie: this.#cookie(token), personId, name: p.name });
  }
  async session(cookieHeader) {
    this.#log("session", [cookieHeader]);
    const s = this.sessions.get(this.#token(cookieHeader));
    const p = s && this.people.get(s.personId);
    const person = p && { id: p.id, name: p.name, lastName: p.lastName || null, homeId: p.homeId || null, photo: null, hasEmail: false };
    return yes({ session: person ? { sessionId: s.id, refresh: null, joined: true, person } : null });
  }
  async close({ sessionId, cookieHeader } = /** @type {any} */ ({})) {
    this.#log("close", [{ sessionId, cookieHeader }]);
    for (const [t, s] of this.sessions) if (s.id === sessionId) this.sessions.delete(t);
    this.sessions.delete(this.#token(cookieHeader));
    return yes({ cookie: this.#cookie("", 0) });
  }
  async closeOthers(personId, keep) {
    this.#log("closeOthers", [personId, keep]);
    let n = 0;
    for (const [t, s] of this.sessions) if (s.personId === personId && s.id !== keep) { this.sessions.delete(t); n++; }
    return yes({ signedOut: n });
  }
  async sync(snapshot, opts = {}) {
    this.#log("sync", [snapshot, opts]);
    if (opts.full) this.people.clear();
    for (const p of snapshot.people || []) this.people.set(p.id, p);
    return yes({});
  }
  async removePerson(id) {
    this.#log("removePerson", [id]);
    this.people.delete(id);
    for (const [t, s] of this.sessions) if (s.personId === id) this.sessions.delete(t);
    return yes({});
  }
  // Hints doesn't call these yet (the adopt flip, phase B6); here so the stand-in has every method of the door.
  async adopt(opts = {}) {
    this.#log("adopt", [opts]);
    return no(501, "Not in the stand-in.");
  }
  async unadopt(opts = {}) {
    this.#log("unadopt", [opts]);
    return no(501, "Not in the stand-in.");
  }
}
