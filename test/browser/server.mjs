// A local Hints for browser tests: the real API (src/wishlist.js) on the in-memory database from test/harness.mjs,
// plus the built app page (dist/, from npm run build: npm run test:browser builds first), on a free port. Nothing touches live data and nothing leaves the machine.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { routes } from "../../src/wishlist.js";
import { world } from "../harness.mjs";
import { CSP } from "../../src/lib/csp.js";

const PUBLIC = fileURLToPath(new URL("../../dist/", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
  ".webmanifest": "application/manifest+json", ".map": "application/json", ".woff2": "font/woff2", ".json": "application/json",
};

// Starts a server for a world built by `setup(w)`. Returns { url, w, close }.
// Pages get the real content security policy (src/lib/csp.js). Anything it blocks, the app reports to /api/report;
// close() then fails the test, so every browser test also checks the policy lets the app work.
export async function serve(setup = () => {}) {
  const w = world();
  await setup(w);
  const blocked = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/report" && req.method === "POST") {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const msg = String(JSON.parse(Buffer.concat(chunks).toString() || "{}").message || "");
        if (msg.startsWith("Blocked by the security policy")) blocked.push(msg);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end('{"ok":true}');
      }
      const handler = routes[url.pathname];
      if (!handler) { res.writeHead(404, { "content-type": "application/json" }); return res.end('{"error":"Not found."}'); }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const r = new Request(`https://hints.test${url.pathname}${url.search}`, {
        method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.9" }, body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      const out = await handler(r, w.env, { waitUntil() {} });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer()));
    }
    const path = normalize(url.pathname === "/" || url.pathname.startsWith("/join/") ? "/index.html" : url.pathname);
    try {
      const data = await readFile(join(PUBLIC, path));
      const type = TYPES[extname(path)] || "application/octet-stream";
      res.writeHead(200, { "content-type": type, ...(type.startsWith("text/html") ? { "content-security-policy": CSP } : {}) });
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}`, w, blocked, close: async () => {
    await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
    if (blocked.length) throw new Error(`The security policy blocked: ${[...new Set(blocked)].join("; ")}`);
  } };
}
