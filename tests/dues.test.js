// La parte de los ingresos que paga cada persona: cuánto toca, qué está pagado y qué falta. Personas, empresas e importes inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { inYear, NOT_ONE, dueBooks } from '../src/domain/dues.js';
import { deleteMovement, saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js'; import { savePeriodType } from '../src/usecases/planning.js'; import { deleteCategory, joinCategories, saveCategory } from '../src/usecases/categories.js';
import { assignPayment, formatRate, markPaid, parseRate, pinNew, removeDue, saveDue, toReview, unmarkPaid } from '../src/usecases/dues.js';

const eur = c => Math.round(c * 100);
/** Dos personas con su sueldo en su propia subcategoría y una categoría común para los pagos. */
async function family(today = '2027-06-20') {
  const p = new MemoryProvider({ author: 'alba@example.com', now: () => new Date(`${today}T10:00:00Z`) }); await p.seed();
  const h = { p, get model() { return buildModel(readData(p), today); }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n)?.id, one: n => p.getTransactions().find(t => t.description === n) };
  for (const [name, type] of [['Común', 'bank'], ['Bruno', 'bank']]) await p.save('Accounts', { name, type, openingBalance: eur(9000), openingDate: '2026-12-01', currency: 'EUR', liquid: true, status: 'active' });
  const account = n => p.getAccounts().find(a => a.name === n).id;
  for (const [name, kind, parent] of [['Sueldo Alba', 'income', 'Sueldo'], ['Sueldo Bruno', 'income', 'Sueldo'], ['Cuotas', 'expense'], ['Cuota mensual', 'expense', 'Cuotas'], ['Otras cuotas', 'expense', 'Cuotas']]) await h.do(saveCategory(h.model, { id: newId(), name, kind, parentId: parent ? h.cat(parent) : null }));
  h.account = account; const add = (type, description, amount, date, category, more = {}) => h.do(saveMovement(h.model, { type, amount: eur(amount), accountId: account(more.account ?? 'Común'), date, budgetDate: type === 'income' ? h.model.salaries.dateFor({ type, categoryId: category && h.cat(category), description }, date) : date, posted: true, description, categoryId: category && h.cat(category), ...more, account: undefined }));
  h.pay = (who, amount, date) => add('income', `Empresa de ${who}`, amount, date, `Sueldo ${who}`); h.income = (...a) => add('income', ...a); h.paid = (description, amount, date, category = 'Cuota mensual', more) => add('expense', description, amount, date, category, more);
  h.share = (name, more = {}) => h.do(saveDue(h.model, { id: more.id ?? newId(), name, rate: 800, incomes: [h.cat(`Sueldo ${name}`)], category: h.cat('Cuota mensual'), from: '2027-01-01', ...more }));
  h.book = name => dueBooks(h.model).list.find(b => b.name === name); h.months = name => h.book(name).months.map(m => [m.period.name, m.due / 100, (m.paid + m.marked) / 100, m.missing / 100]); h.review = () => toReview(h.model, dueBooks(h.model));
  return h;
}

test('toca un porcentaje de los sueldos de cada mes, y el de final de mes es del siguiente', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Alba', 2345.67, '2027-01-28'); await h.pay('Alba', 100, '2027-02-05'); await h.income('Ayuda', 250, '2027-02-10', 'Ayudas'); await h.pay('Bruno', 1500, '2027-02-26'); await h.share('Alba'); await h.share('Bruno');
  assert.deepEqual(h.months('Alba'), [['Enero', 160, 0, 160], ['Febrero', 195.65, 0, 195.65]], 'ni ayudas ni el sueldo de la otra persona'); assert.deepEqual(h.months('Bruno'), [['Marzo', 120, 0, 120]]); assert.equal(h.book('Alba').missing, eur(355.65));
  await h.pay('Alba', 1000, '2027-06-20'); assert.deepEqual(h.months('Alba').at(-1), ['Julio', 80, 0, 80], 'el que ya ha entrado para el mes que viene se ve desde ahora');
});
test('los pagos se reconocen solos por su importe, aunque lleguen tarde o falte un mes de en medio', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Alba', 2100, '2027-01-28'); await h.pay('Alba', 2210, '2027-02-26'); await h.pay('Alba', 2300, '2027-03-30'); await h.share('Alba');
  await h.paid('Entidad Ejemplo', 168, '2027-02-20'); await h.paid('Entidad Ejemplo', 177, '2027-05-30'); await h.paid('Otra cosa', 20, '2027-05-30', 'Otras cuotas'); await h.paid('Entidad Ejemplo', 160, '2026-12-15');
  assert.deepEqual(h.months('Alba'), [['Enero', 160, 0, 160], ['Febrero', 168, 168, 0], ['Marzo', 176.8, 177, 0], ['Abril', 184, 0, 184]], 'redondear al euro no deja restos, y lo pagado antes del primer sueldo no cuenta');
});
test('un pago que junta varios meses los cubre por orden y lo que sobra queda adelantado', async () => {
  const h = await family(); for (const d of ['2026-12-29', '2027-01-28', '2027-02-26']) await h.pay('Alba', 2000, d); await h.share('Alba'); await h.paid('Entidad Ejemplo', 400, '2027-05-03');
  assert.deepEqual(h.months('Alba').map(m => m[3]), [0, 0, 80]); const [p] = h.book('Alba').payments; assert.deepEqual(p.to.map(x => [x.month.period.name, x.amount / 100]), [['Enero', 160], ['Febrero', 160], ['Marzo', 80]]);
  await h.paid('Entidad Ejemplo', 100, '2027-06-01'); let b = h.book('Alba'); assert.deepEqual([b.missing, b.ahead], [0, eur(20)]); await h.pay('Alba', 1000, '2027-06-02'); b = h.book('Alba'); assert.deepEqual([b.missing, b.ahead], [eur(60), 0]); assert.deepEqual(inYear(b, '2027'), { due: eur(560), paid: eur(500) });
});
test('con una categoría común, cada pago va a quien le cuadra y los dudosos se preguntan', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Bruno', 1500, '2026-12-30'); await h.pay('Alba', 1900, '2027-01-28'); await h.pay('Bruno', 1550, '2027-01-28'); await h.share('Alba'); await h.share('Bruno');
  await h.paid('Entidad Ejemplo', 120, '2027-01-05'); await h.paid('Entidad Ejemplo', 160, '2027-01-05'); await h.paid('Entidad Ejemplo', 130, '2027-02-10', undefined, { account: 'Bruno' }); await h.paid('Entidad Ejemplo', 150, '2027-02-11', undefined, { notes: 'Cuota Alba febrero' });
  assert.deepEqual(h.months('Alba'), [['Enero', 160, 160, 0], ['Febrero', 152, 150, 2]], 'el texto dice de quién es'); assert.deepEqual(h.months('Bruno'), [['Enero', 120, 120, 0], ['Febrero', 124, 0, 124]]);
  const { payments } = h.review(), bruno = h.book('Bruno').id; assert.deepEqual(payments.map(x => x.t.amount), [eur(-130)], 'el dudoso no cuenta para nadie hasta decirlo'); await h.do(assignPayment(h.model, payments[0].t, bruno)); assert.deepEqual([h.book('Bruno').missing, h.book('Bruno').ahead, h.review().payments], [0, eur(6), []]);
  await h.do(assignPayment(h.model, payments[0].t, NOT_ONE)); assert.deepEqual([h.book('Bruno').missing, h.review().payments], [eur(124), []]); await h.do(assignPayment(h.model, payments[0].t, '')); assert.equal(h.review().payments.length, 1);
});
test('un gasto sin clasificar que cuadra con un mes se propone, y al aceptarlo recibe la categoría', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Alba', 2100, '2027-01-28'); await h.share('Alba'); await h.paid('Entidad Ejemplo', 160, '2027-01-04', null); await h.paid('Tienda', 168, '2027-02-04', 'Ropa'); await h.paid('Quiosco', 12, '2027-02-04', null); await h.paid('Entidad Ejemplo', 168, '2027-02-20', 'Cuotas');
  const { payments } = h.review(), { id } = h.book('Alba'); assert.deepEqual(payments.map(x => [x.t.amount / 100, x.guess === id]), [[-168, true], [-160, true]], 'ni la tienda, que ya tiene categoría, ni lo que no cuadra'); assert.equal(h.book('Alba').missing, eur(328));
  for (const { t } of payments) await h.do(assignPayment(h.model, t, id)); assert.equal(h.book('Alba').missing, 0); assert.ok(h.p.getTransactions().filter(t => t.description === 'Entidad Ejemplo').every(t => t.categoryId === h.cat('Cuota mensual')));
  await h.paid('Entidad Ejemplo', 33, '2027-06-01', null); assert.equal(h.review().payments.length, 1, 'el mismo nombre también se propone, aunque no cuadre');
});
test('un mes marcado como pagado no se cuenta dos veces cuando llega su pago del banco', async () => {
  const h = await family('2027-04-02'); await h.pay('Alba', 2000, '2027-02-26'); await h.pay('Alba', 2000, '2027-03-29'); await h.share('Alba'); const { id } = h.book('Alba');
  await h.do(markPaid(h.model, id, ['2027-04-01'])); assert.deepEqual(h.months('Alba'), [['Marzo', 160, 0, 160], ['Abril', 160, 160, 0]]); await h.paid('Entidad Ejemplo', 160, '2027-04-01'); let b = h.book('Alba'); assert.deepEqual([b.months.map(m => m.missing), b.months[1].marked, b.ahead], [[eur(160), 0], 0, 0], 'es el que se marcó, no el de marzo');
  await h.do(markPaid(h.model, id, ['2027-03-01'])); b = h.book('Alba'); assert.deepEqual([b.missing, b.ahead], [0, 0]); await h.do(unmarkPaid(h.model, id, '2027-03-01')); assert.equal(h.book('Alba').missing, eur(160)); assert.throws(() => markPaid(h.model, id, []), /al menos un mes/);
  assert.deepEqual([h.model.result(h.model.current).expense, h.model.accounts[0].balance], [eur(160), eur(9000 + 4000 - 160)], 'marcar no crea movimientos');
});
test('con el mismo sueldo cada mes, marcar los antiguos no se come los pagos de los nuevos', async () => {
  const h = await family(); for (const d of ['2026-12-29', '2027-01-28', '2027-02-26', '2027-03-30']) await h.pay('Alba', 2000, d); await h.share('Alba'); const { id } = h.book('Alba'); await h.do(markPaid(h.model, id, ['2027-01-01', '2027-02-01'])); await h.paid('Entidad Ejemplo', 160, '2027-03-04');
  assert.deepEqual(h.months('Alba').map(m => m[3]), [0, 0, 0, 160]); await h.paid('Entidad Ejemplo', 160, '2027-04-04'); await h.paid('Entidad Ejemplo', 160, '2027-05-04'); const b = h.book('Alba'); assert.deepEqual([b.missing, b.ahead, b.months.map(m => m.marked)], [0, 0, [0, 0, 0, 0].map((x, i) => i === 1 ? eur(160) : x)], 'si aparece el de un mes marcado, ocupa su sitio');
});
test('se puede decir de qué mes es un pago, y el que se anota desde un mes es suyo aunque no cuadre', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Alba', 2100, '2027-01-28'); await h.share('Alba'); await h.paid('Entidad Ejemplo', 100, '2027-02-03'); const { id } = h.book('Alba'); assert.deepEqual(h.months('Alba').map(m => m[3]), [60, 168]);
  await h.do(assignPayment(h.model, h.one('Entidad Ejemplo'), id, '2027-02-01')); assert.deepEqual(h.months('Alba').map(m => m[3]), [160, 68]);
  const changes = saveMovement(h.model, { type: 'expense', amount: eur(150), accountId: h.p.getAccounts()[0].id, date: '2027-03-01', budgetDate: '2027-03-01', posted: true, description: 'Nuevo', categoryId: h.cat('Cuota mensual') }); await h.do([...changes, ...pinNew(h.model, { id, from: '2027-01-01' }, changes)]); assert.deepEqual(h.months('Alba').map(m => m[3]), [10, 68]);
  await h.do(deleteMovement(h.model, h.one('Nuevo').id)); assert.deepEqual(h.months('Alba').map(m => m[3]), [160, 68], 'al borrarlo vuelve a faltar');
});
test('una devolución del banco anula su pago', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.share('Alba'); await h.paid('Entidad Ejemplo', 160, '2027-01-04'); assert.equal(h.book('Alba').missing, 0); await h.paid('Entidad Ejemplo devuelto', 160, '2027-01-06', 'Cuota mensual', { refund: true }); assert.equal(h.book('Alba').missing, eur(160)); await h.paid('Entidad Ejemplo', 160, '2027-01-09'); assert.deepEqual([h.book('Alba').missing, h.book('Alba').ahead], [0, 0]);
});
test('un sueldo guardado solo en la categoría principal se avisa, porque no dice de quién es', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.income('Empresa', 900, '2027-02-26', 'Sueldo'); await h.income('Nómina extra', 300, '2027-02-10', null); await h.income('Venta', 30, '2027-02-10', null); await h.pay('Bruno', 900, '2027-02-26'); assert.deepEqual(h.review(), { payments: [], incomes: [] }); await h.share('Alba');
  assert.deepEqual(h.review().incomes.map(t => t.description), ['Empresa', 'Nómina extra'], 'el de Bruno se dejó fuera a propósito'); await h.share('Alba', { id: h.book('Alba').id, incomes: [h.cat('Sueldo'), h.cat('Sueldo Alba')] }); assert.deepEqual(h.review().incomes.map(t => t.description), ['Nómina extra']); assert.deepEqual(h.book('Alba').incomes, [h.cat('Sueldo')]);
});
test('lo que se configura se comprueba, y se puede cambiar o quitar', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); assert.deepEqual(['10', '7,5 %', '0.25', '100', '0', '101', '5,555', 'x', '-3'].map(parseRate), [1000, 750, 25, 10000, null, null, null, null, null]); assert.deepEqual([1000, 750, 25].map(formatRate), ['10 %', '7,5 %', '0,25 %']);
  await assert.rejects(async () => h.share(''), /de quién/); await assert.rejects(async () => h.share('Alba', { rate: null }), /porcentaje/); await assert.rejects(async () => h.share('Alba', { incomes: [] }), /al menos un ingreso/); await assert.rejects(async () => h.share('Alba', { category: '' }), /categoría de los pagos/);
  await h.share('Alba'); await assert.rejects(async () => h.share('alba'), /Ya hay/); await assert.rejects(async () => h.share('Bruno', { incomes: [h.cat('Sueldo')] }), /ya cuenta para Alba/); const { id } = h.book('Alba'); await h.share('Alba', { id, rate: 1000 }); assert.equal(h.book('Alba').missing, eur(200)); assert.equal(h.p.list('Config').filter(c => c.key.startsWith('cuota:')).length, 1);
  await h.paid('Entidad Ejemplo', 50, '2027-01-04'); await h.do(assignPayment(h.model, h.one('Entidad Ejemplo'), id)); await h.do(markPaid(h.model, id, ['2027-01-01'])); await h.do(removeDue(h.model, id)); assert.deepEqual(h.p.list('Config').filter(c => c.key.startsWith('parte')), []); assert.equal(h.one('Entidad Ejemplo').amount, eur(-50));
  await h.do([{ table: 'Config', op: 'create', record: { key: 'cuota:roto', value: 'x{' } }]); assert.deepEqual(dueBooks(h.model).list, [], 'una fila estropeada no rompe nada');
});
test('al unir categorías se conserva, y no se borra una que se está usando', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.share('Alba'); assert.throws(() => deleteCategory(h.model, h.cat('Cuota mensual')), /parte del sueldo de Alba/);
  await h.do(joinCategories(h.model, h.cat('Cuota mensual'), h.cat('Otras cuotas'))); assert.equal(h.book('Alba').category, h.cat('Otras cuotas')); await h.share('Bruno', { category: h.cat('Otras cuotas') }); assert.throws(() => joinCategories(h.model, h.cat('Sueldo Alba'), h.cat('Sueldo Bruno')), /personas distintas/);
});
test('un mes cerrado no se toca: el pago se reconoce sin cambiarle la categoría', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.paid('Entidad Ejemplo', 160, '2027-01-04', null); await h.share('Alba'); await closePeriod(h.p, h.model, 0); await closePeriod(h.p, h.model, 1); const [{ t }] = h.review().payments; await h.do(assignPayment(h.model, t, h.book('Alba').id)); assert.deepEqual([h.book('Alba').missing, h.one('Entidad Ejemplo').categoryId, h.model.drifted(1)], [0, null, false]);
});
test('con un ciclo propio, los meses son los del ciclo y lo marcado se conserva por su fecha', async () => {
  const h = await family(); await h.do(savePeriodType(h.p.list('Config'), { type: 'customCycle', startDay: 28 })); await h.pay('Alba', 2000, '2027-01-28'); await h.pay('Alba', 1000, '2027-02-26'); await h.share('Alba'); assert.deepEqual(h.book('Alba').months.map(m => [m.period.from, m.due]), [['2027-01-28', eur(160)], ['2027-02-28', eur(80)]]);
});
test('de un pago dividido solo cuenta la parte de su categoría', async () => {
  const h = await family(), split = (amount, date, main, parts, more = {}) => h.do(saveMovement(h.model, { type: 'expense', amount: eur(amount), accountId: h.account('Común'), date, budgetDate: date, posted: true, description: 'Pago conjunto', categoryId: main && h.cat(main), parts: parts.map(([name, a], key) => ({ key, categoryId: h.cat(name), amount: eur(a) })), ...more }));
  await h.pay('Alba', 2000, '2026-12-29'); await h.pay('Bruno', 1500, '2026-12-30'); await h.pay('Alba', 2100, '2027-01-28'); await h.share('Alba'); await h.share('Bruno', { category: h.cat('Otras cuotas') });
  // Un solo pago con lo de las dos personas y algo más: cada una se queda con lo suyo.
  await split(300, '2027-01-04', 'Ocio', [['Cuota mensual', 160], ['Otras cuotas', 120]]); assert.deepEqual([h.book('Alba').months[0].done, h.book('Alba').missing, h.book('Alba').ahead, h.book('Bruno').missing, h.book('Bruno').ahead], [true, eur(168), 0, 0, 0]); assert.equal(h.book('Alba').payments[0].amount, eur(160)); assert.deepEqual(h.review().payments, []);
  // Decir de quién es no cambia cuánto cuenta, y la parte de la otra persona sigue siendo suya.
  const t = h.one('Pago conjunto'); await h.do(assignPayment(h.model, t, h.book('Alba').id, '2027-02-01')); assert.deepEqual([h.book('Alba').missing, h.book('Alba').months[1].paid, h.book('Bruno').missing], [eur(168), eur(160), 0]);
  await h.do(assignPayment(h.model, t, '')); await split(50, '2027-02-05', 'Ocio', [['Cuota mensual', 20]], { refund: true, description: 'Devuelto' }); assert.equal(h.book('Alba').missing, eur(188), 'de la devolución, también solo su parte');
});
test('de un pago dividido se propone la parte sin concretar, y al asignarlo solo cuenta esa', async () => {
  const h = await family(); await h.pay('Alba', 2000, '2026-12-29'); await h.share('Alba'); await h.do(saveMovement(h.model, { type: 'expense', amount: eur(200), accountId: h.account('Común'), date: '2027-01-04', budgetDate: '2027-01-04', posted: true, description: 'Pago conjunto', categoryId: h.cat('Cuotas'), parts: [{ key: 0, categoryId: h.cat('Ocio'), amount: eur(40) }] }));
  const [x, ...more] = h.review().payments; assert.deepEqual([x.t.description, x.amount, x.guess, more.length], ['Pago conjunto', eur(160), h.book('Alba').id, 0]); await h.do(assignPayment(h.model, x.t, x.guess)); assert.deepEqual([h.book('Alba').missing, h.book('Alba').ahead, h.one('Pago conjunto').categoryId], [0, 0, h.cat('Cuota mensual')]);
});
test('pase lo que pase, cada céntimo pagado está en un mes, adelantado, sin asignar o devuelto', async () => {
  let seed = 7; const any = n => (seed = seed * 48271 % 2147483647) % n, day = m => `2027-0${m}-${String(1 + any(28)).padStart(2, '0')}`;
  for (let round = 0; round < 12; round++) {
    const h = await family(); await h.share('Alba'); await h.share('Bruno'); let paid = 0;
    for (let m = 1; m <= 5; m++) { await h.pay('Alba', 1000 + any(3) * 50, day(m)); await h.pay('Bruno', 1000 + any(3) * 50, day(m)); for (let k = any(3); k; k--) { const n = [80, 84, 88, 160, 7 + any(90)][any(5)]; await h.paid('Entidad Ejemplo', n, day(m), undefined, { notes: ['', 'Alba', 'Bruno'][any(3)] }); } if (!any(3)) await h.paid('Devuelto', 80, day(m), undefined, { refund: true }); }
    for (const b of dueBooks(h.model).list) if (b.missing && any(2)) await h.do(markPaid(h.model, b.id, [b.months.find(m => m.missing).period.from]));
    const { list, ask, counted } = dueBooks(h.model); paid = h.p.getTransactions().filter(t => counted.has(t.id)).reduce((n, t) => n - t.amount, 0); const all = list.flatMap(b => b.payments), used = all.flatMap(p => p.to).reduce((n, x) => n + x.amount, 0), left = [...all, ...ask].reduce((n, p) => n + p.left, 0), back = [...all, ...ask].reduce((n, p) => n + p.amount - p.left - p.to.reduce((k, x) => k + x.amount, 0), 0);
    const seen = new Set([...all, ...ask].map(p => p.t.id)), gone = h.p.getTransactions().filter(t => counted.has(t.id) && !seen.has(t.id)).reduce((n, t) => n - t.amount, 0), refunds = h.p.getTransactions().filter(t => t.type === 'expense' && t.amount > 0).reduce((n, t) => n + t.amount, 0);
    assert.equal(used + left + back + gone, paid); assert.ok(back >= 0 && back + gone <= refunds, 'solo desaparece de las listas lo que se devolvió'); for (const b of list) { assert.equal(b.ahead > 0 && b.missing > 0, false, 'no puede faltar y sobrar a la vez'); for (const m of b.months) assert.ok(m.missing >= 0 && m.marked >= 0 && m.paid + m.marked <= m.due + 99, 'ningún mes recibe de más'); }
  }
});
