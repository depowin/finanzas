// Cuentas, los movimientos de una cuenta e Inversiones, que van aparte de los movimientos del banco.
import { html } from './html.js';
import { icon, TINT } from './drawings.js';
import { button, head, money, movementRow, pending, sums, top } from './common.js';
import { monthBar, pager } from './pager.js';
import { formatDate, shortDate } from '../domain/dates.js';
import { formatMoney } from '../domain/money.js';
import { accountHistory } from '../domain/history.js';
import { sum } from '../domain/ledger.js';
import { grouped } from '../domain/accounts.js';
import { isOff } from '../domain/aside.js';
import { ACCOUNT_TYPES } from './forms.js';
import { accountFinder, foundView, isSearching } from './find.js';

/** Lo que se dice de una cuenta. En su grupo sobra el tipo: ya lo pone la tapa. */
const about = (s, a, type = '') => { const last = s.checks.filter(c => c.accountId === a.id).map(c => c.date).sort().at(-1), text = [type, !a.liquid && a.type !== 'investment' && 'no disponible al momento', last && `comprobado el ${shortDate(last)}`].filter(Boolean).join(', '); return text.slice(0, 1).toUpperCase() + text.slice(1); };
/** Tarjeta de una cuenta. Se toca para abrirla y se desliza a la derecha para ajustarla o editarla. */
const face = (s, a) => html`<a class="acc" href="#cuenta/${a.id}" draggable="false"><span class="tile" style="--t:${TINT[a.type]}">${icon(a.type)}</span><span><b>${a.name}</b>${about(s, a) && html`<small class="dim">${about(s, a)}</small>`}</span>${money(a.balance)}</a>`;
function card(s, a) {
  const body = face(s, a);
  return s.canEdit ? html`<li class="swipe"><div class="under">${button(html`${icon('ajustar')}Ajustar`, 'balance', { id: a.id, aria: `Ajustar saldo de ${a.name}` }, '')}${button(html`${icon('editar')}Editar`, 'account', { id: a.id, aria: `Editar ${a.name}` }, '')}</div>${body}</li>` : html`<li>${body}</li>`;
}
const hint = (s, list) => html`<div class="hint"><p class="dim">Toca una cuenta para ver sus movimientos.${s.canEdit && html`<span class="touch"> Deslízala a la derecha para ajustar el saldo o editarla.</span>`}</p>${s.canEdit && grouped(list).some(g => g.list.length > 1) && button('Ordenar', 'order-accounts', {}, 'link')}</div>`;
const total = list => sum(list, a => a.balance), active = s => s.accounts.filter(a => !isOff(a));
/** Un grupo de cuentas, con su nombre y su total en la tapa. */
const group = (s, { type, name, list }) => html`<section class="purse"><div class="lid" style="--t:${TINT[type]}"><h2>${name}</h2>${money(total(list))}</div><ul class="accs">${list.map(a => card(s, a))}</ul>${type === 'investment' && html`<a class="more-link" href="#inversiones">Compras, ventas y cambios de valor${icon('right')}</a>`}</section>`;
/** Las desactivadas, aparte y plegadas. Solo se abren para ver lo que contienen. */
const shut = (s, list) => list.length > 0 && html`<details class="purse off"><summary>Desactivadas (${list.length})</summary><p class="dim">No cuentan en ningún total ni se pueden usar. Toca una para ver lo que contiene.</p><ul class="accs">${list.map(a => html`<li>${face(s, a)}</li>`)}</ul></details>`;

function accountsView(s) {
  const { model } = s, r = model.result(model.current), open = active(s), moves = s.transfers().filter(t => !s.invested(t));
  return html`${top('Cuentas', 'Dónde está vuestro dinero', s.canEdit && button('Añadir cuenta', 'account', {}, 'btn main'))}<div class="sheet">${s.notices}${!s.accounts.length ? html`<p class="empty">Todavía no hay cuentas. Añade la primera con el saldo que tenía el día en que queráis empezar.</p>` : html`<div class="grid"><section class="wide">${open.length > 1 ? html`<a class="acc all" href="#cuenta/${TOGETHER}"><span class="tile" style="--t:var(--coral)">${icon('cuentas')}</span><span><b>Todas las cuentas</b><small>Movimientos juntos</small></span>${money(total(open))}${icon('right')}</a>` : html`<p class="total"><span>En todas las cuentas</span>${money(total(open))}</p>`}${hint(s, open)}<div class="purses">${grouped(open).map(g => group(s, g))}${shut(s, s.accounts.filter(isOff))}</div><p class="below">${button('Ver la suma simple de cada cuenta', 'plain-sum')}</p></section>
    <section class="eq"><h2>${r.ok ? 'El saldo cuadra' : 'El saldo no cuadra'}</h2><p class="dim lead">Lo que hay en las cuentas coincide con lo que veis en la estantería.</p>${sums([['Disponible hoy', r.available], ['Comprometido', r.committed], ['Reservas', r.reserved], ['Ahorro acumulado', r.saved], ...(r.shift ? [['De otro mes', r.shift]] : []), ['Dinero total', r.total, 1], ...(r.transit ? [['De ello, en camino entre cuentas', r.transit]] : [])])}</section>
    <section>${head('Entre cuentas propias', s.canEdit && open.length > 1 && button('Pasar dinero', 'add', { kind: 'transfer' }, 'link'))}<p class="dim">No cuentan como ingreso ni como gasto.</p>${pending(s, { loose: false })}${s.canEdit && html`<div class="acts lead">${button('Comparar con el banco', 'square-list')}${open.length > 1 && button('Revisar traspasos', 'own-pairs')}</div>`}${moves.length ? html`<ul class="rows">${moves.slice(0, 6).map(t => movementRow(s, t))}</ul>` : html`<p class="empty">Todavía no hay ninguna.</p>`}</section></div>`}</div>`;
}

const row = (s, t) => movementRow(s, t, { id: s.shown(t), own: true });
/** La dirección #cuenta/todas enseña juntas las cuentas en uso. */
export const TOGETHER = 'todas';
/** Una cuenta o todas juntas: sus meses, del actual hacia atrás, y los pagos que le quedan este mes. De una desactivada, solo los meses en los que hubo algo. */
export function contents(s) {
  const due = s.model.result(s.model.current).due;
  if (s.accountId === TOGETHER) {
    // El dinero que pasa de una a otra sale una sola vez y no suma: el total de todas no cambia.
    const list = active(s), ids = new Set(list.map(a => a.id)), names = new Map(list.map(a => [a.id, a.name])), inside = t => t.transferId && s.sidesOf(t).length > 1 && s.sidesOf(t).every(x => ids.has(x.accountId)), where = t => t.type === 'transfer' ? '' : names.get(t.accountId) ?? '';
    const months = accountHistory(s.model, [...ids]).reverse().map(m => ({ ...m, list: m.list.filter(t => !inside(t) || s.shown(t) === t.id) })), first = list.map(a => a.openingDate).sort()[0];
    return { a: { name: 'Todas las cuentas', openingDate: first }, together: true, off: false, invest: false, months, due, where, worth: t => inside(t) ? 0 : t.amount, row: t => movementRow(s, t, { id: s.shown(t), own: !inside(t), where: where(t) }), count: list.length };
  }
  const a = s.accounts.find(x => x.id === s.accountId), off = isOff(a);
  return { a, off, invest: a.type === 'investment', months: accountHistory(s.model, [a.id]).filter(m => !off || m.list.length).reverse(), due: due.filter(t => t.accountId === a.id), where: () => '', worth: t => t.amount, row: t => row(s, t) };
}
/** Lo que va debajo del buscador, que se redibuja al escribir: lo encontrado en toda la cuenta o, sin buscar nada, mes a mes. En las del banco, las compras de valores se resumen en una línea. */
export function accountMoves(s, all = contents(s)) {
  const { a, invest, together, months, due, worth } = all; if (isSearching(s.within)) return foundView(s, all);
  const month = m => {
    const now = m.index === s.model.current, own = invest ? m.list : m.list.filter(t => !s.invested(t)), aside = invest ? [] : m.list.filter(t => s.invested(t)), sent = sum(aside, worth);
    return html`<section class="month"><div class="closing"><h2>${m.period.name} <small>${m.period.label}</small></h2><p><small>${now ? 'Saldo hoy' : 'Saldo al final'}</small>${money(m.closing)}</p></div>
      ${m.list.length ? html`<ul class="rows">${aside.length > 0 && html`<li class="mov"><a href="#inversiones"><span class="tile" style="--t:${TINT.investment}">${icon('investment')}</span><span class="what"><span>${together ? 'Inversiones' : sent > 0 ? 'Traído de inversiones' : 'Pasado a inversiones'}</span><small class="dim">${aside.length === 1 ? '1 movimiento' : `${aside.length} movimientos`}, ${together ? 'con lo que ha cambiado su valor' : 'en Inversiones'}</small></span>${money(sent)}</a></li>`}${own.map(all.row)}</ul>` : html`<p class="empty">Sin movimientos.</p>`}</section>`;
  };
  return html`${due.length > 0 && html`<h2 class="group first-group">Previstos hasta fin de mes</h2><ul class="rows">${due.map(t => movementRow(s, t, { where: all.where(t) }))}</ul>`}${months.slice(0, s.months).map(month)}
    ${months.length > s.months ? html`<p class="lead">${button('Ver meses anteriores', 'more-months')}</p>` : html`<p class="dim lead">${together ? `La primera cuenta empieza el ${formatDate(a.openingDate)}.` : `La cuenta empieza el ${formatDate(a.openingDate)} con ${formatMoney(a.openingBalance)}.`}</p>`}`;
}
function accountView(s) {
  const all = contents(s), { a, off, invest, together } = all, back = invest && !off;
  return html`<a class="back" href="#${back ? 'inversiones' : 'cuentas'}">${icon('left')}${back ? 'Inversiones' : 'Cuentas'}</a>${top(a.name, together ? `${all.count} cuentas en uso` : about(s, a, ACCOUNT_TYPES[a.type]), s.canEdit && !together && (off ? button('Volver a activar', 'bring-back', { id: a.id, aria: `Volver a activar ${a.name}` }) : html`<button type="button" class="btn" data-do="account-menu" data-id="${a.id}" aria-haspopup="dialog" aria-label="Opciones de ${a.name}">${icon('mas')}Opciones</button>`))}<div class="sheet">${s.notices}${off && html`<p class="why">Esta cuenta está desactivada. No cuenta en ningún total ni se puede usar, pero conserva todo lo que contiene.</p>`}
    ${accountFinder(s, all)}<div id="moves">${accountMoves(s, all)}</div></div>`;
}

/** Banco e Inversiones, una pestaña al lado de la otra. En pantallas grandes ya están en el menú. */
export const sides = (s, at) => active(s).some(a => a.type === 'investment') && html`<nav class="seg two sides" aria-label="Movimientos">${[['movimientos', 'Banco'], ['inversiones', 'Inversiones']].map(([k, t]) => html`<a href="#${k}" ${k === at ? html`aria-current="page"` : ''}>${t}</a>`)}</nav>`;
function investmentsView(s) {
  const list = active(s).filter(a => a.type === 'investment'), off = shut(s, s.accounts.filter(a => a.type === 'investment' && isOff(a)));
  return html`${top('Inversiones', 'Aparte de los movimientos del banco', s.canEdit && list.length > 0 && html`<a class="btn" href="#importar">Importar</a>`)}${sides(s, 'inversiones')}<div class="sheet">${s.notices}${!list.length ? html`<p class="empty">No hay ninguna cuenta de inversión en uso. Añade una de tipo «Inversión» con lo que vale hoy. Las compras de valores no contarán como gasto.</p>${s.canEdit && button('Añadir cuenta', 'account', {}, 'btn main')}${off}`
    : html`<p class="total"><span>Valor hoy</span>${money(total(list))}</p>${hint(s, list)}<ul class="accs">${list.map(a => card(s, a))}</ul>${off}${monthBar(s.model.periods)}${pager(s.model.periods)}`}</div>`;
}
export function investmentsPage(s, i) {
  const m = accountHistory(s.model, active(s).filter(a => a.type === 'investment').map(a => a.id)).find(x => x.index === i), now = i === s.model.current; if (!m) return html`<p class="empty">Las inversiones empiezan más tarde.</p>`;
  const add = test => sum(m.list.filter(test), t => t.amount), kind = { bought: t => t.type === 'transfer' && t.amount > 0, sold: t => t.type === 'transfer' && t.amount < 0, value: t => t.type === 'adjustment' }, rest = add(t => !['transfer', 'adjustment'].includes(t.type));
  return html`${sums([['Valor al empezar', m.opening], ...(m.started ? [['Valor inicial de la cuenta', m.started]] : []), ['Comprado', add(kind.bought)], ...(add(kind.sold) ? [['Vendido', add(kind.sold)]] : []), ['Cambio de valor', add(kind.value)], ...(rest ? [['Otros movimientos', rest]] : []), [now ? 'Valor hoy' : 'Valor al final del mes', m.closing, 1]])}
    ${m.list.length ? html`<ul class="rows">${m.list.map(t => row(s, t))}</ul>` : html`<p class="empty">Este mes no hay compras ni ventas.</p>`}${now && s.canEdit && html`<p class="dim lead">Para anotar lo que han subido o bajado, usa «Ajustar saldo» y escribe su valor de hoy.</p>`}`;
}
export const ACCOUNT_VIEWS = { cuentas: accountsView, cuenta: accountView, inversiones: investmentsView };
