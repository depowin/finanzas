// Guarda solo el código de la app, nunca respuestas de Google. Con red usa siempre la versión publicada.
const CACHE = 'finanzas-app-2';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'assets/icon.svg', 'assets/icon-192.png', 'assets/fredoka-latin-wght-normal.woff2', 'src/app.js', 'src/auth/google.js', 'src/config.js', 'src/data/errors.js', 'src/data/google-api.js', 'src/data/memory.js', 'src/data/provider.js', 'src/data/records.js', 'src/data/schema.js', 'src/data/sheets.js', 'src/domain/closing.js', 'src/domain/dates.js', 'src/domain/forecast.js', 'src/domain/ledger.js', 'src/domain/model.js', 'src/domain/money.js', 'src/domain/periods.js', 'src/domain/recurrence.js', 'src/ui/chart.js', 'src/ui/common.js', 'src/ui/drawings.js', 'src/ui/forms.js', 'src/ui/html.js', 'src/ui/month.js', 'src/ui/pager.js', 'src/ui/plan.js', 'src/ui/screen.js', 'src/ui/theme.js', 'src/ui/views.js', 'src/ui/water.js', 'src/usecases/closing.js', 'src/usecases/movements.js', 'src/usecases/planning.js', 'src/usecases/reserves.js'];
const KNOWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('finanzas-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0]; if (e.request.method !== 'GET' || !KNOWN.has(url)) return;
  e.respondWith(fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' })).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url, copy))); } return r; }).catch(async () => (await caches.match(url)) || Response.error()));
});
