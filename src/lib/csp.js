// The content security policy every page gets (src/worker.js). It is the backstop if a name or note ever slips
// through as markup: the browser runs no script that isn't one of Hints' own files, so injected markup can't run code
// or send a token anywhere. Pages may load:
//   scripts  Hints' own files, plus Cloudflare's human check (Turnstile) when sign-up asks for it. No inline scripts or
//            inline handlers (onerror="..."): pictures that fail use data-gone (public/js/core.js).
//   styles   Hints' own, plus inline style attributes (avatar colors, progress bars).
//   pictures anywhere over https (photos found for a wish come from shops), plus data: and blob: (photos being added).
//   requests Hints' own API only.
// A browser that blocks something tells the app, which sends it to the problem inbox (Settings > Inbox).
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
