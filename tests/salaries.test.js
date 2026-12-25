// Sueldos que entran a final de mes y cuentan para el siguiente. Familia, empresas e importes inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { forecast } from '../src/domain/forecast.js'; import { ownMonth } from '../src/domain/salaries.js';
import { saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js'; import { savePeriodType } from '../src/usecases/planning.js'; import { joinCategories, recategorize, saveCategory } from '../src/usecases/categories.js'; import { importChanges } from '../src/usecases/importing.js'; import { modelAfter } from '../src/usecases/starting.js';
import { keepInMonth, saveSalaryRule, settleStrays, strays } from '../src/usecases/salaries.js'; import { addFirstSalary, alike, chooseFirstSalary, firstSalary, noFirstSalary, salaryCategories } from '../src/usecases/first-salary.js'; import { planImport } from '../src/import/match.js';

const eur = c => c * 100;
/** Dos cuentas con 5.000 € al empezar marzo de 2027. */
async function family(today = '2027-03-17', opening = '2027-03-01') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today;
  const h = { p, at: d => { day = d; }, get model() { return buildModel(readData(p), day); }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n).id, get now() { const m = h.model, r = m.result(m.current); assert.ok(r.ok, 'las partes suman el total'); return r; }, one: n => p.getTransactions().find(t => t.description === n) };
  for (const [name, type, openingBalance] of [['Común', 'bank', eur(3000)], ['Ahorro', 'savings', eur(2000)]]) await p.save('Accounts', { name, type, openingBalance, openingDate: opening, currency: 'EUR', liquid: true, status: 'active' });
  h.main = p.getAccounts().find(a => a.name === 'Común').id;
  h.income = (description, amount, date, category = 'Sueldo', more = {}) => h.do(saveMovement(h.model, { type: 'income', amount, accountId: h.main, date, budgetDate: date, posted: true, description, categoryId: category && h.cat(category), ...more }));
  h.rule = (name, amount, startDate, category = 'Sueldo') => p.save('IncomeRules', { name, amount, startDate, day: +startDate.slice(8), frequency: 'monthly', accountId: h.main, categoryId: h.cat(category) });
  h.month = from => { const m = h.model, r = m.result(m.periods.findIndex(x => x.from === from)); assert.ok(r.ok); return r; };
  return h;
}
const statement = rows => ({ from: rows[0][0], to: rows.at(-1)[0], opening: null, closing: null, iban: null, rows: rows.map(([date, payee, amount, text = ''], n) => ({ n, date, payee, text, amount, kind: '', iban: null, balance: null })) });

test('un sueldo previsto a final de mes no se suma a lo previsto de este mes, sino al siguiente', async () => {
  const h = await family(); await h.rule('Sueldo A', eur(2000), '2027-03-30'); await h.rule('Sueldo B', eur(900), '2027-03-15'); await h.rule('Ayuda', eur(250), '2027-03-28', 'Ayudas');
  let r = h.now; assert.deepEqual(r.due.map(t => t.description), ['Sueldo B', 'Ayuda']); assert.deepEqual([r.expected, r.projected], [eur(1150), eur(1150)], 'la ayuda y el de mitad de mes siguen en marzo');
  assert.deepEqual(r.ahead.map(t => [t.description, t.expectedDate, t.budgetDate]), [['Sueldo A', '2027-03-30', '2027-04-01']]);
  h.at('2027-04-02'); r = h.now; assert.ok(r.due.some(t => t.description === 'Sueldo A' && t.expectedDate === '2027-03-30'), 'en abril sigue por cobrar'); assert.equal(r.ahead.length, 1);
});
test('el dinero total previsto no cambia: el sueldo llega al banco el mismo día', async () => {
  const h = await family(), ends = m => forecast(m.data, m.result(m.current), m.periods[m.current], { months: 6 }).map(x => x.end); await h.rule('Sueldo A', eur(2000), '2027-03-30');
  await h.income('Paga pendiente', eur(300), '2027-03-29', 'Sueldo', { posted: false, budgetDate: '2027-04-01' }); const moved = ends(h.model);
  assert.deepEqual(moved.slice(0, 3), [eur(7300), eur(9300), eur(11300)]); await h.do(saveSalaryRule(h.model, { days: 0, categories: [] })); assert.deepEqual(h.now.expected, eur(2000)); assert.deepEqual(ends(h.model), moved);
});
test('si se adelanta o se retrasa, cuenta para el mes que le toca, y el saldo sigue la fecha del banco', async () => {
  const h = await family('2027-04-02'); await h.rule('Sueldo A', eur(2000), '2027-03-31'); const [due] = h.now.due; assert.equal(due.budgetDate, '2027-04-01');
  await h.do(importChanges(h.model, planImport(h.model, { statement: statement([['2027-04-01', 'Empresa Ejemplo', eur(2000), 'Gehalt']]), accountId: h.main })).changes); assert.deepEqual([h.one('Sueldo A').bankDate, h.one('Sueldo A').budgetDate], ['2027-04-01', '2027-04-01']); assert.equal(h.now.income, eur(2000));
  const { salaries } = h.model, pay = { type: 'income', categoryId: h.cat('Sueldo') }; assert.deepEqual(['2027-03-19', '2027-03-20', '2027-03-31', '2027-04-01', '2027-04-18', '2027-04-19'].map(d => salaries.dateFor(pay, d)), ['2027-03-19', '2027-04-01', '2027-04-01', '2027-04-01', '2027-04-18', '2027-05-01']);
  assert.equal(salaries.dateFor({ type: 'expense', categoryId: h.cat('Ocio') }, '2027-03-31'), '2027-03-31'); assert.equal(salaries.dateFor({ type: 'income', categoryId: h.cat('Ayudas'), description: 'Sueldo' }, '2027-03-31'), '2027-03-31', 'manda la categoría'); assert.equal(salaries.dateFor({ type: 'income', categoryId: null, description: 'Nómina marzo' }, '2027-03-31'), '2027-04-01', 'sin categoría, lo dice el texto');
});
test('un extracto con sueldos los pasa al mes siguiente y deja en su mes los demás ingresos', async () => {
  const h = await family('2027-04-05'), rows = [['2027-03-25', 'Oficina Ejemplo', eur(250), 'Ayuda'], ['2027-03-30', 'Empresa Uno', eur(2100), 'Gehalt 03'], ['2027-03-31', 'Empresa Dos', eur(1400), 'Lohn']], plan = planImport(h.model, { statement: statement(rows), accountId: h.main });
  assert.deepEqual(plan.rows.map(r => r.what === `c:${h.cat('Sueldo')}`), [false, true, true]); await h.do(importChanges(h.model, plan).changes);
  const march = h.month('2027-03-01'); assert.deepEqual([march.income, march.shift, march.total], [eur(250), eur(3500), eur(8750)]); assert.deepEqual([h.now.income, h.now.shift, h.now.total], [eur(3500), 0, eur(8750)]);
  assert.equal(planImport(h.model, { statement: statement(rows), accountId: h.main }).rows.every(r => r.state === 'known'), true, 'volver a importarlo no lo repite');
});
test('los sueldos ya guardados se revisan: los marcados pasan de mes y los demás no se vuelven a proponer', async () => {
  const h = await family('2027-04-10', '2027-02-01'); await h.income('Uno', eur(1000), '2027-02-26'); await h.income('Dos', eur(1100), '2027-03-30'); await h.income('Extra', eur(200), '2027-03-29'); await h.income('Ayuda', eur(250), '2027-03-30', 'Ayudas'); await h.income('De abril', eur(50), '2027-04-02');
  const { list } = strays(h.model), balances = () => JSON.stringify(h.model.accounts.map(a => a.balance)), was = balances(), total = h.now.total; assert.deepEqual(list.map(x => [x.t.description, x.from.name, x.to.name]), [['Dos', 'Marzo', 'Abril'], ['Extra', 'Marzo', 'Abril'], ['Uno', 'Febrero', 'Marzo']]);
  const ids = list.map(x => x.t.id), chosen = new Set([h.one('Uno').id, h.one('Dos').id]), after = modelAfter(h.model, settleStrays(h.model, ids, chosen)); assert.equal(after.result(after.current).available, eur(1150)); assert.equal(h.now.available, eur(50), 'enseñarlo no cambia nada');
  await h.do(settleStrays(h.model, ids, chosen)); assert.deepEqual([h.month('2027-02-01').income, h.month('2027-03-01').income, h.now.income], [0, eur(1450), eur(1150)]); assert.equal(balances(), was); assert.equal(h.now.total, total); assert.equal(h.one('Dos').bankDate, '2027-03-30');
  assert.deepEqual(strays(h.model), { list: [], closed: 0 }); assert.equal(h.one('Extra').budgetDate, '2027-03-29'); assert.deepEqual(keepInMonth(h.model, h.one('Extra').id), []); assert.ok(ownMonth(h.one('Extra').id) in h.model.data.config);
});
test('un mes cerrado no cambia, y cerrar uno con el sueldo del siguiente cuadra', async () => {
  const h = await family('2027-04-10', '2027-02-01'); await h.income('Uno', eur(1000), '2027-02-26'); await h.income('Dos', eur(1100), '2027-03-30', 'Sueldo', { budgetDate: '2027-04-01' }); await closePeriod(h.p, h.model, 0);
  assert.deepEqual(strays(h.model), { list: [], closed: 1 }); await closePeriod(h.p, h.model, 1); const [, march] = h.model.periods.map((p, i) => h.model.closureOf(i)); assert.deepEqual([march.income, march.shift, march.closingBalance], [0, eur(1100), eur(7100)]); assert.deepEqual([h.now.income, h.now.total, h.model.drifted(0), h.model.drifted(1)], [eur(1100), eur(7100), false, false]);
});
test('poner la categoría de sueldo cambia el mes, y quitarla lo devuelve', async () => {
  const h = await family('2027-04-10'); await h.income('Empresa Ejemplo', eur(1000), '2027-03-30', null); await h.income('A mano', eur(70), '2027-03-30', null, { budgetDate: '2027-05-01' }); const t = () => h.one('Empresa Ejemplo'); assert.equal(t().budgetDate, '2027-03-30');
  await h.do(recategorize(h.model, [t(), h.one('A mano')], h.cat('Sueldo'))); assert.deepEqual([t().budgetDate, h.one('A mano').budgetDate], ['2027-04-01', '2027-05-01'], 'el mes elegido a mano se respeta'); await h.do(recategorize(h.model, [t()], h.cat('Otros ingresos'))); assert.equal(t().budgetDate, '2027-03-30');
});
test('se eligen los días y las categorías, y las subcategorías van con la suya', async () => {
  const h = await family(), id = newId(); await h.do(saveCategory(h.model, { id, name: 'Turnos', kind: 'income', parentId: h.cat('Sueldo') })); const at = (c, d) => h.model.salaries.dateFor({ type: 'income', categoryId: c }, d); assert.equal(at(id, '2027-03-31'), '2027-04-01');
  assert.throws(() => saveSalaryRule(h.model, { days: 25, categories: [id] }), /entre 1 y 20/); assert.throws(() => saveSalaryRule(h.model, { days: 5, categories: [] }), /al menos una/); await h.do(saveSalaryRule(h.model, { days: 3, categories: [h.cat('Intereses'), id] }));
  assert.deepEqual([at(id, '2027-03-28'), at(id, '2027-03-29'), at(h.cat('Sueldo'), '2027-03-31'), at(h.cat('Intereses'), '2027-03-31')], ['2027-03-28', '2027-04-01', '2027-03-31', '2027-04-01']); assert.deepEqual(saveSalaryRule(h.model, { days: 3, categories: [h.cat('Intereses'), id] }), []);
  await h.do(joinCategories(h.model, h.cat('Intereses'), h.cat('Otros ingresos'))); assert.equal(at(h.cat('Otros ingresos'), '2027-03-31'), '2027-04-01'); assert.equal(h.p.list('Config').filter(c => c.key === 'sueldos').length, 1);
  const row = h.p.list('Config').find(c => c.key === 'sueldos'); await h.p.save('Config', { ...row, value: 'roto{' }); assert.deepEqual([h.model.salaries.days, at(h.cat('Sueldo'), '2027-03-31')], [12, '2027-04-01'], 'si alguien estropea la fila, valen los de siempre');
});
test('con un ciclo propio, el final de mes es el final del ciclo', async () => {
  const h = await family('2027-03-17', '2027-02-28'); await h.do(savePeriodType(h.p.list('Config'), { type: 'customCycle', startDay: 28 })); const at = d => h.model.salaries.dateFor({ type: 'income', categoryId: h.cat('Sueldo') }, d);
  assert.deepEqual(['2027-03-10', '2027-03-26', '2027-03-28', '2027-03-30'].map(at), ['2027-03-10', '2027-03-28', '2027-03-28', '2027-03-30']);
});
test('el sueldo con el que empezó el primer mes sale del saldo inicial sin cambiar los saldos', async () => {
  const h = await family(); assert.equal(firstSalary(h.model), null, 'sin sueldos no se propone'); await h.rule('Sueldo A', eur(2000), '2027-03-30'); const found = firstSalary(h.model); assert.deepEqual([found.name, found.date, found.period.name, found.accountId], ['Sueldo A', '2027-02-28', 'Marzo', h.main]);
  const was = h.now, add = more => addFirstSalary(h.model, { amount: eur(1900), date: '2027-02-26', accountId: h.main, description: 'Sueldo A', categoryId: h.cat('Sueldo'), ...more }); assert.throws(() => add({ date: '2027-03-01' }), /empieza el 01.03.2027/); assert.throws(() => add({ date: '2027-01-30' }), /desde el/);
  await h.do(add()); const r = h.now; assert.deepEqual([r.income, r.available, r.total, r.saved], [eur(1900), was.available + eur(1900), was.total, was.saved - eur(1900)]); assert.deepEqual([h.model.accounts.find(a => a.id === h.main).balance, h.p.get('Accounts', h.main).openingBalance], [eur(3000), eur(1100)]); assert.equal(firstSalary(h.model), null); assert.deepEqual(strays(h.model).list, []);
  await h.rule('Sueldo B', eur(500), '2027-03-31'); assert.equal(firstSalary(h.model).name, 'Sueldo B', 'con dos sueldos, se propone también el segundo'); await h.do(add({ amount: eur(500), date: '2027-02-28', description: 'Sueldo B' })); assert.deepEqual([h.now.income, h.now.total, h.p.get('Accounts', h.main).openingDate, firstSalary(h.model)], [eur(2400), was.total, '2027-02-26', null]);
  const late = await family('2027-03-17', '2027-03-15'); await late.rule('Sueldo A', eur(2000), '2027-03-30'); assert.equal(firstSalary(late.model), null, 'si la cuenta empieza a mitad de mes, parte ya se había gastado');
  const no = await family(); await no.rule('Sueldo A', eur(2000), '2027-03-30'); await no.do(noFirstSalary(no.model)); assert.equal(firstSalary(no.model), null);
});
/** Cuentas que empiezan en los últimos días de febrero, con un sueldo que el banco escribe sin decir que lo es. */
async function unnamed(open = '2027-02-20') { const h = await family('2027-03-25', open); await h.income('Empresa Ejemplo', eur(2000), '2027-02-25', null); await h.income('Venta usada', eur(15), '2027-03-02', null); return h; }
test('un sueldo ya guardado sin categoría se ofrece para elegirlo, y no se puede anotar dos veces', async () => {
  const h = await unnamed(); assert.equal(firstSalary(h.model), null, 'sin ningún sueldo conocido no se supone nada'); await h.rule('Sueldo A', eur(1900), '2027-03-30');
  const x = firstSalary(h.model), total = h.now.total, balances = () => JSON.stringify(h.model.accounts.map(a => a.balance)), was = balances(); assert.deepEqual(x.found.map(t => t.description), ['Empresa Ejemplo', 'Venta usada'], 'primero el mayor'); assert.equal(x.categoryId, h.cat('Sueldo'));
  assert.throws(() => addFirstSalary(h.model, { amount: eur(2000), date: '2027-02-20', accountId: h.main, description: 'Sueldo A', categoryId: h.cat('Sueldo') }), /Ya está guardado: «Empresa Ejemplo»/); assert.throws(() => chooseFirstSalary(h.model, new Map()), /Elige/);
  await h.do(chooseFirstSalary(h.model, new Map([[h.one('Empresa Ejemplo').id, h.cat('Sueldo')]]))); const t = h.one('Empresa Ejemplo'); assert.deepEqual([t.categoryId, t.bankDate, t.budgetDate], [h.cat('Sueldo'), '2027-02-25', '2027-03-01']);
  assert.equal(h.now.income, eur(2015)); assert.equal(h.now.total, total); assert.equal(balances(), was); assert.equal(firstSalary(h.model), null); assert.equal(h.one('Venta usada').categoryId, null);
});
test('al elegirlo, los demás sin categoría de quien lo paga reciben la misma y el de este mes pasa al siguiente', async () => {
  const h = await unnamed(); await h.income('Empresa Ejemplo 03/2027', eur(2100), '2027-03-24', null); await h.rule('Sueldo A', eur(1900), '2027-03-30'); const first = h.one('Empresa Ejemplo'); assert.deepEqual(alike(h.model, first).map(t => t.amount), [eur(2100)]);
  await h.do(chooseFirstSalary(h.model, new Map([[first.id, h.cat('Sueldo')]]))); const next = h.one('Empresa Ejemplo 03/2027'); assert.deepEqual([next.categoryId, next.budgetDate], [h.cat('Sueldo'), '2027-04-01']); assert.equal(h.now.income, eur(2015));
});
test('aunque la cuenta empezara mucho antes, se ofrece lo que falta por clasificar; nunca anotarlo a mano', async () => {
  const h = await unnamed('2027-01-01'); await h.rule('Sueldo A', eur(1900), '2027-03-30'); let x = firstSalary(h.model); assert.deepEqual([x.write, x.found.length], [false, 2]);
  await h.do(recategorize(h.model, [h.one('Empresa Ejemplo'), h.one('Venta usada')], h.cat('Otros ingresos'))); assert.equal(firstSalary(h.model), null, 'si ya tienen otra categoría, manda');
  const near = await unnamed(); await near.rule('Sueldo A', eur(1900), '2027-03-30'); await near.do(recategorize(near.model, [near.one('Empresa Ejemplo')], near.cat('Otros ingresos'))); x = firstSalary(near.model); assert.deepEqual([x.write, x.found[0].description], [true, 'Empresa Ejemplo'], 'con otra categoría todavía se puede elegir');
});
test('un sueldo de esos días que se dejó en su mes no se vuelve a pedir, y el de este mes no se confunde con el que falta', async () => {
  const h = await family('2027-03-25', '2027-02-20'); await h.income('Empresa Ejemplo', eur(2000), '2027-02-25'); await h.do(keepInMonth(h.model, h.one('Empresa Ejemplo').id)); assert.equal(firstSalary(h.model), null);
  const one = await family('2027-03-25'); await one.income('Empresa Ejemplo', eur(2000), '2027-03-24', 'Sueldo', { budgetDate: '2027-04-01' }); const x = firstSalary(one.model); assert.deepEqual([x.found, x.write, x.later.map(t => t.description)], [[], true, ['Empresa Ejemplo']]);
});
test('sin categorías de sueldo también se puede elegir, y no se vuelve a preguntar', async () => {
  const h = await unnamed(); await h.do(recategorize(h.model, [h.one('Venta usada')], h.cat('Otros ingresos'))); await h.do(saveCategory(h.model, { ...h.p.get('Categories', h.cat('Sueldo')), name: 'Trabajo' })); await h.income('Gehalt', eur(900), '2027-03-24', null, { budgetDate: '2027-04-01' });
  assert.deepEqual(salaryCategories(h.model), []); await h.do(chooseFirstSalary(h.model, new Map([[h.one('Empresa Ejemplo').id, '']]))); assert.equal(h.one('Empresa Ejemplo').budgetDate, '2027-03-01'); assert.equal(firstSalary(h.model), null);
});
