// La parte del sueldo que paga cada persona: qué meses están pagados, cuáles faltan y qué pagos hay que asignar.
import { html } from './html.js';
import { icon, jar, TINT } from './drawings.js';
import { button, euros, money, movementRow, PERIOD, sums, top } from './common.js';
import { categoryField } from './picker.js';
import { check, field, form, options, select, text } from './forms.js';
import { formatMoney } from '../domain/money.js';
import { addMonths, formatDate, shortDate } from '../domain/dates.js';
import { periodOf } from '../domain/periods.js';
import { inYear, NOT_ONE } from '../domain/dues.js';
import { assignPayment, formatRate, markPaid, parseRate, saveDue, tryDue } from '../usecases/dues.js';
import { AppError } from '../data/errors.js';
import { newId } from '../data/schema.js';

const find = (s, id) => s.dues.list.find(b => b.id === id) ?? null, SHOWN = 4, MANY = 40;
export const monthIn = (s, id, from) => find(s, id)?.months.find(m => m.period.from === from) ?? null;
/** Cómo llamarlo: como la categoría de los pagos, si todas las personas usan la misma. */
export function dueTitle(s) { const names = new Set(s.dues.list.map(b => s.brief(b.category))); return (names.size === 1 && [...names][0]) || 'Parte del sueldo'; }
const both = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list.at(-1)}` : list[0] ?? '', count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ACCRUAL = m => `${m.period.name} ${m.period.label}`, lastPaid = m => m.parts.map(x => x.t.bankDate).sort().at(-1);

function monthRow(s, b, m) {
  const got = m.paid + m.marked, note = m.done ? m.parts.length ? `Pagado el ${formatDate(lastPaid(m))}` : 'Marcado como pagado' : got ? `Hay ${formatMoney(got)} de ${formatMoney(m.due)}` : `${formatRate(b.rate)} de ${formatMoney(m.base)}`;
  return html`<li class="mov"><button type="button" data-do="due-month" data-id="${b.id} ${m.period.from}" aria-haspopup="dialog"><span class="tile" style="--t:${m.done ? 'var(--jade)' : 'var(--coral)'}">${icon(m.done ? 'ok' : 'cuotas')}</span><span class="what"><span>${ACCRUAL(m)}</span><small class="dim">${note}</small></span>${money(m.done ? got : m.missing)}</button></li>`;
}
/** «marzo y abril 2027», o con el año en cada uno si no es el mismo. */
const inMonths = list => new Set(list.map(p => p.label)).size > 1 ? both(list.map(PERIOD)) : `${both(list.map(p => p.name.toLowerCase()))} ${list[0].label}`;
/** Para qué meses se ha usado un pago. */
const usedFor = p => p.to.length || p.left > 0 ? [p.to.length && `para ${inMonths(p.to.map(x => x.month.period))}`, p.left > 0 && `${formatMoney(p.left)} por adelantado`].filter(Boolean).join(', ') : 'devuelto';
/** Lo que cuenta de un pago, y su total si está dividido. */
const partOf = (amount, t) => `${formatMoney(amount)}${amount === -t.amount ? '' : ` de un pago de ${formatMoney(-t.amount)}`}`;
const paymentRow = (s, p) => { const l = s.look(p.books[0].category), body = html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span><span class="what"><span>${p.t.description}</span><small class="dim">${shortDate(p.t.bankDate)}, ${p.amount !== -p.t.amount && `parte de ${formatMoney(-p.t.amount)}, `}${usedFor(p)}</small></span>${money(p.amount)}`; return html`<li class="mov">${s.canEdit ? html`<button type="button" data-do="due-payment" data-id="${p.t.id}" aria-haspopup="dialog">${body}</button>` : html`<div>${body}</div>`}</li>`; };

function person(s, b) {
  const owed = b.months.filter(m => !m.done), paid = b.months.filter(m => m.done).reverse(), rows = list => html`<ul class="rows">${list.map(m => monthRow(s, b, m))}</ul>`;
  return html`<section><div class="head"><h2>${b.name}</h2>${s.canEdit && button('Cambiar', 'due', { id: b.id, aria: `Cambiar el registro de ${b.name}` }, 'link')}</div><p class="dim lead">${formatRate(b.rate)} de ${both(b.incomes.map(id => s.brief(id) ?? 'una categoría borrada'))}, desde ${PERIOD(periodOf(s.model.calendar, b.from) ?? { name: formatDate(b.from), label: '' })}.</p>
    ${!b.months.length && html`<p class="empty">Todavía no hay ningún sueldo en ${b.incomes.length === 1 ? 'esa categoría' : 'esas categorías'} desde entonces.</p>`}
    ${owed.length > 0 && html`<h3>Por pagar</h3>${rows(owed)}${s.canEdit && owed.length > 1 && html`<p>${button('Marcar varios como pagados', 'due-done', { id: b.id })}</p>`}`}
    ${b.ahead > 0 && html`<p class="note-line">Hay ${formatMoney(b.ahead)} pagados por adelantado. Se descontarán del próximo mes.</p>`}
    ${paid.length > 0 && html`<h3>Pagados</h3>${rows(paid.slice(0, SHOWN))}${paid.length > SHOWN && html`<details data-fold="paid-${b.id}" ${s.folds.has(`paid-${b.id}`) ? 'open' : ''}><summary>${count(paid.length - SHOWN, 'mes anterior', 'meses anteriores')}</summary>${rows(paid.slice(SHOWN))}</details>`}`}
    ${b.payments.length > 0 && html`<details data-fold="pays-${b.id}" ${s.folds.has(`pays-${b.id}`) ? 'open' : ''}><summary>Sus pagos (${b.payments.length})</summary><ul class="rows">${b.payments.slice().reverse().map(p => paymentRow(s, p))}</ul></details>`}</section>`;
}
export function duesView(s) {
  const { list } = s.dues, { payments, incomes } = s.toAssign, year = s.model.today.slice(0, 4);
  if (!list.length) return html`${top('Parte del sueldo', 'Lo que pagáis según lo que ganáis')}<div class="sheet">${s.notices}<p class="lead">Para una cuota, un donativo o cualquier pago que sea un porcentaje de vuestros sueldos. La app calcula cuánto toca cada mes, busca los pagos entre lo que ya está guardado y dice qué falta. Cada persona lleva su propio registro.</p>${s.canEdit && button('Empezar', 'due', {}, 'btn main')}</div>`;
  const jars = b => { const { due, paid } = inYear(b, year); return html`<li><div><span class="pic">${jar(82, 92, due ? paid / due : b.missing ? 0 : 1, b.missing ? '#ff9a6b' : TINT.ingresos, b.missing ? 'cuotas' : 'ok')}</span><span class="bn">${b.name}</span><span>${b.missing ? html`Faltan ${money(b.missing)}` : b.months.length ? 'Todo pagado' : 'Sin sueldos aún'}</span>${due > 0 && html`<span class="dim">${euros(paid)} de ${euros(due)} en ${year}</span>`}</div></li>`; };
  return html`${top(dueTitle(s), '', s.canEdit && button('Añadir otra persona', 'due'))}<div class="sheet">${s.notices}
    ${payments.length > 0 && s.canEdit && html`<section class="eq block"><h2>${payments.length === 1 ? 'Un pago por asignar' : `${payments.length} pagos por asignar`}</h2><p class="lead">${payments.length === 1 ? `Parece un pago de aquí, pero la app no está segura${list.length > 1 ? ' de quién es' : ''}. No cuenta hasta que lo digas.` : `Parecen pagos de aquí, pero la app no está segura${list.length > 1 ? ' de quién son' : ''}. No cuentan hasta que lo digas.`}</p>${button('Revisar', 'due-review', {}, 'btn main')}</section>`}
    ${incomes.length > 0 && html`<section class="eq block"><h2>${incomes.length === 1 ? 'Un sueldo sin persona' : `${incomes.length} sueldos sin persona`}</h2><p class="lead">Su categoría no dice de quién ${incomes.length === 1 ? 'es, así que no cuenta' : 'son, así que no cuentan'}. ${s.canEdit && 'Tócalo y elige la que le corresponde.'}</p><ul class="rows">${incomes.slice(0, 6).map(t => movementRow(s, t))}</ul></section>`}
    <ul class="buds">${list.map(jars)}</ul><div class="grid after">${list.map(b => person(s, b))}</div></div>`;
}
/** Avisos para Inicio y Movimientos: lo que falta por pagar y los pagos que hay que asignar. */
export function dueNotes(s) { const { list } = s.dues, missing = list.reduce((n, b) => n + b.missing, 0), n = list.length ? s.toAssign.payments.length : 0, title = list.length && dueTitle(s); return [missing > 0 && `Faltan ${formatMoney(missing)} por pagar de «${title}»`, n > 0 && `${count(n, 'pago', 'pagos')} por asignar en «${title}»`].filter(Boolean); }

/** Una fila de configuración de este apartado, en palabras, para elegir entre dos cambios a la vez. */
export function dueText(s, { key = '', value }) {
  const name = id => find(s, id)?.name ?? 'otra persona', month = date => PERIOD(periodOf(s.model.calendar, date) ?? { name: formatDate(date), label: '' }), [kind, id = '', from = ''] = key.split(':'), [first, second] = String(value ?? '').split(' ');
  if (kind === 'cuota') { try { const x = JSON.parse(value); return `Registro de ${x.name}: ${formatRate(x.rate)}, desde ${month(x.from)}`; } catch { return 'Registro de una persona'; } }
  if (kind === 'cuota-pago') return first === NOT_ONE ? 'Pago que no cuenta' : `Pago de ${name(first)}${second ? `, para ${month(second)}` : ''}`; return kind === 'cuota-fuera' ? `${name(id)}, ${month(from)}: marcado como pagado` : '';
}

const gone = () => html`<h2 id="dlg-t">Ya no está</h2><p>Ese mes ya no tiene sueldos en este registro.</p><div class="acts">${button('Cerrar', 'close')}</div>`;
const input = (f, d) => ({ id: d.id, name: text(f, 'name'), rate: parseRate(text(f, 'rate')), incomes: f.getAll('income'), category: f.get('categoryId') || '', from: f.get('from') });
/** Las categorías que no se pueden marcar porque ya cuentan para otra persona: identificador → por qué. */
const taken = (s, own) => new Map(s.dues.list.filter(b => b.id !== own).flatMap(b => s.tree.list('income').flatMap(c => b.incomes.some(id => s.tree.within(id, c.id)) ? [[c.id, `cuenta para ${b.name}`]] : b.incomes.some(id => s.tree.within(c.id, id)) ? [[c.id, `incluye el de ${b.name}`]] : [])));
/** Para empezar: el primer mes con sueldo de los últimos doce. */
function startAt({ data, salaries, calendar, today }) { const first = addMonths(today, -11, 1), dates = data.transactions.filter(t => t.status === 'posted' && t.budgetDate >= first && salaries.is(t)).map(t => t.budgetDate).sort(); return periodOf(calendar, dates[0] ?? today)?.from; }

/** Lo que saldría con lo que hay ahora en el formulario. */
function result(s, b) {
  if (!b) return ''; if (!b.months.length) return 'Todavía no hay ningún sueldo guardado en esas categorías desde ese mes.'; const total = k => b.months.reduce((n, m) => n + m[k], 0), paid = b.payments.length;
  return `${count(b.months.length, 'mes', 'meses')} con sueldo: ${formatMoney(total('base'))}. Tocan ${formatMoney(total('due'))}${paid ? `, y entre lo guardado hay ${count(paid, 'pago', 'pagos')} por ${formatMoney(b.payments.reduce((n, p) => n + p.amount, 0))}` : ', y todavía no hay ningún pago en esa categoría'}.`;
}

export const DUE_FORMS = {
  due: {
    open(s, { id = null }) {
      const b = find(s, id), like = s.dues.list[0], used = taken(s, id), { salaries, calendar, next } = s.model, list = s.tree.list('income'), all = [...list.filter(c => salaries.ids.has(c.id)), ...list.filter(c => !salaries.ids.has(c.id))], pays = all.filter(c => salaries.ids.has(c.id) && !used.has(c.id)), leaves = pays.filter(c => !pays.some(x => s.tree.parent(x.id) === c.id)), own = new Set(b ? all.filter(c => b.incomes.some(x => s.tree.within(x, c.id))).map(c => c.id) : like || leaves.length === 1 ? leaves.map(c => c.id) : []);
      const from = b ? periodOf(calendar, b.from)?.from : like ? periodOf(calendar, like.from)?.from : startAt(s.model), months = calendar.filter(p => p.from <= next.from || p.from === from).reverse().map(p => [p.from, `${p.name} ${p.label}`]);
      return form(b ? `Registro de ${b.name}` : like ? 'Añadir otra persona' : 'Parte del sueldo', html`<div class="pair">${field('De quién es', 'name', html`maxlength="40" required autocomplete="off" value="${b?.name ?? ''}"`)}${field('Porcentaje', 'rate', html`inputmode="decimal" maxlength="8" required autocomplete="off" placeholder="7,5" value="${b || like ? formatRate((b ?? like).rate) : ''}"`)}</div>
        <fieldset class="boxes"><legend>Qué ingresos suyos cuentan</legend>${all.map(c => check('income', used.has(c.id) ? html`${s.label(c.id)} <small class="dim">${used.get(c.id)}</small>` : s.label(c.id), own.has(c.id), '', html`value="${c.id}" ${used.has(c.id) ? 'disabled' : ''}`))}</fieldset><p class="dim">Cuenta lo que entra en la cuenta. Si no hay una categoría para cada sueldo, créalas antes en Categorías.</p>
        ${categoryField(s, (b ?? like)?.category, { label: 'Categoría de los pagos' })}
        ${select('Desde qué mes', 'from', months, from)}<p class="effect" role="status" id="due-hint"></p>`, 'Guardar', b && button('Quitar', 'due-remove', { id }, 'btn neg'));
    },
    pick: () => ({ kind: 'expense', title: 'Categoría de los pagos', none: '' }),
    draft: (s, { id = null }) => ({ id: id ?? newId() }),
    hints: (s, f, d) => ({ 'due-hint': result(s, tryDue(s.model, input(f, d))) }),
    save(s, f, d) { const x = input(f, d); return { changes: saveDue(s.model, x), message: `Registro de ${x.name} guardado` }; }
  },
  'due-month': {
    open(s, { id, from }) {
      const b = find(s, id), m = monthIn(s, id, from); if (!m) return gone(); const at = `${id} ${from}`, pays = b.payments.filter(p => p.to.some(x => x.month === m));
      return html`<h2 id="dlg-t">${ACCRUAL(m)}, ${b.name}</h2>${sums([['Sueldos del mes', m.base], [`Le toca el ${formatRate(b.rate)}`, m.due], ...(m.paid ? [['Pagado', -m.paid]] : []), ...(m.marked ? [['Marcado como pagado', -m.marked]] : []), ['Falta', m.missing, 1]])}
        ${s.canEdit && m.missing > 0 && html`<div class="acts below">${button('Anotar el pago', 'due-pay', { id: at }, 'btn main')}${button('Marcar como pagado', 'due-paid', { id: at })}</div><p class="dim">Anotarlo lo añade a tus movimientos. Marcarlo solo lo apunta aquí: si después llega con el extracto, no se cuenta dos veces.</p>`}${s.canEdit && m.marked > 0 && html`<p>${button('Quitar la marca de pagado', 'due-unpaid', { id: at }, 'link')}</p>`}
        ${pays.length > 0 && html`<h3>Pagos</h3><ul class="rows">${pays.map(p => paymentRow(s, p))}</ul>`}<h3>Sueldos</h3><ul class="rows">${m.incomes.map(t => movementRow(s, t))}</ul><div class="acts shut">${button('Cerrar', 'close')}</div>`;
    },
    draft: () => ({})
  },
  /** De quién y de qué mes es un pago. */
  'due-payment': {
    open(s, { tx }) {
      const t = s.model.data.transactions.find(x => x.id === tx), told = s.config[`cuota-pago:${tx}`] ?? '', p = s.dues.list.flatMap(b => b.payments).find(x => x.t.id === tx); if (!t) return gone();
      const months = b => b.months.slice(-24).reverse().map(m => [`${b.id} ${m.period.from}`, `${b.name}, ${PERIOD(m.period)}`]);
      return form(t.description, html`<p>${formatDate(t.bankDate)}, ${partOf(p?.amount ?? -t.amount, t)}${p && `, ${usedFor(p)}`}.</p><label>Para qué es<select name="use"><option value="">Lo decide la app</option>${s.dues.list.map(b => html`<optgroup label="${b.name}">${options([[b.id, `${b.name}, lo que falte`], ...months(b)], told)}</optgroup>`)}<option value="${NOT_ONE}">No cuenta aquí</option></select></label><p class="dim">La app busca primero el mes en que cuadra el importe. Si no hay ninguno, cubre los que faltan, del más antiguo al más reciente.</p>`, 'Guardar', button('Abrir el movimiento', 'movement', { id: tx }));
    },
    draft: (s, { tx }) => ({ tx }),
    save(s, f, { tx }) { const [who, from] = f.get('use').split(' '); return { changes: assignPayment(s.model, s.model.data.transactions.find(t => t.id === tx), who, from), message: 'Pago guardado' }; }
  },
  'due-review': {
    open(s) {
      const { payments } = s.toAssign, { list } = s.dues, who = [['', 'Decidir después'], ...list.map(b => [b.id, list.length > 1 ? `Es de ${b.name}` : 'Sí, cuenta']), [NOT_ONE, 'No cuenta aquí']]; if (!payments.length) return html`<h2 id="dlg-t">Pagos por asignar</h2><p>No queda ninguno.</p><div class="acts">${button('Cerrar', 'close')}</div>`;
      return form('Pagos por asignar', html`<p>La app propone lo más probable. Comprueba cada uno antes de guardar.</p><ul class="rows">${payments.slice(0, MANY).map(({ t, amount, guess }) => html`<li class="imp"><div class="check"><span class="what"><span>${t.description}</span><small class="dim">${formatDate(t.bankDate)}, «${s.accounts.find(a => a.id === t.accountId)?.name}», ${s.label(t.categoryId) ?? 'sin categoría'}${amount !== -t.amount && `, parte de ${formatMoney(-t.amount)}`}</small></span></div>${money(amount)}<select name="who-${t.id}" aria-label="De quién es ${t.description}, del ${formatDate(t.bankDate)}">${options(who, guess)}</select></li>`)}</ul>${payments.length > MANY && html`<p class="dim">Después de guardar aparecerán los ${payments.length - MANY} siguientes.</p>`}`);
    },
    draft: s => ({ ids: s.toAssign.payments.slice(0, MANY).map(x => x.t.id) }),
    save(s, f, { ids }) { const told = ids.filter(id => f.get(`who-${id}`)); if (!told.length) throw new AppError('Elige de quién es al menos uno.'); return { changes: told.flatMap(id => assignPayment(s.model, s.model.data.transactions.find(t => t.id === id), f.get(`who-${id}`))), message: count(told.length, 'pago asignado', 'pagos asignados') }; }
  },
  /** Para poner al día lo que ya se llevaba fuera de la app. */
  'due-done': {
    open(s, { id }) { const b = find(s, id), list = b?.months.filter(m => !m.done) ?? []; if (!list.length) return gone(); return form(`Meses pagados de ${b.name}`, html`<p>Marca los que ya pagaste y no aparecen entre tus movimientos. No se añade ningún gasto ni cambia ningún saldo.</p><ul class="rows">${list.map(m => html`<li class="imp"><label class="check"><input type="checkbox" name="month" value="${m.period.from}"><span class="what">${ACCRUAL(m)}</span></label>${money(m.missing)}</li>`)}</ul>`, 'Guardar', list.length > 3 && button('Marcar todos', 'pick-all')); },
    draft: (s, { id }) => ({ id }),
    save(s, f, { id }) { const months = f.getAll('month'); return { changes: markPaid(s.model, id, months), message: count(months.length, 'mes marcado como pagado', 'meses marcados como pagados') }; }
  }
};
