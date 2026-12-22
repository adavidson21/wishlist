// FakeAccounts (test/fake-accounts.js) as a Worker, for test/worker-harness.mjs: Hints reaches it through a real
// service binding, the way it reaches the Accounts service in production.
import { WorkerEntrypoint } from "cloudflare:workers";
import { FakeAccounts } from "./fake-accounts.js";

const store = new FakeAccounts();

class FakeAccountsDoor extends WorkerEntrypoint {
  async fetch() { return Response.json(store.calls.map((c) => c[0])); }
  open(...a) { return store.open(...a); }
  session(...a) { return store.session(...a); }
  close(...a) { return store.close(...a); }
  closeOthers(...a) { return store.closeOthers(...a); }
  sync(...a) { return store.sync(...a); }
  removePerson(...a) { return store.removePerson(...a); }
}
export default FakeAccountsDoor;
// Hints binds to its own door (wrangler.jsonc "entrypoint"); the stand-in has the same one.
export class Hints extends FakeAccountsDoor {}
