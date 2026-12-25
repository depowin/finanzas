// El buzón visto desde la app: dónde está, qué se le pide y qué significa lo que contesta. El código que atiende está en buzon/codigo.js.
import './box.js';
import { newId } from '../data/schema.js';
import { AppError, NetworkError } from '../data/errors.js';

/** Clave de la tabla Config: { key, url }. Quien puede leer el documento puede usar el buzón; url falta hasta terminar de crearlo. */
export const MAILBOX = 'buzon';
/** VERSION de buzon/codigo.js. Con uno anterior todo se registra igual, pero el bot no enseña la categoría ni la cuenta. */
export const LATEST = 2;
export function savedMailbox(config) { try { const b = JSON.parse(config[MAILBOX] ?? 'null'); return b?.key ? b : null; } catch { return null; } }
export function saveMailbox({ data }, value) {
  const old = data.configRows.find(r => r.key === MAILBOX); if (!value) return old ? [{ table: 'Config', op: 'delete', record: { id: old.id, version: old.version } }] : [];
  return [{ table: 'Config', op: old ? 'update' : 'create', record: { ...(old ?? { id: newId(), key: MAILBOX }), value: JSON.stringify(value) } }];
}
/** Dirección que da Google al implementar. */
export function mailboxUrl(text) {
  const url = text.trim(); if (/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+\/|macros\/(?:u\/\d+\/)?)s\/[\w-]{20,}\/exec$/.test(url)) return url.replace(/\/u\/\d+\//, '/');
  throw new AppError(/\/dev$/.test(url) ? 'Esa es la dirección de prueba. Copia la que acaba en «/exec».' : 'Pega la dirección que da Google al terminar. Empieza por https://script.google.com y acaba en /exec.', { at: 'url' });
}
const WHY = { key: 'El buzón no reconoce la clave. Copia otra vez el código, pégalo entero y crea una versión nueva.', full: 'El buzón está lleno.', token: 'Telegram no reconoce ese token. Cópialo entero del mensaje de BotFather.', webhook: 'Telegram no ha aceptado el buzón. Inténtalo otra vez.', busy: 'El buzón está ocupado. Inténtalo otra vez.', unknown: 'El código del buzón es de una versión anterior. Vuelve a copiarlo y crea una versión nueva.' };
export async function ask({ url, key }, what, data = {}) {
  let r; try { r = await globalThis.NoteBox.post(url, { ...data, do: what, key }); } catch (cause) { throw new NetworkError('No se puede llegar al buzón. Comprueba la conexión y que, al implementarlo, elegiste que tenga acceso cualquier usuario.', { cause }); }
  if (!r.ok) throw new AppError(WHY[r.why] ?? 'El buzón no ha podido hacerlo. Inténtalo otra vez.'); return r;
}
