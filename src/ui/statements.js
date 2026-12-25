// Extractos: qué PDF del banco están guardados en Drive, qué meses faltan y guardar varios antiguos a la vez sin importar sus movimientos.
import { html } from './html.js';
import { button, head, top } from './common.js';
import { icon, TINT } from './drawings.js';
import { formatMoney, moneyInput } from '../domain/money.js';
import { formatDate, MONTHS } from '../domain/dates.js';
import { compare, coverage, FOLDER, monthInName, monthName, monthsOf, savedStatements, statementName } from '../domain/statements.js';
import { fileUrl, folderUrl, LARGEST } from '../data/drive-files.js';
import { FOLDER_NAME } from '../usecases/statements.js';
import { readFile } from '../import/read.js';
import { chooseAccount } from './import.js';

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`, hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
/** Copia del archivo en memoria y su huella. En Android, el original puede dejar de estar disponible mientras se revisa. */
export async function keepCopy(file) { const bytes = await file.arrayBuffer(); return { name: file.name, blob: new Blob([bytes], { type: 'application/pdf' }), hash: hex(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 32) }; }
const isPdf = async blob => new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer()) === '%PDF-';

/** Lee un PDF para archivarlo. Si no se entiende, se puede guardar igual: la cuenta, el mes y el saldo se ponen a mano. */
export async function readItem(s, file) {
  const copy = await keepCopy(file), x = { ...copy, account: '', from: null, month: '', to: null, closing: null, iban: null, read: false, on: undefined, wrong: '' }; if (!await isPdf(copy.blob)) return { ...x, wrong: 'No es un PDF' }; if (copy.blob.size > LARGEST) return { ...x, wrong: 'Pesa más de 5 MB' };
  let read = null; try { read = await readFile(new File([copy.blob], file.name)); } catch { /* se completa a mano */ }
  if (read?.statement) { const { statement: st } = read, span = monthsOf(st), imp = { statement: st, sign: read.sign }; chooseAccount(s, imp); Object.assign(x, { read: true, iban: st.iban, closing: st.closing, to: st.closing === null ? null : st.to, ...(span ?? {}) }); x.account = saved(s).find(o => o.iban && o.iban === st.iban)?.account ?? imp.accountId; }
  if (!x.month) x.month = monthInName(file.name) ?? ''; return x;
}
const saved = s => savedStatements(s.config);
/** Lo que se está guardando. Un archivo elegido dos veces cuenta una. */
export const startArchive = () => ({ items: [], progress: '', error: '', folder: null });
export function addItem(arch, x) { if (!arch.items.some(o => o.hash === x.hash)) arch.items.push(x); }
/** Estado de cada uno. on: lo marcado por la persona o, si no ha dicho nada, lo que está completo y no parece repetido. */
export function states(s, { items }) {
  const list = saved(s), known = new Set(list.map(o => o.hash)); return items.map((x, n) => {
    const done = known.has(x.hash), full = Boolean(x.account && x.month) && x.month <= s.model.today.slice(0, 7), again = full && !done && (list.some(o => o.account === x.account && o.month === x.month) || items.some((o, k) => k < n && !o.wrong && o.account === x.account && o.month === x.month));
    return { x, n, done, full, again, on: !x.wrong && !done && full && (x.on ?? !again), same: full ? compare(s.model, x) : null };
  });
}
/** Cambia un dato. La cuenta elegida vale también para los demás del mismo número de cuenta que no la tengan. */
export function setItem(arch, n, name, value) { const x = arch.items[n]; if (name === 'month' && value !== x.month) Object.assign(x, { from: null, to: null }); x[name] = value; if (name === 'account' && x.iban) for (const o of arch.items) if (o.iban === x.iban && !o.account) o.account = value; }

const compared = same => same === null ? '' : same.diff === 0 ? 'Coincide con el de la app.' : `En la app había ${formatMoney(same.has)} el ${formatDate(same.date)}: ${formatMoney(Math.abs(same.diff))} ${same.diff > 0 ? 'más' : 'menos'}.`;
const span = x => x.from && x.from < x.month ? `de ${monthName(x.from)} a ${monthName(x.month)}` : monthName(x.month), filePicker = (label, id, many, cls = '') => html`<label class="btn ${cls} file">${label}<input type="file" id="${id}" accept=".pdf,application/pdf" ${many ? 'multiple' : ''}></label>`;

function itemRow(s, { x, n, full, again, on, same }) {
  const accounts = s.accounts.filter(a => a.type !== 'cash'), open = x.open ?? !full;
  return html`<li class="paper"><label class="check"><input type="checkbox" data-paper-on="${n}" ${on ? 'checked' : ''} ${full && !x.wrong ? '' : 'disabled'}><span class="what"><span>${full ? `${s.accounts.find(a => a.id === x.account)?.name}, ${span(x)}` : x.name}</span><small class="dim">${full ? x.name : x.wrong || (x.read ? 'Falta la cuenta o el mes' : 'No se ha podido leer. Complétalo a mano')}</small></span></label>
    ${full && html`<p class="linked">${x.closing === null ? 'Sin saldo final para comparar.' : `Saldo final ${formatMoney(x.closing)}. ${compared(same)}`}</p>`}${again && html`<p class="linked neg">Ya hay un extracto de esa cuenta y ese mes. Márcalo solo si es otro distinto.</p>`}
    ${!x.wrong && html`<details data-paper="${n}" ${open ? 'open' : ''}><summary>${full ? 'Cambiar' : 'Completar'}</summary><div class="fields"><label>Cuenta<select data-paper-set="${n}" name="account">${[['', 'Elige la cuenta'], ...accounts.map(a => [a.id, a.name])].map(([k, t]) => html`<option value="${k}" ${k === x.account ? 'selected' : ''}>${t}</option>`)}</select></label><label>Mes<input type="month" data-paper-set="${n}" name="month" max="${s.model.today.slice(0, 7)}" placeholder="2026-11" value="${x.month}"></label><label>Saldo final (€), si quieres compararlo<input data-paper-set="${n}" name="closing" inputmode="text" autocomplete="off" value="${x.closing === null ? '' : moneyInput(x.closing)}"></label></div></details>`}</li>`;
}
function review(s) {
  const { arch } = s, list = states(s, arch), ready = list.filter(i => i.on).length, bad = list.filter(i => i.x.wrong), done = list.filter(i => i.done), todo = list.filter(i => !i.x.wrong && !i.done && !i.full), good = list.filter(i => !i.x.wrong && !i.done && i.full), rows = l => html`<ul class="rows">${l.map(i => itemRow(s, i))}</ul>`;
  return html`${top('Guardar extractos', count(arch.items.length, 'archivo', 'archivos'))}<div class="sheet">${s.notices}<p class="lead">Se guarda el PDF original en tu Google Drive. No se añade ningún movimiento ni cambia ningún saldo.</p>${arch.error && html`<p class="neg" role="alert">${arch.error}</p>`}${arch.folder && html`<p class="after-error">${button('Elegir la carpeta', 'paper-folder', {}, 'btn main')}</p>`}
    ${todo.length > 0 && html`<section class="after"><h2>Completa estos <span class="dim">(${todo.length})</span></h2>${rows(todo)}</section>`}${good.length > 0 && html`<section class="after"><h2>Listos para guardar <span class="dim">(${good.length})</span></h2>${rows(good)}</section>`}
    ${done.length > 0 && html`<details class="after" ${todo.length || good.length ? '' : 'open'}><summary>Ya guardados en Drive (${done.length})</summary><ul class="rows">${done.map(i => html`<li>${i.x.name}</li>`)}</ul></details>`}${bad.length > 0 && html`<section class="after"><h2>No se pueden guardar <span class="dim">(${bad.length})</span></h2><ul class="rows">${bad.map(i => html`<li>${i.x.name}. ${i.x.wrong}.</li>`)}</ul></section>`}
    <div class="savebar">${arch.progress && html`<p role="status">${arch.progress}</p>`}<div class="acts"><button type="button" class="btn main" data-do="paper-save" ${ready && !arch.progress ? '' : 'disabled'}>${ready ? `Guardar ${count(ready, 'extracto', 'extractos')}` : 'Nada que guardar'}</button><button type="button" class="btn" data-do="paper-cancel" ${arch.progress ? 'disabled' : ''}>${todo.length || good.length ? 'Cancelar' : 'Terminar'}</button></div></div></div>`;
}

const LETTERS = MONTHS.map(m => m[0]), SAID = { saved: 'guardado', missing: 'falta', later: 'todavía no', none: 'sin extracto' };
function cell(s, account, { month, list, state }, i) {
  if (state !== 'saved') return html`<li class="m ${state}"><span class="sr">${MONTHS[i]}: ${SAID[state]}</span><span aria-hidden="true">${LETTERS[i]}</span></li>`; const same = list.map(x => compare(s.model, x)).filter(Boolean), ok = same.length > 0 && same.every(x => x.diff === 0), off = same.some(x => x.diff !== 0);
  return html`<li class="m saved"><button type="button" data-do="paper" data-id="${account.id}/${month}" aria-haspopup="dialog" aria-label="${account.name}, ${monthName(month)}: guardado${ok ? ', el saldo coincide' : off ? ', el saldo no coincide' : ''}">${LETTERS[i]}${ok ? icon('ok') : off ? html`<b aria-hidden="true">≠</b>` : ''}</button></li>`;
}
/** Quién puede ver la carpeta, en una frase. */
const seen = who => !who ? 'Google no dice quién más la ve: la compartió contigo otra persona.' : who.open ? 'Atención: la puede ver cualquiera que tenga el enlace.' : who.people.length ? `La veis tú y ${new Intl.ListFormat('es').format(who.people)}.` : 'Solo la ves tú. Para que la vea alguien más, compártela en Drive.';
export function statementsView(s) {
  if (s.arch?.items.length && s.canEdit) return review(s); const list = saved(s), id = s.config[FOLDER], years = coverage(s.accounts, list, s.model.today), missing = years.flatMap(y => y.rows.flatMap(r => r.months)).filter(m => m.state === 'missing').length, without = s.accounts.filter(a => a.status === 'active' && a.type !== 'cash' && !list.some(x => x.account === a.id));
  return html`${top('Extractos', 'Los PDF del banco, en Google Drive')}<div class="sheet">${s.notices}${s.arch?.progress && html`<p class="lead" role="status">${s.arch.progress}</p>`}
    ${s.canEdit && s.accounts.some(a => a.type !== 'cash') && html`<div class="two-ways"><section><h2>El del mes</h2><p class="dim">Añade los movimientos que falten, compara el saldo final con el de la app y guarda el PDF.</p><a class="btn main" href="#importar">Cuadrar el mes</a></section><section><h2>Los antiguos</h2><p class="dim">Solo guarda los PDF. No añade movimientos ni cambia saldos. Puedes elegir muchos a la vez.</p>${filePicker('Elegir varios PDF', 'paper-files', true)}</section></div>`}
    <section class="after">${head('Guardados', id && html`<a href="${folderUrl(id)}" target="_blank" rel="noopener noreferrer">Abrir en Drive</a>`)}<p class="dim lead">${id ? html`Están en la carpeta «${FOLDER_NAME}», por años. ${s.folder?.known && seen(s.folder.who)}` : `Todavía no hay ninguno. Con el primero se creará en tu Google Drive la carpeta «${FOLDER_NAME}». Solo la verás tú, hasta que la compartas.`}</p>
      ${list.length > 0 && html`<p class="dim lead">${missing ? `${missing === 1 ? 'Falta 1 mes' : `Faltan ${missing} meses`}, con borde de puntos. ` : ''}Toca un mes guardado para abrirlo.${list.some(x => compare(s.model, x)) && ' Con ✓, el saldo final coincide con el de la app. Con ≠, no coincide.'}</p>${years.map(y => html`<div class="year"><h3>${y.year}</h3><ul>${y.rows.map(r => html`<li style="--t:${TINT[r.account.type]}"><p>${r.account.name}</p><ol class="twelve">${r.months.map((m, i) => cell(s, r.account, m, i))}</ol></li>`)}</ul></div>`)}${without.length > 0 && html`<p class="dim after">Sin ninguno guardado: ${new Intl.ListFormat('es').format(without.map(a => a.name))}.</p>`}`}</section></div>`;
}
/** Detalle de un mes guardado. */
export function paperDetail(s, id) {
  const [account, month] = id.split('/'), list = saved(s).filter(x => x.account === account && x.from <= month && month <= x.month), name = s.accounts.find(a => a.id === account)?.name ?? 'Cuenta borrada';
  return html`<h2 id="dlg-t">${name}, ${monthName(month)}</h2><form id="form"><ul class="rows">${list.map(x => html`<li class="paper"><p><b>${x.name}</b></p><p class="dim">Guardado el ${formatDate(x.saved)}. ${x.closing === null ? 'Sin saldo final para comparar.' : `Saldo final ${formatMoney(x.closing)} el ${formatDate(x.to)}. ${compared(compare(s.model, x))}`}</p><div class="acts"><a class="btn main" href="${fileUrl(x.file)}" target="_blank" rel="noopener noreferrer">Abrir el PDF</a>${s.canEdit && button('Quitar', 'paper-remove', { id: x.hash, aria: `Quitar ${x.name}` })}</div></li>`)}</ul><p class="neg" role="alert" id="form-error"></p></form><div class="acts shut">${button('Cerrar', 'close')}</div>`;
}

/** En la revisión de un extracto en PDF: guardar también el original. */
export function pdfPlace(s, imp) {
  const { pdf } = imp; if (!pdf) return null; const list = saved(s), old = list.find(x => x.hash === pdf.hash), at = monthsOf(imp.statement); if (old) return { old }; if (!at || pdf.blob.size > LARGEST) return { wrong: !at ? 'No se sabe de qué mes es, así que no se puede guardar en Drive.' : 'Pesa más de 5 MB y no se puede guardar en Drive.' };
  return { on: pdf.on, ...at, name: statementName({ ...at, account: s.accounts.find(a => a.id === imp.accountId).name }, new Set(list.map(x => x.name))), first: !s.config[FOLDER], twin: list.some(x => x.account === imp.accountId && x.month === at.month) };
}
export function pdfSection(place) {
  if (!place) return ''; if (place.old || place.wrong) return html`<p class="dim after">${place.old ? `Este PDF ya está guardado en Drive, como «${place.old.name}».` : place.wrong}</p>`;
  return html`<section class="eq after"><h2>El PDF</h2><label class="check"><input type="checkbox" id="import-pdf" ${place.on ? 'checked' : ''}> Guardarlo en Drive</label><p class="dim">${FOLDER_NAME}, ${place.month.slice(0, 4)}, «${place.name}».${place.first ? ' La carpeta se creará ahora y solo la verás tú, hasta que la compartas.' : ''}${place.twin ? ' Ya hay otro extracto de esa cuenta y ese mes.' : ''}</p></section>`;
}
/** Lo que hace falta para guardarlo, con lo leído en la revisión. */
export const pdfItem = (imp, { from, month }) => ({ ...imp.pdf, account: imp.accountId, from, month, to: imp.statement.to, closing: imp.statement.closing, iban: imp.statement.iban, read: true, wrong: '', on: true });
