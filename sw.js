/**
 * Lightweight Service Worker for GitHub Pages offline support and fast repeat loads.
 * Uses relative paths so it works identically on root domains and project subpaths.
 */

const CACHE_NAME = 'ptl-static-v2.2.6';

const PRECACHE_URLS = [
    './',
    './index.html',
    './manifest.webmanifest',
    './assets/css/theme.css?v=1.0.0',
    './assets/css/styles.css?v=2.2.0',
    './assets/js/app.js?v=2.2.0',
    './assets/js/api.js',
    './assets/js/localBackend.js',
    './assets/js/utils.js',
    './assets/js/charts.js',
    './assets/js/modals.js',
    './assets/js/views.js',
    './assets/img/logo.png',
    './assets/img/favicon.png?v=1',
    './assets/img/apple-touch-icon.png?v=1',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE_URLS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // Cache-first for static image assets; network-first for HTML/CSS/JS so GitHub Pages updates apply immediately.
    const isImage = url.pathname.endsWith('.png') || url.pathname.endsWith('.jpg') || url.pathname.endsWith('.svg');

    if (isImage) {
        event.respondWith(
            caches.match(req).then((cached) => {
                if (cached) return cached;
                return fetch(req).then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                });
            })
        );
        return;
    }

    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return res;
            })
            .catch(() =>
                caches.match(req).then((cached) => {
                    if (cached) return cached;
                    if (req.mode === 'navigate') {
                        return caches.match('./index.html');
                    }
                    return Response.error();
                })
            )
    );
});
