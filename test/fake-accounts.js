// A stand-in for the shared Accounts service (the accounts repo), with the same RPC methods and answers Hints
// uses (src/accounts.js), kept in memory. The test harnesses bind it as ACCOUNTS. To run Hints' tests against the
// real Accounts Worker instead, set ACCOUNTS_REAL to a checkout of the accounts repo (test/worker-harness.mjs).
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
    return { ok: true, session: p ? { sessionId: s.id, refresh: null, person: { id: p.id, name: p.name } } : null };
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
    if (opts.full) this.people.clear();
    for (const p of snapshot.people || []) this.people.set(p.id, p);
    return { ok: true };
  }
  async removePerson(id) {
    this.#log("removePerson", [id]);
    this.people.delete(id);
    for (const [t, s] of this.sessions) if (s.personId === id) this.sessions.delete(t);
    return { ok: true };
  }
}
