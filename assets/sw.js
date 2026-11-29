// Service worker SPOG Order (GitHub Pages).
// - Halaman (index.html): network-first, supaya versi terbaru selalu dipakai;
//   salinan cache hanya dipakai saat offline.
// - Ikon & manifest: cache-first.
// - Permintaan API (script.google.com) dan semua request lintas origin / non-GET
//   TIDAK disentuh, jadi data order tidak pernah diambil dari cache.
// __BUILD_ID__ diganti tools/build-pages.js tiap build -> cache lama dibuang.
'use strict';

var CACHE = 'spog-__BUILD_ID__';
var SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon.ico', 'icons/icon.svg'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('spog-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  var isPage = req.mode === 'navigate' || /\/(index\.html)?$/.test(url.pathname);
  if (isPage) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./', copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./');
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res && res.ok && /\/(icons\/|manifest\.webmanifest$)/.test(url.pathname)) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});
