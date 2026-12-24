// The Accounts contract: what each app's door (src/worker.js) takes and answers. Apps copy this folder (client/) into
// their own repo and type their calls with it; Accounts' type check makes each door implement it, and
// test/contract.test.mjs checks every door has exactly these methods. Change it here first, then copy it to each app.

// Every method answers { ok: true, ...fields } or { ok: false, status, error } (status 4xx: show error to the person).
export type Fail = { ok: false; status: number; error: string; [extra: string]: unknown };
export type Answer<T = {}> = Promise<({ ok: true } & T) | Fail>;

export type Person = { id: string; name: string; lastName: string | null; homeId: string | null; photo: string | null; hasEmail: boolean };
// refresh: when set, send it as a Set-Cookie header (it pushes the expiry out). joined: they have joined this app.
export type Session = { sessionId: string; refresh: string | null; joined: boolean; person: Person };
// cookie: a Set-Cookie header value for ad_session.
export type Opened = { cookie: string; sessionId: string; personId: string; name: string };
export type Snapshot = { people: unknown[]; homes: unknown[]; circles: unknown[] };

// Hints, while it is where people and circles are changed: it signs people in itself and keeps Accounts up to date.
export interface HintsDoor {
  session(cookieHeader: string | null): Answer<{ session: Session | null }>;
  open(personId: string, app: "hints", label: string | null): Answer<Opened>;
  close(opts: { sessionId?: string | null; cookieHeader?: string | null }): Answer<{ cookie: string }>;
  closeOthers(personId: string, keepSessionId: string): Answer<{ signedOut: number }>;
  sync(snapshot: Snapshot, opts?: { full?: boolean }): Answer<{}>;
  removePerson(personId: string): Answer<{}>;
  adopt(opts?: { by?: string; pending?: unknown; photos?: unknown; circles?: unknown }): Answer<{}>;
  unadopt(opts?: { by?: string }): Answer<{}>;
}

// Any field a write takes; each module's comments (src/circles.js, homes.js, person.js) say which.
type Opts = Record<string, unknown>;
type Write = (cookieHeader: string, opts?: Opts) => Answer<Record<string, any>>;

// An app that signs people in through Accounts (Kitch and every app after it). Anything done as someone takes the
// request's Cookie header; Accounts works out who it is. A missing or expired session answers status 401.
export interface AppDoor {
  session(cookieHeader: string | null): Answer<{ session: Session | null }>;
  close(cookieHeader: string | null): Answer<{ cookie: string }>;
  closeOthers(cookieHeader: string, keepSessionId: string): Answer<{ signedOut: number }>;

  lookupCode(opts: { code: string; ip?: string }): Answer<Record<string, any>>;
  signInWithPin(opts: { code: string; personId: string; pin: string; ip?: string; label?: string }): Answer<Opened>;
  signInWithLink(opts: { token: string; pin?: string; ip?: string; label?: string }): Answer<Opened>;
  signUp(opts: { name: string; lastName?: string; pin?: string; ticket?: string; code?: string; ip?: string; label?: string }): Answer<Opened & { circleId?: string; pending?: boolean }>;
  joinApp(cookieHeader: string): Answer<{ joined: true }>;

  emailStart(opts: { email: string; ip?: string }, cookieHeader?: string): Answer<{ sent: boolean }>;
  emailVerify(opts: { email: string; code: string; ip?: string; label?: string }, cookieHeader?: string): Answer<Record<string, any>>;
  emailLink(opts: { ticket: string; code: string; personId: string; pin: string; ip?: string; label?: string }): Answer<Opened>;
  account(cookieHeader: string): Answer<{ email: string | null; passkeys: { id: string; label: string | null; createdAt: string; lastUsed: string | null }[] }>;

  passkeyRegisterStart(cookieHeader: string, opts: { origin: string }): Answer<{ options: any; id: string }>;
  passkeyRegisterFinish(cookieHeader: string, opts: { id: string; response: any; origin: string; label?: string }): Answer<{ saved: true }>;
  passkeyLoginStart(opts: { origin: string; ip?: string }): Answer<{ options: any; id: string }>;
  passkeyLoginFinish(opts: { id: string; response: any; origin: string; ip?: string; label?: string }): Answer<Opened>;
  passkeyRemove(cookieHeader: string, credId: string): Answer<{ removed: true }>;

  world(personId: string): Answer<Record<string, any>>;
  related(a: string, b: string): Answer<{ related: boolean }>;
  photo(kind: string, id: string): Answer<{ data: string; v: number }>;
  photoSet(cookieHeader: string, opts: { kind: string; id: string; data: string | null }): Answer<{ v: number }>;

  circleStart: Write; circleEdit: Write; circleCode: Write; circleCodeReset: Write; circleInvite: Write; circleJoin: Write;
  circleAskToJoin: Write; circleRequests: Write; circleAnswer: Write; circleAdd: Write; circleInvites: Write;
  circleInviteAnswer: Write; circleRemove: Write; circleLeave: Write; circleAdmin: Write; circleRequestCancel: Write;
  homeStart: Write; homeAsk: Write; homeAsks: Write; homeAnswer: Write; homeRename: Write; homePhoto: Write;
  homeLeave: Write; homeRemove: Write; homeCircle: Write; homeBuild: Write; homeAdd: Write; homeUninvite: Write;
  personEdit: Write; personPin: Write; personPinClear: Write; personLink: Write;
  managedAdd: Write; managedHandoff: Write; managedRelease: Write; managedRemove: Write;
}

// The safe way to call a door (client/client.js): never throws; null when Accounts is unreachable or slow.
export function callAccounts<D, M extends keyof D>(
  door: D | null | undefined, method: M,
  ...args: D[M] extends (...a: infer A) => any ? A : never
): Promise<(D[M] extends (...a: any[]) => infer R ? Awaited<R> : never) | null>;
