// The one way an app calls its Accounts door. Copy this folder (client/) into the app; don't edit the copy.
// Never throws: a problem in Accounts must never break the app. Gives up after 3 seconds and answers null, so the
// app falls back to whatever it does when Accounts is off. Server errors (status 500+) are logged.
const TIMEOUT_MS = 3000;
/** @type {typeof import("./accounts").callAccounts} */
export async function callAccounts(door, method, ...args) {
  if (!door) return null;
  let timer;
  try {
    return await Promise.race([
      /** @type {any} */ (door)[method](...args),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error("Accounts timed out")), TIMEOUT_MS); }),
    ]).then((r) => {
      if (r && r.ok === false && r.status >= 500) console.error("accounts", String(method), r.error);
      return r;
    });
  } catch (err) {
    console.error("accounts", String(method), err?.message || err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

