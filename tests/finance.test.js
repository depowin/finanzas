import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { buildPeriods } from '../src/domain/periods.js'; import { dates } from '../src/domain/recurrence.js'; import { computePeriod } from '../src/domain/ledger.js'; import { forecast } from '../src/domain/forecast.js'; import { addDays, addMonths } from '../src/domain/dates.js';
import { budgetDateFor, checkBalance, deleteMovement, saveAccount, saveMovement, skipOccurrence } from '../src/usecases/movements.js'; import { contribute, contributeAll, pendingContributions, release, saveReserve, undoReserveMovement, useSavings } from '../src/usecases/reserves.js'; import { closePeriod, damagedClosures, nextToClose, reopenPeriod } from '../src/usecases/closing.js';

/** Familia ficticia: dos cuentas y 12.000 € al empezar marzo de 2027. */
async function family(today = '2027-03-17', opening = '2027-03-01') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today; const h = { p, get model() { return buildModel(readData(p), day); }, at: d => { day = d; return h; }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n).id, get now() { const m = h.model, r = m.result(m.current); assert.ok(r.ok, 'las cinco partes suman el total'); return r; } };
  for (const [name, type, openingBalance] of [['Común', 'bank', 600000], ['Ahorro', 'savings', 600000]]) await p.save('Accounts', { name, type, openingBalance, openingDate: opening, currency: 'EUR', liquid: true, status: 'active' });
  h.main = p.getAccounts().find(a => a.name === 'Común').id; h.save = p.getAccounts().find(a => a.name === 'Ahorro').id;
  h.move = (type, amount, date, more = {}) => h.do(saveMovement(h.model, { type, amount, accountId: h.main, date, budgetDate: date, posted: true, description: type, ...more }));
  h.reserve = async (name, initial, more = {}) => { const id = newId(); await h.do(saveReserve(h.model, { id, name, status: 'active', ...more }, initial)); return id; };
  return h;
}
const eur = c => c * 100;

test('el ejemplo aprobado de marzo cuadra al céntimo', async () => {
  const h = await family('2027-02-10', '2027-02-01'), ins = await h.reserve('Seguros', eur(620)); await h.reserve('Coche', eur(1180)); h.at('2027-03-17');
  await h.move('income', eur(2400), '2027-03-01'); await h.move('income', eur(1600), '2027-03-15'); await h.move('expense', eur(1750), '2027-03-05'); await h.move('expense', eur(480), '2027-03-10', { reserveId: ins });
  await h.do(contribute(h.model, { reserveId: ins, amount: eur(200), source: 'period' })); await h.move('transfer', eur(500), '2027-03-02', { toAccountId: h.save }); await h.move('income', eur(300), '2027-03-16', { budgetDate: '2027-04-01' }); await h.move('expense', eur(350), '2027-03-25', { posted: false });
  const r = h.now; assert.deepEqual([r.saved, r.reserved, r.committed, r.available, r.shift, r.total].map(c => c / 100), [10200, 1520, 350, 1700, 300, 14070]); assert.equal(r.transit, 0); assert.deepEqual(h.model.accounts.map(a => a.balance / 100).sort((a, b) => a - b), [6500, 7570]);
});
test('las transferencias propias no son ingresos ni gastos, ni siquiera a medias', async () => {
  const h = await family(); await h.move('transfer', eur(700), '2027-03-03', { toAccountId: h.save }); let r = h.now; assert.deepEqual([r.income, r.expense, r.saving, r.total], [0, 0, 0, eur(12000)]);
  const into = h.p.getTransactions().find(t => t.amount > 0); await h.p.save('Transactions', { ...into, bankDate: null, status: 'pending', expectedDate: '2027-03-19' }); r = h.now; assert.equal(r.total, eur(12000)); assert.equal(r.transit, eur(700)); assert.equal(r.committed, 0);
  await h.do(deleteMovement(h.model, into.id)); assert.equal(h.p.getTransactions().length, 0);
});
test('dos sueldos en fechas diferentes: disponible hoy y previsto', async () => {
  const h = await family('2027-03-10'); for (const [name, amount, startDate, day] of [['Sueldo A', eur(2400), '2027-03-01', 1], ['Sueldo B', eur(1600), '2027-03-15', 15]]) await h.p.save('IncomeRules', { name, amount, startDate, day, frequency: 'monthly', accountId: h.main });
  await h.p.save('RecurringExpenses', { name: 'Alquiler', amount: eur(950), frequency: 'monthly', nextDate: '2027-03-05', startDate: '2027-03-05', accountId: h.main });
  let r = h.now; assert.deepEqual(r.due.map(d => [d.description, d.budgetDate]), [['Sueldo A', '2027-03-01'], ['Alquiler', '2027-03-05'], ['Sueldo B', '2027-03-15']]); assert.equal(r.available, eur(-950)); assert.equal(r.projected, eur(3050));
  const pay = r.due[0]; await h.do(saveMovement(h.model, { ...pay, id: undefined, amount: eur(2410), date: '2027-03-02', posted: true })); r = h.now; assert.equal(r.income, eur(2410)); assert.equal(r.expected, eur(1600)); assert.equal(r.due.length, 2);
  await h.do(skipOccurrence(r.due.find(d => d.description === 'Alquiler'))); r = h.now; assert.equal(r.committed, 0);
  await h.do(deleteMovement(h.model, h.p.getTransactions()[0].id)); assert.equal(h.now.due.length, 2, 'al borrar un cobro anotado, vuelve a estar previsto');
});
test('un ingreso de final de mes puede contar para el siguiente', async () => {
  const h = await family('2027-03-31'); const next = { from: '2027-04-01', to: '2027-04-30' }; assert.equal(budgetDateFor('2027-03-30', next), '2027-04-01');
  await h.move('income', eur(2400), '2027-03-30', { budgetDate: '2027-04-01' }); let r = h.now; assert.deepEqual([r.income, r.shift, r.available, r.total], [0, eur(2400), 0, eur(14400)]);
  h.at('2027-04-02'); r = h.now; assert.deepEqual([r.income, r.shift, r.available, r.saved], [eur(2400), 0, eur(2400), eur(12000)]);
});
test('un gasto que llega tarde al banco descuadra el mes con signo contrario', async () => {
  const h = await family('2027-04-03'); await h.move('expense', eur(80), '2027-04-02', { budgetDate: '2027-03-31' }); const m = h.model, r = m.result(m.periods.findIndex(p => p.from === '2027-03-01')); assert.ok(r.ok); assert.deepEqual([r.expense, r.shift, r.total], [eur(80), eur(80), eur(12000)]);
});
test('un gasto anual no se cuenta como compromiso y como reserva a la vez', async () => {
  const h = await family('2027-03-05'), id = await h.reserve('Seguros', eur(400)); await h.p.save('RecurringExpenses', { name: 'Seguro anual', amount: eur(480), frequency: 'yearly', nextDate: '2027-03-20', startDate: '2027-03-20', accountId: h.main, reserveId: id });
  let r = h.now; assert.equal(r.committed, eur(80)); assert.equal(r.available, eur(-80)); await h.do(saveMovement(h.model, { ...r.due[0], id: undefined, amount: eur(480), date: '2027-03-05', posted: true })); r = h.now; assert.deepEqual([r.committed, r.reserved, r.available, r.expense], [0, 0, eur(-80), eur(480)]);
  h.at('2028-03-21'); assert.equal(h.now.due.length, 1);
});
test('usar ahorro es siempre explícito', async () => {
  const h = await family(); await h.move('expense', eur(300), '2027-03-04'); let r = h.now; assert.deepEqual([r.available, r.saved], [eur(-300), eur(12000)]); await h.do(useSavings(h.model, eur(500))); r = h.now; assert.deepEqual([r.available, r.saved], [eur(200), eur(11500)]);
  assert.throws(() => useSavings(h.model, eur(11501)), /solo hay/); await h.do(undoReserveMovement(h.model, h.p.list('ReserveMovements')[0].id)); assert.equal(h.now.available, eur(-300));
});
test('reservas: aportar, liberar y aportaciones mensuales', async () => {
  const h = await family(), id = await h.reserve('Vacaciones', eur(100), { monthlyAmount: eur(50) }); assert.deepEqual(pendingContributions(h.model).map(x => x.amount), [eur(50)]); await h.do(contributeAll(h.model)); assert.equal(pendingContributions(h.model).length, 0); let r = h.now; assert.deepEqual([r.reserved, r.available, r.saved], [eur(150), eur(-50), eur(11900)]);
  assert.throws(() => release(h.model, { reserveId: id, amount: eur(151), source: 'period' }), /solo hay/); await h.do(release(h.model, { reserveId: id, amount: eur(30), source: 'savings' })); r = h.now; assert.deepEqual([r.reserved, r.saved], [eur(120), eur(11930)]);
  await h.move('expense', eur(200), '2027-03-10', { reserveId: id }); r = h.now; assert.deepEqual([r.reserved, r.resUsed, r.available], [0, eur(120), eur(-130)]); await h.do(deleteMovement(h.model, h.p.getTransactions()[0].id)); assert.equal(h.now.reserved, eur(120));
});
test('una devolución reduce el gasto y un ajuste no es ingreso', async () => {
  const h = await family(), c = h.cat('Ropa'); await h.p.save('Budgets', { categoryId: c, amount: eur(100) }); await h.move('expense', eur(80), '2027-03-04', { categoryId: c }); await h.move('expense', eur(30), '2027-03-09', { categoryId: c, refund: true }); let r = h.now; assert.deepEqual([r.expense, r.income, r.budgets[0].left], [eur(50), 0, eur(50)]);
  const { diff, changes } = checkBalance(h.model, h.main, eur(5955)); assert.equal(diff, eur(5)); await h.do(changes); r = h.now; assert.deepEqual([r.adjustments, r.saving, r.available], [eur(5), eur(-50), eur(-45)]);
});
test('periodos: mes natural, ciclo del 28 al 27 y manuales', () => {
  assert.deepEqual(buildPeriods({ first: '2027-01-15', last: '2027-03-01' }).map(p => [p.from, p.to, p.name]), [['2027-01-01', '2027-01-31', 'Enero'], ['2027-02-01', '2027-02-28', 'Febrero'], ['2027-03-01', '2027-03-31', 'Marzo']]);
  assert.deepEqual(buildPeriods({ type: 'customCycle', startDay: 28, first: '2027-01-15', last: '2027-03-01' }).map(p => [p.from, p.to]), [['2026-12-28', '2027-01-27'], ['2027-01-28', '2027-02-27'], ['2027-02-28', '2027-03-27']]);
  const stored = [{ id: 'a', name: 'Verano', startDate: '2027-06-10', endDate: '2027-08-20', status: 'open' }]; assert.deepEqual(buildPeriods({ type: 'manual', stored, first: '2027-06-01', last: '2027-08-25' }).map(p => [p.from, p.to, p.name]), [['2027-06-01', '2027-06-09', '1 jun a 9 jun'], ['2027-06-10', '2027-08-20', 'Verano'], ['2027-08-21', '2027-09-20', '21 ago a 20 sep']]);
  for (let d = 1; d <= 28; d++) { const ps = buildPeriods({ type: 'customCycle', startDay: d, first: '2027-01-31', last: '2029-03-01' }); ps.forEach((p, i) => { assert.ok(p.from <= p.to); if (i) assert.equal(p.from, addDays(ps[i - 1].to, 1)); }); assert.ok(ps[0].from <= '2027-01-31' && ps[0].to >= '2027-01-31'); }
});
test('cambiar el tipo de periodo no altera los meses cerrados', async () => {
  const h = await family('2027-04-05'); await closePeriod(h.p, h.model, 0); const c = h.p.list('Config'); await h.do([{ table: 'Config', op: 'update', record: { ...c.find(x => x.key === 'periodType'), value: 'customCycle' } }, { table: 'Config', op: 'create', record: { key: 'cycleStartDay', value: '28' } }]);
  assert.deepEqual(h.model.periods.map(p => [p.from, p.to, p.closed]), [['2027-03-01', '2027-03-31', true], ['2027-04-01', '2027-04-27', false]]); assert.ok(h.now);
});
test('fechas que se repiten', () => {
  assert.deepEqual(dates({ anchor: '2027-01-31', frequency: 'monthly' }, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']); assert.deepEqual(dates({ anchor: '2027-01-04', frequency: 'weekly', endDate: '2027-01-20' }, '2027-01-05', '2027-02-01'), ['2027-01-11', '2027-01-18']); assert.deepEqual(dates({ anchor: '2027-01-10', frequency: 'quarterly' }, '2027-02-01', '2027-12-31'), ['2027-04-10', '2027-07-10', '2027-10-10']); assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.deepEqual(dates({ anchor: '2027-01-20', day: 5, frequency: 'monthly' }, '2027-01-01', '2027-03-31'), ['2027-02-05', '2027-03-05']);
});
test('cierres: orden, foto fija, reapertura con motivo y huella', async () => {
  const h = await family('2027-05-02'), cat = h.cat('Ocio'); await h.p.save('Budgets', { categoryId: cat, amount: eur(100) }); await h.move('income', eur(1000), '2027-03-10'); await h.move('expense', eur(60), '2027-03-11', { categoryId: cat }); await h.move('income', eur(900), '2027-04-10'); await h.move('income', eur(50), '2027-03-31', { budgetDate: '2027-04-01' });
  await assert.rejects(closePeriod(h.p, h.model, 1), /anteriores/); await closePeriod(h.p, h.model, 0); let c = h.p.list('PeriodClosures')[0]; assert.deepEqual([c.openingBalance, c.saving, c.shift, c.closingBalance, c.available].map(x => x / 100), [12000, 940, 50, 12990, 940]);
  await closePeriod(h.p, h.model, 1); c = h.p.list('PeriodClosures').find(x => x.income === eur(950)); assert.deepEqual([c.openingBalance, c.shift, c.closingBalance].map(x => x / 100), [12990, -50, 13890]); assert.equal(nextToClose(h.model), -1);
  const b = h.p.getBudgets()[0], before = JSON.stringify(h.model.result(0)); await h.p.save('Budgets', { ...b, amount: eur(10) }); assert.equal(JSON.stringify(h.model.result(0)), before); assert.equal(h.model.result(0).budgets[0].limit, eur(100)); assert.ok(h.model.result(0).ok);
  assert.throws(() => saveMovement(h.model, { type: 'expense', amount: 1, accountId: h.main, date: '2027-03-12', budgetDate: '2027-03-12', posted: true, description: 'x' }), /cerrado/); assert.throws(() => deleteMovement(h.model, h.p.getTransactions()[0].id), /cerrado/); assert.throws(() => saveAccount(h.model, { ...h.p.get('Accounts', h.main), openingBalance: 1 }), /cerrado/);
  assert.throws(() => reopenPeriod(h.model, 0, 'x'), /posteriores/); assert.throws(() => reopenPeriod(h.model, 1, ' '), /motivo/); await h.do(reopenPeriod(h.model, 1, 'Faltaba un recibo')); await h.move('expense', eur(20), '2027-04-20'); await closePeriod(h.p, h.model, 1); assert.equal(h.model.result(1).expense, eur(20)); assert.equal(h.p.list('PeriodClosures').length, 2);
  assert.deepEqual(await damagedClosures(h.model), []); const x = h.p.list('PeriodClosures')[0]; await h.p.save('PeriodClosures', { ...x, income: x.income + 1 }); assert.equal((await damagedClosures(h.model)).length, 1); assert.equal(h.model.drifted(0) || h.model.drifted(1), true);
});
test('no admite movimientos anteriores al saldo inicial ni hechos en el futuro', async () => { const h = await family(); assert.throws(() => saveMovement(h.model, { type: 'expense', amount: 1, accountId: h.main, date: '2027-02-27', budgetDate: '2027-02-27', posted: true, description: 'x' }), /saldo inicial/); assert.throws(() => saveMovement(h.model, { type: 'expense', amount: 1, accountId: h.main, date: '2027-03-18', budgetDate: '2027-03-18', posted: true, description: 'x' }), /futura/); });
test('la previsión no suma dos veces un gasto fijo con presupuesto', async () => {
  const h = await family('2027-03-17'), home = h.cat('Vivienda'); await h.p.save('IncomeRules', { name: 'Sueldo', amount: eur(2000), startDate: '2027-04-01', day: 1, frequency: 'monthly', accountId: h.main }); await h.p.save('RecurringExpenses', { name: 'Alquiler', amount: eur(900), frequency: 'monthly', nextDate: '2027-04-05', startDate: '2027-04-05', accountId: h.main, categoryId: home }); await h.p.save('Budgets', { categoryId: home, amount: eur(950) }); await h.p.save('Budgets', { categoryId: h.cat('Ocio'), amount: eur(100) });
  const m = h.model, f = forecast(m.data, m.result(m.current), m.periods[m.current], { months: 2 }); assert.deepEqual(f.map(x => [x.name, x.end / 100]), [['Marzo', 10950], ['Abril', 11900], ['Mayo', 12850]]); const g = forecast(m.data, m.result(m.current), m.periods[m.current], { months: 2, extra: { month: '2027-04', amount: eur(500) } }); assert.deepEqual(g.map(x => x.end / 100), [10950, 11400, 12350]);
});
test('las cinco partes suman el total en 5.000 familias aleatorias', () => {
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, day = () => addDays('2027-01-01', rnd(150));
  for (let k = 0; k < 5000; k++) {
    const accounts = [0, 1, 2].map(i => ({ id: `a${i}`, openingBalance: rnd(900000) - 100000, openingDate: '2027-01-01', liquid: i < 2 })), reserves = [{ id: 'r0' }, { id: 'r1' }], transactions = [], reserveMovements = [];
    for (let i = 0; i < 14; i++) { const type = ['income', 'expense', 'expense', 'adjustment', 'transfer'][rnd(5)], posted = rnd(4) > 0, bankDate = posted ? day() : null, amount = (rnd(50000) + 1) * (type === 'income' ? 1 : type === 'expense' && rnd(9) ? -1 : rnd(2) ? 1 : -1), budgetDate = rnd(4) ? bankDate ?? day() : day(), t = { id: `t${i}`, type, status: posted ? 'posted' : 'pending', bankDate, budgetDate, expectedDate: null, amount, accountId: `a${rnd(3)}`, categoryId: `c${rnd(3)}` };
      transactions.push(t); if (type === 'transfer' && rnd(3)) transactions.push({ ...t, id: `t${i}b`, amount: -amount, accountId: `a${rnd(3)}`, bankDate: posted ? addDays(bankDate, rnd(3)) : null }); if (type === 'expense' && amount < 0 && !rnd(3)) reserveMovements.push({ kind: 'use', reserveId: `r${rnd(2)}`, transactionId: t.id, amount: rnd(-amount) + 1, date: budgetDate, source: 'period' }); }
    for (let i = 0; i < 6; i++) { const kind = ['contribution', 'release', 'savingsTransfer'][rnd(3)]; reserveMovements.push({ kind, reserveId: kind === 'savingsTransfer' ? null : `r${rnd(2)}`, amount: rnd(30000) + 1, date: day(), source: rnd(2) ? 'period' : 'savings' }); }
    const recurringExpenses = [{ id: 'x', name: 'x', amount: rnd(9000) + 1, frequency: 'monthly', nextDate: day(), accountId: 'a0', categoryId: 'c0', reserveId: rnd(2) ? 'r0' : null }], incomeRules = [{ id: 'y', name: 'y', amount: 5, frequency: 'weekly', startDate: day(), accountId: 'a0' }], today = day();
    for (const period of buildPeriods({ first: '2027-01-01', last: today })) { const r = computePeriod({ accounts, transactions, reserves, reserveMovements, recurringExpenses, incomeRules, budgets: [] }, period, today); assert.ok(r.ok, `caso ${k}`); assert.ok(Object.values(r).every(v => typeof v !== 'number' || Number.isSafeInteger(v))); }
  }
});
test('editar un ingreso fijo no repite lo ya cobrado y conserva su día 31', async () => {
  const { saveRule, nextDate, endRule } = await import('../src/usecases/planning.js'), h = await family('2027-03-05'), id = newId(), base = { id, name: 'Sueldo', amount: eur(2000), frequency: 'monthly', endDate: null, accountId: h.main, categoryId: null, userId: null };
  await h.do(saveRule(h.model, 'income', { ...base, next: '2027-01-31' })); for (const o of h.now.due.slice(0, 2)) await h.do(saveMovement(h.model, { ...o, id: undefined, amount: eur(2000), date: '2027-03-05', posted: true, budgetDate: '2027-03-05' }));
  const rule = () => h.p.get('IncomeRules', id); assert.equal(nextDate(h.model, 'income', rule()), '2027-03-31'); await h.do(saveRule(h.model, 'income', { ...base, version: rule().version, amount: eur(2100), next: '2027-03-31' })); assert.equal(rule().startDate, '2027-01-31'); assert.deepEqual([h.now.expected, h.now.income], [0, eur(4000)], 'el del 31 ya es de abril'); assert.deepEqual(h.now.ahead.map(t => [t.amount, t.expectedDate, t.budgetDate]), [[eur(2100), '2027-03-31', '2027-04-01']]);
  await h.do(saveRule(h.model, 'income', { ...base, version: rule().version, next: '2027-03-15' })); assert.deepEqual(h.now.due.map(d => d.expectedDate), ['2027-03-15']); await h.do(endRule(h.model, 'income', id)); assert.equal(h.now.due.length, 0);
});
test('un presupuesto solo para un mes no cambia los demás', async () => {
  const { saveBudget } = await import('../src/usecases/planning.js'), h = await family('2027-04-05'), categoryId = h.cat('Ocio'); await h.do(saveBudget(h.model, { categoryId, amount: eur(100) })); await h.do(saveBudget(h.model, { categoryId, amount: eur(250), onlyIndex: 1 })); assert.deepEqual([0, 1].map(i => h.model.result(i).budgets[0].limit), [eur(100), eur(250)]);
});
