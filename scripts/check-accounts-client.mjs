// src/lib/accounts-client/ is a copy of client/ in the accounts repo (the contract and the call helper). Don't edit
// the copy: change it there, then copy it here. With ACCOUNTS_REAL=<accounts checkout>, this fails if they differ.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "../src/lib/accounts-client");
const real = process.env.ACCOUNTS_REAL;
if (!real) {
  console.log("accounts client: skipped (set ACCOUNTS_REAL to an accounts checkout to compare the copy)");
  process.exit(0);
}
const theirs = join(real, "client");
const names = [...new Set([...readdirSync(here), ...readdirSync(theirs)])].sort();
const differ = names.filter((f) => {
  try { return readFileSync(join(here, f), "utf8") !== readFileSync(join(theirs, f), "utf8"); } catch { return true; }
});
if (differ.length) {
  console.error(`accounts client: src/lib/accounts-client/ doesn't match ${theirs}: ${differ.join(", ")}. Copy the folder over.`);
  process.exit(1);
}
console.log(`accounts client: matches ${theirs}`);
