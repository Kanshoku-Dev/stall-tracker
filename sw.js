/*
 * sw.js — 離線快取（cache-first）
 * 更新程式時請把 CACHE 版本號加 1，舊快取會在 activate 時刪除。
 * 只快取同網域的 GET；POST 與其他網域（Supabase 雲端同步）完全不經過這裡。
 */
const CACHE = 'stall-tracker-v7.1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './pricing.js',
  './inventory.js',
  './data.js',
  './storage.js',
  './sync-config.js',
  './sync.js',
  './js/util.js',
  './js/sell.js',
  './js/summary.js',
  './js/orders.js',
  './js/products.js',
  './js/sessions.js',
  './js/settings.js',
  './js/lock.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './img/mirror.jpg',
  './img/mirror-style-1.jpg',
  './img/mirror-style-2.jpg',
  './img/mirror-style-3.jpg',
  './img/mirror-style-4.jpg',
  './img/mirror-style-5.jpg',
  './img/mirror-style-6.jpg',
  './img/mirror-style-7.jpg',
  './img/mirror-style-8.jpg',
  './img/fan.jpg',
  './img/fan-style-1.jpg',
  './img/fan-style-2.jpg',
  './img/fan-style-3.jpg',
  './img/fan-style-4.jpg',
  './img/fan-style-5.jpg',
  './img/fan-style-6.jpg',
  './img/fan-style-7.jpg',
  './img/fan-style-8.jpg',
  './img/postcard-1.jpg',
  './img/postcard-2.jpg',
  './img/postcard-style-1.jpg',
  './img/postcard-style-2.jpg',
  './img/badge.jpg',
  './img/badge-o-1.jpg',
  './img/badge-o-2.jpg',
  './img/badge-o-3.jpg',
  './img/badge-o-4.jpg',
  './img/badge-o-5.jpg',
  './img/badge-o-6.jpg',
  './img/badge-o-7.jpg',
  './img/badge-o-8.jpg',
  './img/badge-x-1.jpg',
  './img/badge-x-2.jpg',
  './img/badge-x-3.jpg',
  './img/badge-x-4.jpg',
  './img/badge-x-5.jpg',
  './img/badge-x-6.jpg',
  './img/badge-x-7.jpg',
  './img/badge-x-8.jpg',
  './img/badge-set-o.jpg',
  './img/badge-set-x.jpg',
  './img/sticker.jpg',
  './img/sticker-o-1.jpg',
  './img/sticker-o-2.jpg',
  './img/sticker-o-3.jpg',
  './img/sticker-o-4.jpg',
  './img/sticker-o-5.jpg',
  './img/sticker-o-6.jpg',
  './img/sticker-o-7.jpg',
  './img/sticker-o-8.jpg',
  './img/sticker-x-1.jpg',
  './img/sticker-x-2.jpg',
  './img/sticker-x-3.jpg',
  './img/sticker-x-4.jpg',
  './img/sticker-x-5.jpg',
  './img/sticker-x-6.jpg',
  './img/sticker-x-7.jpg',
  './img/sticker-x-8.jpg',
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
  // 只處理同網域的 GET。雲端同步（supabase.co）的請求一律不攔截、不快取，直接走網路。
  if (url.origin !== self.location.origin || /(^|\.)supabase\.(co|in|net)$/.test(url.hostname)) return;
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
