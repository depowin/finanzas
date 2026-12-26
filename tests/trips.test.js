// Viajes: gastos que se pagan en unos meses y son para otro. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { breakdown } from '../src/domain/breakdown.js'; import { tripBook, tripCost } from '../src/domain/trips.js';
import { deleteMovement, saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js'; import { markTrip, proposeTrips, removeTrip, saveTrip, settleTrips } from '../src/usecases/trips.js'; import { soundsAbroad, soundsLikeTravel } from '../src/import/travel.js';

const eur = c => Math.round(c * 100), DAY = '2027-03-17';
async function family() {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); await p.save('Accounts', { name: 'Común', type: 'bank', openingBalance: eur(5000), openingDate: '2027-01-01', currency: 'EUR', liquid: true, status: 'active' });
  const h = { p, get model() { return buildModel(readData(p), DAY); }, do: c => p.commit(c), account: p.getAccounts()[0].id, find: id => p.list('Transactions').find(t => t.id === id), keys: k => p.list('Config').filter(r => r.key.startsWith(k)).length };
  h.pay = async (amount, date, description, more = {}) => { const id = newId(); await h.do(saveMovement(h.model, { id, type: 'expense', amount: eur(amount), accountId: h.account, date, budgetDate: date, posted: date <= DAY, description, ...more })); return id; };
  h.trip = async (name, from, to) => { const id = newId(); await h.do(saveTrip(h.model, { id, name, from, to })); return id; };
  h.tag = async (id, trip) => h.do(markTrip(h.model, h.find(id), trip)); h.of = id => tripBook(h.model.data.config).of(h.find(id))?.id ?? null; h.ideas = () => proposeTrips(h.model).map(x => [x.t.id, x.trip.id]);
  h.cost = id => tripCost(h.model, tripBook(h.model.data.config).list.find(x => x.id === id)); h.part = (i, key) => { const b = breakdown(h.model, i, key); assert.ok(b.exact, key); return b.total; }; return h;
}
test('un viaje pagado en varios meses: cada gasto sigue en su mes, separado, y el viaje tiene su total', async () => {
  const h = await family(), trip = await h.trip('Costa', '2027-03-10', '2027-03-20'), hotel = await h.pay(300, '2027-02-05', 'Alojamiento'), food = await h.pay(40, '2027-03-12', 'Mercado'), back = await h.pay(50, '2027-03-13', 'Alojamiento', { refund: true }), later = await h.pay(25, '2027-03-19', 'Museo'); await h.pay(90, '2027-02-06', 'Mercado');
  const before = [1, 2].map(i => h.model.result(i)); for (const id of [hotel, food, back, later]) await h.tag(id, trip);
  assert.deepEqual([1, 2].map(i => h.model.result(i)), before, 'marcar un viaje no cambia ninguna cifra'); assert.deepEqual([h.part(1, 'expense'), h.part(1, 'daily'), h.part(1, 'trips')], [eur(390), eur(90), eur(300)]); assert.deepEqual([h.part(2, 'daily'), h.part(2, 'trips')], [0, eur(-10)]);
  const c = h.cost(trip); assert.deepEqual([c.paid, c.waiting, c.total], [eur(290), eur(25), eur(315)]); assert.deepEqual(c.months.map(m => [m.period.name, m.amount]), [['Febrero', eur(300)], ['Marzo', eur(-10)]]); assert.equal(c.rows.length, 4);
});
test('se puede marcar un gasto de un mes ya cerrado sin tocar el cierre', async () => {
  const h = await family(), hotel = await h.pay(300, '2027-01-05', 'Hotel'); await closePeriod(h.p, h.model, 0); const trip = await h.trip('Costa', '2027-03-10', '2027-03-20'); await h.tag(hotel, trip); assert.equal(h.model.drifted(0), false); assert.deepEqual([h.part(0, 'daily'), h.part(0, 'trips')], [0, eur(300)]);
});
test('propone reservas y vuelos antes del viaje, y lo del extranjero solo en sus fechas', async () => {
  const h = await family(), booking = await h.pay(200, '2027-01-20', 'Booking.com'), abroad = await h.pay(30, '2027-03-12', 'Tienda', { notes: 'TIENDA//ROMA/IT' }), early = await h.pay(30, '2027-02-12', 'Tienda', { notes: 'TIENDA//ROMA/IT' }), home = await h.pay(30, '2027-03-13', 'Mercado'); assert.deepEqual(h.ideas(), [], 'sin viajes no propone nada');
  const late = await h.trip('Montaña', '2027-07-01', '2027-07-10'), trip = await h.trip('Costa', '2027-03-10', '2027-03-20'); assert.deepEqual(h.ideas().sort(), [[booking, trip], [abroad, trip]].sort(), 'para el primero que viene'); assert.ok(early && home);
  // Lo que no se marca no se vuelve a proponer para ese viaje, pero sí para otro.
  await h.do(settleTrips(h.model, proposeTrips(h.model).map(x => [x.trip.id, x.t.id]), [[trip, abroad], [trip, home]])); assert.deepEqual([h.of(abroad), h.of(home), h.of(booking)], [trip, trip, null]); assert.deepEqual(h.ideas(), [[booking, late]]); await h.do(settleTrips(h.model, [[late, booking]], [])); assert.deepEqual(h.ideas(), []);
  // Quitarlo a mano tampoco lo vuelve a proponer.
  await h.tag(abroad, ''); assert.equal(h.of(abroad), null); assert.deepEqual(h.ideas(), []); await h.tag(home, ''); assert.equal(h.keys(`de-viaje:${home}`), 0, 'si no se iba a proponer, no apunta nada');
});
test('quitar el viaje a mano vale para todos los que hay, no solo para el que tenía', async () => {
  const h = await family(), costa = await h.trip('Costa', '2027-03-10', '2027-03-20'), verano = await h.trip('Verano', '2027-07-01', '2027-07-10'), id = await h.pay(99, '2027-03-12', 'Ryanair'); assert.deepEqual(h.ideas(), [[id, costa]]);
  await h.tag(id, verano); await h.tag(id, ''); assert.deepEqual(h.ideas(), []); await h.do(removeTrip(h.model, verano)); assert.deepEqual(h.ideas(), []); const nuevo = await h.trip('Otro', '2027-03-12', '2027-03-14'); assert.deepEqual(h.ideas(), [[id, nuevo]]);
});
test('un gasto fijo o de otro tipo no se propone', async () => {
  const h = await family(); await h.trip('Costa', '2027-03-10', '2027-03-20'); await h.do(saveMovement(h.model, { type: 'income', amount: 100, accountId: h.account, date: '2027-03-12', budgetDate: '2027-03-12', posted: true, description: 'Hotel' })); const rule = await h.p.save('RecurringExpenses', { name: 'Hotel', amount: 100, frequency: 'monthly', nextDate: '2027-03-12', accountId: h.account, startDate: '2027-03-12' }); await h.pay(1, '2027-03-12', 'Hotel', { recurringExpenseId: rule.id, expectedDate: '2027-03-12' }); assert.deepEqual(h.ideas(), []);
});
test('borrar el viaje conserva sus gastos; borrar el gasto quita su marca', async () => {
  const h = await family(), trip = await h.trip('Costa', '2027-03-10', '2027-03-20'), a = await h.pay(10, '2027-03-11', 'Museo'), b = await h.pay(20, '2027-03-12', 'Museo'); await h.tag(a, trip); await h.tag(b, trip); assert.deepEqual(markTrip(h.model, h.find(a), trip), []); await h.do(deleteMovement(h.model, a)); assert.equal(h.keys('de-viaje:'), 1);
  await h.do(saveTrip(h.model, { id: trip, name: 'Costa sur', from: '2027-03-09', to: '2027-03-20' })); assert.equal(tripBook(h.model.data.config).of(h.find(b)).name, 'Costa sur'); await h.do(removeTrip(h.model, trip)); assert.equal(h.keys('viaje:') + h.keys('de-viaje:'), 0); assert.ok(h.find(b));
});
test('comprueba los datos del viaje y aguanta una hoja cambiada a mano', async () => {
  const h = await family(), bad = (x, at) => assert.throws(() => saveTrip(h.model, { id: newId(), name: 'Costa', from: '2027-03-10', to: '2027-03-20', ...x }), e => e.at === at); bad({ name: ' ' }, 'tripName'); bad({ from: '' }, 'tripFrom'); bad({ to: '2027-03-09' }, 'tripTo');
  assert.deepEqual(tripBook({ 'viaje:a': 'nada', 'viaje:b': '{}', 'viaje:c': '{"name":"x","from":"2027-03-10","to":"ayer"}', 'viaje:d': 'null' }).list, []); assert.equal(tripBook({ 'de-viaje:t': 'zzz' }).of({ id: 't', type: 'expense' }), null);
});
test('reconoce reservas, vuelos y pagos en el extranjero', () => {
  const t = (merchant, notes = '') => ({ merchant, description: 'x', notes }); for (const x of ['BOOKING.COM', 'Booking com Amsterdam', 'Airbnb', 'Ryanair', 'HOTEL AZUL', 'Vueling']) assert.ok(soundsLikeTravel(t(x)), x); for (const x of ['Mercado', 'Deutsche Bahn', 'Condoruniform']) assert.ok(!soundsLikeTravel(t(x)), x);
  for (const x of ['TIENDA//PORTO/PT 2027-03-12', 'TIENDA ATENAS GRC', 'Kurs 1,0523 CHF 20,00', 'Entgelt Auslandseinsatz']) assert.ok(soundsAbroad(t('Tienda', x)), x); assert.ok(soundsAbroad(t('Mercadona'))); for (const x of ['TIENDA//BERLIN/DE', 'TIENDA BERLIN DEU', 'Ihr Einkauf bei Tienda', 'EUR 20,00']) assert.ok(!soundsAbroad(t('Tienda', x)), x);
});
