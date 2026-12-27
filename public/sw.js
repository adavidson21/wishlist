// Network first so updates show up right away; cached copy only if offline.
// API calls are never cached here (the page keeps its own last-loaded copy for offline viewing).
const CACHE = "wishlist-v104";
const SHELL = ["/", "/app.css", "/css/base.css", "/css/lists.css", "/css/forms.css", "/css/settings.css", "/css/profile.css", "/css/shell.css", "/css/budget.css", "/css/welcome.css", "/css/desktop.css", "/css/motion.css", "/css/activity.css", "/css/todo.css", "/js/app.js", "/js/base.js", "/js/view.js", "/js/core.js", "/js/welcome.js", "/js/my-list.js", "/js/add.js", "/js/add-card.js", "/js/words.js", "/js/circles.js", "/js/person.js",
  "/js/budget.js", "/js/sharing.js", "/js/profile.js", "/js/settings.js", "/js/holidays.js", "/js/start.js", "/manifest.webmanifest", "/icons/icon.svg", "/icons/icon-192.png", "/xlsx.js", "/giftcards.js", "/qr.js", "/brand/tokens.css", "/brand/fonts/figtree-latin-wght-normal.woff2", "/brand/fonts/inter-tight-latin-wght-normal.woff2", "/theme.js", "/boot.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("wishlist-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/share" && url.origin === self.location.origin) return e.respondWith(takeShare(e.request));
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("/")))
  );
});

// Android's Share menu (share_target in the manifest) posts here: a link, words, or a picture such as a screenshot. The
// picture never leaves the phone at this step: it waits in its own cache for the page, which opens the add card with it
// (openPendingShare in js/core.js). Without this worker the server answers instead (src/worker.js), with no picture.
async function takeShare(request) {
  const to = new URL("/", self.location.origin);
  try {
    const form = await request.formData();
    for (const k of ["share_title", "share_text", "share_url"]) { const v = form.get(k); if (typeof v === "string" && v) to.searchParams.set(k, v.slice(0, 2000)); }
    const photo = form.get("share_photo");
    if (photo && typeof photo !== "string" && photo.size) {
      await (await caches.open("hints-share")).put("/shared-photo", new Response(photo, { headers: { "content-type": photo.type || "image/jpeg" } }));
      to.searchParams.set("share_photo", "1");
    }
  } catch {}
  return Response.redirect(to.href, 303);
}

// Notifications (sent by src/push.js): { title, body, url, tag, badge? }. Tapping one opens that screen in the app.
// badge: how many new wishes, shown on the home screen icon where the phone supports it.
// The small status bar icon (badge.png) is a white H on transparent, since Android draws it as a silhouette.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  const count = typeof d.badge === "number" && "setAppBadge" in self.navigator
    ? (d.badge > 0 ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge()).catch(() => {})
    : null;
  e.waitUntil(Promise.all([count, self.registration.showNotification(d.title || "Hints", {
    body: d.body || "",
    tag: d.tag || undefined,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge.png",
    data: { url: d.url || "/" },
  })]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) return win.navigate(url).then((w) => (w || win).focus()).catch(() => win.focus());
    return self.clients.openWindow(url);
  }));
});
