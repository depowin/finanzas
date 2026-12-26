// Intereses que se invierten solos: no son ingreso ni dinero disponible. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { buildModel, readData } from '../src/domain/model.js'; import { breakdown } from '../src/domain/breakdown.js';
import { saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js'; import { setAside } from '../src/usecases/aside.js'; import { setReinvest } from '../src/usecases/reinvested.js';
import { importChanges } from '../src/usecases/importing.js'; import { planImport } from '../src/import/match.js'; import { readBrokerExport } from '../src/import/broker.js';

const eur = c => Math.round(c * 100), HEAD = ['date', 'account_type', 'category', 'type', 'name', 'amount', 'fee', 'tax', 'currency', 'transaction_id'];
const line = (date, category, type, name, amount) => [date, 'DEFAULT', category, type, name, String(amount), '', '', 'EUR', `${date}${type}`];
/** Un banco con nómina e intereses normales, otro que invierte los suyos y la cuenta de sus valores. */
async function family() {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed();
  for (const [name, type, opening] of [['Común', 'bank', 1000], ['Valores', 'bank', 500], ['Fondo', 'investment', 2000], ['Antigua', 'bank', 0]]) await p.save('Accounts', { name, type, openingBalance: eur(opening), openingDate: '2027-01-01', currency: 'EUR', liquid: type === 'bank', status: 'active' });
  const h = { p, get model() { return buildModel(readData(p), '2027-03-17'); }, do: c => p.commit(c), acc: n => p.getAccounts().find(a => a.name === n).id, cat: n => p.list('Categories').find(c => c.name === n).id, at: i => { const r = h.model.result(i); assert.ok(r.ok, 'las partes suman el total'); return r; } };
  h.gain = (account, amount, date, description, category = null) => h.do(saveMovement(h.model, { type: 'income', amount: eur(amount), accountId: h.acc(account), date, budgetDate: date, posted: true, description, categoryId: category && h.cat(category) }));
  h.broker = (...rows) => h.do(importChanges(h.model, planImport(h.model, { statement: readBrokerExport(HEAD, rows), accountId: h.acc('Valores'), investmentId: h.acc('Fondo') })).changes);
  h.set = (account, on) => h.do(setReinvest(h.model, h.acc(account), on)); h.keys = () => p.list('Config').filter(c => c.key.startsWith('intereses:')).length; return h;
}
const INTEREST = line('2027-03-01', 'CASH', 'INTEREST_PAYMENT', '', 7.5), BUY = line('2027-03-02', 'TRADING', 'BUY', 'Fondo Ejemplo', -7.5);

test('los intereses de una cuenta que compra valores no son ingreso, y los de otra sí', async () => {
  const h = await family(); await h.gain('Común', 4, '2027-03-01', 'Intereses', 'Intereses'); await h.broker(INTEREST, BUY, line('2027-03-03', 'CASH', 'DIVIDEND', 'Empresa', 3)); const r = h.at(2), kept = breakdown(h.model, 2, 'kept'), income = breakdown(h.model, 2, 'income');
  assert.deepEqual([r.income, r.available, r.kept, r.total], [eur(7), eur(7), eur(7.5), eur(3514.5)]); assert.deepEqual(r.accounts.map(a => a.balance), [eur(1004), eur(503), eur(2007.5), 0]);
  assert.ok(kept.exact && income.exact); assert.deepEqual(kept.rows.map(x => [x.t.type, x.t.description]), [['income', 'Intereses']], 'se enseña como está guardado');
});
test('se puede cambiar en cada cuenta y volver a lo de antes, sin tocar los movimientos', async () => {
  const h = await family(); await h.broker(INTEREST, BUY); await h.gain('Común', 4, '2027-03-01', 'ZINSEN 03/2027'); const rows = JSON.stringify(h.p.list('Transactions')); assert.deepEqual([h.at(2).income, h.keys()], [eur(4), 0]);
  await h.set('Común', true); assert.deepEqual([h.at(2).income, h.keys()], [0, 1]); await h.set('Valores', false); assert.deepEqual([h.at(2).income, h.keys()], [eur(7.5), 2]);
  await h.set('Común', false); await h.set('Valores', true); assert.deepEqual([h.at(2).income, h.keys()], [eur(4), 0], 'lo que la app ya supone no se guarda'); assert.deepEqual(setReinvest(h.model, h.acc('Valores'), true), []); assert.equal(JSON.stringify(h.p.list('Transactions')), rows);
});
test('se reconocen por el texto o la categoría, y no se confunden con otros ingresos', async () => {
  const h = await family(), { interest } = h.model.reinvested, is = (description, category = null, more = {}) => interest({ type: 'income', status: 'posted', description, categoryId: category && h.cat(category), ...more });
  assert.deepEqual([is('Intereses'), is('Zinsgutschrift'), is('Interest payment'), is('Abono', 'Intereses'), is('Abono', null, { notes: 'Interés de marzo' })], [true, true, true, true, true]);
  assert.deepEqual([is('Dividendo de Empresa', 'Intereses'), is('Pinterest'), is('Nómina', 'Sueldo'), is('Intereses', null, { type: 'expense' }), is('Intereses', null, { status: 'pending' })], [false, false, false, false, false]);
});
test('un mes cerrado antes conserva sus cifras sin avisar, y uno cerrado después tampoco avisa', async () => {
  const h = await family(); await h.gain('Común', 9, '2027-01-05', 'Intereses'); await h.gain('Antigua', 20, '2027-01-06', 'Venta'); await closePeriod(h.p, h.model, 0); await h.set('Común', true);
  const same = () => { assert.equal(h.model.drifted(0), false); assert.equal(h.at(0).income, eur(29)); const b = breakdown(h.model, 0, 'income'); assert.deepEqual([b.exact, b.total], [true, eur(29)]); }; same();
  await h.gain('Común', 5, '2027-02-05', 'Intereses'); await h.gain('Antigua', 30, '2027-02-06', 'Venta'); await closePeriod(h.p, h.model, 1); assert.deepEqual([h.at(1).income, h.model.drifted(1)], [eur(30), false]);
  await h.do(setAside(h.model, h.acc('Antigua'))); same(); assert.deepEqual([h.at(1).income, h.model.drifted(1)], [eur(30), false], 'también si después se desactiva una cuenta'); assert.ok(breakdown(h.model, 1, 'income').exact);
});
test('lo invertido baja «Disponible hoy» y va al ahorro, sin ser un gasto ni restar dos veces los intereses', async () => {
  const h = await family(), move = (from, to, amount, date = '2027-03-05') => h.do(saveMovement(h.model, { type: 'transfer', amount: eur(amount), accountId: h.acc(from), toAccountId: h.acc(to), date, budgetDate: date, posted: true, description: 'Pase' }));
  await h.gain('Común', 200, '2027-03-01', 'Nómina'); const before = h.at(2); await move('Común', 'Valores', 50); assert.deepEqual([h.at(2).available, h.at(2).saved], [before.available, before.saved], 'entre cuentas del banco no cambia nada');
  await move('Valores', 'Fondo', 50); const r = h.at(2); assert.deepEqual([r.invested, r.available, r.saved, r.total, r.income, r.expense], [eur(50), eur(150), before.saved + eur(50), before.total, eur(200), 0]);
  await h.broker(INTEREST, BUY); const b = breakdown(h.model, 2, 'invested'); assert.deepEqual([h.at(2).invested, h.at(2).available], [eur(50), eur(150)]); assert.deepEqual([b.exact, b.total, b.rows.length], [true, eur(50), 1]);
  await move('Fondo', 'Común', 30, '2027-03-06'); assert.deepEqual([h.at(2).invested, h.at(2).available], [eur(20), eur(180)]); await move('Fondo', 'Común', 100, '2027-03-07'); assert.deepEqual([h.at(2).invested, h.at(2).available, breakdown(h.model, 2, 'invested').exact], [0, eur(200), true], 'lo que vuelve de más se queda en el ahorro');
});
test('un cierre guarda lo invertido, y los de antes siguen cuadrando sin ese dato', async () => {
  const h = await family(); await h.gain('Común', 200, '2027-01-02', 'Nómina'); await h.do(saveMovement(h.model, { type: 'transfer', amount: eur(50), accountId: h.acc('Común'), toAccountId: h.acc('Fondo'), date: '2027-01-05', budgetDate: '2027-01-05', posted: true, description: 'Pase' })); await closePeriod(h.p, h.model, 0);
  assert.deepEqual([h.at(0).invested, h.at(0).available, h.model.drifted(0), breakdown(h.model, 0, 'invested').exact], [eur(50), eur(150), false, true]);
  const c = h.p.list('PeriodClosures')[0], { invested, ...old } = JSON.parse(c.detail); await h.p.save('PeriodClosures', { ...c, available: eur(200), detail: JSON.stringify({ ...old, saved: old.saved - invested }) }); assert.deepEqual([h.at(0).invested, h.at(0).available, h.model.drifted(0)], [0, eur(200), false]);
});
test('solo se aparta la compra que se hizo con el abono: unos intereses que se quedan en la cuenta no restan de lo invertido', async () => {
  const h = await family(), gain = (type, amount, day = '01') => line(`2027-03-${day}`, 'CASH', type, '', amount), buy = (amount, day) => [...line(`2027-03-${day}`, 'TRADING', 'BUY', 'Fondo Ejemplo', -amount).slice(0, 9), `${day}${amount}`];
  await h.do(importChanges(h.model, planImport(h.model, { statement: readBrokerExport(HEAD, [gain('INTEREST_PAYMENT', 21.94), gain('BENEFITS_SAVEBACK', 11.96), buy(11.96, '02'), buy(50, '02'), buy(50, '09'), buy(50, '16')]), accountId: h.acc('Valores'), investmentId: h.acc('Fondo'), choices: new Map([[1, { what: `c:${h.cat('Intereses')}` }]]) })).changes);
  const r = h.at(2), b = breakdown(h.model, 2, 'invested'), f = breakdown(h.model, 2, 'funded'); assert.deepEqual([r.income, r.invested, r.kept, r.available], [0, eur(150), eur(33.9), -eur(150)]); assert.deepEqual([b.exact, b.rows.length, f.total, f.rows.length], [true, 3, eur(11.96), 1]);
});
