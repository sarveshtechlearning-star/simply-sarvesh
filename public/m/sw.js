// Shows the phone notifications. It stores nothing and never touches page loads.
self.addEventListener("push", event => {
  const m = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(m.title || "Simply Sarvesh", {
    body: m.body, tag: m.tag, renotify: !!m.tag, icon: "/m/icon-192.png", vibrate: [250, 120, 250], data: { url: m.url || "/m/" },
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    // An open app moves to the check-in that is due by itself, so it is only
    // brought forward: reloading it could lose something half typed.
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = open.find(c => new URL(c.url).pathname.startsWith("/m/"));
    return app ? app.focus() : self.clients.openWindow(event.notification.data.url);
  })());
});
