// Formularios. Cada uno tiene open(s, datos) → contenido, y save(s, campos, inicial) → { changes, message } con la operación ya comprobada.
import { html, render } from './html.js';
import { categoryField } from './picker.js';
import { FREQUENCY } from './plan.js';
import { button, money, movementRow, PERIOD, sums } from './common.js';
import { icon, jar, look, TINT } from './drawings.js';
import { canListen } from './voice.js';
import { paperDetail } from './statements.js';
import { onlyTrip, tripChanges, tripField, tripNear } from './trips.js';
import { divide, pieces, readPieces } from './split.js';
import { grouped } from '../domain/accounts.js';
import { formatMoney, moneyInput, parseMoney } from '../domain/money.js';
import { addDays, formatDate, shortDate } from '../domain/dates.js';
import { breakdown } from '../domain/breakdown.js';
import { periodOf } from '../domain/periods.js';
import { snapshot } from '../domain/closing.js';
import { AppError } from '../data/errors.js';
import { newId } from '../data/schema.js';
import { budgetDateFor, checkBalance, orderAccounts, reserveBalance, saveAccount, saveMovement } from '../usecases/movements.js';
import { canSplit, joinPair, missingSide, moveBetween, otherSides, OUTSIDE, settlePairs, turnTransfer } from '../usecases/transfers.js';
import { contribute, release, saveReserve, useSavings } from '../usecases/reserves.js';
import { nextDate, saveBudget, saveManualPeriod, savePeriodType, saveRule } from '../usecases/planning.js';
import { addSubs, recategorize, saveCategory, twins, usualSubs } from '../usecases/categories.js';
import { loadBudgetList, mergeList, readBudgetList, rootLimit } from '../usecases/budget-list.js';
import { nextToClose, reopenPeriod } from '../usecases/closing.js';
import { saveCategoryRule } from '../usecases/importing.js';
import { dayOf, keepInMonth, saveSalaryRule, settleStrays, strays, usualDays } from '../usecases/salaries.js';
import { addFirstSalary, alike, chooseFirstSalary, salaryCategories } from '../usecases/first-salary.js';
import { canSpend, moveExpenses } from '../usecases/misplaced.js';
import { notedDone } from '../usecases/noted.js';
import { markOnline } from '../usecases/online.js';
import { modelAfter } from '../usecases/starting.js';
import { asideEffect, dependents, heirs, setAside } from '../usecases/aside.js';
import { ICONS, iconsFor, proposeIcons, setIcons } from '../usecases/icons.js';
import { splitIcon, withIcon } from '../domain/icons.js';
import { plain } from '../import/values.js';

export const ACCOUNT_TYPES = { bank: 'Cuenta bancaria', savings: 'Cuenta de ahorro', cash: 'Efectivo', investment: 'Inversión', other: 'Otra posición' };
export const options = (list, value) => list.map(([k, t]) => html`<option value="${k}" ${k === (value ?? '') ? 'selected' : ''}>${t}</option>`);
const named = list => [...list].sort((a, b) => a.name.localeCompare(b.name, 'es')).map(x => [x.id, withIcon(x.icon, x.name)]);
/** Las cuentas ya vienen en el orden que ha elegido la familia. */
const listed = list => list.map(a => [a.id, a.name]);
export const field = (label, name, attrs) => html`<label>${label}<input name="${name}" ${attrs}></label>`;
export const select = (label, name, list, value) => html`<label>${label}<select name="${name}">${options(list, value)}</select></label>`;
const amountField = (label, name, cents, required = true) => field(label, name, html`inputmode="text" autocomplete="off" placeholder="0,00" ${required ? 'required' : ''} value="${cents === null || cents === undefined ? '' : moneyInput(cents)}"`);
export const check = (name, label, on, attrs = '', own = '') => html`<label class="check" ${attrs}><input type="checkbox" name="${name}" ${own} ${on ? 'checked' : ''}> ${label}</label>`;
export const form = (title, body, save = 'Guardar', extra = '') => html`<h2 id="dlg-t">${title}</h2><form id="form">${body}<p class="neg" role="alert" id="form-error"></p><div class="acts"><button class="btn main">${save}</button><button type="button" class="btn" data-do="close">Cancelar</button>${extra}</div></form>`;
const cents = (f, name, empty) => { const t = String(f.get(name) ?? '').trim(); if (!t && empty !== undefined) return empty; const c = parseMoney(t); if (c === null) throw new AppError('Escribe el importe como 1234,56.', { at: name }); return c; };
export const text = (f, name) => String(f.get(name) ?? '').trim();
const chosen = f => { const id = f.get('categoryId'); if (!id) throw new AppError('Elige una categoría.', { at: 'categoryId' }); return id; };
const active = s => s.accounts.filter(a => a.status === 'active');
/** Cuenta propuesta: la última usada o la primera bancaria, nunca una de inversión si hay otra. */
export const usual = s => { const list = active(s).filter(canSpend); return (list.find(a => a.id === s.lastAccount) ?? list.find(a => a.type === 'bank') ?? list[0] ?? active(s)[0])?.id; };
const keep = (s, id) => s.accounts.filter(a => a.status === 'active' || a.id === id);
/** Cuentas que se ofrecen según el tipo. Un gasto no sale de una de inversión: si estaba en una, hay que elegir otra. */
export function accountsFor(s, type, current) { const list = keep(s, current), ok = type === 'expense' ? list.filter(canSpend) : list; return [...(!ok.length || (current && !ok.some(a => a.id === current)) ? [['', 'Elige la cuenta']] : []), ...listed(ok)]; }
export const periodChoices = (s, date, also = '') => { const { model } = s, own = periodOf(model.calendar, date), open = [...model.periods.filter(p => !p.closed), model.next].filter(p => p !== own); const near = open.sort((a, b) => Math.abs(Date.parse(a.from) - Date.parse(date)) - Math.abs(Date.parse(b.from) - Date.parse(date))).slice(0, 3); if (also && !near.some(p => p.from === also)) near.push(periodOf(model.calendar, also)); near.sort((a, b) => a.from.localeCompare(b.from)); return [['', own ? `${own.name} ${own.label}, el de su fecha` : 'El de su fecha'], ...near.map(p => [p.from, `${p.name} ${p.label}`])]; };
/** Mes para el que cuenta por sí solo lo que hay en el formulario: el siguiente si es un sueldo de final de mes; si no, vacío, el de su fecha. */
export function ownPeriod(s, now) { const date = now.get('date'), type = now.get('type'); if (!date || !type) return ''; const counts = s.model.salaries.dateFor({ type, categoryId: now.get('categoryId') || null, description: text(now, 'description') }, date); return counts === date ? '' : counts; }
/** Lo que se dice bajo la categoría cuando el mes no es el de la fecha. */
export const periodHint = (s, now) => { const auto = ownPeriod(s, now), chosen = now.get('period'), at = chosen || now.get('date'); return (auto || chosen) && `${auto && chosen === auto ? 'Es un sueldo de final de mes: cuenta' : 'Contará'} para ${PERIOD(periodOf(s.model.calendar, at))}.`; };
const tile = l => html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span>`, NEAR = 11;
/** Iconos para una categoría: su dibujo, los que van con el nombre y, si se abre, todos. El que esté escrito en el nombre es el elegido. */
export function iconChoices(typed, chosen) {
  const { icon: own, name } = splitIcon(typed), on = own || chosen, near = [...new Set([on, ...iconsFor(name), ...ICONS])].filter(Boolean).slice(0, NEAR), one = e => html`<label class="btn"><input type="radio" name="icon" value="${e}" ${e === on ? 'checked' : ''}>${icon(e)}</label>`;
  return html`<div class="icons"><label class="btn"><input type="radio" name="icon" value="" aria-label="Dibujo de la app" ${on ? '' : 'checked'}>${icon(look(name).icon)}</label>${near.map(one)}</div><details><summary>Ver más iconos</summary><div class="icons">${ICONS.filter(e => !near.includes(e)).map(one)}</div></details>`;
}
const roots = (s, kind) => s.tree.list(kind).filter(c => s.tree.isRoot(c));
/** Cambia las opciones de un desplegable y conserva la elegida si sigue estando. */
export const fill = (select, list) => { const old = select.value; render(select, options(list, list.some(([k]) => k === old) ? old : list[0][0])); };

const signed = c => `${c > 0 ? '+' : ''}${formatMoney(c)}`;
/** La otra parte de un gasto o ingreso que en realidad era dinero entre cuentas: un movimiento ya anotado o, si falta, la cuenta. */
function otherSide(s, t) {
  const found = otherSides(s.model, t), accounts = active(s).filter(a => a.id !== t.accountId), name = id => s.accounts.find(a => a.id === id)?.name, item = (v, label, on) => html`<option value="${v}" ${on ? 'selected' : ''}>${label}</option>`;
  return html`<div data-for="transfer"><label>${t.amount < 0 ? '¿A qué cuenta fue?' : '¿De qué cuenta vino?'}<select name="other">${!found.length && accounts.length > 1 && item('', 'Elige la cuenta')}${found.length > 0 && html`<optgroup label="Ya está anotado allí">${found.map((x, i) => item(`m:${x.id}`, `${name(x.accountId)}, ${shortDate(x.bankDate)}, ${x.description}`, !i))}</optgroup>`}<optgroup label="${found.length ? 'No es ninguno de esos' : 'Cuentas'}">${accounts.map(a => item(`a:${a.id}`, a.name))}</optgroup></select></label><p class="dim lead" id="other-hint" role="status"></p></div>`;
}
/** Qué pasará con la otra parte elegida. */
export function otherHint(s, t, value) {
  const [mode, id] = String(value ?? '').split(':'), was = t.type === 'income' ? 'ingreso' : 'gasto', fixed = t.incomeRuleId || t.recurringExpenseId ? ` Viene de un ${was} fijo: si siempre es dinero entre cuentas, deja de repetirlo en Planificación.` : '', back = s.uses.has(t.id) ? ' La reserva que lo pagaba recupera el dinero.' : '';
  if (mode === 'm') { const x = s.model.data.transactions.find(y => y.id === id), a = s.accounts.find(y => y.id === x.accountId); return `Se une con «${x.description}», ${signed(x.amount)} del ${formatDate(x.bankDate)} en «${a.name}». Ninguno de los dos contará como ingreso ni como gasto. Los saldos no cambian.${back}${fixed}`; }
  const a = s.accounts.find(y => y.id === id); if (!a) return 'Dejará de contar como ingreso o gasto.';
  if (missingSide(t, a) === 'before') return `«${a.name}» empieza el ${formatDate(a.openingDate)} y su saldo inicial ya cuenta con este dinero. ${t.importBatchId ? `Dejará de ser ${was} y ningún saldo cambia.${back}` : ''}`;
  return `En «${a.name}» no está anotado. Se añadirá allí ${signed(-t.amount)} y su saldo ${t.amount < 0 ? 'subirá' : 'bajará'}. Si después importas su extracto, no se duplicará.${back}${fixed}`;
}
/** Qué cambia al pasar a gasto o ingreso un movimiento entre cuentas: el saldo de cada una y si ya había uno igual. */
function turnHint(s, t, f) {
  const type = f.get('type'), turn = s.turn(t, type); if (!turn) return '';
  const cost = parseMoney(text(f, 'amount')), at = f.get('accountId'), amount = type === 'income' || f.has('refund') ? cost : -cost, change = new Map(), add = (id, c) => change.set(id, (change.get(id) ?? 0) + c); if (!cost || !at) return '';
  for (const x of [turn.keep, turn.drop]) if (x?.status === 'posted') add(x.accountId, -x.amount); if (f.has('posted')) add(at, amount);
  const moved = [...change].filter(([, c]) => c).map(([id, c]) => { const a = s.model.accounts.find(x => x.id === id); return `«${a.name}» pasa de ${formatMoney(a.balance)} a ${formatMoney(a.balance + c)}.`; });
  const day = f.get('date'), twin = s.model.data.transactions.find(x => x.type === type && x.accountId === at && x.amount === amount && x.bankDate && Math.abs(Date.parse(x.bankDate) - Date.parse(day)) <= 3 * 864e5);
  return [twin && `Ojo: en «${s.accounts.find(a => a.id === at).name}» ya hay uno igual, «${twin.description}», del ${formatDate(twin.bankDate)}. Si es el mismo, no guardes este: pulsa «Borrar».`, moved.length ? moved.join(' ') : 'Los saldos no cambian.'].filter(Boolean).join(' ');
}
/** Las dos partes de una transferencia, si cada una tiene su texto o su fecha del banco. */
const bothSides = (s, pair, t) => pair.length === 2 && (pair[0].description !== pair[1].description || pair[0].bankDate !== pair[1].bankDate) || t.type === 'adjustment' ? html`<ul class="legs">${pair.map(x => html`<li><span>${s.accounts.find(a => a.id === x.accountId)?.name}<small class="dim">${x.bankDate ? `${formatDate(x.bankDate)}, ` : ''}${x.description}</small></span>${signed(x.amount)}</li>`)}</ul>` : '';

/** La lista tal como está en la revisión. */
function reviewed(f, blocks) {
  return blocks.map((b, i) => { const [mode, id = null] = String(f.get(`place-${i}`)).split(':'), money = b.kind === 'expense'; return { ...b, mode, id, amount: b.lines.length || !money ? b.amount : cents(f, `amount-${i}`, null), lines: b.lines.map((l, k) => ({ ...l, amount: money ? cents(f, `amount-${i}-${k}`, null) : null, what: f.get(`what-${i}-${k}`) })) }; });
}
/** Límite de cada categoría mientras se revisa, { before, after }; null si algún importe está a medias. */
export function reviewTotals(s, f, blocks) { try { return reviewed(f, blocks).map(b => rootLimit(s.model, b)); } catch { return null; } }

/** Lo elegido en la revisión de dinero entre cuentas: cuántos traspasos son y los cambios que hay que guardar. */
function ownChanges(s, f, { pairs, left, doubles, groups }) {
  const chosen = new Set(f.getAll('pair')), twice = new Set(f.getAll('double')), one = new Set(f.getAll('one')), key = p => p.join(':'), dup = doubles.filter(p => twice.has(key(p))), sent = new Map(), rest = [];
  groups.forEach((g, i) => { const to = f.get(`to-${i}`), ids = g.ids.length > 1 ? g.ids.filter(id => one.has(id)) : g.ids; if (!to) rest.push(g.key); else for (const id of ids) sent.set(id, to); });
  const drop = f.has('drop') ? { pairs: pairs.filter(p => !chosen.has(key(p))), doubles: doubles.filter(p => !twice.has(key(p))), groups: rest } : null;
  return { n: chosen.size + dup.length + sent.size, changes: () => settlePairs(s.model, [...pairs, ...left], chosen, { doubles: dup, sent, drop }) };
}

const firstDone = () => html`<h2 id="dlg-t">Sueldo con el que empezó el mes</h2><p>Ya está anotado.</p><div class="acts">${button('Cerrar', 'close')}</div>`;
const startsWith = x => `${x.period.name} se empieza con el sueldo que entró a finales del mes anterior.`;
/** Los sueldos que ya se han cobrado este mes y cuentan para el siguiente, para que no se confundan con el que falta. */
const others = x => x.later.length > 0 && html`<p class="note-line">${x.later.length === 1 ? 'No es' : 'No son'} ${x.later.map((t, i) => html`${i ? ', ni ' : ''}«${t.description}», del ${formatDate(dayOf(t))}`)}: ${x.later.length === 1 ? 'ese cuenta' : 'esos cuentan'} para el mes siguiente.</p>`;
/** Los marcados como sueldo: identificador → categoría, vacía si no hay ninguna de sueldo. */
const pickedPays = (f, ids) => new Map(ids.map(id => [id, f.get(`pay-${id}`)]).filter(([, v]) => v).map(([id, v]) => [id, v === 'yes' ? '' : v]));

/** Nombre de cada cifra del mes, y las que cuentan solo una parte del movimiento cuando el resto lo paga una reserva. */
const cat = (s, id) => s.label(id) ?? 'Sin categoría', jarName = (s, id) => s.model.data.reserves.find(r => r.id === id)?.name;
const FIGURES = { income: 'Ingresos', expense: 'Gastos', daily: 'Gastos del mes', trips: 'Para viajes', category: (s, id) => id ? cat(s, id) : 'Gastos sin categoría', online: 'Compras por internet', 'online-in': (s, id) => `${cat(s, id)}, por internet`, adjusted: 'Ajustes de saldo', kept: 'Cambios de valor y cuentas sin contar', due: 'Comprometido', expected: 'Falta por cobrar', apart: 'Aportado a reservas', 'apart-savings': 'Entre ahorro y reservas', used: 'Pagado con reservas', savings: 'Traído del ahorro', 'jar-in': (s, id) => `Aportado a «${jarName(s, id)}»`, 'jar-out': (s, id) => `Pagado con «${jarName(s, id)}»`, spent: (s, id) => `Gastado en ${cat(s, id)}`, wait: (s, id) => `Pendiente de ${cat(s, id)}`, shift: 'De otro mes' };
const PARTIAL = new Set(['category', 'online-in', 'due', 'used', 'jar-out', 'spent', 'wait']);

/** Lo escrito en el formulario, como una fila del banco, para proponerle categoría. */
export const movementText = (f, t) => ({ payee: text(f, 'description'), text: [text(f, 'merchant'), text(f, 'notes')].filter(Boolean).join(' '), kind: '', amount: t?.amount ?? (f.get('type') === 'income' ? 1 : -1) });

export const FORMS = {
  movement: {
    open(s, { t = null, virtual = false, planned = false, batch = '', divided = false, note = null, why = '' }) {
      const pair = t?.transferId ? s.model.data.transactions.filter(x => x.transferId === t.transferId) : [], from = pair.find(x => x.amount < 0)?.accountId ?? t?.accountId, to = pair.find(x => x.amount > 0)?.accountId;
      const type = t?.type ?? 'expense', date = virtual ? (t.expectedDate < s.model.today ? t.expectedDate : s.model.today) : t?.bankDate ?? t?.expectedDate ?? s.model.today, refund = type === 'expense' && t?.amount > 0, own = periodOf(s.model.calendar, date), elsewhere = t && periodOf(s.model.calendar, t.budgetDate), shift = elsewhere && elsewhere !== own ? elsewhere.from : '', byItself = t && shift === (s.model.salaries.dateFor(t, date) === date ? '' : s.model.salaries.dateFor(t, date)), choices = periodChoices(s, date, shift);
      const others = t && !virtual ? twins(s.model, t).length : 0, reserves = s.model.data.reserves.filter(r => r.status === 'active' || r.id === s.uses.get(t?.id)).map(r => [r.id, `${r.name}, ${formatMoney(reserveBalance(s.model, r.id, t?.id))}`]), fixed = type === 'adjustment', turn = t && !virtual && ['income', 'expense'].includes(type) && active(s).some(a => a.id !== t.accountId), only = turn && html`data-for="expense income"`, split = t && !virtual && s.canSplit(t), group = pair.length ? pair : [t], moved = t && !virtual && type === 'transfer', turns = { expense: moved && s.turn(t, 'expense'), income: moved && s.turn(t, 'income') }, was = (turns.expense || turns.income)?.was;
      return form(virtual ? t.description : t ? 'Editar movimiento' : planned ? 'Añadir gasto previsto' : note ? 'Revisar la nota' : 'Añadir movimiento', html`${note && html`<p class="note-line">No se ha podido guardar sola. ${why}</p>`}${!t && !planned && !note && html`${batch && html`<p class="dim">${batch}</p>`}<div class="scan">${canListen && html`<button type="button" class="btn" data-do="dictate" aria-pressed="false">${icon('voz')}<span>Dictar</span></button>`}<label class="btn file">${icon('scan')}<span>Escanear</span><input type="file" accept="image/*" capture="environment" data-scan="1" aria-label="Escanear un recibo con la cámara"></label><label class="btn file">${icon('archivo')}<span>Foto o PDF</span><input type="file" accept="image/*,application/pdf" data-scan="1" aria-label="Elegir la foto o el PDF de un recibo"></label><p role="status" id="scan-state"></p></div>`}${virtual && html`<p class="dim">Previsto para el ${formatDate(t.expectedDate)}. Ajusta el importe y la fecha a lo que diga el banco.</p>`}
        ${split && html`${fixed && html`<p class="dim">Es dinero entre vuestras cuentas, y la otra parte no está en la app. No cuenta como ingreso ni como gasto.</p>`}${bothSides(s, group, t)}<p>${button(fixed ? `Contarlo como ${t.amount < 0 ? 'gasto' : 'ingreso'}` : 'Separar: no es el mismo dinero', 'split-transfer', { id: t.id }, 'link')}</p>`}
        ${fixed ? !split && html`<p class="dim">Este ajuste viene de comprobar el saldo de la cuenta. Puedes borrarlo si no era correcto.</p>` : html`<div class="seg kinds" role="group" aria-label="Tipo">${[['expense', 'Gasto'], ['income', 'Ingreso'], ['transfer', 'Entre cuentas']].map(([k, n]) => html`<label><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''} ${(virtual || t) && k !== type && !(turn && k === 'transfer') && !turns[k] ? 'disabled' : ''}>${n}</label>`)}</div>
        ${moved && (turns.expense || turns.income ? html`<p class="note-line" id="turn-hint" role="status" hidden></p>` : split && html`<p class="dim">Son dos movimientos del banco. Para que sean un gasto o un ingreso, sepáralos antes.</p>`)}
        <div class="pair" ${only}>${amountField('Importe (€)', 'amount', t ? Math.abs(t.amount) : null)}${field('Fecha', 'date', html`type="date" required value="${date}"`)}</div>
        ${turn && otherSide(s, t)}
        ${t && type === 'expense' && !canSpend(s.accounts.find(a => a.id === from)) && html`<p class="note-line" data-for="expense">Está en «${s.accounts.find(a => a.id === from).name}», que es de inversión. Elige abajo de qué cuenta del banco salió. Si es dinero invertido, elige «Entre cuentas».</p>`}
        ${field('Descripción', 'description', html`maxlength="120" value="${t?.description ?? ''}"`)}
        ${pieces(s, t, divided)}${categoryField(s, t?.categoryId ?? was?.categoryId, { only: 'expense income' })}${divide()}
        <p class="dim full" id="period-hint" role="status" hidden></p>
        ${others > 0 && html`<label class="check" data-twins="${t.categoryId ?? ''}" hidden><input type="checkbox" name="twins" ${t.categoryId ? '' : 'checked'}> ${t.categoryId ? 'Cambiar' : 'Ponerla'} también ${others === 1 ? 'el otro movimiento' : `los otros ${others} movimientos`} de «${t.merchant || t.description}»</label>`}
        <div class="pair both" ${only}><label><span data-for="expense income">Cuenta</span><span data-for="transfer">Desde</span><select name="accountId" required>${options(accountsFor(s, type, from), from ?? usual(s))}</select></label><label data-for="transfer">Hacia<select name="toAccountId">${options(listed(keep(s, to)), to ?? active(s).find(a => a.id !== (from ?? usual(s)))?.id)}</select></label></div>
        ${check('posted', 'Ya está hecho en el banco', virtual || (!planned && (!t || t.status === 'posted')), only)}
        ${check('net', 'Compra por internet', t && s.online(t), html`data-for="expense"`)}
        ${tripNear(s, t) && tripField(s, t)}
        <details ${only} ${t && !virtual && (t.notes || t.merchant || refund || s.uses.has(t.id)) || (shift && !byItself) || (virtual && t.reserveId) ? 'open' : ''}><summary>Más opciones</summary><div class="more">
          <label>Cuenta para<select name="period">${options(choices, shift)}</select></label>
          ${reserves.length > 0 && html`<label data-for="expense">Pagar con una reserva<select name="reserveId">${options([['', 'No'], ...reserves], virtual ? (t.reserveId && reserveBalance(s.model, t.reserveId) > 0 ? t.reserveId : '') : s.uses.get(t?.id))}</select></label>`}
          ${!tripNear(s, t) && tripField(s, t)}
          <label data-for="expense">Comercio<input name="merchant" maxlength="120" value="${t?.merchant ?? was?.merchant ?? ''}"></label>
          <label>Notas<input name="notes" maxlength="1000" value="${t?.notes ?? ''}"></label>
          <label class="check" data-for="expense"><input type="checkbox" name="refund" ${refund || turns.expense?.refund ? 'checked' : ''}> Es una devolución: reduce el gasto de su categoría</label></div></details>`}`,
      virtual ? 'Anotar' : fixed ? 'Aceptar' : 'Guardar', virtual ? button('Esta vez no', 'skip', { id: t.id }) : note ? button('Descartar', 'drop-note', { id: note.id }, 'btn neg') : t && button('Borrar', 'delete-movement', { id: t.id }, 'btn neg'));
    },
    /** De qué se elige la categoría: con el texto y el tipo que hay ahora en el formulario. */
    pick(s, f, { t }) { const kind = f.get('type') === 'income' ? 'income' : 'expense', name = text(f, 'description'), c = parseMoney(text(f, 'amount')); return { kind, title: name || 'Elige una categoría', note: c ? formatMoney(kind === 'income' ? c : -c) : '', row: name && movementText(f, t) }; },
    hints: (s, f, { id }) => { const t = id && s.find(id); return t?.type === 'transfer' ? { 'turn-hint': turnHint(s, t, f) } : {}; },
    draft: (s, { t, virtual, note }) => t && !virtual ? { id: t.id, version: t.version } : { id: note?.id, rule: virtual ? t : null },
    save(s, f, d) {
      const type = f.get('type'); if (!type) return { changes: [], message: 'Sin cambios' };
      const before = d.id && s.find(d.id);
      if (type === 'transfer' && before && before.type !== 'transfer') {
        const [mode, id] = String(f.get('other') ?? '').split(':'), t = { ...before, description: text(f, 'description') || before.description }; if (!id) throw new AppError('Elige la otra cuenta.', { at: 'other' });
        return { changes: mode === 'm' ? joinPair(s.model, t, s.model.data.transactions.find(x => x.id === id)) : moveBetween(s.model, t, id), message: 'Ya no cuenta como ingreso ni gasto', pour: true };
      }
      if (before && s.model.sealed(before) && onlyTrip(s, f, before)) return { changes: tripChanges(s, f, before), message: 'Viaje guardado' };
      const date = f.get('date'), chosen = f.get('period') ? periodOf(s.model.calendar, f.get('period')) : null, category = s.category(['income', 'expense'].includes(type) ? f.get('categoryId') : null);
      const input = { id: d.id, type, amount: cents(f, 'amount'), refund: f.has('refund') && type === 'expense', accountId: f.get('accountId'), toAccountId: f.get('toAccountId'), date, posted: f.has('posted'), budgetDate: chosen ? budgetDateFor(date, chosen) : date, description: text(f, 'description') || text(f, 'merchant') || category?.name || { expense: 'Gasto', income: 'Ingreso', transfer: '' }[type], categoryId: category?.id ?? null, merchant: type === 'expense' ? text(f, 'merchant') : '', notes: text(f, 'notes'), reserveId: f.get('reserveId'), parts: readPieces(f), incomeRuleId: d.rule?.incomeRuleId, recurringExpenseId: d.rule?.recurringExpenseId, expectedDate: d.rule?.expectedDate };
      const old = d.id && s.find(d.id), same = f.has('twins') && old && old.type === type && old.categoryId !== (category?.id ?? null) ? twins(s.model, old) : [], changes = [...(before?.type === 'transfer' && type !== 'transfer' ? turnTransfer(s.provider, s.model, before, input) : saveMovement(s.model, input)), ...recategorize(s.model, same, category?.id ?? null)];
      if (type === 'expense') changes.push(...markOnline(s.model, changes[0].record, f.has('net')), ...tripChanges(s, f, changes[0].record, !old));
      if (old) changes.push(...notedDone(s.model, [old.id]));
      // Un sueldo de final de mes que se deja a propósito en su mes no se vuelve a proponer para el siguiente.
      if (!chosen && ownPeriod(s, f) && !(old && old.budgetDate === date)) changes.push(...keepInMonth(s.model, changes[0].record.id));
      return { changes, message: same.length ? `Movimiento guardado y categoría cambiada en ${same.length} más` : 'Movimiento guardado', pour: true, account: input.accountId };
    }
  },
  /** Gastos que se guardaron en una cuenta de inversión. Se pasan a la del banco de la que salieron, solo los marcados. */
  misplaced: {
    open(s) {
      const { list, rules, closed, usual: from } = s.misplaced, name = id => s.accounts.find(a => a.id === id)?.name, banks = listed(active(s).filter(canSpend)), shut = closed > 0 && html`<p class="note-line">${closed === 1 ? 'Hay otro en un mes cerrado' : `Hay otros ${closed} en meses cerrados`}. Para pasar${closed === 1 ? 'lo' : 'los'}, reabre antes el mes en Informes.</p>`;
      if (!list.length && !rules.length) return html`<h2 id="dlg-t">Gastos en inversión</h2><p>Ningún gasto está en una cuenta de inversión.</p>${shut}<div class="acts">${button('Cerrar', 'close')}</div>`;
      const item = (id, title, note, amount, on, more) => html`<li class="imp"><label class="check"><input type="checkbox" name="wrong" value="${id}" ${on ? 'checked' : ''}><span class="what"><span>${title}</span><small class="dim">${note}</small></span></label>${money(amount)}${more}</li>`;
      return form('Gastos en inversión', html`<p>Un gasto sale siempre de una cuenta del banco. Los que marques pasan a la cuenta que elijas, con su fecha, su importe y su categoría.</p>${banks.length ? select('Salieron de', 'accountId', from || banks.length === 1 ? banks : [['', 'Elige la cuenta'], ...banks], from) : html`<p class="note-line">Añade antes la cuenta del banco de la que salieron.</p>`}<p class="effect" role="status" id="move-effect"></p>
        <ul class="rows">${list.map(({ t, twin }) => item(t.id, t.description, `${formatDate(t.bankDate || t.expectedDate || t.budgetDate)}, ${s.label(t.categoryId) ?? 'sin categoría'}, en «${name(t.accountId)}»`, t.amount, !twin, html`<p class="linked">${twin && `En «${name(twin.accountId)}» ya hay uno igual, «${twin.description}», del ${formatDate(twin.bankDate || twin.expectedDate || twin.budgetDate)}. Si es el mismo, borra este. `}${button('Abrir', 'movement', { id: t.id, aria: `Abrir ${t.description}` }, 'link')}</p>`))}${rules.map(r => item(r.id, r.name, `Gasto fijo, ${FREQUENCY[r.frequency].toLowerCase()}, en «${name(r.accountId)}»`, -r.amount, true, ''))}</ul>${shut}<p class="dim">Si alguno es dinero invertido y no un gasto, ábrelo y elige «Entre cuentas».</p>`, 'Guardar', list.length + rules.length > 3 && button('Marcar todos', 'pick-all'));
    },
    draft: () => ({}),
    save(s, f) { const ids = f.getAll('wrong'); if (!ids.length) throw new AppError('Marca los gastos que quieres pasar.'); return { changes: moveExpenses(s.model, ids, f.get('accountId')), message: ids.length === 1 ? '1 gasto cambiado de cuenta' : `${ids.length} gastos cambiados de cuenta` }; }
  },
  /** Dinero entre cuentas propias que cuenta como gasto o ingreso, o dos veces. Todo se decide aquí de una vez y nada cambia hasta guardar. */
  'own-pairs': {
    open(s) {
      const { pairs, doubles, groups, left, later } = s.likely, name = id => s.accounts.find(a => a.id === id)?.name, side = t => html`<small class="dim">${name(t.accountId)}: ${formatDate(t.bankDate)}, ${t.description}</small>`, some = pairs.length + doubles.length + groups.length;
      const row = p => html`<li class="imp"><label class="check"><input type="checkbox" name="pair" value="${p.out.id}:${p.into.id}" ${p.sure && !left.includes(p) ? 'checked' : ''}><span class="what"><span>De ${name(p.out.accountId)} a ${name(p.into.accountId)}</span>${side(p.out)}${side(p.into)}</span></label>${money(p.into.amount)}</li>`, [certain, doubtful] = [true, false].map(sure => pairs.filter(p => p.sure === sure).map(row));
      const group = (g, i) => html`<li class="imp"><div class="check"><span class="what"><span>${g.name}</span><small class="dim">${g.list.length === 1 ? `1 movimiento, ${formatDate(g.list[0].bankDate)}` : `${g.list.length} movimientos`}, en «${name(g.accountId)}»</small></span></div>${money(g.total)}<select name="to-${i}" aria-label="${g.total < 0 ? '¿A qué cuenta fue?' : '¿De qué cuenta vino?'} ${g.name}">${options([['', g.total < 0 ? '¿A qué cuenta fue?' : '¿De qué cuenta vino?'], ...listed(active(s).filter(a => a.id !== g.accountId)), [OUTSIDE, 'Otra cuenta vuestra que no está en la app']], g.to ?? '')}</select>
        ${g.list.length > 1 && html`<details class="linked"><summary>Ver los ${g.list.length}</summary>${g.list.map(t => html`<label class="check"><input type="checkbox" name="one" value="${t.id}" checked><span>${formatDate(t.bankDate)}, ${signed(t.amount)}</span></label>`)}</details>`}</li>`;
      const closed = later > 0 && html`<p class="note-line">${later === 1 ? 'Hay otro en un mes cerrado' : `Hay otros ${later} en meses cerrados`}. Para corregir${later === 1 ? 'lo' : 'los'}, reabre el mes en Informes.</p>`;
      const again = left.length > 0 && html`<details class="after"><summary>Los que dejasteis sin unir (${left.length})</summary><p class="dim">Coinciden en importe y casi en fecha. Marca los que sí sean el mismo dinero.</p><ul class="rows">${left.map(row)}</ul></details>`;
      if (!some && !left.length) return html`<h2 id="dlg-t">Dinero entre vuestras cuentas</h2><p>No hay ningún gasto ni ingreso que parezca dinero entre cuentas. Si conoces uno, ábrelo en Movimientos y elige «Entre cuentas»: la app buscará los demás con ese nombre.</p>${closed}<div class="acts">${button('Cerrar', 'close')}</div>`;
      return form('Dinero entre vuestras cuentas', html`<p>Lo que confirmes aquí deja de contar como gasto y como ingreso.</p>${certain.length > 0 && html`<h3>Están en las dos cuentas</h3><p class="dim">Se unen y los saldos no cambian.</p><ul class="rows">${certain}</ul>`}
        ${doubles.length > 0 && html`<h3>Están contados dos veces</h3><p class="dim">La app añadió esta parte para completar un traspaso y el banco también la trajo. Los marcados se quedan solo con la del banco.</p><ul class="rows">${doubles.map(p => html`<li class="imp"><label class="check"><input type="checkbox" name="double" value="${p.extra.id}:${p.real.id}" ${p.sure ? 'checked' : ''}><span class="what"><span>${name(p.real.accountId)}</span><small class="dim">Del banco: ${formatDate(p.real.bankDate)}, ${p.real.description}</small><small class="dim">Añadido: ${formatDate(p.extra.bankDate)}, ${p.extra.description}</small></span></label>${money(p.real.amount)}</li>`)}</ul>`}
        ${groups.length > 0 && html`<h3>Solo están en una cuenta</h3><p class="dim">Por el nombre parecen vuestros. Elige la otra cuenta y vale para todos los de ese nombre. Si allí falta, se añade y su saldo cambia. Los que no lo sean, déjalos sin elegir.</p><ul class="rows">${groups.map(group)}</ul>`}
        ${doubtful.length > 0 && html`<h3>Comprueba estos</h3><p class="dim">Solo coinciden el importe y la fecha. Márcalos si son el mismo dinero.</p><ul class="rows">${doubtful}</ul>`}${again}${closed}
        ${some > 0 && check('drop', 'No volver a proponer los que deje sin marcar', false)}<p class="effect" role="status" id="own-effect"></p>`, 'Guardar', pairs.length > 3 && button('Marcar todos', 'pick-all'));
    },
    draft: s => { const { pairs, doubles, groups, left } = s.likely, ids = p => [p.out.id, p.into.id]; return { pairs: pairs.map(ids), left: left.map(ids), doubles: doubles.map(p => [p.extra.id, p.real.id]), groups: groups.map(g => ({ key: g.key, ids: g.list.map(t => t.id) })) }; },
    hints(s, f, d) { const { changes, n } = ownChanges(s, f, d); if (!n) return { 'own-effect': 'Ninguno elegido.' }; try { return { 'own-effect': `${n === 1 ? '1 traspaso' : `${n} traspasos`}. ${balancesAfter(s, changes())} ${passes(s, changes())}` }; } catch (e) { return { 'own-effect': e.message }; } },
    save(s, f, d) { const { changes, n } = ownChanges(s, f, d); return { changes: changes(), message: !n ? f.has('drop') ? 'No se volverán a proponer' : 'Sin cambios' : n === 1 ? '1 traspaso corregido' : `${n} traspasos corregidos`, pour: true }; }
  },
  /** Un PDF llegado con «Compartir» puede ser un recibo o un extracto. */
  shared: {
    open: (s, { file, batch, more = 0 }) => html`<h2 id="dlg-t">¿Qué es este PDF?</h2><p class="dim full">${[batch, file.name].filter(Boolean).join(', ')}</p><div class="acts below">${button('Un recibo', 'shared-receipt', {}, 'btn main')}${button('Un extracto del banco', 'shared-statement')}</div>${more > 0 && html`<p>${button(`Son ${more + 1} extractos: guardarlos en Drive`, 'shared-archive')}</p>`}<p>${button('Descartar', 'close', {}, 'link')}</p>`,
    draft: () => ({})
  },
  /** Los extractos guardados de una cuenta y un mes. */
  paper: { open: (s, { id }) => paperDetail(s, id), draft: () => ({}) },
  /** Los movimientos de un grupo de la pantalla de asignar categorías. */
  'sort-moves': {
    open: (s, { group: g }) => html`<h2 id="dlg-t">${g.name}</h2><p class="total listed"><span>${g.list.length === 1 ? '1 movimiento' : `${g.list.length} movimientos`}</span>${money(g.total)}</p><ul class="rows">${g.list.map(t => movementRow(s, t))}</ul><div class="acts shut">${button('Cerrar', 'close')}</div>`,
    draft: () => ({})
  },
  /** Ordenar las cuentas dentro de su grupo. El orden es el de las filas en la página. */
  'order-accounts': {
    open: s => form('Ordenar las cuentas', html`<p>Arrastra cada cuenta por la izquierda o usa las flechas. Se verán así en toda la app.</p>${grouped(active(s)).filter(g => g.list.length > 1).map(g => html`<section><h3 class="lid" style="--t:${TINT[g.type]}">${g.name}</h3><ul class="rows order">${g.list.map(a => html`<li><span class="grip">${icon('asa')}</span><span class="what">${a.name}</span>${button(icon('right'), 'move-row', { id: 'up', aria: `Subir ${a.name}` }, 'step up')}${button(icon('right'), 'move-row', { id: 'down', aria: `Bajar ${a.name}` }, 'step')}<input type="hidden" name="order" value="${a.id}"></li>`)}</ul></section>`)}<p class="dim">Para pasar una cuenta a otro grupo, edítala y cambia su tipo.</p><p class="sr" role="status" id="order-said"></p>`),
    draft: () => ({}),
    save: (s, f) => ({ changes: orderAccounts(s.model, [...f.getAll('order'), ...s.accounts.map(a => a.id).filter(id => !f.getAll('order').includes(id))]), message: 'Cuentas ordenadas' })
  },
  account: {
    open: (s, { a }) => form(a ? 'Editar cuenta' : 'Añadir cuenta', html`${field('Nombre', 'name', html`maxlength="80" required value="${a?.name ?? ''}"`)}${select('Tipo', 'type', Object.entries(ACCOUNT_TYPES), a?.type ?? 'bank')}<div class="pair">${amountField('Saldo inicial (€)', 'openingBalance', a?.openingBalance)}${field('Fecha del saldo', 'openingDate', html`type="date" required value="${a?.openingDate ?? s.model.today}"`)}</div><p class="dim">El saldo que tenía al empezar ese día. Los movimientos se anotan desde entonces.</p>${check('liquid', 'Se puede usar al momento', !a || a.liquid)}${a && html`<p>${button('Ya no usamos esta cuenta: desactivarla', 'set-aside', { id: a.id }, 'link')}</p>`}`, 'Guardar cuenta', a && button('Borrar', 'delete-account', { id: a.id }, 'btn neg')),
    draft: (s, { a }) => a ? { id: a.id, version: a.version } : { id: newId() },
    save: (s, f, d) => ({ changes: saveAccount(s.model, { ...d, name: text(f, 'name'), type: f.get('type'), openingBalance: cents(f, 'openingBalance'), openingDate: f.get('openingDate'), currency: 'EUR', liquid: f.has('liquid'), status: 'active' }), message: 'Cuenta guardada' })
  },
  /** Desactivar una cuenta: cómo quedarán las cifras y qué pasa con lo que aún se cobra o se paga en ella. */
  'account-menu': {
    open: (s, { a }) => html`<h2 id="dlg-t">${a.name}</h2><ul class="cards">${[['balance', 'ajustar', 'Ajustar saldo', 'Si no coincide con el de tu banco'], ['account', 'editar', 'Editar', 'Nombre, tipo y saldo inicial'], ['set-aside', 'archivo', 'Desactivar', 'Si ya no la usáis. Conserva sus movimientos']].map(([act, symbol, name, what]) => html`<li>${button(html`<span class="tile" style="--t:${TINT[a.type]}">${icon(symbol)}</span><span>${name}<small class="dim">${what}</small></span>${icon('right')}`, act, { id: a.id }, 'opt')}</li>`)}</ul><div class="acts">${button('Cancelar', 'close')}</div>`,
    draft: () => ({})
  },
  'set-aside': {
    open(s, { id }) {
      const a = s.model.accounts.find(x => x.id === id), { income, fixed, planned } = dependents(s.model, id), n = income.length + fixed.length + planned.length, { before, count, months, closed } = asideEffect(s.model, id), loose = s.likely.pairs.filter(p => [p.out, p.into].some(t => t.accountId === id)).length;
      const after = (key, was) => html`<b id="after-${key}"></b><small class="dim">ahora ${formatMoney(was)}</small>`, crossed = s.transfers().some(t => s.touches(t, id));
      return form(`Desactivar «${a.name}»`, html`<p>Quedará aparte. No se podrá usar ni contará en ningún total, tampoco en los de meses pasados. No se borra nada: podrás ver lo que contiene y volver a activarla cuando quieras.</p>
        <h3>Así quedarán vuestras cifras</h3>${html`<div class="then">${sums([['Dinero total', after('total', before.total)], ['Ahorro acumulado', after('saved', before.saved)], ['Disponible hoy', after('available', before.available)]])}</div>`}
        ${count > 0 && html`<p class="dim">${count === 1 ? 'Deja de contar 1 movimiento' : `Dejan de contar ${count} movimientos`} de ${months === 1 ? 'un mes' : `${months} meses`}.${closed > 0 && ` ${closed === 1 ? 'Uno de esos meses está cerrado y conserva sus cifras' : `${closed} de esos meses están cerrados y conservan sus cifras`}.`}${crossed && ' El dinero que pasó entre esta cuenta y las demás cuenta como ahorro, no como gasto ni ingreso.'}</p>`}
        ${loose > 0 && html`<p class="note-line">${loose === 1 ? 'Un gasto y un ingreso parecen' : `${loose} gastos e ingresos parecen`} dinero entre esta cuenta y otra. Únelos antes para que no cuenten como gasto o ingreso. ${button('Revisar', 'own-pairs', {}, 'link')}</p>`}
        ${n > 0 && html`<label>${[...income, ...fixed, ...planned].map(x => `«${x.name ?? x.description}»`).slice(0, 3).join(', ')}${n > 3 ? ` y ${n - 3} más` : ''} ${n === 1 ? 'está previsto en esta cuenta. Pasa' : 'están previstos en esta cuenta. Pasan'} a<select name="moveTo">${options([['', 'Elige qué hacer'], ...listed(s.accounts.filter(x => heirs(s.model, id).some(y => y.id === x.id))), ['none', 'Ninguna: deja de contar']], '')}</select></label>`}`, 'Desactivar');
    },
    draft: (s, { id }) => ({ id }),
    hints(s, f, { id }) { const { after } = asideEffect(s.model, id, f.get('moveTo') || 'none'); return Object.fromEntries(['total', 'saved', 'available'].map(k => [`after-${k}`, formatMoney(after[k])])); },
    save: (s, f, { id }) => ({ changes: setAside(s.model, id, f.get('moveTo') ?? ''), message: 'Cuenta desactivada', pour: true })
  },
  /** Un movimiento de una cuenta desactivada, o un traspaso con ella: se ve entero, pero no se cambia. */
  'movement-off': {
    open(s, { kept: t }) {
      const own = t.transferId ? s.transferText(t) : s.accounts.find(a => a.id === t.accountId)?.name, parts = s.shares(t), when = t.bankDate || t.expectedDate || t.budgetDate, reserve = s.uses.get(t.id) && s.model.data.reserves.find(r => r.id === s.uses.get(t.id))?.name;
      return html`<h2 id="dlg-t">${t.description}</h2><p class="total listed"><span>${{ income: 'Ingreso', expense: t.amount > 0 ? 'Devolución' : 'Gasto', transfer: 'Entre cuentas', adjustment: 'Ajuste' }[t.type]}</span>${money(t.transferId ? Math.abs(t.amount) : t.amount)}</p>
        <dl class="facts">${[[t.status === 'posted' ? 'Fecha' : 'Previsto para', formatDate(when)], [t.transferId ? 'Pasó' : 'Cuenta', own], ...(['income', 'expense'].includes(t.type) ? parts.map(p => ['Categoría', `${s.label(p.categoryId) ?? 'Sin categoría'}${parts.length > 1 ? `, ${formatMoney(Math.abs(p.amount))}` : ''}`]) : []), ['Comercio', t.merchant], ['Pagado con', reserve], ['Notas', t.notes]].filter(([, v]) => v).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
        <p class="note-line">«${s.offOf(t)}» está desactivada. Para cambiar este movimiento, vuelve a activarla.</p><div class="acts shut">${button('Cerrar', 'close')}</div>`;
    },
    draft: () => ({})
  },
  balance: {
    open: (s, { a }) => form(`Ajustar saldo de ${a.name}`, html`<p>Según la app hay ${formatMoney(a.balance)}. Escribe el saldo real de hoy.</p>${amountField('Saldo real (€)', 'real', null)}<p class="dim">${a.type === 'investment' ? 'Si hay diferencia, se anota como cambio de valor. Suma o resta en el ahorro, no en «Disponible hoy».' : 'Si hay diferencia, se anota como ajuste. No cuenta como ingreso ni como gasto. Antes, comprueba que no falte un movimiento.'}</p>`, 'Comprobar saldo'),
    draft: (s, { a }) => ({ id: a.id }),
    save(s, f, d) { const { diff, changes } = checkBalance(s.model, d.id, cents(f, 'real')); return { changes, message: diff ? `Ajuste anotado: ${formatMoney(diff)}` : 'El saldo cuadra' }; }
  },
  rule: {
    open(s, { kind, rule: r }) {
      const income = kind === 'income', next = r ? nextDate(s.model, kind, r) ?? s.model.today : s.model.today, reserves = s.model.data.reserves.filter(x => x.status === 'active' || x.id === r?.reserveId);
      return form(r ? `Editar ${income ? 'ingreso' : 'gasto'} fijo` : income ? 'Añadir ingreso fijo' : 'Añadir gasto fijo', html`${field('Concepto', 'name', html`maxlength="80" required placeholder="${income ? 'Sueldo' : 'Alquiler'}" value="${r?.name ?? ''}"`)}<div class="pair">${amountField('Importe (€)', 'amount', r?.amount)}${select('Se repite', 'frequency', Object.entries(FREQUENCY), r?.frequency ?? 'monthly')}</div><div class="pair">${field(income ? 'Próximo cobro' : 'Próximo pago', 'next', html`type="date" required value="${next}"`)}${field('Última fecha (opcional)', 'endDate', html`type="date" value="${r?.endDate ?? ''}"`)}</div>${select('Cuenta', 'accountId', accountsFor(s, kind, r?.accountId), r?.accountId ?? usual(s))}${categoryField(s, r ? r.categoryId : income ? roots(s, kind).find(c => c.name === 'Sueldo')?.id : null)}${income && html`<p class="dim full" id="rule-hint" role="status"></p>`}${income ? select('Persona', 'userId', [['', 'De la familia'], ...named(s.users)], r?.userId) : reserves.length > 0 && select('Se paga con la reserva', 'reserveId', [['', 'Ninguna'], ...named(reserves)], r?.reserveId)}<p class="dim">Cambiar el importe afecta a lo que está por venir. Lo ya anotado no cambia.</p>`, 'Guardar', r && button('Dejar de repetir', 'end-rule', { id: r.id, kind }, 'btn neg'));
    },
    pick: (s, f, { kind }) => ({ kind, title: text(f, 'name') || 'Elige una categoría', row: text(f, 'name') && { payee: text(f, 'name'), text: '', kind: '', amount: kind === 'income' ? 1 : -1 } }),
    draft: (s, { kind, rule: r }) => ({ kind, ...(r ? { id: r.id, version: r.version } : { id: newId() }) }),
    save: (s, f, { kind, ...d }) => ({ changes: saveRule(s.model, kind, { ...d, name: text(f, 'name'), amount: cents(f, 'amount'), frequency: f.get('frequency'), next: f.get('next'), endDate: f.get('endDate') || null, accountId: f.get('accountId'), categoryId: f.get('categoryId') || null, ...(kind === 'income' ? { userId: f.get('userId') || null } : { reserveId: f.get('reserveId') || null }) }), message: kind === 'income' ? 'Ingreso fijo guardado' : 'Gasto fijo guardado' })
  },
  /** Lo que suma una cifra del mes. Al tocar un movimiento se abre para verlo o cambiarlo. */
  'month-moves': {
    open(s, { key, id, index }) {
      const p = s.model.periods[index], { total, rows, exact } = breakdown(s.model, index, key, id, s.online), net = key === 'expense' ? breakdown(s.model, index, 'online', null, s.online) : null, figure = FIGURES[key], name = typeof figure === 'function' ? figure(s, id) : figure, whole = t => Math.abs(t.amount), part = x => !PARTIAL.has(key) || x.amount === whole(x.t) || x.amount === -x.t.amount ? null : ['used', 'jar-out'].includes(key) ? x.amount : -x.amount;
      const reserve = m => s.model.data.reserves.find(r => r.id === m.reserveId)?.name, note = m => html`<li class="mov"><div><span class="tile" style="--t:${look(reserve(m) ?? '').color}">${icon(m.reserveId ? look(reserve(m) ?? '').icon : 'interna')}</span><span class="what"><span>${m.kind === 'savingsTransfer' ? 'Del ahorro al mes' : m.kind === 'release' ? `Sacado de «${reserve(m)}»` : `Aportado a «${reserve(m)}»`}</span><small class="dim">${shortDate(m.date)}${m.kind === 'savingsTransfer' ? '' : m.source === 'savings' ? ', con el ahorro' : ', con el dinero del mes'}</small></span>${money(m.kind === 'release' ? -m.amount : m.amount)}</div></li>`;
      return html`<h2 id="dlg-t">${name}, ${PERIOD(p)}</h2><p class="total listed"><span>${rows.length === 1 ? '1 movimiento' : `${rows.length} movimientos`}</span>${money(total)}</p>${!exact && html`<p class="dim">La cifra es la que se guardó al cerrar el mes. Los movimientos han cambiado después.</p>`}${key === 'shift' && html`<p class="dim">El banco los tiene en otro mes que el que les toca. Suman los de meses posteriores y restan los de este que llegaron después.</p>`}${net?.rows.length > 0 && html`<p>${button(`Por internet: ${formatMoney(net.total)}`, 'month-moves', { kind: 'online' }, 'link')}</p>`}
        ${rows.length ? html`<ul class="rows">${rows.map(x => x.t ? movementRow(s, x.t, x.t.transferId ? { id: s.shown(x.t), own: true } : { part: part(x) }) : note(x.m))}</ul>` : html`<p class="empty">No hay nada este mes.</p>`}<div class="acts shut">${button('Cerrar', 'close')}</div>`;
    },
    draft: () => ({})
  },
  'new-jar': {
    open: () => html`<h2 id="dlg-t">Nuevo tarro</h2><div class="kinds">${[['reserve', 'Reserva', 'Para ir ahorrando: vacaciones, el coche, un seguro. Se llena cuando aportáis dinero.', 0.45, 'vacaciones'], ['budget', 'Presupuesto', 'Un límite para gastar al mes: comida, ocio, ropa. Empieza lleno y baja al gastar.', 0.8, 'super']].map(([act, name, what, level, symbol]) => button(html`${jar(66, 76, level, act === 'reserve' ? '#19c3b2' : '#8be28b', symbol)}<span><b>${name}</b><small class="dim">${what}</small></span>`, act, {}, 'kind'))}</div><div class="acts">${button('Cancelar', 'close')}</div>`,
    draft: () => ({})
  },
  budget: {
    open(s, { categoryId, amount, index }) {
      const p = s.model.periods[index], budgets = s.model.result(index).budgets, parent = s.tree.parent(categoryId);
      return form(categoryId ? `Presupuesto de ${s.label(categoryId)}` : 'Añadir presupuesto', html`${!categoryId && categoryField(s, null, { label: 'Categoría o subcategoría' })}${amountField('Límite al mes (€)', 'amount', amount)}${check('only', `Solo para ${PERIOD(p)}`, false)}<p class="dim">${parent && budgets.some(b => b.categoryId === parent) ? `Está dentro del límite de ${s.category(parent).name}: no se suma otra vez. ` : ''}Los meses cerrados conservan el presupuesto que tenían.</p>`, 'Guardar', categoryId && button('Quitar', 'delete-budget', { id: categoryId }, 'btn neg'));
    },
    draft: (s, { categoryId, index }) => ({ categoryId, index }),
    pick: (s, f, { index }) => ({ kind: 'expense', title: 'Límite para gastar', without: new Set(s.model.result(index).budgets.map(b => b.categoryId)), whole: c => `Toda «${c.name}»`, none: '' }),
    save: (s, f, d) => ({ changes: saveBudget(s.model, { categoryId: d.categoryId ?? chosen(f), amount: cents(f, 'amount'), onlyIndex: f.has('only') ? d.index : null }), message: 'Presupuesto guardado' })
  },
  reserve: {
    open: (s, { reserve: r }) => form(r ? 'Editar reserva' : 'Crear reserva', html`${field('Nombre', 'name', html`maxlength="80" required placeholder="Seguros" value="${r?.name ?? ''}"`)}<div class="pair">${amountField('Objetivo (€, opcional)', 'targetAmount', r?.targetAmount, false)}${field('Para cuándo (opcional)', 'targetDate', html`type="date" value="${r?.targetDate ?? ''}"`)}</div><div class="pair">${amountField('Aportar al mes (€)', 'monthlyAmount', r?.monthlyAmount, false)}${!r && amountField('Apartado ya (€)', 'initial', null, false)}</div>${r ? check('closed', 'Reserva terminada', r.status === 'closed') : html`<p class="dim">Lo apartado ya sale del ahorro acumulado. El dinero sigue en vuestras cuentas: solo cambia para qué es.</p>`}`),
    draft: (s, { reserve: r }) => r ? { id: r.id, version: r.version } : { id: newId() },
    save: (s, f, d) => ({ changes: saveReserve(s.model, { ...d, name: text(f, 'name'), targetAmount: cents(f, 'targetAmount', null), targetDate: f.get('targetDate') || null, monthlyAmount: cents(f, 'monthlyAmount', null), status: f.has('closed') ? 'closed' : 'active' }, cents(f, 'initial', 0)), message: 'Reserva guardada' })
  },
  'reserve-move': {
    open(s, { reserve: r }) {
      const recent = s.model.data.reserveMovements.filter(m => m.reserveId === r.id).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6), names = { contribution: 'Aportado', release: 'Sacado', use: 'Pagado con la reserva' };
      return html`${form(r.name, html`<p>Hay ${formatMoney(reserveBalance(s.model, r.id))} en el tarro.</p><div class="seg two" role="group" aria-label="Qué hacer">${[['in', 'Aportar'], ['out', 'Sacar']].map(([k, n]) => html`<label><input type="radio" name="way" value="${k}" ${k === 'in' ? 'checked' : ''}>${n}</label>`)}</div>${amountField('Importe (€)', 'amount', r.monthlyAmount)}<label><span data-for="in">Sale de</span><span data-for="out">Vuelve a</span><select name="source">${options([['period', 'El disponible de este mes'], ['savings', 'El ahorro acumulado']], 'period')}</select></label>`, 'Mover dinero', button('Editar reserva', 'reserve', { id: r.id }))}${recent.length > 0 && html`<h3 class="recent">Últimos apuntes</h3>${recent.map(m => html`<p class="undo"><span>${formatDate(m.date)}, ${names[m.kind].toLowerCase()} ${formatMoney(m.amount)}</span>${m.kind !== 'use' && button('Deshacer', 'undo-reserve', { id: m.id }, 'link')}</p>`)}`}`;
    },
    draft: (s, { reserve: r }) => ({ id: r.id }),
    save(s, f, d) { const x = { reserveId: d.id, amount: cents(f, 'amount'), source: f.get('source') }, into = f.get('way') === 'in'; return { changes: (into ? contribute : release)(s.model, x), message: into ? 'Dinero apartado' : 'Dinero sacado de la reserva', pour: true }; }
  },
  'use-savings': {
    open: s => form('Pasar ahorro al mes', html`<p>En el ahorro acumulado hay ${formatMoney(s.model.result(s.model.current).saved)}.</p>${amountField('Importe (€)', 'amount', null)}`, 'Pasar al mes'), draft: () => ({}),
    save: (s, f) => ({ changes: useSavings(s.model, cents(f, 'amount')), message: 'Ahorro pasado al mes', pour: true })
  },
  category: {
    open(s, { category: c, parentId = c && s.tree.parent(c.id) }) {
      const full = c && s.tree.subs(c.id).length > 0, inside = kind => roots(s, kind).filter(x => x.id !== c?.id), group = (label, list, value) => list.length > 0 && html`<optgroup label="${label}">${options(list, value)}</optgroup>`, value = parentId || (c?.kind ?? 'expense');
      return form(c ? `Editar ${s.tree.parent(c.id) ? 'subcategoría' : 'categoría'}` : parentId ? `Añadir subcategoría de ${s.category(parentId).name}` : 'Añadir categoría', html`${field('Nombre', 'name', html`maxlength="80" required value="${c?.name ?? ''}"`)}
        ${full ? html`<p class="dim">Tiene subcategorías, así que es una categoría principal.</p>` : html`<label>Dónde va<select name="place">${group('Categoría principal', [['expense', 'De gastos'], ['income', 'De ingresos']].filter(([k]) => !c || k === c.kind), value)}${['expense', 'income'].filter(k => !c || k === c.kind).map(k => group(k === 'expense' ? 'Dentro de una de gastos' : 'Dentro de una de ingresos', named(inside(k)), value))}</select></label>`}
        <fieldset class="picks"><legend>Icono</legend><div id="icons">${iconChoices(c?.name ?? '', c?.icon ?? '')}</div><p class="dim">Vale cualquier otro emoticono: escríbelo en el nombre.</p></fieldset>
        ${c && html`<p class="dim">Sus movimientos se conservan. En los meses cerrados no cambia ningún importe.</p>`}`, 'Guardar', c && button('Borrar', 'delete-category', { id: c.id }, 'btn neg'));
    },
    draft: (s, { category: c }) => c ? { ...c } : { id: newId() },
    save(s, f, d) { const place = f.get('place') ?? d.kind, main = ['expense', 'income'].includes(place); return { changes: saveCategory(s.model, { ...d, name: text(f, 'name'), icon: f.get('icon'), kind: main ? place : s.category(place)?.kind, parentId: main ? null : place }), message: main ? 'Categoría guardada' : 'Subcategoría guardada' }; }
  },
  /** Un icono para cada categoría que aún no lo tiene. */
  icons: {
    open(s) {
      const list = proposeIcons(s.model), roots = new Set(s.model.data.categories.filter(c => s.tree.isRoot(c)).map(c => c.id)), rest = s.model.data.categories.filter(c => !c.icon).length - list.length;
      return form('Iconos para las categorías', html`<p>La app propone uno por el nombre. Quita la marca a los que no quieras. Después puedes cambiar cualquiera al editar la categoría.</p>${button('Marcar o quitar todas', 'pick-all', {}, 'link')}
        <ul class="rows">${list.map(({ category: c, icon: e }) => html`<li class="${roots.has(c.id) ? '' : 'sub'}"><label class="check"><input type="checkbox" name="icon" value="${c.id} ${e}" checked>${tile({ icon: e, color: s.look(c.id).color })}<span>${c.name}</span></label></li>`)}</ul>
        ${rest > 0 && html`<p class="dim">${rest === 1 ? 'Otra categoría se queda' : `Otras ${rest} se quedan`} con su dibujo porque su nombre no dice cuál le va. Puedes ponérselo tú al editarla.</p>`}`, 'Poner los marcados');
    },
    draft: () => ({}),
    save(s, f) { const changes = setIcons(s.model, f.getAll('icon').map(x => { const [id, icon] = x.split(' '); return { id, icon }; })); return { changes, message: changes.length === 1 ? '1 icono puesto' : `${changes.length} iconos puestos` }; }
  },
  'usual-subs': {
    open: s => form('Subcategorías habituales', html`<p class="dim">Toca las que os sirvan. Luego puedes cambiarles el nombre, borrarlas o añadir otras.</p>${usualSubs(s.model).map(({ root, names }) => html`<fieldset class="picks"><legend>${root.name}</legend><div class="cats">${names.map(n => html`<label class="btn"><input type="checkbox" name="sub" value="${root.id}|${n}">${n}</label>`)}</div></fieldset>`)}`, 'Añadir las marcadas', button('Marcar todas', 'pick-all')),
    draft: () => ({}),
    save(s, f) { const picked = f.getAll('sub').map(x => { const [rootId, name] = x.split('|'); return { rootId, name }; }), changes = addSubs(s.model, picked); return { changes, message: changes.length === 1 ? '1 subcategoría añadida' : `${changes.length} subcategorías añadidas` }; }
  },
  /** Categorías y presupuesto escritos como lista: primero el texto y después la revisión, donde aún se puede corregir todo. */
  'budget-list': {
    open: (s, { list = '' }) => form('Cargar una lista', html`<p>Pega o escribe vuestra lista. Primero la categoría y debajo sus subcategorías, con el importe al mes si queréis ponerle un límite. Deja una línea en blanco antes de la siguiente.</p><label>Lista<textarea name="list" rows="11" required placeholder="Ocio&#10;Restaurantes 60,00&#10;Cine 20,00&#10;&#10;Ropa&#10;Niños 40,00&#10;Calzado">${list}</textarea></label><p class="dim">También vale lo copiado de una hoja de cálculo. Todavía no se guarda nada.</p>`, 'Revisar'),
    draft: () => ({}),
    save(s, f) { const list = String(f.get('list')), blocks = readBudgetList(list); if (!blocks.length) throw new AppError('Escribe al menos una categoría.'); return { next: ['budget-review', { list, blocks: mergeList(s.model, blocks) }] }; }
  },
  'budget-review': {
    open(s, { blocks }) {
      const WHAT = [['limit', 'Límite al mes'], ['reserve', 'Reserva: apartar cada mes'], ['none', 'Solo la categoría'], ['skip', 'No añadir']], PLAIN = WHAT.slice(2), listed = x => x.asked !== undefined && html`<small class="dim" data-asked="${moneyInput(x.asked)}">En la lista: ${formatMoney(x.asked)}</small>`;
      const amount = (name, x, label) => html`<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="${label}" value="${x.amount === null ? '' : moneyInput(x.amount)}">`, differs = blocks.some(b => [b, ...b.lines].some(x => x.asked !== undefined)), incomes = blocks.some(b => b.kind === 'income');
      const place = (b, i) => { const all = roots(s, b.kind); return html`<label>En la app<select name="place-${i}">${options([['new', 'Categoría nueva'], ...all.filter(c => c.name !== b.name && c.id === b.id).map(c => [`rename:${c.id}`, `Cambia el nombre de «${c.name}»`]), ...all.map(c => [`use:${c.id}`, plain(c.name) === plain(b.name) ? 'La que ya tenéis' : `Dentro de «${c.name}»`]), ['skip', 'No añadir']], b.id ? `${b.mode}:${b.id}` : b.mode)}</select></label>`; };
      const line = (b, i) => (l, k) => html`<li class="${b.kind === 'income' ? 'bare' : ''}"><span>${l.name}${listed(l)}</span>${b.kind !== 'income' && amount(`amount-${i}-${k}`, l, `Importe de ${l.name}`)}<select name="what-${i}-${k}" aria-label="Qué es ${l.name}">${options(b.kind === 'income' ? PLAIN : WHAT, l.what)}</select></li>`;
      return form('Revisa la lista', html`<p>Toca una categoría para ver y corregir lo que lleva dentro. No se guarda nada hasta que pulses «Guardar».</p>${differs && html`<div class="why"><p>Algunos importes ya estaban en la app con otro valor. Se dejan como están.</p>${button('Usar los de la lista', 'use-list')}</div>`}
        ${blocks.map((b, i) => html`<details class="plan" ${blocks.length < 4 || [b, ...b.lines].some(x => x.asked !== undefined || ['reserve', 'skip'].includes(x.what)) ? 'open' : ''}><summary><span><b>${b.name}</b><small class="dim" data-place="${i}"></small></span>${b.kind !== 'income' && html`<span class="num" data-block="${i}"></span>`}</summary>${place(b, i)}${b.lines.length > 0 && html`<ul>${b.lines.map(line(b, i))}</ul>`}
        ${b.kind !== 'income' && html`${!b.lines.length && html`<label>Límite al mes (€, opcional)${amount(`amount-${i}`, b, `Límite de ${b.name}`)}${listed(b)}</label>`}`}</details>`)}
        <p class="total"><span>Límites en total, al mes</span><span class="num" data-block="all"></span></p><p class="dim">Las inversiones no son un gasto: el dinero sigue siendo vuestro. Lo que se paga una vez al año va mejor como reserva, que se llena poco a poco.${incomes ? ' Los ingresos no llevan límite: su importe y su día de cobro se ponen en Planificación, «Ingresos fijos».' : ''}</p>`, 'Guardar', button('Volver', 'budget-list', { aria: 'Volver a la lista' }));
    },
    draft: (s, { blocks }) => ({ blocks }),
    save(s, f, d) {
      const { changes, count } = loadBudgetList(s.model, reviewed(f, d.blocks)), n = (x, one, many) => x ? [`${x} ${x === 1 ? one : many}`] : [], parts = [...n(count.categories, 'categoría nueva', 'categorías nuevas'), ...n(count.limits, 'límite', 'límites'), ...n(count.reserves, 'reserva', 'reservas')];
      return { changes, message: parts.length ? `Guardado: ${parts.join(', ').replace(/, ([^,]*)$/, ' y $1')}` : 'Lista guardada' };
    }
  },
  'category-rule': {
    open: (s, { rule: r }) => form(r ? 'Editar regla' : 'Añadir regla', html`${field('Si el texto del banco contiene', 'pattern', html`maxlength="200" required placeholder="Panadería" value="${r?.pattern ?? ''}"`)}${categoryField(s, r?.categoryId)}<p class="dim">No distingue mayúsculas ni tildes. Se usa en las próximas importaciones; lo ya guardado no cambia.</p>`, 'Guardar', r && button('Borrar', 'delete-category-rule', { id: r.id }, 'btn neg')),
    draft: (s, { rule: r }) => r ? { id: r.id, version: r.version, priority: r.priority } : { id: newId() },
    pick: (s, f) => ({ kind: null, title: text(f, 'pattern') || 'Elige una categoría', none: '' }),
    save: (s, f, d) => ({ changes: saveCategoryRule(s.model, { ...d, pattern: text(f, 'pattern'), categoryId: chosen(f) }), message: 'Regla guardada' })
  },
  'period-type': {
    open: s => form('Cómo contáis los meses', html`${select('Tipo de periodo', 'type', [['calendarMonth', 'Mes natural'], ['customCycle', 'Ciclo que empieza otro día'], ['manual', 'Periodos con fechas a mano']], s.config.periodType)}<label data-for="customCycle">Empieza el día (1 a 28)<input name="startDay" type="number" min="1" max="28" value="${s.config.cycleStartDay ?? 28}"></label><p class="dim">Los meses ya cerrados no cambian. El primer periodo nuevo empieza al día siguiente del último cierre.</p>`), draft: () => ({}),
    save: (s, f) => ({ changes: savePeriodType(s.configRows, { type: f.get('type'), startDay: +f.get('startDay') }), message: 'Periodo guardado' })
  },
  /** La regla: qué ingresos son sueldos y desde cuándo se considera final de mes. */
  salaries: {
    open(s) {
      const { salaries } = s.model, list = s.tree.list('income'), on = salaries.days > 0;
      return form('Sueldos de final de mes', html`${check('on', 'Cuentan para el mes siguiente', on)}<label>Cuántos días antes de acabar el mes<input name="days" type="number" inputmode="numeric" min="1" max="20" required value="${usualDays(s.model)}"></label><p class="dim full" id="salary-hint" role="status"></p>
        <fieldset class="boxes"><legend>Qué ingresos son sueldos</legend>${list.map(c => html`<label class="check"><input type="checkbox" name="salary" value="${c.id}" ${salaries.ids.has(c.id) ? 'checked' : ''}> ${s.label(c.id)}</label>`)}</fieldset><p class="dim">La fecha del banco y los saldos no cambian. Los demás ingresos cuentan para el mes en que entran.</p>`);
    },
    draft: () => ({}),
    save(s, f) { const picked = f.getAll('salary'); return { changes: saveSalaryRule(s.model, { days: f.has('on') ? Number(f.get('days')) : 0, categories: picked.filter(id => !picked.includes(s.tree.parent(id))) }), message: f.has('on') ? 'Los sueldos de final de mes cuentan para el siguiente' : 'Cada sueldo cuenta para el mes en que entra', pour: true }; }
  },
  /** Sueldos ya guardados que todavía cuentan para el mes en que entraron. Nada cambia hasta guardar. */
  'salary-moves': {
    open(s) {
      const { list, closed } = strays(s.model), shut = closed > 0 && html`<p class="note-line">${closed === 1 ? 'Hay otro en un mes cerrado' : `Hay otros ${closed} en meses cerrados`}. Para pasar${closed === 1 ? 'lo' : 'los'}, reabre antes el mes en Informes.</p>`;
      if (!list.length) return html`<h2 id="dlg-t">Sueldos de final de mes</h2><p>Todos cuentan ya para el mes que les toca.</p>${shut}<div class="acts">${button('Cerrar', 'close')}</div>`;
      return form('Sueldos de final de mes', html`<p>Estos sueldos ya guardados entraron a final de mes. Los que marques pasan a contar para el mes siguiente. La fecha del banco y los saldos no cambian.</p><ul class="rows">${list.map(({ t, from, to }) => html`<li class="imp"><label class="check"><input type="checkbox" name="salary" value="${t.id}" checked><span class="what"><span>${t.description}</span><small class="dim">${t.bankDate ? 'Entró' : 'Previsto'} el ${formatDate(t.bankDate || t.expectedDate)}. Pasa de ${from.name.toLowerCase()} a ${PERIOD(to)}</small></span></label>${money(t.amount)}</li>`)}</ul><p class="effect" role="status" id="salary-effect"></p>${shut}<p class="dim">Los que dejes sin marcar se quedan en su mes y no se volverán a proponer.</p>`, 'Guardar', list.length > 3 && button('Marcar todos', 'pick-all'));
    },
    draft: s => ({ ids: strays(s.model).list.map(x => x.t.id) }),
    save(s, f, { ids }) { const chosen = new Set(f.getAll('salary')), n = chosen.size; return { changes: settleStrays(s.model, ids, chosen), message: !n ? 'Se quedan en su mes' : n === 1 ? '1 sueldo pasado al mes siguiente' : `${n} sueldos pasados al mes siguiente`, pour: true }; }
  },
  /** El sueldo con el que empezó el mes, entre los ingresos ya guardados: se elige y pasa a contar como tal. */
  'first-salary': {
    open(s) {
      const x = s.firstPay; if (!x) return firstDone(); const kinds = salaryCategories(s.model), month = PERIOD(x.period), only = x.found.length === 1, all = [['', 'No es un sueldo'], ...(kinds.length ? kinds.map(c => [c.id, s.label(c.id)]) : [['yes', 'Es un sueldo']])];
      const like = kinds.some(c => c.id === x.categoryId) ? x.categoryId : all[1][0], more = t => { const n = alike(s.model, t).length; return n > 0 && (n === 1 ? ' Hay 1 más con ese nombre y recibirá la misma categoría.' : ` Hay ${n} más con ese nombre y recibirán la misma categoría.`); };
      return form(`El sueldo con el que empezó ${x.period.name.toLowerCase()}`, html`<p>${startsWith(x)} ${only ? 'Este ingreso ya guardado puede serlo.' : 'Elige cuál de estos ingresos ya guardados lo fue.'} Pasará a contar para ${month}. La fecha del banco y los saldos no cambian.</p><ul class="rows">${x.found.map(t => html`<li class="imp"><div class="check"><span class="what"><span>${t.description}</span><small class="dim">Entró el ${formatDate(t.bankDate)} en «${s.accounts.find(a => a.id === t.accountId)?.name}». ${t.categoryId ? `Ahora es ${s.label(t.categoryId)}.` : 'Sin categoría.'}${more(t)}</small></span></div>${money(t.amount)}<select name="pay-${t.id}" aria-label="Qué es ${t.description}">${options(all, only ? like : '')}</select></li>`)}</ul>${others(x)}<p class="effect" role="status" id="pick-effect"></p>`, 'Guardar', button(only ? 'No es este' : 'Ninguno de estos', x.write ? 'write-salary' : 'no-first-salary'));
    },
    draft: s => ({ ids: s.firstPay?.found.map(t => t.id) ?? [] }),
    save(s, f, { ids }) { const picked = pickedPays(f, ids); return { changes: chooseFirstSalary(s.model, picked), message: picked.size === 1 ? 'Sueldo elegido' : `${picked.size} sueldos elegidos`, pour: true }; }
  },
  /** No está entre lo guardado, porque entró antes de que empezara la cuenta: se saca del saldo inicial para que cuente como ingreso. */
  'write-salary': {
    open(s) {
      const x = s.firstPay; if (!x) return firstDone(); const month = PERIOD(x.period), account = s.accounts.find(a => a.id === x.accountId);
      return form(`El sueldo con el que empezó ${x.period.name.toLowerCase()}`, html`<p>${startsWith(x)} No está entre tus movimientos porque «${account?.name}» empieza en la app el ${formatDate(account?.openingDate)}: ese dinero va dentro de su saldo inicial.</p>${others(x)}${x.closed > 0 && html`<p class="note-line">En esos días hay ingresos en un mes cerrado. Si el sueldo es uno de ellos, reabre antes el mes en Informes.</p>`}<p>Si escribes cuánto fue, contará como ingreso de ${month}. Los próximos llegan al importar, sin escribirlos.</p>${field('Descripción', 'description', html`maxlength="120" required value="${x.name}"`)}<div class="pair">${amountField('Importe (€)', 'amount', null)}${field('Día en que entró', 'date', html`type="date" required min="${x.from}" max="${addDays(x.period.from, 4)}" value="${x.date}"`)}</div>${select('Cuenta', 'accountId', listed(keep(s, x.accountId)), x.accountId)}<p class="effect" role="status" id="first-effect"></p>`, 'Guardar', button('No hace falta', 'no-first-salary'));
    },
    draft: s => ({ categoryId: s.firstPay?.categoryId ?? null }),
    save: (s, f, d) => ({ changes: addFirstSalary(s.model, { ...d, amount: cents(f, 'amount'), date: f.get('date'), accountId: f.get('accountId'), description: text(f, 'description') }), message: 'Sueldo anotado', pour: true })
  },
  period: {
    open: (s, { period: p }) => form(p ? 'Editar periodo' : 'Añadir periodo', html`${field('Nombre', 'name', html`maxlength="80" required value="${p?.name ?? ''}"`)}<div class="pair">${field('Primer día', 'startDate', html`type="date" required value="${p?.startDate ?? s.model.next.from}"`)}${field('Último día', 'endDate', html`type="date" required value="${p?.endDate ?? s.model.next.to}"`)}</div>`, 'Guardar', p && button('Borrar', 'delete-period', { id: p.id }, 'btn neg')),
    draft: (s, { period: p }) => p ? { id: p.id, version: p.version } : { id: newId() },
    save: (s, f, d) => ({ changes: saveManualPeriod(s.model, { ...d, name: text(f, 'name'), startDate: f.get('startDate'), endDate: f.get('endDate') }), message: 'Periodo guardado' })
  },
  'close-period': {
    open(s) {
      const i = nextToClose(s.model), p = s.model.periods[i], r = s.model.live(i), c = snapshot(r, i ? s.model.live(i - 1) : null), left = s.model.data.transactions.filter(t => t.status !== 'posted' && t.type !== 'transfer' && t.budgetDate <= p.to).length, late = strays(s.model).list.filter(x => x.from === p).length;
      return form(`Cerrar ${PERIOD(p)}`, html`<p>Se guardará esta foto del mes. Después no se podrán cambiar sus movimientos sin reabrirlo.</p>${sums([['Saldo inicial', c.openingBalance], ['Ingresos reales', c.income], ['Gastos reales', -c.expenses], ...(c.adjustments ? [['Ajustes', c.adjustments]] : []), ...(c.shift ? [['Cobros y pagos de otro mes', c.shift]] : []), ['Saldo final', c.closingBalance, 1], ['En reservas', c.reserves], ['Pasa al ahorro', c.available]])}${left > 0 && html`<p class="dim">${left === 1 ? 'Queda 1 movimiento pendiente, que seguirá en el mes actual.' : `Quedan ${left} movimientos pendientes, que seguirán en el mes actual.`}</p>`}${late > 0 && html`<div class="why"><p>${late === 1 ? 'Un sueldo de final de mes cuenta' : `${late} sueldos de final de mes cuentan`} todavía para ${p.name.toLowerCase()}. Después de cerrar no se ${late === 1 ? 'podrá' : 'podrán'} pasar al siguiente.</p>${button('Revisar', 'salary-moves')}</div>`}`, 'Cerrar mes');
    }, draft: s => ({ index: nextToClose(s.model) }), save: (s, f, d) => ({ close: d.index, message: 'Mes cerrado' })
  },
  reopen: {
    open: (s, { index }) => form(`Reabrir ${PERIOD(s.model.periods[index])}`, html`<p>El cierre actual se conserva en el historial. Al cerrarlo de nuevo se guardará otro.</p>${field('Motivo', 'reason', html`maxlength="500" required placeholder="Faltaba un recibo"`)}`, 'Reabrir mes'),
    draft: (s, { index }) => ({ index }), save: (s, f, d) => ({ changes: reopenPeriod(s.model, d.index, text(f, 'reason')), message: 'Mes reabierto' })
  }
};

const free = m => formatMoney(m.result(m.current).available), passes = (s, changes) => { const now = free(s.model), then = free(modelAfter(s.model, changes)); return now === then ? `«Disponible hoy» sigue en ${now}.` : `«Disponible hoy» pasará de ${now} a ${then}.`; };
/** Cómo cambian los saldos de las cuentas. */
const balancesAfter = (s, changes) => { const then = modelAfter(s.model, changes).accounts, moved = s.accounts.filter(a => then.find(x => x.id === a.id).balance !== a.balance).map(a => `«${a.name}» pasará de ${formatMoney(a.balance)} a ${formatMoney(then.find(x => x.id === a.id).balance)}`); return moved.length ? `${moved.join(' y ')}.` : 'Los saldos no cambian.'; };
/** Textos que dependen de lo que se va eligiendo en algunos formularios: { id del elemento: texto }. */
export function hints(s, name, now, draft) {
  const { salaries, periods, current } = s.model, p = periods[current];
  if (FORMS[name].hints) return FORMS[name].hints(s, now, draft);
  if (name === 'misplaced' && now.has('accountId')) { const ids = now.getAll('wrong'); if (!ids.length || !now.get('accountId')) return { 'move-effect': ids.length ? 'Elige la cuenta y verás cómo quedan los saldos.' : 'Ninguno marcado.' }; try { return { 'move-effect': balancesAfter(s, moveExpenses(s.model, ids, now.get('accountId'))) }; } catch (e) { return { 'move-effect': e.message }; } }
  if (name === 'rule') { const date = now.get('next'), to = date && salaries.dateFor({ type: 'income', categoryId: now.get('categoryId') || null, description: text(now, 'name') }, date); return { 'rule-hint': to && to !== date ? `Entra a final de mes, así que cuenta para ${PERIOD(periodOf(s.model.calendar, to))}. Igual con los siguientes.` : '' }; }
  if (name === 'salaries') { const days = Number(now.get('days')); return { 'salary-hint': !now.has('on') ? 'Ahora cada sueldo contará para el mes en que entra.' : days >= 1 && days <= 20 ? `En ${p.name.toLowerCase()}, los que entren desde el ${formatDate(addDays(p.to, 1 - days))}. Si uno llega ya en el mes nuevo, cuenta para ese mismo mes.` : '' }; }
  if (name === 'salary-moves' && draft.ids?.length) return { 'salary-effect': passes(s, settleStrays(s.model, draft.ids, new Set(now.getAll('salary')))) };
  if (name === 'first-salary' && draft.ids?.length) { const picked = pickedPays(now, draft.ids); return { 'pick-effect': picked.size ? passes(s, chooseFirstSalary(s.model, picked)) : 'Ninguno elegido.' }; }
  if (name === 'write-salary' && now.has('amount')) {
    const amount = parseMoney(text(now, 'amount')); if (!(amount > 0) || !now.get('date')) return { 'first-effect': 'Los saldos de hoy no cambian: el importe se resta del saldo inicial.' };
    try { return { 'first-effect': `${passes(s, addFirstSalary(s.model, { ...draft, amount, date: now.get('date'), accountId: now.get('accountId'), description: 'Sueldo' }))} El saldo de hoy de la cuenta no cambia.` }; } catch (e) { return { 'first-effect': e.message }; }
  }
  return {};
}
