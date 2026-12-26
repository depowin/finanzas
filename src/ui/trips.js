// Viajes: la pantalla con lo que cuesta cada uno, el campo «Viaje» de un gasto y sus formularios.
import { $, html } from './html.js';
import { icon } from './drawings.js';
import { button, money, movementRow, PERIOD, sums, top } from './common.js';
import { field, form, options, text } from './forms.js';
import { readPieces } from './split.js';
import { OF_TRIP, readTrip, TRIP, tripCost } from '../domain/trips.js';
import { addDays, formatDate, shortDate } from '../domain/dates.js';
import { parseMoney } from '../domain/money.js';
import { AppError } from '../data/errors.js';
import { newId } from '../data/schema.js';
import { duringTrip, guessTrip, markTrip, saveTrip, settleTrips } from '../usecases/trips.js';

const NEW = 'new', dates = x => `Del ${formatDate(x.from)} al ${formatDate(x.to)}`, day = t => t.bankDate || t.expectedDate || t.budgetDate, moves = n => n === 1 ? '1 gasto' : `${n} gastos`, find = (s, id) => s.trips.list.find(x => x.id === id);
const gone = () => html`<h2 id="dlg-t">Viajes</h2><p>Ya no hay nada que revisar aquí.</p><div class="acts">${button('Cerrar', 'close')}</div>`;
const fields = x => html`${field('Nombre', 'tripName', html`maxlength="40" autocomplete="off" placeholder="Playa, verano" value="${x?.name ?? ''}"`)}<div class="pair">${field('Primer día', 'tripFrom', html`type="date" value="${x?.from ?? ''}"`)}${field('Último día', 'tripTo', html`type="date" value="${x?.to ?? ''}"`)}</div>`;
const typed = f => ({ name: text(f, 'tripName'), from: f.get('tripFrom'), to: f.get('tripTo') });

/** Hay un viaje cerca, o el gasto ya es de uno: el campo va a la vista y no en «Más opciones». */
export const tripNear = (s, t) => Boolean(t && s.trip(t)) || s.trips.list.some(x => addDays(x.from, -60) <= s.model.today && s.model.today <= addDays(x.to, 14));
export const tripField = (s, t) => html`<div class="tripf" data-for="expense"><label>Viaje<select name="trip">${options([['', 'De ninguno'], ...s.trips.list.map(x => [x.id, `${x.name}, ${shortDate(x.from)} a ${shortDate(x.to)}`]), [NEW, 'Un viaje nuevo…']], t ? s.trip(t)?.id : '')}</select></label><div class="newtrip" id="new-trip" hidden>${fields()}</div></div>`;
/** Lo que se propone para un gasto que se está anotando: lo que dice su texto o, si se paga durante un viaje, ese viaje. */
function proposed(s, now) {
  const date = now.get('date'), t = { type: 'expense', id: '', bankDate: date, description: text(now, 'description'), merchant: text(now, 'merchant') || null, notes: text(now, 'notes') || null, categoryId: now.get('categoryId') || null };
  return date ? guessTrip(s.model, t) ?? s.trips.list.find(x => x.from <= date && date <= x.to) ?? null : null;
}
/** Enseña los datos del viaje nuevo si se ha elegido. fresh: gasto sin guardar en el que nadie ha tocado el viaje. */
export function fitTrip(s, f, now, fresh) {
  const box = f.elements.trip; if (!box) return; if (fresh) box.value = proposed(s, now)?.id ?? ''; $('#new-trip', f).hidden = box.value !== NEW;
}
/** Cambios del viaje al guardar un gasto. t: como va a quedar. */
export function tripChanges(s, f, t, fresh) {
  const id = f.get('trip') ?? ''; if (id !== NEW) return markTrip(s.model, t, id, fresh); const made = newId(); return [...saveTrip(s.model, { id: made, ...typed(f) }), ...markTrip(s.model, t, made)];
}
/** En un mes cerrado no se cambia un gasto, pero decir de qué viaje es no toca ninguna cifra. */
export function onlyTrip(s, f, t) {
  if (t.type !== 'expense' || f.get('type') !== 'expense' || (f.get('trip') ?? '') === (s.trip(t)?.id ?? '')) return false; const parts = list => JSON.stringify(list.map(p => [p.categoryId, p.amount]));
  return parseMoney(text(f, 'amount')) === Math.abs(t.amount) && f.has('refund') === t.amount > 0 && f.get('date') === day(t) && f.has('posted') === (t.status === 'posted') && f.get('accountId') === t.accountId && (f.get('categoryId') || null) === t.categoryId && !f.has('twins') && f.has('net') === s.online(t) && (f.get('reserveId') || null) === (s.uses.get(t.id) ?? null)
    && text(f, 'description') === t.description && text(f, 'merchant') === (t.merchant ?? '') && text(f, 'notes') === (t.notes ?? '') && parts(readPieces(f)) === parts(s.model.data.sharesOf.partsOf(t));
}
/** Un viaje o una marca, en palabras, para elegir entre dos versiones. */
export function tripText(s, { key, value }) {
  if (key?.startsWith(TRIP)) { const x = readTrip(value); return x ? `Viaje «${x.name}», ${dates(x).toLowerCase()}` : 'Viaje'; } if (!key?.startsWith(OF_TRIP)) return ''; const x = find(s, value); return x ? `Gasto de «${x.name}»` : 'Gasto que no es de ese viaje';
}

function card(s, x) {
  const c = tripCost(s.model, x), n = s.tripIdeas.filter(i => i.trip.id === x.id).length;
  return html`<section class="eq"><h2>${x.name}</h2><p class="dim">${dates(x)}</p>${n > 0 && s.canEdit && html`<p>${button(n === 1 ? '1 gasto parece de este viaje' : `${n} gastos parecen de este viaje`, 'trip-review', { id: x.id }, 'link')}</p>`}
    ${c.rows.length ? sums([...c.months.map(m => [`Pagado en ${PERIOD(m.period)}`, m.amount]), ...(c.waiting ? [['Pendiente de pagar', c.waiting]] : []), ['Total del viaje', c.total, 1]]) : html`<p class="lead">Todavía no tiene gastos.</p>`}
    <div class="acts">${c.rows.length > 0 && button(`Ver ${moves(c.rows.length)}`, 'trip-moves', { id: x.id })}${s.canEdit && button('Añadir gastos', 'trip-review', { id: x.id, aria: `Añadir gastos a ${x.name}` })}${s.canEdit && button('Editar', 'trip', { id: x.id, aria: `Editar ${x.name}` })}</div></section>`;
}
export const tripsView = s => html`${top('Viajes', 'Lo que cuesta cada uno, aunque se pague en varios meses', s.canEdit && button('Nuevo viaje', 'trip', {}, 'btn main'))}<div class="sheet">${s.notices}${s.trips.list.length ? html`<div class="grid">${s.trips.list.map(x => card(s, x))}</div>` : html`<p class="empty">Crea un viaje con sus fechas. La app buscará las reservas, los vuelos y los pagos en el extranjero, y tú dirás cuáles son suyos.</p>`}<p class="dim note-line">Cada gasto sigue contando en el mes en que se pagó. En el resumen de ese mes sale aparte, en «Para viajes».</p></div>`;

const picks = (list, on) => html`<ul class="rows">${list.map(([x, t]) => html`<li class="imp"><label class="check"><input type="checkbox" name="travel" value="${x.id} ${t.id}" ${on ? 'checked' : ''}><span class="what"><span>${t.description}</span><small class="dim">${formatDate(day(t))}</small></span></label>${money(t.amount)}</li>`)}</ul>`;
export const TRIP_FORMS = {
  trip: {
    open: (s, { id = null }) => { const x = find(s, id); return form(x ? 'Editar viaje' : 'Nuevo viaje', html`${fields(x)}${!x && html`<p class="dim">Puede ser un viaje pasado o uno que todavía estáis pagando.</p>`}`, 'Guardar', x && button('Borrar', 'trip-remove', { id }, 'btn neg')); },
    draft: (s, { id = null }) => ({ id: id ?? newId() }),
    save: (s, f, { id }) => ({ changes: saveTrip(s.model, { id, ...typed(f) }), message: 'Viaje guardado' })
  },
  'trip-moves': {
    open(s, { id }) { const x = find(s, id); if (!x) return gone(); const c = tripCost(s.model, x); return html`<h2 id="dlg-t">${x.name}</h2><p class="total listed"><span>${moves(c.rows.length)}</span>${money(c.total)}</p><ul class="rows">${c.rows.map(t => movementRow(s, t))}</ul><div class="acts shut">${button('Cerrar', 'close')}</div>`; },
    draft: () => ({})
  },
  /** Los gastos que parecen de un viaje, ya marcados, y los demás de sus fechas. Sin viaje, los de todos los que tengan algo propuesto. */
  'trip-review': {
    open(s, { id = null }) {
      const trips = s.trips.list.filter(x => id ? x.id === id : s.tripIdeas.some(i => i.trip.id === x.id)); if (!trips.length) return gone();
      const groups = trips.map(x => ({ x, sure: s.tripIdeas.filter(i => i.trip.id === x.id).map(i => [x, i.t]), rest: duringTrip(s.model, x).map(t => [x, t]) })), title = id ? `Gastos de ${trips[0].name}` : 'Gastos de viajes', none = groups.every(g => !g.sure.length && !g.rest.length), elsewhere = html`<p class="dim">¿Falta alguno de otras fechas? Ábrelo en Movimientos y elige el viaje.</p>`;
      if (none) return html`<h2 id="dlg-t">${title}</h2><p>No hay más gastos en esas fechas ni reservas que lo parezcan.</p>${elsewhere}<div class="acts">${button('Cerrar', 'close')}</div>`;
      return form(title, html`<p>Marca los que son del viaje. Ninguna cifra cambia: solo se verán aparte en el resumen de su mes.</p>${groups.map(g => html`${!id && html`<h3>${g.x.name}</h3>`}${g.sure.length > 0 && html`<h3>Parecen del viaje</h3>${picks(g.sure, true)}`}${g.rest.length > 0 && html`<h3>Otros gastos de esas fechas</h3>${picks(g.rest, false)}`}`)}${elsewhere}`, 'Guardar', groups.reduce((n, g) => n + g.sure.length + g.rest.length, 0) > 3 && button('Marcar todos', 'pick-all'));
    },
    draft: (s, { id = null }) => ({ shown: s.tripIdeas.filter(i => !id || i.trip.id === id).map(i => [i.trip.id, i.t.id]) }),
    save(s, f, { shown }) { const chosen = f.getAll('travel').map(v => v.split(' ')), n = chosen.length; if (!n && !shown.length) throw new AppError('Marca al menos un gasto.'); return { changes: settleTrips(s.model, shown, chosen), message: n ? `${moves(n)} de viaje` : 'No se volverán a proponer' }; }
  }
};
