// Copia de los datos en este dispositivo, para abrir la app sin esperar a Google. No va cifrada y nunca lleva el permiso de Google.
// Está en IndexedDB y no en la caché del navegador, que otra página de la misma dirección puede vaciar entera.
const NAME = 'finanzas-copia', STORE = 'copia', KEY = 'actual', OFF = 'finanzas.sin-copia';

const done = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ko(r.error ?? new Error('Copia ocupada')); });
const open = () => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); return done(r); };
// De uno en uno: si se borra mientras se guarda, queda borrada.
let last = Promise.resolve();
const use = (mode, fn) => last = last.catch(() => {}).then(async () => { const db = await open(); try { return await done(fn(db.transaction(STORE, mode).objectStore(STORE))); } finally { db.close(); } });

/** Si la persona quiere que este dispositivo guarde la copia. Sí, mientras no la quite. */
export const keeps = () => { try { return localStorage.getItem(OFF) === null; } catch { return false; } };
export function setKeeps(on) { try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, '1'); } catch { /* sin almacenamiento */ } }

/** La copia guardada, o null. Si el almacén no contesta, no se hace esperar a nadie. */
export const readCopy = () => Promise.race([use('readonly', s => s.get(KEY)).then(x => x ?? null, () => null), new Promise(ok => setTimeout(ok, 2000, null))]);
/** Sin espacio o sin almacén, la app sigue igual y la próxima vez pedirá entrar. */
export const writeCopy = copy => use('readwrite', s => s.put(copy, KEY)).catch(() => {});
export const eraseCopy = () => use('readwrite', s => s.clear()).catch(() => {});
