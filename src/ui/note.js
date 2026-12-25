// «Anotar»: apuntar un gasto sin entrar en Google. No enseña ningún dato de la familia. Lo apuntado va al buzón o espera en el dispositivo (src/note/box.js).
// Se carga sola, sin el resto de la app, para que abra al momento (src/start.js).
import '../note/box.js';
import { $, html, render } from './html.js';
import { canListen, listen } from './voice.js';
import { icon } from './drawings.js';
import { best } from '../note/understand.js';
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { addDays, formatDate, isDate, today } from '../domain/dates.js';
import { formatMoney, moneyInput, parseMoney } from '../domain/money.js';

export const NOTE = '#anotar';
const box = globalThis.NoteBox, IDLE = 60000, NAMES = { expense: 'Gasto', income: 'Ingreso' };
// Qué ha pasado con la nota: [título, qué queda por hacer], que nunca es nada.
const WHERE = { saving: ['Apuntado', 'Guardando…'], sent: ['Enviado', 'Ya está, puedes cerrar. Lo repasas cuando entres en Remanso.'], waiting: ['Guardado', 'Se enviará solo cuando haya conexión. Puedes cerrar y repasarlo cuando entres en Remanso.'], local: ['Guardado', 'Ya está, puedes cerrar. Espera en este dispositivo y lo repasas aquí cuando entres en Remanso.'] };
let host = null, now = null, voice = null, hiddenAt = 0;

const when = date => { const t = today(); return date === t ? 'hoy' : date === addDays(t, -1) ? 'ayer' : date === addDays(t, 1) ? 'mañana' : `el ${formatDate(date)}`; };
const act = (name, label, cls = 'btn') => html`<button type="button" class="${cls}" data-note="${name}">${label}</button>`;
const mic = label => canListen && html`<button type="button" class="mic" data-note="hear" aria-pressed="${now.step === 'hear'}">${icon('voz')}<span>${label}</span></button>`;

const STEPS = {
  idle: () => html`<h1 tabindex="-1">Anotar</h1><p role="status">${now.say || (canListen ? 'Toca y dilo. Por ejemplo: «doce con cincuenta en la panadería».' : 'Escríbelo. Por ejemplo: 12,50 panadería.')}</p>${mic('Hablar')}<p class="dim">Si quieres, di también «categoría ocio» o «con la cuenta común». Si no, la categoría se decide sola.</p>
    <form data-note="write"><label>${canListen ? 'O escríbelo' : 'Qué has gastado'}<input name="text" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="12,50 panadería" value="${now.text ?? ''}"></label><button class="btn main">Anotar</button></form>`,
  hear: () => html`<h1 tabindex="-1">Te escucho</h1><p role="status" class="heard">${now.live ? `«${now.live}»` : 'Di cuánto y en qué. Si quieres, también la categoría y la cuenta.'}</p>${mic('Parar')}<p class="dim">El navegador envía el audio a su servicio de voz para escribirlo.</p>`,
  ask: ({ note } = now) => html`<h1 tabindex="-1">${now.ask}</h1>${note.text && html`<p class="heard">«${note.text}»</p>`}<form data-note="fix">
    <div class="seg two" role="group" aria-label="Tipo">${Object.entries(NAMES).map(([k, t]) => html`<label><input type="radio" name="kind" value="${k}" ${k === note.kind ? 'checked' : ''}>${t}</label>`)}</div>
    <div class="pair"><label>Importe (€)<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0,00" required value="${note.amount ? moneyInput(note.amount) : ''}"></label><label>Fecha<input name="date" type="date" required value="${note.date}"></label></div>
    <label>En qué<input name="description" maxlength="120" autocomplete="off" value="${note.description}"></label>
    <div class="pair"><label>Categoría<input name="category" maxlength="80" autocomplete="off" placeholder="Se decide sola" value="${note.category}"></label><label>Cuenta<input name="account" maxlength="80" autocomplete="off" placeholder="La de siempre" value="${note.cash ? 'Efectivo' : note.account}"></label></div><p class="neg" role="alert">${now.error}</p><div class="acts"><button class="btn main">Guardar</button>${act('cancel', 'Cancelar')}</div></form>`,
  done: ({ note } = now) => html`<h1 tabindex="-1">${icon('check')}${WHERE[now.where][0]}</h1><p role="status">${WHERE[now.where][1]}</p><div class="slip"><p class="num">${note.kind === 'income' ? '+' : ''}${formatMoney(note.amount)}</p><p><b>${note.description || NAMES[note.kind]}</b>${note.merchant && note.merchant !== note.description ? `, en ${note.merchant}` : ''}</p><p>${[note.refund && 'Devolución', note.cash && 'En efectivo', when(note.date)].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase())}</p>${(note.category || note.account) && html`<p>${[note.category && `Categoría: ${note.category}`, note.account && `Cuenta: ${note.account}`].filter(Boolean).join('. ')}</p>`}</div>
    ${mic('Anotar otro')}<div class="acts">${!canListen && act('again', 'Anotar otro', 'btn main')}${act('edit', 'Corregir')}${act('undo', 'Deshacer')}</div>`
};
function draw(focus = true) {
  if (!host) return; render(host, html`<div class="gate anotar" data-step="${now.step}">${STEPS[now.step]()}${now.step !== 'hear' && act('leave', 'Abrir Remanso', 'link')}</div>`);
  if (focus) (now.step === 'ask' ? $('[name=amount]', host) : $('h1', host)).focus({ preventScroll: true });
}
const go = (step, more = {}) => { now = { step, error: '', ...more }; draw(); };

async function hear() {
  if (voice) return voice.stop(); go('hear'); const mine = voice = listen(t => { now.live = t; const p = host && $('.heard', host); if (p) p.textContent = `«${t}»`; });
  let heard; try { heard = await mine.done; } catch (e) { heard = e; } finally { if (voice === mine) voice = null; } if (!host || now.step !== 'hear') return;
  if (heard instanceof Error) return go('idle', { say: heard instanceof AppError ? heard.message : 'No se ha podido usar la voz. Escríbelo.' }); if (!heard) return go('idle'); take(heard);
}
/** Con un importe claro se guarda sin preguntar. Si falta o hay varios, se pregunta. */
function take(texts) {
  const day = today(), { many, ...said } = best(texts, day), note = { id: newId(), n: 0, at: new Date().toISOString(), day, ...said, date: said.date ?? day };
  if (said.amount) return keep(note); go('ask', { note, ask: many ? '¿Cuál es el total?' : '¿Cuánto ha sido?' });
}
async function keep(note) {
  note = { ...note, n: note.n + 1 }; await box.add(note); go('done', { note, where: 'saving' }); navigator.vibrate?.(40); navigator.storage?.persist?.().catch(() => {}); await deliver(note);
}
async function deliver(note) {
  let where; try { where = await box.send(); } catch { where = 'waiting'; retryLater(); }
  if (now.note === note && now.step === 'done') { now.where = where; draw(false); } return where;
}
/** Android lo envía en cuanto hay conexión, aunque esto ya esté cerrado. */
const retryLater = async () => { try { await (await navigator.serviceWorker.getRegistration())?.sync?.register('notas'); } catch { /* se enviará al volver a abrir */ } };

const ACTS = {
  hear, leave: () => leaving(), again: () => go('idle'), cancel: () => now.back ? go('done', now.back) : go('idle', { text: now.note.text }),
  edit: () => go('ask', { note: now.note, ask: 'Corregir', back: { note: now.note, where: now.where } }),
  async undo() {
    const { note, where } = now, gone = { ...note, n: note.n + 1, void: true }, text = `Deshecho: ${formatMoney(note.amount)}${note.description ? `, ${note.description}` : ''}.`;
    // Si aún no ha salido de aquí, basta con quitarla.
    if (where === 'local') await box.drop([gone]); else await box.add(gone); go('idle', { say: text }); if (where !== 'local') await deliver(gone);
  }
};
const FORMS = {
  write(f) { const text = f.get('text').trim(); if (text) take([text]); },
  fix(f) {
    const amount = parseMoney(f.get('amount')), date = f.get('date'), { note } = now, account = f.get('account').trim(), cash = /^(en )?efectivo$/i.test(account), named = { category: f.get('category').trim(), account: cash ? '' : account, cash }, fail = t => { now.error = t; Object.assign(now, { note: { ...note, ...named, kind: f.get('kind'), date: isDate(date) ? date : note.date, description: f.get('description').trim(), amount: amount > 0 ? amount : null } }); draw(); };
    if (!(amount > 0)) return fail('Escribe el importe como 12,50.'); if (!isDate(date)) return fail('Elige la fecha.');
    const description = f.get('description').trim(), kind = f.get('kind'); return keep({ ...note, ...named, amount, date, kind, description, merchant: description === note.description ? note.merchant : '', refund: note.refund && kind === 'expense', edited: true });
  }
};
let leaving = () => {};
const onClick = e => { const b = e.target.closest('button[data-note]'); if (b) ACTS[b.dataset.note]?.(); }, onSubmit = e => { const form = e.target.closest('form[data-note]'); if (form) { e.preventDefault(); FORMS[form.dataset.note](new FormData(form)); } };
/** Al abrir otra vez Remanso por su icono, Android enseña lo último que hubiera: si ya está anotado, se deja paso a la app. */
function onHide() {
  if (document.hidden) { hiddenAt = Date.now(); if (voice) voice.cancel(); if (now.step === 'done' && now.where !== 'saving') leaving(); return; }
  if (now.step === 'done' || (now.step === 'idle' && Date.now() - hiddenAt > IDLE && !$('[name=text]', host)?.value)) leaving();
}

/** leave: qué hacer al salir. Llamarla estando abierta no cambia nada. */
export async function openNote({ leave }) {
  leaving = leave; if (host) return; host = $('#main'); now = { step: 'idle', error: '' }; scrollTo(0, 0); draw(); host.addEventListener('click', onClick); host.addEventListener('submit', onSubmit); document.addEventListener('visibilitychange', onHide);
  box.send().catch(retryLater);
  // Con el micrófono ya permitido se escucha sin tocar nada más.
  if (canListen && await navigator.permissions?.query({ name: 'microphone' }).then(p => p.state === 'granted', () => false) && host && now.step === 'idle' && !document.hidden) hear();
}
export function closeNote() { if (!host) return; voice?.cancel(); host.removeEventListener('click', onClick); host.removeEventListener('submit', onSubmit); document.removeEventListener('visibilitychange', onHide); host = null; }
