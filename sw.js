// Boone Lineups service worker: lets the installed app open without a connection.
// The app itself is always fetched fresh when online (network first), so updates show immediately;
// the saved copy is only used offline. Data requests (Sleeper, FantasyPros, the Worker) aren't touched.
// The live app (…/fantasyfootball/) and the test copy (…/fantasyfootball/staging/) share a site: each keeps its own
// offline copy, and the live worker leaves the test copy's pages to the test copy's own worker.
const STAGING = /\/staging\/$/.test(self.registration.scope), TAG = STAGING ? "-staging" : "";
const CACHE = "boone-shell-v3" + TAG, NESTED = self.registration.scope + "staging/";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
  "./css/app.css", "./js/core.js", "./js/lineup.js", "./js/values.js", "./js/trades.js", "./js/sync.js", "./js/rankings.js", "./js/weather.js", "./js/freeagents.js", "./js/power.js", "./js/history.js", "./js/reminders.js", "./js/app.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // Old copies of this app only: the other copy's cache isn't touched
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.endsWith("-staging") === STAGING).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return; // only the app's own files
  if (!STAGING && url.href.startsWith(NESTED)) return; // the test copy's files
  // "no-cache": always ask the site whether a file changed, so the browser's own 10-minute cache can't serve an old version
  e.respondWith(
    fetch(req.mode === "navigate" ? req.url : req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok && (req.mode === "navigate" || SHELL.some((p) => url.pathname.endsWith(p.slice(1)) && p !== "./"))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req.mode === "navigate" ? "./index.html" : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req.mode === "navigate" ? "./index.html" : req).then((r) => r || caches.match("./index.html")))
  );
});

// Reminders from the Worker (see worker/src/reminders.js): show them, and open the app when one is tapped
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Boone Lineups", {
    body: d.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: d.tag, data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if ("focus" in w) return (w.navigate ? w.navigate(url) : Promise.resolve()).then(() => w.focus());
    return self.clients.openWindow(url);
  }));
});
