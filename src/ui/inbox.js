// Archivos llegados con «Compartir» de Android. El trabajador de la app (sw.js) los deja en esta caja, y aquí se sacan y se borran.
const BOX = 'finanzas-recibido', KEEP = 24 * 3600 * 1000;
const kindOf = (type, name) => /^image\//.test(type) || /\.(jpe?g|png|webp|heic)$/i.test(name) ? 'photo' : type === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf' : /csv|excel|spreadsheet/.test(type) || /\.(csv|xlsx?|txt)$/i.test(name) ? 'table' : null;
const ORDER = ['photo', 'pdf', 'table'];

/** Lo que espera a que alguien lo abra. Lo de hace más de un día se borra. */
export async function waiting() {
  try {
    if (!('caches' in self) || !await caches.has(BOX)) return []; const box = await caches.open(BOX), list = [];
    for (const key of await box.keys()) { const at = Number(/(\d+)-\d+$/.exec(key.url)?.[1]), r = await box.match(key), name = decodeURIComponent(r.headers.get('x-name') ?? ''), kind = kindOf(r.headers.get('content-type') ?? '', name); if (!kind || !(Date.now() - at < KEEP)) await box.delete(key); else list.push({ key: key.url, kind, name }); }
    if (!list.length) await caches.delete(BOX); return list;
  } catch { return []; }
}
/** Saca los archivos y vacía la caja: a partir de aquí solo están en memoria. */
export async function take() {
  const list = await waiting(), box = list.length && await caches.open(BOX), out = []; for (const { key, kind, name } of list) { const r = await box.match(key); out.push({ kind, file: new File([await r.arrayBuffer()], name || 'archivo', { type: r.headers.get('content-type') ?? '' }) }); }
  await discard(); return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
export const discard = async () => { try { await caches.delete(BOX); } catch { /* no había nada */ } };
/** «1 recibo», «2 recibos» o «1 archivo». */
export const countOf = list => { const noun = list.every(x => x.kind === 'photo') ? 'recibo' : 'archivo'; return `${list.length} ${noun}${list.length === 1 ? '' : 's'}`; };
