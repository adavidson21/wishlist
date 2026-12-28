// npm run refresh-staging: replaces staging's data with a fresh, safe copy of the live data, so staging and PR
// previews show the real app instead of an empty one. Also Actions > refresh staging > Run workflow
// (.github/workflows/refresh-staging.yml). The live database is only read (one export). Steps:
//   1. Export the live database, load it into memory, and run the migrations it doesn't have yet.
//   2. makeSafe(): nobody but whoever runs Hints can sign in to the copy, no live link or circle code works on it,
//      and it has no push subscriptions, so it can't notify anyone.
//   3. Swap staging's tables for that copy in one import. If it fails, D1 puts staging back as it was.
// Your sign-in on staging survives: your devices there, your PIN there and your staging link are carried over.
//   --new-link  make a new sign-in link for you and print it (also happens when there isn't one yet).
//               Never on GitHub: the repo is public, so its logs are too.
// By hand it needs `npx wrangler login` once, and keeps the old staging data in backups/ (gitignored).
import { spawnSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const LIVE = "wishlist";
const STAGING = "wishlist-preview";
const STAGING_URL = "https://staging-wishlist-preview.alexis-davidson221.workers.dev";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MIGRATIONS = new URL("../migrations/", import.meta.url);

// D1 refuses a statement over 100 KB, so rows are grouped up to MAX_SQL and longer values (photos) go in as pieces.
const MAX_SQL = 80_000;
const MAX_VALUE = 20_000;
// The free plan allows 100,000 written rows a day for the whole Cloudflare account, live app included.
const MAX_WRITES = 40_000;

const pick = (len, alphabet) => Array.from({ length: len }, () => alphabet[randomInt(alphabet.length)]).join("");
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const newToken = () => pick(40, LETTERS);
const newCode = () => pick(6, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const name = (s) => `"${s.replaceAll('"', '""')}"`;

/** Loads a D1 export, with this checkout's newer migrations applied. @param {string} dump */
export function load(dump, { migrate = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec(dump);
  if (migrate) {
    const done = new Set(db.prepare("SELECT name FROM d1_migrations").all().map((r) => r.name));
    for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && !done.has(x)).sort()) {
      db.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
      db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(f);
    }
    db.exec("PRAGMA foreign_keys = OFF");
  }
  return db;
}

// Whoever runs Hints, the same way appOwner() in src/lib/owner.js finds them when OWNER_ID isn't set.
const ownerId = (db) => db.prepare("SELECT id FROM members WHERE managed_by IS NULL ORDER BY created_at, id LIMIT 1").get()?.id;

/**
 * Takes every live credential out of `db` (the copy) and carries your own sign-in over from `old` (staging now).
 * Returns a new sign-in token for the person who runs Hints, or null when their staging link was kept.
 * @param {DatabaseSync} db @param {DatabaseSync | null} old
 */
export function makeSafe(db, old, { newLink = false } = {}) {
  const me = ownerId(db);
  if (!me) throw new Error("Nobody in the live copy to sign in as.");
  const oldMe = old && tables(old).some((t) => t.name === "members")
    ? old.prepare("SELECT pin_hash, claim_hash FROM members WHERE id = ?").get(me) : null;
  const live = db.prepare("SELECT pin_hash, claim_hash FROM members WHERE id = ?").get(me);

  // Notifications, passkeys, half-finished sign-ins, counters and keys.
  for (const t of ["push_subs", "push_later", "passkeys", "passkey_challenges", "rate_limits"]) db.exec(`DELETE FROM ${t}`);
  db.exec("DELETE FROM app_keys WHERE name = 'vapid' OR name LIKE 'dash:%'");

  // Signed-in devices: each keeps its dates (the app shows who has signed in) under a token nobody has.
  const setToken = db.prepare("UPDATE devices SET token = ?, account_session = NULL WHERE token = ?");
  for (const d of db.prepare("SELECT token FROM devices").all()) setToken.run(newToken(), d.token);

  // PINs and personal links: still "set" as far as the app can tell, but nothing matches them. A share link is off.
  db.exec("UPDATE members SET share_token = NULL, add_key_hash = NULL, pin_cleared_at = NULL, pin_cleared_by = NULL");
  db.exec("UPDATE members SET claim_hash = 'staging:' || id WHERE claim_hash IS NOT NULL");
  db.exec("UPDATE members SET pin_hash = 'staging' WHERE managed_by IS NULL OR pin_hash IS NOT NULL");

  // Circle codes: new ones, so a live invite link does nothing on staging. The same ones from then on.
  const oldCode = old && tables(old).some((t) => t.name === "groups") ? old.prepare("SELECT join_code FROM groups WHERE id = ?") : null;
  const setCode = db.prepare("UPDATE groups SET join_code = ? WHERE id = ?");
  for (const g of db.prepare("SELECT id, join_code FROM groups").all()) {
    const had = oldCode?.get(g.id)?.join_code;
    setCode.run(had && had !== g.join_code ? had : newCode(), g.id);
  }

  // You: the PIN you had on staging, or your live one. A live PIN hashed with PIN_PEPPER can't be checked on
  // staging, so then you pick a new one (pin_cleared_at lets you even though you're signed in elsewhere).
  const pin = [oldMe?.pin_hash, live.pin_hash].find((h) => /^[0-9a-f]{64}$/.test(String(h || ""))) || null;
  const kept = !newLink && oldMe?.claim_hash && oldMe.claim_hash !== live.claim_hash ? oldMe.claim_hash : null;
  const token = kept ? null : newToken();
  db.prepare("UPDATE members SET pin_hash = ?, pin_cleared_at = ?, claim_hash = ?, claim_expires = NULL WHERE id = ?")
    .run(pin, pin ? null : new Date().toISOString(), kept || sha256(token), me);
  if (oldMe) {
    const add = db.prepare("INSERT OR IGNORE INTO devices (token, member_id, created_at, last_seen) VALUES (?, ?, ?, ?)");
    for (const d of old.prepare("SELECT token, created_at, last_seen FROM devices WHERE member_id = ?").all(me)) add.run(d.token, me, d.created_at, d.last_seen);
  }
  return token;
}

/** Tables, with the ones others point at first. @param {DatabaseSync} db @returns {{ name: string, sql: string }[]} */
function tables(db) {
  const all = /** @type {{ name: string, sql: string }[]} */ (/** @type {unknown} */ (db.prepare(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid").all()));
  const out = [];
  const seen = new Set();
  const visit = (t) => {
    if (!t || seen.has(t.name)) return;
    seen.add(t.name);
    for (const f of db.prepare(`PRAGMA foreign_key_list(${name(t.name)})`).all()) visit(all.find((x) => x.name === f.table));
    out.push(t);
  };
  all.forEach(visit);
  return out;
}

const literal = (v) => {
  if (v === null) return "NULL";
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString("hex")}'`;
  return typeof v === "string" ? `'${v.replaceAll("'", "''")}'` : String(v);
};
// Pieces of a long string, never splitting an emoji in two.
function pieces(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    let end = Math.min(i + MAX_VALUE, s.length);
    if (end < s.length && /[\uD800-\uDBFF]/.test(s[end - 1])) end--;
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * The SQL that swaps everything in `old` for everything in `db`, and about how many rows D1 will count as written.
 * @param {DatabaseSync} db @param {DatabaseSync | null} old
 */
export function swapSql(db, old) {
  const bad = db.prepare("PRAGMA foreign_key_check").all();
  if (bad.length) throw new Error(`The copy has ${bad.length} rows pointing at something missing (${[...new Set(bad.map((r) => r.table))].join(", ")}).`);
  const out = ["PRAGMA defer_foreign_keys = TRUE;"];
  let writes = 0;
  if (old) for (const t of tables(old).reverse()) out.push(`DROP TABLE IF EXISTS ${name(t.name)};`);
  const all = tables(db);
  for (const t of all) out.push(`${t.sql};`);
  for (const t of all) {
    const cols = db.prepare(`PRAGMA table_info(${name(t.name)})`).all();
    const keys = cols.filter((c) => c.pk).map((c) => String(c.name));
    const indexes = db.prepare(`PRAGMA index_list(${name(t.name)})`).all().length;
    const head = `INSERT INTO ${name(t.name)} (${cols.map((c) => name(String(c.name))).join(", ")}) VALUES\n`;
    let rows = [];
    let size = 0;
    const flush = () => { if (rows.length) out.push(`${head}${rows.join(",\n")};`); rows = []; size = 0; };
    const read = db.prepare(`SELECT * FROM ${name(t.name)}`);
    read.setReadBigInts(true);
    for (const row of read.all()) {
      const later = [];
      const values = cols.map((c) => {
        const v = row[String(c.name)];
        if (typeof v !== "string" || v.length <= MAX_VALUE || c.pk) return literal(v);
        const [first, ...rest] = pieces(v);
        for (const p of rest) later.push([String(c.name), p]);
        return literal(first);
      });
      const sql = `(${values.join(", ")})`;
      const bytes = Buffer.byteLength(sql);
      if (size + bytes > MAX_SQL) flush();
      rows.push(sql);
      size += bytes;
      writes += 1 + indexes;
      if (later.length) {
        flush();
        if (!keys.length) throw new Error(`${t.name} has a long value but no primary key.`);
        const where = keys.map((k) => `${name(k)} = ${literal(row[k])}`).join(" AND ");
        for (const [c, p] of later) { out.push(`UPDATE ${name(t.name)} SET ${name(c)} = ${name(c)} || ${literal(p)} WHERE ${where};`); writes++; }
      }
    }
    flush();
  }
  for (const i of db.prepare("SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger', 'view') AND sql IS NOT NULL ORDER BY rowid").all()) out.push(`${i.sql};`);
  return { sql: `${out.join("\n")}\n`, statements: out, writes };
}

// Runs wrangler without showing its output: an error can quote the data, and GitHub's logs are public.
function wrangler(what, ...args) {
  const run = spawnSync("npx", ["wrangler", ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, shell: process.platform === "win32" });
  if (run.status === 0) return run.stdout;
  if (!process.env.CI) console.error(`${run.stdout}\n${run.stderr}`.slice(-3000));
  throw new Error(`${what} didn't work.${process.env.CI ? " Run `npm run refresh-staging` on your computer to see why." : ""}`);
}

function main() {
  const ci = !!process.env.CI;
  const dir = mkdtempSync(join(tmpdir(), "hints-staging-"));
  try {
    const dbs = JSON.parse(wrangler("Looking up the databases", "d1", "list", "--json"));
    const id = (n) => dbs.find((d) => d.name === n)?.uuid;
    if (!id(LIVE) || !id(STAGING) || id(LIVE) === id(STAGING)) throw new Error(`Couldn't find a separate ${STAGING} database.`);

    // By name and with an empty config, so nothing in wrangler.jsonc can point STAGING at another database.
    const config = join(dir, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "refresh-staging", compatibility_date: "2025-09-01", d1_databases: [
      { binding: "LIVE", database_name: LIVE, database_id: id(LIVE) }, { binding: "STAGING", database_name: STAGING, database_id: id(STAGING) }] }));
    const dump = (n, file) => { wrangler(`Exporting ${n}`, "d1", "export", n, "--remote", "--skip-confirmation", "--output", file, "--config", config); return readFileSync(file, "utf8"); };

    const db = load(dump(LIVE, join(dir, "live.sql")), { migrate: true });
    let before = join(dir, "staging.sql");
    if (!ci) { mkdirSync(join(ROOT, "backups"), { recursive: true }); before = join(ROOT, "backups", `staging-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.sql`); }
    const old = load(dump(STAGING, before));

    const token = makeSafe(db, old, { newLink: !ci && process.argv.includes("--new-link") });
    const { sql, writes } = swapSql(db, old);
    console.log(`Copying about ${writes.toLocaleString("en-US")} rows (${Math.round(sql.length / 1024).toLocaleString("en-US")} KB).`);
    if (writes > MAX_WRITES) throw new Error(`That's over ${MAX_WRITES.toLocaleString("en-US")} rows, too much of the day's limit, which the live app shares. Nothing was changed.`);
    if (process.argv.includes("--dry-run")) return console.log("Dry run: staging wasn't changed.");
    const file = join(dir, "swap.sql");
    writeFileSync(file, sql);
    wrangler("Copying into staging", "d1", "execute", STAGING, "--remote", "--yes", "--file", file, "--config", config);

    console.log("Staging now has a fresh copy of the live data.");
    if (token && ci) console.log("You have no sign-in link for staging yet: run `npm run refresh-staging -- --new-link` on your computer to get one.");
    else if (token) console.log(`\nYour sign-in link for staging (keep it private, it works on every device and preview):\n${STAGING_URL}/?hi=${token}`);
    else console.log("Your staging sign-in link and devices still work.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { main(); } catch (err) { console.error(`${process.env.CI ? "::error::" : ""}${err.message}`); process.exit(1); }
}
