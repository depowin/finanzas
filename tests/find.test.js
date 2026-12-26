// Buscar dentro de una cuenta: en todos sus meses y con los mismos filtros que Movimientos. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { buildModel, readData } from '../src/domain/model.js'; import { saveMovement } from '../src/usecases/movements.js';
import { accountHistory } from '../src/domain/history.js';
// Las pantallas esperan un navegador. Aquí solo se usa lo que escriben.
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} }; globalThis.self ??= globalThis; globalThis.dispatchEvent ??= () => true; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} }); globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
const { screen } = await import('../src/ui/screen.js'), { ACCOUNT_VIEWS, accountMoves } = await import('../src/ui/accounts.js'), { accountFinder, findIn, freshWithin } = await import('../src/ui/find.js');

const eur = c => c * 100;
async function family() {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); const model = () => buildModel(readData(p), '2027-03-17');
  for (const name of ['Común', 'Otra']) await p.save('Accounts', { name, type: 'bank', openingBalance: eur(5000), openingDate: '2027-01-01', currency: 'EUR', liquid: true, status: 'active' });
  const [main, other] = ['Común', 'Otra'].map(n => p.getAccounts().find(a => a.name === n).id), move = (type, amount, date, description, more = {}) => p.commit(saveMovement(model(), { type, amount, accountId: main, date, budgetDate: date, posted: true, description, ...more }));
  await move('expense', eur(1234) + 50, '2027-01-10', 'Café Ficción'); await move('expense', eur(20), '2027-03-02', 'cafe de la esquina'); await move('income', eur(5), '2027-03-03', 'Devolución café'); await move('expense', eur(9), '2027-03-04', 'Café ajeno', { accountId: other });
  await move('transfer', eur(100), '2027-02-05', 'Traspaso', { toAccountId: other }); await move('expense', eur(7), '2027-03-25', 'Café pendiente', { posted: false });
  p.capabilities = { canEdit: true }; const within = freshWithin(), m = model(), s = screen({ provider: p, user: { email: 'alba@example.com' }, model: m, memory: { open: '', filter: 'todos', query: '', extra: null, accountId: main, months: 4, tampered: [], stuck: [], within } });
  const months = accountHistory(m, [main]).reverse(), due = m.result(m.current).due.filter(t => t.accountId === main); return { s, within, months, due, look: change => { Object.assign(within, freshWithin(), change); return findIn(s, due, months); } };
}

test('encuentra en todos los meses de la cuenta, sin distinguir acentos ni mayúsculas, y nada de otras cuentas', async () => {
  const h = await family(), r = h.look({ query: ' CAFE ' }); assert.deepEqual(r.months.map(m => [m.period.from, m.list.map(t => t.description)]), [['2027-03-01', ['Devolución café', 'cafe de la esquina']], ['2027-01-01', ['Café Ficción']]]);
  assert.deepEqual([r.count, r.total, r.months[0].total, r.waiting.map(t => t.description)], [3, eur(5 - 20 - 1234) - 50, eur(-15), ['Café pendiente']], 'los previstos no suman');
});
test('el importe se encuentra con el punto de los miles y sin él', async () => { const h = await family(); for (const query of ['1.234,50', '1234,50']) assert.equal(h.look({ query }).count, 1, query); });
test('los filtros se combinan con el texto y solo se ofrecen los que encuentran algo', async () => {
  const h = await family(); assert.equal(h.look({ query: 'café', filter: 'expense' }).count, 2); assert.deepEqual([h.look({ filter: 'transfer' }).total, h.look({ filter: 'pending' }).waiting.length, h.look({ filter: 'pending' }).count], [eur(-100), 1, 0]);
  Object.assign(h.within, freshWithin()); assert.deepEqual([...String(accountFinder(h.s, h.due, h.months)).matchAll(/data-filter="(\w+)"/g)].map(m => m[1]), ['todos', 'income', 'expense', 'transfer', 'pending']);
});
test('si hay muchos resultados se enseñan por partes, con el total de todos', async () => { const h = await family(), r = h.look({ query: 'café', limit: 1 }); assert.deepEqual([r.months.flatMap(m => m.list).length, r.count, r.months[0].total, r.more], [1, 3, eur(-15), true]); });
test('sin buscar se ven los meses con su saldo; al buscar, solo lo que coincide', async () => {
  const h = await family(); assert.match(String(ACCOUNT_VIEWS.cuenta(h.s)), /Saldo hoy[\s\S]*Café Ficción/); Object.assign(h.within, { query: 'esquina' }); const seen = String(accountMoves(h.s)); assert.match(seen, /cafe de la esquina/); assert.doesNotMatch(seen, /Saldo|Ficción/);
  Object.assign(h.within, { query: 'nada de esto' }); assert.match(String(accountMoves(h.s)), /Ningún movimiento de esta cuenta coincide/);
});
