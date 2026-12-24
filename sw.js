// Guarda solo el código de la app, nunca respuestas de Google. Con red usa siempre la versión publicada.
const CACHE = 'finanzas-app-3';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'assets/icon.svg', 'assets/icon-192.png', 'assets/fredoka-latin-wght-normal.woff2', 'src/app.js', 'src/auth/google.js', 'src/config.js', 'src/data/errors.js', 'src/data/google-api.js', 'src/data/memory.js', 'src/data/provider.js', 'src/data/records.js', 'src/data/schema.js', 'src/data/sheets.js', 'src/domain/closing.js', 'src/domain/dates.js', 'src/domain/forecast.js', 'src/domain/ledger.js', 'src/domain/model.js', 'src/domain/money.js', 'src/domain/periods.js', 'src/domain/recurrence.js', 'src/import/broker.js', 'src/import/classify.js', 'src/import/csv.js', 'src/import/layouts.js', 'src/import/match.js', 'src/import/pdf.js', 'src/import/read.js', 'src/import/receipt.js', 'src/import/statement.js', 'src/import/table.js', 'src/import/values.js', 'src/import/xlsx.js', 'src/ui/chart.js', 'src/ui/common.js', 'src/ui/drawings.js', 'src/ui/forms.js', 'src/ui/html.js', 'src/ui/import.js', 'src/ui/month.js', 'src/ui/pager.js', 'src/ui/plan.js', 'src/ui/scan.js', 'src/ui/screen.js', 'src/ui/theme.js', 'src/ui/views.js', 'src/ui/water.js', 'src/usecases/closing.js', 'src/usecases/importing.js', 'src/usecases/movements.js', 'src/usecases/planning.js', 'src/usecases/reserves.js'];
// Las bibliotecas pesan mucho y casi nunca se usan: se guardan la primera vez que hacen falta. Su carpeta lleva la versión, así que no cambian.
const LIBRARY = 'finanzas-lib-1', VENDOR = new URL('vendor/', self.registration.scope).href;
const KNOWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^finanzas-(app|lib)-/.test(k) && k !== CACHE && k !== LIBRARY).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0]; if (e.request.method !== 'GET') return;
  if (url.startsWith(VENDOR)) { e.respondWith(caches.open(LIBRARY).then(async c => (await c.match(url)) || fetch(e.request).then(r => { if (r.ok) e.waitUntil(c.put(url, r.clone())); return r; }))); return; }
  if (!KNOWN.has(url)) return;
  e.respondWith(fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' })).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url, copy))); } return r; }).catch(async () => (await caches.match(url)) || Response.error()));
});
