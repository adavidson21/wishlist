// FakeAccounts (test/fake-accounts.js) as a Worker, for test/worker-harness.mjs: Hints reaches it through a real
// service binding, the way it reaches the Accounts service in production.
import { WorkerEntrypoint } from "cloudflare:workers";
import { FakeAccounts, METHODS } from "./fake-accounts.js";

const store = new FakeAccounts();

class FakeAccountsWorker extends WorkerEntrypoint {
  async fetch() { return Response.json(store.calls.map((c) => c[0])); }
}
// Every RPC method the stand-in has, including the wave 3 ones (circles, households, world, changesSince, adopt).
for (const m of METHODS) FakeAccountsWorker.prototype[m] = function (...a) { return store[m](...a); };
export default FakeAccountsWorker;
