// Viajes: crearlos, decir qué gastos son de cada uno y proponer los que lo parecen. Devuelven cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { addDays, isDate } from '../domain/dates.js';
import { NOT, OF_TRIP, TRIP, tripBook } from '../domain/trips.js';
import { categoryTree } from '../domain/categories.js';
import { soundsAbroad, soundsLikeTravel } from '../import/travel.js';
import { plain } from '../import/values.js';

/** Con cuántos días de antelación puede ser una reserva, y cuántos tarda el banco en cargar lo último. */
const AHEAD = 330, AFTER = 7;
const remove = ({ id, version }) => ({ table: 'Config', op: 'delete', record: { id, version } });
function put({ data }, key, value) { const old = data.configRows.find(r => r.key === key); return old?.value === value ? [] : [{ table: 'Config', op: old ? 'update' : 'create', record: { ...(old ?? { id: newId(), key }), value } }]; }

export function saveTrip(model, { id, name, from, to }) {
  const called = String(name ?? '').trim().slice(0, 40); if (!called) throw new AppError('Escribe un nombre para el viaje.', { at: 'tripName' });
  if (!isDate(from ?? '')) throw new AppError('Elige el día en que empieza.', { at: 'tripFrom' }); if (!isDate(to ?? '') || to < from) throw new AppError('Elige el día en que termina, igual o posterior al primero.', { at: 'tripTo' });
  return put(model, TRIP + id, JSON.stringify({ name: called, from, to }));
}
/** Borra el viaje y sus marcas. Los gastos se quedan como están. */
export const removeTrip = ({ data }, id) => data.configRows.filter(r => r.key === TRIP + id || (r.key.startsWith(OF_TRIP) && r.value === id)).map(remove);
export const forgetTrip = ({ data }, id) => data.configRows.filter(r => r.key === OF_TRIP + id).map(remove);

/** El viaje del que parece un gasto: el de esas fechas o, si es una reserva, el primero que viene. null si ninguno. */
export function guessTrip({ data }, t, book = tripBook(data.config), tree = categoryTree(data.categories)) {
  if (t.type !== 'expense' || t.recurringExpenseId) return null; const date = t.bankDate || t.expectedDate || t.budgetDate, no = book.declined(t), open = book.list.filter(x => !no.has(x.id)).reverse(); if (!open.length) return null;
  const travel = soundsLikeTravel(t) || /vacacion|viaje|\bhotel/.test(plain(tree.label(t.categoryId) ?? '')), abroad = soundsAbroad(t); if (!travel && !abroad) return null;
  return open.find(x => x.from <= date && date <= x.to) ?? open.find(x => x.to < date && date <= addDays(x.to, AFTER)) ?? (travel && open.find(x => date < x.from && date >= addDays(x.from, -AHEAD))) ?? null;
}
/** Gastos sin viaje que parecen de uno, del más nuevo al más antiguo: [{ t, trip }]. */
export function proposeTrips(model) {
  const book = tripBook(model.data.config), tree = categoryTree(model.data.categories); if (!book.list.length) return [];
  return model.counted.transactions.filter(t => !book.of(t)).flatMap(t => { const trip = guessTrip(model, t, book, tree); return trip ? [{ t, trip }] : []; }).sort((a, b) => b.t.budgetDate.localeCompare(a.t.budgetDate));
}
/** Los demás gastos de las fechas del viaje, que la app no sabe si son suyos. Sin los fijos ni los que se proponen. */
export function duringTrip(model, trip) {
  const book = tripBook(model.data.config), sure = new Set(proposeTrips(model).map(x => x.t.id)), at = t => t.bankDate || t.expectedDate || t.budgetDate;
  return model.counted.transactions.filter(t => t.type === 'expense' && !t.recurringExpenseId && !book.of(t) && !sure.has(t.id) && at(t) >= trip.from && at(t) <= trip.to).sort((a, b) => at(b).localeCompare(at(a)));
}
/** Recuerda que un gasto no es de ese viaje, para no volver a proponerlo. */
function decline(model, t, tripId) { const no = tripBook(model.data.config).declined(t); return put(model, OF_TRIP + t.id, [NOT, ...no, tripId].join(' ')); }
/** t: el movimiento como va a quedar. tripId vacío: de ninguno. fresh: se acaba de anotar, así que dejarlo sin viaje es una decisión. */
export function markTrip(model, t, tripId, fresh = false) {
  if (tripId) return put(model, OF_TRIP + t.id, tripId); const was = tripBook(model.data.config).of(t); if (!was && !fresh) return [];
  // Lo que se quita a mano no se propone para ninguno de los viajes que hay, solo para los que se creen después.
  const blank = { ...model, data: { ...model.data, config: { ...model.data.config, [OF_TRIP + t.id]: '' } } }; return guessTrip(blank, t) ? put(model, OF_TRIP + t.id, [NOT, ...tripBook(model.data.config).list.slice(0, 50).map(x => x.id)].join(' ')) : forgetTrip(model, t.id);
}
/** shown: los que se propusieron, [[viaje, movimiento], …]. chosen: los marcados, que pueden incluir otros. */
export function settleTrips(model, shown, chosen) {
  const find = id => model.data.transactions.find(t => t.id === id), taken = new Set(chosen.map(([, id]) => id));
  return [...chosen.filter(([, id]) => find(id)).flatMap(([trip, id]) => markTrip(model, find(id), trip)), ...shown.filter(([, id]) => !taken.has(id) && find(id)).flatMap(([trip, id]) => decline(model, find(id), trip))];
}
