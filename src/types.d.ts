// Types for `npm run typecheck` (tsconfig.json). The Worker runs with the nodejs_als compatibility flag, which gives
// it this one Node module; the full Node types would clash with the Workers types.
declare module "node:async_hooks" {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, fn: () => R): R;
    getStore(): T | undefined;
  }
}
