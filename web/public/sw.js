// Bump when the offline checklist changes so returning readers receive the new page.
const CACHE = "firetrace-checklist-v4";
const PRECACHE = ["/lam-gi", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new Request(path, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }
  if (!PRECACHE.includes(url.pathname)) return;
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});

self.addEventListener("push", event => {
  let data;
  try { data = event.data.json(); } catch { return; }
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(data?.incident ?? "")) return;
  const body = data.kind === "revoked" ? "Đã thu hồi xác minh. Xem lại hồ sơ vụ việc."
    : data.kind === "verified" ? "Một vụ việc đã được xác minh có cháy. Xem hồ sơ để biết loại cháy."
    : "Có cập nhật hồ sơ trong địa bàn theo dõi.";
  event.waitUntil(self.registration.showNotification("FireTrace · Cập nhật địa bàn", {
    body, tag: "case-" + data.incident, icon: "/icon.svg", data: {incident: data.incident}
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const id = event.notification.data?.incident;
  if (/^[a-zA-Z0-9_-]{1,96}$/.test(id ?? "")) event.waitUntil(self.clients.openWindow("/vu-viec/" + id));
});
