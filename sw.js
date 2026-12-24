/* Primetime Service Worker: App offline verfügbar machen */
const CACHE = 'primetime-v11';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest', 'vendor/supabase-2.120.1.js',
  'fonts/plus-jakarta-sans-latin-wght-normal.woff2', 'fonts/plus-jakarta-sans-latin-ext-wght-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/badge-96.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || caches.match('index.html'))));
});
/* Push-Benachrichtigung vom Server anzeigen */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Primetime', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: d.tag || undefined, renotify: !!d.tag && d.renotify !== false, data: d
  }));
});
/* Antippen: App öffnen und den Termin zeigen */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {};
  const url = new URL(d.ev ? `./?ev=${encodeURIComponent(d.ev)}&d=${encodeURIComponent(d.d || '')}` : d.tab ? './#' + d.tab : './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    if (c) { if (d.ev) c.postMessage({ev: d.ev, d: d.d}); else if (d.tab) c.postMessage({tab: d.tab}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
/* App meldet „Neues“ geöffnet: alle Mitteilungen und die Zahl am Symbol entfernen */
self.addEventListener('message', e => {
  if (!e.data || !e.data.clear) return;
  e.waitUntil(self.registration.getNotifications().then(ns => ns.forEach(n => n.close()))
    .catch(() => {}));
});
