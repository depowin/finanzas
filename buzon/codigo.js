// Buzón de Remanso. Guarda lo que se anota desde los móviles hasta que alguien abre la app, que lo pasa a las cuentas y lo borra de aquí.
// Se pega en un proyecto propio de Google Apps Script. No tiene acceso a vuestro documento, a Drive ni al correo.
// La clave de abajo es solo vuestra: no enseñes ni compartas este código.
const CLAVE = '__CLAVE__', VERSION = 2, LLENO = 600, TURNO = 90000;

const cajon = PropertiesService.getScriptProperties();
const leer = nombre => { const t = cajon.getProperty(nombre); return t ? JSON.parse(t) : null; };
const guardar = (nombre, dato) => cajon.setProperty(nombre, JSON.stringify(dato));
const quitar = nombre => cajon.deleteProperty(nombre);
const todos = tipo => Object.entries(cajon.getProperties()).filter(([k]) => k.startsWith(tipo)).map(([k, t]) => ({ id: k.slice(tipo.length), ...JSON.parse(t) }));
const corto = (t, n) => typeof t === 'string' ? t.trim().slice(0, n) : '';

function doGet() { return ContentService.createTextOutput('Buzón de Remanso'); }
function doPost(e) {
  const turno = LockService.getScriptLock(); let dicho = { ok: false, why: 'busy' };
  // TELEGRAM
  if (e.parameter.t) { try { turno.waitLock(25000); alLlegar(e.parameter.t, JSON.parse(e.postData.contents)); } catch (x) { /* Telegram no necesita saberlo */ } finally { turno.releaseLock(); } return HtmlService.createHtmlOutput('ok'); }
  // FIN TELEGRAM
  try { turno.waitLock(25000); dicho = e.postData.contents.length > 60000 ? { ok: false, why: 'long' } : atender(JSON.parse(e.postData.contents)); } catch (x) { dicho = { ok: false, why: 'error' }; } finally { turno.releaseLock(); }
  return ContentService.createTextOutput(JSON.stringify(dicho)).setMimeType(ContentService.MimeType.JSON);
}

/** Un móvil solo puede añadir. Leer, borrar y configurar exige la clave del buzón, que está en el documento de la familia. */
function atender(d) {
  if (d.key !== CLAVE) {
    const [id, secreto] = String(d.key || '').split('.'), movil = id && secreto && leer(`movil:${id}`);
    if (!movil || movil.secret !== secreto) return { ok: false, why: 'key' }; if (d.do !== 'note') return { ok: false, why: 'forbidden' }; return anotar(d.notes, movil.name);
  }
  switch (d.do) {
    case 'hello': return estado();
    case 'note': return anotar(d.notes, corto(d.name, 80));
    case 'take': {
      // Si dos personas abren la app a la vez, solo una registra las notas.
      const ahora = Date.now(), ocupado = leer('turno'); if (ocupado && ocupado.who !== d.who && ocupado.until > ahora) return { ok: true, busy: true, notes: [] };
      const notes = todos('nota:'); if (notes.length) guardar('turno', { who: String(d.who), until: ahora + TURNO }); return { ok: true, notes };
    }
    case 'drop': for (const { id, n } of d.notes) { const nota = leer(`nota:${id}`); if (nota && nota.n <= n) quitar(`nota:${id}`); } quitar('turno'); return { ok: true };
    case 'phone': if (!/^[a-z0-9]{15}$/.test(d.id) || !/^[a-z0-9]{30,60}$/.test(d.secret)) return { ok: false, why: 'error' }; guardar(`movil:${d.id}`, { secret: d.secret, name: corto(d.name, 80), at: Date.now() }); return estado();
    case 'forget': quitar(`movil:${d.id}`); quitar(`chat:${d.id}`); return estado();
    // TELEGRAM
    case 'bot': return ponerBot(d);
    case 'code': if (!/^[a-z0-9]{15,60}$/.test(d.code)) return { ok: false, why: 'error' }; todos('codigo:').filter(c => c.until < Date.now()).forEach(c => quitar(`codigo:${c.id}`)); guardar(`codigo:${d.code}`, { name: corto(d.name, 80), until: Date.now() + 3600000 }); return { ok: true };
    // FIN TELEGRAM
  }
  return { ok: false, why: 'unknown' };
}
function estado() {
  const quien = tipo => todos(tipo).map(({ id, name, at }) => ({ id, name, at })); let telegram = false, bot = null;
  // TELEGRAM
  telegram = true; bot = (leer('bot') || {}).name || null;
  // FIN TELEGRAM
  return { ok: true, version: VERSION, telegram, bot, phones: quien('movil:'), chats: quien('chat:'), waiting: todos('nota:').length };
}
function anotar(notas, quien) {
  if (!Array.isArray(notas) || notas.length > 100) return { ok: false, why: 'error' }; if (cajon.getKeys().length + notas.length > LLENO) return { ok: false, why: 'full' };
  notas.forEach(n => dejar(n, quien)); return { ok: true };
}
/** Guarda solo los datos conocidos. Repetir un envío no duplica: vale la corrección más nueva de cada nota. */
function dejar(n, quien) {
  if (!/^[a-z0-9]{15}$/.test(n.id) || !Number.isSafeInteger(n.n)) return false; const antes = leer(`nota:${n.id}`); if (antes && antes.n >= n.n) return false;
  const dicho = t => typeof t === 'string' ? corto(t, 80) : undefined, dia = t => /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
  guardar(`nota:${n.id}`, { n: n.n, at: corto(n.at, 30), day: dia(n.day), date: dia(n.date), text: corto(n.text, 300), kind: n.kind === 'income' ? 'income' : 'expense', amount: Number.isSafeInteger(n.amount) ? n.amount : null, description: corto(n.description, 120), merchant: corto(n.merchant, 120), refund: n.refund === true, cash: n.cash === true, account: dicho(n.account), category: dicho(n.category), edited: n.edited === true, void: n.void === true, by: quien }); return true;
}

// TELEGRAM
// «understand» es el mismo código con el que la app entiende lo dictado. La app lo añade al final al copiar este texto.
const euros = c => `${(c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`;
const pedir = (metodo, datos, token = leer('bot').token) => JSON.parse(UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: 'post', contentType: 'application/json', payload: JSON.stringify(datos), muteHttpExceptions: true }).getContentText());
const diaDe = segundos => Utilities.formatDate(new Date(segundos * 1000), 'Europe/Berlin', 'yyyy-MM-dd');
const huella = t => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t).map(b => (b & 255).toString(16).padStart(2, '0')).join('').slice(0, 15);

/** Sin token, quita el bot. */
function ponerBot({ token, url, secret }) {
  if (!token) { if (leer('bot')) pedir('deleteWebhook', { drop_pending_updates: true }); quitar('bot'); todos('chat:').forEach(c => quitar(`chat:${c.id}`)); return estado(); }
  if (!/^\d{5,}:[\w-]{30,}$/.test(token) || !/^[a-z0-9]{30,60}$/.test(secret) || !/^https:\/\/script\.google\.com\/[\w\-/.]+\/exec$/.test(url)) return { ok: false, why: 'token' };
  const yo = pedir('getMe', {}, token); if (!yo.ok) return { ok: false, why: 'token' };
  const puesto = pedir('setWebhook', { url: `${url}?t=${secret}`, allowed_updates: ['message', 'edited_message', 'callback_query'], drop_pending_updates: true, max_connections: 1 }, token); if (!puesto.ok) return { ok: false, why: 'webhook' };
  const antes = leer('bot'); if (antes && antes.name !== yo.result.username) todos('chat:').forEach(c => quitar(`chat:${c.id}`)); guardar('bot', { token, secret, name: yo.result.username }); return estado();
}
function alLlegar(secreto, aviso) {
  const bot = leer('bot'); if (!bot || bot.secret !== secreto) return;
  // Si Telegram repite un aviso, no se atiende dos veces.
  const vistos = leer('vistos') || []; if (vistos.includes(aviso.update_id)) return; guardar('vistos', [...vistos, aviso.update_id].slice(-40));
  if (aviso.callback_query) return deshacer(aviso.callback_query); const m = aviso.message || aviso.edited_message; if (!m || m.chat.type !== 'private') return;
  const chat = m.chat.id, decir = (text, id) => pedir('sendMessage', { chat_id: chat, text, ...(id ? { reply_markup: { inline_keyboard: [[{ text: 'Deshacer', callback_data: `deshacer:${id}` }]] } } : {}) }), inicio = /^\/start(?: ([a-z0-9]+))?$/.exec(m.text || '');
  if (inicio) {
    const codigo = inicio[1] && leer(`codigo:${inicio[1]}`); if (codigo && codigo.until > Date.now()) { guardar(`chat:${chat}`, { name: codigo.name, at: Date.now() }); quitar(`codigo:${inicio[1]}`); }
    return decir(leer(`chat:${chat}`) ? 'Listo. Escríbeme cuánto y en qué, por ejemplo «12,50 panadería». Si quieres, añade «categoría ocio» o «cuenta común»; si no, la categoría se decide sola. También puedes dictarlo con el micrófono del teclado. Si te equivocas, edita tu mensaje.' : 'Este bot es privado. Vincúlalo desde Remanso, en Configuración.');
  }
  // A quien no está vinculado no se le contesta.
  const quien = leer(`chat:${chat}`); if (!quien) return;
  if (!m.text) return decir(m.voice ? 'Todavía no entiendo las notas de voz. Usa el micrófono del teclado, que escribe lo que dices.' : 'Solo entiendo texto. Los recibos se mandan a Remanso con «Compartir».');
  const cambio = Boolean(aviso.edited_message), dia = diaDe(m.date), leido = understand(m.text, dia), pregunta = leer(`espera:${chat}`), seguir = !cambio && pregunta && leido.amount && !leido.description && Date.now() - pregunta.at < 3600000;
  const nota = seguir ? { ...pregunta.nota, amount: leido.amount, category: leido.category || pregunta.nota.category, ...(leido.account || leido.cash ? { account: leido.account, cash: leido.cash } : {}), edited: true } : { ...leido, id: huella(`${chat}:${m.message_id}`), n: cambio ? 1 + Math.max(1, m.edit_date - m.date) : 1, at: new Date(m.date * 1000).toISOString(), day: dia, date: leido.date || dia, text: m.text.slice(0, 300) };
  if (!nota.amount) { guardar(`espera:${chat}`, { nota, at: Date.now() }); return decir(leido.many ? 'Hay varios importes. ¿Cuál es el total? Responde solo con la cifra.' : '¿Cuánto ha sido? Responde solo con la cifra.'); }
  quitar(`espera:${chat}`); if (cajon.getKeys().length > LLENO) return decir('El buzón está lleno. Abre Remanso para pasar lo que hay a las cuentas.');
  if (!dejar(nota, quien.name)) return decir('Eso ya estaba deshecho. Mándalo otra vez en un mensaje nuevo.');
  const que = nota.description ? `, ${nota.description}${nota.merchant && nota.merchant !== nota.description ? ` en ${nota.merchant}` : ''}` : '', cuando = nota.date === dia ? 'hoy' : `el ${nota.date.split('-').reverse().join('.')}`, mas = [nota.category && ` Categoría: ${nota.category}.`, nota.cash ? ' En efectivo.' : nota.account && ` Cuenta: ${nota.account}.`].filter(Boolean).join('');
  decir(`${cambio ? 'Corregido' : 'Apuntado'}: ${nota.kind === 'income' ? 'ingreso de ' : nota.refund ? 'devolución de ' : ''}${euros(nota.amount)}${que}, ${cuando}.${mas}${que ? '' : ' Si quieres, edita tu mensaje y añade en qué.'}`, nota.id);
}
function deshacer(toque) {
  const [, id] = /^deshacer:([a-z0-9]{15})$/.exec(toque.data || '') || [], chat = toque.message && toque.message.chat.id; if (!id || !leer(`chat:${chat}`)) return;
  dejar({ id, n: 1e12, at: new Date().toISOString(), void: true }, ''); pedir('answerCallbackQuery', { callback_query_id: toque.id }); pedir('editMessageText', { chat_id: chat, message_id: toque.message.message_id, text: String(toque.message.text).replace(/^\S+/, 'Deshecho:') });
}
// FIN TELEGRAM
