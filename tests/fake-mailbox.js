// Imitación mínima de Google Apps Script y de Telegram para probar buzon/codigo.js. Solo para pruebas.
import vm from 'node:vm'; import { createHash } from 'node:crypto'; import { readFile } from 'node:fs/promises';
import { makeScript } from '../src/note/script.js';

export const KEY = 'k'.repeat(40), URL_ = 'https://script.google.com/macros/s/AAAAAAAAAAAAAAAAAAAAAAAA/exec', TOKEN = `123456:${'x'.repeat(35)}`;
export const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
/** code: otro código ya preparado, por ejemplo el que copia la app. */
export async function mailbox({ telegram = true, code } = {}) {
  const store = new Map(), sent = [], clock = { now: Date.now() }; code ??= await makeScript({ key: KEY, telegram, read });
  class Now extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } }
  const output = kind => text => ({ kind, text, setMimeType() { return this; } });
  const context = vm.createContext({
    Date: Now, PropertiesService: { getScriptProperties: () => ({ getProperty: k => store.get(k) ?? null, setProperty: (k, v) => { if (String(v).length > 9000) throw new Error('Valor demasiado largo'); store.set(k, String(v)); }, deleteProperty: k => store.delete(k), getKeys: () => [...store.keys()], getProperties: () => Object.fromEntries(store) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: { JSON: 'json' }, createTextOutput: output('content') }, HtmlService: { createHtmlOutput: output('html') },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: (_, t) => [...createHash('sha256').update(t).digest()].map(b => b > 127 ? b - 256 : b), formatDate: d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d.getTime())) },
    UrlFetchApp: { fetch: (url, { payload }) => { const [, token, method] = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url), data = JSON.parse(payload); sent.push({ method, ...data }); const ok = token === TOKEN; return { getContentText: () => JSON.stringify(ok ? { ok, result: method === 'getMe' ? { username: 'ejemplo_bot' } : true } : { ok: false }) }; } }
  });
  vm.runInContext(code, context);
  const post = (body, parameter = {}) => context.doPost({ parameter, postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
  return { store, sent, clock, code, post, ask: body => JSON.parse(post(body).text), master: (what, data) => JSON.parse(post({ key: KEY, do: what, ...data }).text) };
}
/** Un chat con el bot ya puesto. */
export function chatOf(box, id = 77) {
  const { secret } = JSON.parse(box.store.get('bot')); let update = Math.floor(Math.random() * 1e6), message = 0; const at = () => Math.floor(box.clock.now / 1000), deliver = body => { const r = box.post({ update_id: ++update, ...body }, { t: secret }); return { r, said: box.sent.splice(0) }; }, base = n => ({ message_id: n, date: at(), chat: { id, type: 'private' }, from: { id } });
  return { deliver, again: body => box.post({ update_id: update, ...body }, { t: secret }), say: text => ({ n: ++message, ...deliver({ message: { ...base(message), text } }) }), edit: (n, text) => deliver({ edited_message: { ...base(n), date: at() - 5, edit_date: at(), text } }), voice: () => deliver({ message: { ...base(++message), voice: {} } }), press: (data, text = 'Apuntado: algo') => deliver({ callback_query: { id: 'q', from: { id }, data, message: { message_id: 9, chat: { id, type: 'private' }, text } } }) };
}
