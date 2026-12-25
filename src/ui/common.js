// Piezas que comparten las pantallas.
import { monthName } from '../domain/statements.js';
import { html } from './html.js';
import { icon, look, TINT } from './drawings.js';
import { formatMoney } from '../domain/money.js';
import { formatDate, shortDate } from '../domain/dates.js';

const whole = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: 0 });
export const euros = c => c % 100 ? formatMoney(c) : whole.format((c || 0) / 100).replace('-', '\u2212');
export const money = (c, cls = '') => html`<span class="num ${cls}">${formatMoney(c)}</span>`;
export const short = c => html`<span class="num">${euros(c)}</span>`;
export const top = (title, sub, actions) => html`<div class="top"><div><h1>${title}</h1>${sub && html`<p class="dim">${sub}</p>`}</div><div class="acts">${actions}</div></div>`;
/** Filas [nombre, valor, última, tap]. Con tap, { act, kind, id }, la fila entera se toca para ver lo que la suma. */
export const sums = rows => html`<dl class="sums">${rows.map(([name, value, last, tap]) => html`<div class="${last ? 'end' : ''} ${tap ? 'tap' : ''}"><dt>${tap ? html`<button type="button" data-do="${tap.act}" ${tap.kind ? html`data-kind="${tap.kind}"` : ''} ${tap.id ? html`data-id="${tap.id}"` : ''} aria-haspopup="dialog">${name}</button>` : name}</dt><dd>${typeof value === 'number' ? formatMoney(value) : value}${tap && icon('right')}</dd></div>`)}</dl>`;
export const head = (title, action) => html`<div class="head"><h2>${title}</h2>${action}</div>`;
export const button = (label, act, data = {}, cls = 'btn') => html`<button type="button" class="${cls}" data-do="${act}" ${data.id ? html`data-id="${data.id}"` : ''} ${data.kind ? html`data-kind="${data.kind}"` : ''} ${data.aria ? html`aria-label="${data.aria}"` : ''}>${label}</button>`;
export const edit = (act, id, name) => button('Editar', act, { id, aria: `Editar ${name}` }, 'link');
export const PERIOD = p => `${p.name.toLowerCase()} ${p.label}`;

/** own: la fila se ve desde su propia cuenta, así que el dinero entre cuentas también lleva signo. part: solo cuenta esa parte del importe. */
export function movementRow(s, t, { id = t.id, own = false, part = null } = {}) {
  const category = s.category(t.categoryId), transfer = t.type === 'transfer', style = transfer ? { icon: 'interna', color: TINT.interna } : t.type === 'adjustment' ? { icon: 'configuracion', color: TINT.interna } : category ? s.look(t.categoryId) : look(t.type === 'income' ? 'ingreso' : ''), date = t.bankDate || t.expectedDate || t.budgetDate;
  const more = s.shares(t).length - 1, what = transfer ? s.transferText(t) : t.type === 'adjustment' ? s.invested(t) ? 'Cambio de valor' : 'Ajuste' : (s.label(t.categoryId) ?? 'Sin categoría') + (more ? ` y ${more} más` : ''), moved = t.budgetDate !== date && (t.bankDate || t.virtual || t.type === 'income'), late = t.status !== 'posted' && date < s.model.today, paid = s.uses.has(t.id);
  const body = html`<span class="tile" style="--t:${style.color}">${icon(style.icon)}</span><span class="what"><span>${t.description}</span><small class="dim">${shortDate(date)}, ${what}${moved ? `, cuenta para ${s.monthOf(t.budgetDate)}` : ''}${part !== null && `, de ${formatMoney(Math.abs(t.amount))}`} ${t.status !== 'posted' && html`<span class="tag wait">${late ? 'Atrasado' : 'Pendiente'}</span>`}${paid && html`<span class="tag res">Con reserva</span>`}${s.online(t) && html`<span class="tag">Por internet</span>`}</small></span>${part !== null ? money(part) : transfer && !own ? money(Math.abs(t.amount), 'dim') : html`<span class="num ${t.amount > 0 && !transfer ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${formatMoney(t.amount)}</span>`}`;
  return html`<li class="mov">${s.canEdit ? html`<button type="button" data-do="movement" data-id="${id}" aria-haspopup="dialog">${body}</button>` : html`<div>${body}</div>`}</li>`;
}
/** Lo que falta por revisar: sueldos que cuentan para su mes, gastos en cuentas de inversión, movimientos sin categoría, parejas que parecen dinero entre cuentas y lo que falta de la parte del sueldo. */
export function pending(s, { loose = true } = {}) {
  if (!s.canEdit) return ''; const n = loose ? s.loose : 0, pairs = s.likely.pairs.length, late = loose ? s.strays.length : 0, wrong = s.misplaced.list.length + s.misplaced.rules.length, first = loose && !late ? s.firstPay : null, papers = loose ? s.overdue : { list: [] }, dues = loose ? s.dueNotes : [], line = (text, tag) => html`<li>${tag(html`<span>${text}</span>${icon('right')}`)}</li>`;
  return (n > 0 || pairs > 0 || late > 0 || first || wrong > 0 || papers.list.length > 0 || dues.length > 0) && html`<ul class="todo">${late > 0 && line(late === 1 ? '1 sueldo de final de mes cuenta todavía para su mes' : `${late} sueldos de final de mes cuentan todavía para su mes`, x => html`<button type="button" data-do="salary-moves" aria-haspopup="dialog">${x}</button>`)}${first && line(first.found.length ? `¿Qué ingreso fue el sueldo con el que empezó ${first.period.name.toLowerCase()}?` : `Falta el sueldo con el que empezó ${first.period.name.toLowerCase()}`, x => html`<button type="button" data-do="first-salary" aria-haspopup="dialog">${x}</button>`)}${wrong > 0 && line(wrong === 1 ? '1 gasto está en una cuenta de inversión' : `${wrong} gastos están en una cuenta de inversión`, x => html`<button type="button" data-do="misplaced" aria-haspopup="dialog">${x}</button>`)}${papers.list.length > 0 && line(papers.list.length === 1 ? `Falta el extracto de ${monthName(papers.month)} de «${papers.list[0].name}»` : `Faltan ${papers.list.length} extractos de ${monthName(papers.month)}`, x => html`<a href="#extractos">${x}</a>`)}${dues.map(text => line(text, x => html`<a href="#cuotas">${x}</a>`))}${n > 0 && line(n === 1 ? '1 movimiento sin categoría' : `${n} movimientos sin categoría`, x => html`<a href="#asignar">${x}</a>`)}${pairs > 0 && line(pairs === 1 ? '1 gasto y 1 ingreso parecen dinero entre cuentas' : `${pairs} gastos y ${pairs} ingresos parecen dinero entre cuentas`, x => html`<button type="button" data-do="own-pairs" aria-haspopup="dialog">${x}</button>`)}</ul>`;
}
/** La regla de los sueldos, en una frase. */
export const salaryText = s => { const { days } = s.model.salaries; return days ? `Los sueldos que entran en ${days === 1 ? 'el' : 'los'} ${days === 1 ? 'último día' : `últimos ${days} días`} del mes cuentan para el siguiente.` : 'Cada sueldo cuenta para el mes en que entra.'; };
