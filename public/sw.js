// Shows Amidly push notifications and opens the page they point to.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  event.waitUntil(self.registration.showNotification(d.title || "Amidly", { body: d.body || "", icon: "/icon.svg", tag: d.tag || undefined, data: { link: d.link || "/home" } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.link || "/home", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
    const open = all.find((c) => "navigate" in c);
    return open ? open.navigate(url.href).then((c) => c && c.focus()) : self.clients.openWindow(url.href);
  }));
});
