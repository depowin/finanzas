// Guarda solo el código de la app, nunca respuestas de Google. Con red usa siempre la versión publicada.
const CACHE = 'finanzas-app-27';
const FILES = ['./', 'privacidad.html', 'app.css', 'manifest.webmanifest', 'assets/icon.svg', 'assets/icon-192.png', 'assets/fredoka-latin-wght-normal.woff2', 'src/start.js', 'src/app.js', 'src/auth/google.js', 'src/config.js', 'src/data/device.js', 'src/data/drive-files.js', 'src/data/errors.js', 'src/data/google-api.js', 'src/data/memory.js', 'src/data/provider.js', 'src/data/records.js', 'src/data/schema.js', 'src/data/sheets.js', 'src/data/unseen.js', 'src/domain/accounts.js', 'src/domain/breakdown.js', 'src/domain/categories.js', 'src/domain/closing.js', 'src/domain/dates.js', 'src/domain/forecast.js', 'src/domain/history.js', 'src/domain/ledger.js', 'src/domain/model.js', 'src/domain/money.js', 'src/domain/periods.js', 'src/domain/recurrence.js', 'src/domain/salaries.js', 'src/domain/statements.js', 'src/domain/shares.js', 'src/domain/dues.js', 'src/import/broker.js', 'src/import/classify.js', 'src/import/csv.js', 'src/import/gathered.js', 'src/import/known.js', 'src/import/shops.js', 'src/import/layouts.js', 'src/import/match.js', 'src/import/pdf.js', 'src/import/photo.js', 'src/import/read.js', 'src/import/receipt.js', 'src/import/rows.js', 'src/import/said.js', 'src/import/spoken.js', 'src/import/statement.js', 'src/import/table.js', 'src/import/translate.js', 'src/import/values.js', 'src/import/xlsx.js', 'src/ui/accounts.js', 'src/ui/categories.js', 'src/ui/chart.js', 'src/ui/common.js', 'src/ui/drawings.js', 'src/ui/forms.js', 'src/ui/gathered.js', 'src/ui/html.js', 'src/ui/import.js', 'src/ui/inbox.js', 'src/ui/month.js', 'src/ui/pager.js', 'src/ui/picker.js', 'src/ui/pull.js', 'src/ui/plan.js', 'src/ui/reorder.js', 'src/ui/scan.js', 'src/ui/screen.js', 'src/ui/sorting.js', 'src/ui/statements.js', 'src/ui/split.js', 'src/ui/swipe.js', 'src/ui/theme.js', 'src/ui/views.js', 'src/ui/voice.js', 'src/ui/water.js', 'src/usecases/budget-list.js', 'src/usecases/categories.js', 'src/usecases/closing.js', 'src/usecases/first-salary.js', 'src/usecases/gathered.js', 'src/usecases/importing.js', 'src/usecases/misplaced.js', 'src/usecases/movements.js', 'src/usecases/planning.js', 'src/usecases/reserves.js', 'src/usecases/salaries.js', 'src/usecases/sorting.js', 'src/usecases/starting.js', 'src/usecases/statements.js', 'src/usecases/online.js', 'src/usecases/split.js', 'src/usecases/transfers.js', 'src/ui/dues.js', 'src/usecases/dues.js', 'src/note/box.js', 'src/note/mailbox.js', 'src/note/script.js', 'src/note/understand.js', 'src/ui/mailbox.js', 'src/ui/note.js', 'src/ui/noted.js', 'src/usecases/noted.js', 'src/usecases/notes.js'];
// Las bibliotecas pesan mucho y casi nunca se usan: se guardan la primera vez que hacen falta. Su carpeta lleva la versión, así que no cambian.
const LIBRARY = 'finanzas-lib-1', VENDOR = new URL('vendor/', self.registration.scope).href;
const KNOWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^finanzas-(app|lib)-/.test(k) && k !== CACHE && k !== LIBRARY).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Archivos llegados con «Compartir» de Android. Al abrirse la app todavía no hay sesión, así que esperan en esta caja hasta que se abren o se descartan (src/ui/inbox.js).
const BOX = 'finanzas-recibido', DUE = new URL('recibir', self.registration.scope).href, HEAVY = 25e6;
async function receive(request) {
  try {
    const files = (await request.formData()).getAll('files').filter(f => f instanceof File && f.size && f.size < HEAVY).slice(0, 10), box = files.length && await caches.open(BOX), at = Date.now();
    await Promise.all(files.map((f, i) => box.put(new URL(`recibido/${at}-${i}`, self.registration.scope).href, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(f.name) } }))));
  } catch { /* la app avisa de que no ha llegado nada */ }
  return Response.redirect('./#recibido', 303);
}
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0]; if (e.request.method === 'POST' && url === DUE) return e.respondWith(receive(e.request)); if (e.request.method !== 'GET') return;
  if (url.startsWith(VENDOR)) { e.respondWith(caches.open(LIBRARY).then(async c => (await c.match(url)) || fetch(e.request).then(r => { if (r.ok) e.waitUntil(c.put(url, r.clone())); return r; }))); return; }
  if (KNOWN.has(url)) e.respondWith(serve(e, url));
});
// Con mala cobertura no se espera a la red: pasado un momento se usa lo guardado, y durante unos segundos también para los demás archivos, para no mezclar versiones.
const PATIENCE = 2500; let slow = 0;
async function serve(e, url) {
  let kept; const stored = () => caches.match(url), net = fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' })).then(r => { if (r.ok) { const copy = r.clone(); kept = caches.open(CACHE).then(c => c.put(url, copy)); } return r; }).catch(() => null); e.waitUntil(net.then(() => kept));
  const old = Date.now() < slow && await stored(); if (old) return old;
  const first = await Promise.race([net, new Promise(ok => setTimeout(ok, PATIENCE, 'late'))]); if (first && first !== 'late') return first;
  if (first === 'late') slow = Date.now() + 10000; return (await stored()) || (await net) || Response.error();
}
// Lo apuntado con «Anotar» sin conexión sale hacia el buzón en cuanto la hay, aunque la app esté cerrada.
importScripts('src/note/box.js');
self.addEventListener('sync', e => { if (e.tag === 'notas') e.waitUntil(self.NoteBox.send()); });
