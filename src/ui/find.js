// Buscar y filtrar movimientos: en Movimientos, mes a mes, y dentro de una cuenta, en todo su historial.
import { html } from './html.js';
import { button, money, movementRow } from './common.js';
import { formatMoney } from '../domain/money.js';
import { sum } from '../domain/ledger.js';

const FILTERS = [['todos', 'Todos'], ['income', 'Ingresos'], ['expense', 'Gastos'], ['internet', 'Por internet'], ['viajes', 'De viaje'], ['transfer', 'Entre cuentas'], ['adjustment', 'Ajustes'], ['pending', 'Pendientes']];
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const passes = (s, t, filter) => filter === 'todos' || (filter === 'pending' ? t.status !== 'posted' : filter === 'internet' ? s.online(t) : filter === 'viajes' ? Boolean(s.trip(t)) : t.type === filter && !(filter === 'income' && s.reinvested(t)));
/** Todo por lo que se encuentra un movimiento. El importe vale con el punto de los miles y sin él. */
const words = (s, t, where) => { const amount = formatMoney(Math.abs(t.amount)); return plain([t.description, t.merchant, t.notes, s.trip(t)?.name, ...s.shares(t).map(x => s.label(x.categoryId)), t.type === 'transfer' ? s.transferText(t) : '', where, amount, amount.replaceAll('.', '')].filter(Boolean).join(' ')); };
/** Regla para saber si un movimiento coincide con el filtro y con el texto. where: el nombre de su cuenta, si también se busca por él. */
export const matcher = (s, { query, filter }, where = () => '') => { const q = plain(query).trim(); return t => passes(s, t, filter) && (!q || words(s, t, where(t)).includes(q)); };
const bar = ({ query, filter }, filters, label) => html`<div class="find"><input id="q" type="search" placeholder="Buscar por texto, categoría o importe" aria-label="${label}" autocomplete="off" enterkeyhint="search" value="${query}">${filters.length > 0 && html`<div class="chips">${filters.map(([k, t]) => html`<button type="button" data-filter="${k}" aria-pressed="${filter === k}">${t}</button>`)}</div>`}</div>`;
export const monthFinder = s => bar(s, FILTERS.filter(([k]) => k !== 'adjustment' && (k !== 'viajes' || s.trips.list.length)), 'Buscar movimientos');

/** Lo que se busca dentro de una cuenta. Va aparte de lo que se busque en Movimientos. */
export const freshWithin = () => ({ query: '', filter: 'todos', limit: 100 });
export const isSearching = ({ query, filter }) => Boolean(query.trim()) || filter !== 'todos';
/** Buscador de una cuenta, solo con los filtros que en ella encuentran algo. El elegido se queda aunque ya no encuentre nada. all: lo que da contents en accounts.js. */
export function accountFinder(s, { due, months, together }) {
  const all = [...due, ...months.flatMap(m => m.list)]; if (!all.length && !isSearching(s.within)) return '';
  const useful = FILTERS.filter(([k]) => k === 'todos' || k === s.within.filter || all.some(t => passes(s, t, k))); return bar(s.within, useful.length > 2 || s.within.filter !== 'todos' ? useful : [], together ? 'Buscar en todas las cuentas' : 'Buscar en esta cuenta');
}
/** Lo encontrado: los previstos y cada mes en el que algo coincide, del último al primero. total no cuenta los previstos ni lo que pasa de una de esas cuentas a otra. */
export function findIn(s, { due, months, worth, where }) {
  const fits = matcher(s, s.within, where), waiting = due.filter(fits), found = months.map(m => ({ period: m.period, list: m.list.filter(fits) })).filter(m => m.list.length), posted = found.flatMap(m => m.list);
  let left = s.within.limit; const shown = found.map(m => { const list = m.list.slice(0, Math.max(0, left)); left -= m.list.length; return { ...m, list, total: sum(m.list, worth) }; }).filter(m => m.list.length);
  return { waiting, months: shown, count: posted.length, total: sum(posted, worth), more: left < 0 };
}
export function foundView(s, all) {
  const { waiting, months, count, total, more } = findIn(s, all); if (!count && !waiting.length) return html`<p class="empty" role="status">Ningún movimiento de ${all.together ? 'estas cuentas' : 'esta cuenta'} coincide. Prueba con otro texto o elige «Todos».</p>`;
  return html`${count > 0 && html`<p class="total" role="status"><span>${count === 1 ? '1 movimiento' : `${count} movimientos`} en total</span>${money(total)}</p>`}${waiting.length > 0 && html`<h2 class="group">Previstos hasta fin de mes</h2><ul class="rows">${waiting.map(t => movementRow(s, t, { where: all.where(t) }))}</ul>`}
    ${months.map(m => html`<section class="month"><div class="closing"><h2>${m.period.name} <small>${m.period.label}</small></h2><p><small>Suma</small>${money(m.total)}</p></div><ul class="rows">${m.list.map(all.row)}</ul></section>`)}${more && html`<p class="lead">${button('Ver más resultados', 'more-found')}</p>`}`;
}
