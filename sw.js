/*
 * sw.js — 離線快取（cache-first）
 * 更新程式時請把 CACHE 版本號加 1，舊快取會在 activate 時刪除。
 */
const CACHE = 'stall-tracker-v3';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './pricing.js',
  './inventory.js',
  './data.js',
  './js/util.js',
  './js/sell.js',
  './js/summary.js',
  './js/products.js',
  './js/sessions.js',
  './js/settings.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './img/mirror.jpg',
  './img/fan.jpg',
  './img/postcard-1.jpg',
  './img/postcard-2.jpg',
  './img/badge.jpg',
  './img/sticker.jpg',
  './img/collab-waffle.jpg',
  './img/free-acquaint.jpg',
  './img/free-sticker.jpg',
  './img/free-globe.jpg',
  './img/free-exchange.jpg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf('stall-tracker-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(event.request).catch(function () {
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
