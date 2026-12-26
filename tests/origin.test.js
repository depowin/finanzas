// El saldo que puso la persona no cambia al traer movimientos de antes, y se ve de qué se compone. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { buildModel, readData } from '../src/domain/model.js'; import { finish } from '../src/import/statement.js'; import { planImport } from '../src/import/match.js';
import { importChanges } from '../src/usecases/importing.js'; import { beginAt, startingAt } from '../src/usecases/starting.js'; import { checkBalance, saveAccount } from '../src/usecases/movements.js'; import { drift, drifts, fixDrift, originOf, plainSum } from '../src/usecases/origin.js';

const eur = c => Math.round(c * 100), TODAY = '2027-03-17', BANK = [{ date: '2026-01-05', payee: 'Tienda', amount: -eur(10) }], BUYS = Array.from({ length: 10 }, (_, i) => ({ date: `2026-0${i % 9 + 1}-1${i % 9}`, payee: `Compra de Fondo ${i}`, amount: -eur(1500), invest: true }));
async function family(worth = 20000) {
  let clock = 0; const p = new MemoryProvider({ author: 'alba@example.com' }); p.now = () => new Date(Date.UTC(2027, 2, 17, 8, 0, clock++)); await p.seed();
  for (const [name, type, opening] of [['Común', 'bank', 1000], ['Bróker', 'bank', 500], ['Fondo', 'investment', worth]]) await p.save('Accounts', { name, type, openingBalance: eur(opening), openingDate: '2027-03-10', currency: 'EUR', liquid: type === 'bank', status: 'active' });
  const h = { p, get model() { return buildModel(readData(p), TODAY); }, id: n => p.getAccounts().find(a => a.name === n).id, get: n => p.getAccounts().find(a => a.name === n), balance: n => h.model.accounts.find(a => a.name === n).balance, drift: n => drift(p, h.model, h.id(n)) };
  h.bring = async (name, rows, { date = '2026-01-01', old = false } = {}) => {
    const accountId = h.id(name), investmentId = h.id('Fondo'), statement = finish({ rows: rows.map(r => ({ text: '', kind: '', iban: null, balance: null, ...r })) }), late = h.get(name).openingDate > date, from = late ? startingAt(h.model, [accountId, investmentId], date) : h.model, plan = planImport(from, { statement, accountId, investmentId });
    const begin = late ? beginAt(h.model, statement, importChanges(from, plan).changes, { date, accountId, investmentId }).changes : []; if (old) begin.push(...saveAccount(h.model, { ...h.get('Fondo'), openingDate: date })); await p.commit(importChanges(from, plan, { begin }).changes);
  }; return h;
}
test('traer el historial del banco y después el de los valores no suma las compras dos veces', async () => {
  for (const order of [['Común', 'Bróker'], ['Bróker', 'Común']]) { const h = await family(); for (const n of order) await h.bring(n, n === 'Común' ? BANK : BUYS); assert.deepEqual([h.balance('Común'), h.balance('Bróker'), h.balance('Fondo')], [eur(1000), eur(500), eur(20000)]); assert.deepEqual(drifts(h.p, h.model), []); }
});
test('donde ya se sumaron dos veces, se detecta y se corrige sin tocar los movimientos', async () => {
  for (const worth of [20000, 9000]) {
    const h = await family(worth); await h.bring('Común', BANK, { old: true }); await h.bring('Bróker', BUYS); assert.equal(h.balance('Fondo'), eur(worth + 15000)); const [d] = drifts(h.p, h.model); assert.deepEqual([d.excess, d.stated, d.date, d.count], [eur(15000), eur(worth), '2027-03-10', 10]);
    const n = h.p.list('Transactions').filter(t => t.type === 'transfer').length; await h.p.commit(fixDrift(h.model, d)); assert.deepEqual([h.balance('Fondo'), h.balance('Bróker')], [eur(worth), eur(500)]); assert.equal(h.p.list('Transactions').filter(t => t.type === 'transfer').length, n); assert.deepEqual(drifts(h.p, h.model), []); assert.ok(h.model.result(h.model.current).ok); assert.ok(h.get('Fondo').openingBalance >= 0);
  }
});
test('no se avisa si puso 0, si ajustó el saldo después o si no hay historial', async () => {
  const zero = await family(0); await zero.bring('Común', BANK, { old: true }); await zero.bring('Bróker', BUYS); assert.deepEqual([zero.balance('Fondo'), drifts(zero.p, zero.model)], [eur(15000), []]);
  const h = await family(); assert.equal(h.drift('Fondo'), null); await h.bring('Común', BANK, { old: true }); await h.bring('Bróker', BUYS); await h.p.commit(checkBalance(h.model, h.id('Fondo'), eur(21000)).changes); assert.deepEqual([h.balance('Fondo'), h.drift('Fondo')], [eur(21000), null]);
});
test('una cuenta del banco: lo que se trae más tarde de antes de su saldo también se detecta', async () => {
  const h = await family(); await h.bring('Bróker', [{ date: '2026-02-01', payee: 'Empresa', amount: eur(100) }]); assert.equal(h.drift('Bróker'), null); await h.bring('Bróker', BUYS); const d = h.drift('Bróker'); assert.deepEqual([d.excess, h.balance('Bróker')], [eur(-15000), eur(-14500)]); await h.p.commit(fixDrift(h.model, d)); assert.equal(h.balance('Bróker'), eur(500));
});
test('las partes suman el saldo', async () => {
  const h = await family(); await h.bring('Bróker', [...BUYS, { date: '2026-02-01', payee: 'Empresa', amount: eur(100) }, { date: '2027-03-12', payee: 'Tienda', amount: -eur(7) }]); for (const n of ['Bróker', 'Fondo']) assert.equal(originOf(h.model, h.id(n), TODAY).balance, h.balance(n));
  const fund = { other: h.id('Fondo'), count: 10, added: 0, amount: -eur(15000) }; assert.deepEqual(originOf(h.model, h.id('Bróker'), TODAY).parts, [{ key: 'income', other: null, count: 1, added: 0, amount: eur(100) }, { key: 'expense', other: null, count: 1, added: 0, amount: -eur(7) }, { key: 'out', ...fund }]);
  assert.deepEqual(originOf(h.model, h.id('Fondo'), TODAY).parts.map(p => [p.key, p.other, p.count]).slice(0, 1), [['in', h.id('Bróker'), 10]]);
});
test('la suma simple da lo mismo que el saldo de la lista y no suma lo pendiente', async () => {
  const h = await family(); await h.bring('Bróker', [...BUYS, { date: '2026-02-01', payee: 'Empresa', amount: eur(100) }]); await h.p.save('Transactions', { accountId: h.id('Bróker'), expectedDate: '2027-03-25', budgetDate: '2027-03-25', description: 'Recibo', amount: -eur(9), type: 'expense', status: 'pending' });
  const p = plainSum(h.p, h.model.accounts.find(a => a.name === 'Bróker'), TODAY); assert.deepEqual([p.plus, p.plusCount, p.minus, p.minusCount, p.moves, p.waiting], [eur(100), 1, -eur(15000), 10, -eur(14900), 1]); assert.deepEqual([p.total, p.shown], [eur(500), eur(500)]);
});
