/*
 * Permite abrir la app sin internet: guarda los ficheros del programa (nunca datos; esos van cifrados aparte).
 * Con conexión siempre se usa la última versión publicada; la copia guardada solo sale si la red falla o no contesta.
 */
'use strict';

const CACHE = 'cartera-app';
const FILES = ['./', 'css/styles.css', 'js/fifo.js', 'js/vault.js', 'js/csv.js', 'js/money.js', 'js/pdftext.js', 'js/gastos.js', 'js/evolution.js', 'js/plan.js', 'js/charts.js', 'js/demo.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const base = new URL('./', self.location).href;
const known = new Set(FILES.map((f) => new URL(f, base).href));
const WAIT = 5000; // la red que no contesta en este tiempo cuenta como caída
let offlineUntil = 0;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, base).href, { cache: 'no-cache' })))));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function answer(key) {
  const cache = await caches.open(CACHE), saved = await cache.match(key);
  // Si la página salió de la copia, el resto también: así no se mezclan ficheros de dos versiones
  if (saved && Date.now() < offlineUntil) return saved;
  const net = fetch(key, { cache: 'no-cache' }).then(async (r) => {
    if (r.ok) await cache.put(key, r.clone());
    return r;
  });
  if (!saved) return net;
  net.catch(() => {});
  try {
    const r = await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('sin respuesta')), WAIT))]);
    if (r.ok) return r;
  } catch (e) { /* sin conexión */ }
  offlineUntil = Date.now() + 10000;
  return saved;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url); url.search = ''; url.hash = '';
  const key = url.href === base + 'index.html' ? base : url.href;
  if (known.has(key)) e.respondWith(answer(key));
});
