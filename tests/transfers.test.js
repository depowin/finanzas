// Gastos e ingresos ya guardados que eran dinero entre cuentas propias. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { deleteMovement, saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js';
import { canSplit, joinPair, lastSettled, likelyPairs, moveBetween, otherSides, OUTSIDE, remember, settlePairs, splitTransfer, turnInto, turnTransfer, undoSettled } from '../src/usecases/transfers.js'; import { importChanges, undoImport } from '../src/usecases/importing.js'; import { planImport } from '../src/import/match.js'; import { checked, compare } from '../src/usecases/square.js'; import { contribute, saveReserve } from '../src/usecases/reserves.js'; import { saveRule } from '../src/usecases/planning.js';

const eur = c => c * 100;
async function family(today = '2027-03-17') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today;
  const h = { p, at: d => { day = d; }, get model() { return buildModel(readData(p), day); }, do: c => p.commit(c), id: n => p.getAccounts().find(a => a.name === n).id, cat: n => p.list('Categories').find(c => c.name === n)?.id, one: text => p.getTransactions().find(t => t.description === text), get now() { const m = h.model, r = m.result(m.current); assert.ok(r.ok); return r; }, saldo: n => h.model.accounts.find(a => a.name === n).balance };
  for (const [name, type, openingDate] of [['Común', 'bank', '2027-02-01'], ['Ahorro', 'savings', '2027-02-01'], ['Nueva', 'bank', '2027-03-08']]) await p.save('Accounts', { name, type, openingBalance: eur(5000), openingDate, currency: 'EUR', liquid: true, status: 'active' });
  h.move = (account, amount, date, description, more = {}) => h.do(saveMovement(h.model, { type: amount < 0 ? 'expense' : 'income', amount: Math.abs(amount), accountId: h.id(account), date, budgetDate: date, posted: true, description, ...more }));
  h.plan = (account, rows, choices) => planImport(h.model, { accountId: h.id(account), choices, statement: { rows: rows.map(([date, payee, amount], n) => ({ n, date, payee, text: '', kind: '', amount })), from: rows[0][0], to: rows.at(-1)[0], opening: null, closing: null } });
  h.load = async (account, rows, choices) => { const r = importChanges(h.model, h.plan(account, rows, choices)); await h.do(r.changes); return r.batchId; }; return h;
}

test('unir un gasto y un ingreso los saca del resultado sin tocar saldos, fechas ni el dinero total', async () => {
  const h = await family(); await h.move('Común', -eur(200), '2027-03-10', 'Al otro lado', { categoryId: h.cat('Ocio') }); await h.move('Ahorro', eur(200), '2027-03-12', 'Recibido', { categoryId: h.cat('Otros ingresos') }); await h.move('Común', -eur(30), '2027-03-11', 'Cena');
  const was = h.now, balances = JSON.stringify(h.model.accounts.map(a => a.balance)); assert.deepEqual([was.income, was.expense], [eur(200), eur(230)]);
  await h.do(joinPair(h.model, h.one('Al otro lado'), h.one('Recibido'))); const r = h.now;
  assert.deepEqual([r.income, r.expense, r.total, r.available, r.transit], [0, eur(30), was.total, was.available, 0]); assert.equal(JSON.stringify(h.model.accounts.map(a => a.balance)), balances);
  assert.deepEqual([h.one('Al otro lado').bankDate, h.one('Recibido').bankDate], ['2027-03-10', '2027-03-12']); assert.equal(h.p.getTransactions().length, 3);
  // Cambiar solo la nota no iguala las fechas ni los textos del banco.
  const out = h.one('Al otro lado'); await h.do(saveMovement(h.model, { id: out.id, type: 'transfer', amount: eur(200), accountId: h.id('Común'), toAccountId: h.id('Ahorro'), date: '2027-03-10', budgetDate: '2027-03-10', posted: true, description: 'Al otro lado', notes: 'Para el verano' })); assert.deepEqual([h.one('Recibido').bankDate, h.one('Recibido').notes], ['2027-03-12', 'Para el verano']);
  // Separar devuelve cada uno a lo que era y no se vuelve a proponer.
  assert.ok(canSplit(h.p, h.model, h.one('Al otro lado'))); await h.do(splitTransfer(h.p, h.model, h.one('Al otro lado'))); assert.deepEqual([h.now.income, h.now.expense, h.one('Al otro lado').categoryId, h.one('Recibido').categoryId, h.one('Recibido').transferId], [eur(200), eur(230), h.cat('Ocio'), h.cat('Otros ingresos'), null]); assert.equal(likelyPairs(h.model).pairs.length, 0);
  assert.deepEqual(otherSides(h.model, h.one('Al otro lado')).map(t => t.description), ['Recibido']); await h.do(joinPair(h.model, h.one('Al otro lado'), h.one('Recibido'))); await h.do(splitTransfer(h.p, h.model, h.one('Al otro lado'))); assert.equal(h.now.expense, eur(230));
});
test('no se unen importes distintos, la misma cuenta, lo ya unido ni un mes cerrado', async () => {
  const h = await family('2027-02-20'); await h.move('Común', -eur(200), '2027-02-10', 'Febrero sale'); await h.move('Ahorro', eur(200), '2027-02-11', 'Febrero entra'); h.at('2027-03-17'); await closePeriod(h.p, h.model, 0);
  await h.move('Común', -eur(90), '2027-03-10', 'Sale'); await h.move('Ahorro', eur(90), '2027-03-10', 'Entra'); await h.move('Ahorro', eur(80), '2027-03-10', 'Otro'); await h.move('Común', eur(90), '2027-03-10', 'Misma'); const join = (a, b) => () => joinPair(h.model, h.one(a), h.one(b));
  assert.throws(join('Sale', 'Otro'), /no coinciden/); assert.throws(join('Sale', 'Misma'), /misma cuenta/); assert.throws(join('Febrero sale', 'Febrero entra'), /ya está cerrado/); assert.deepEqual([likelyPairs(h.model).pairs.length, likelyPairs(h.model).later], [1, 1]);
  await h.do(join('Sale', 'Entra')()); assert.throws(join('Sale', 'Entra'), /ya no es un gasto/); assert.throws(join('Sale', 'Nada'), /ya no es un gasto|ya no existe/);
});
test('las parejas se proponen una sola vez cada una, la más próxima, y las descartadas no vuelven', async () => {
  const h = await family(); for (const [d, a] of [['2027-03-01', 'uno'], ['2027-03-04', 'dos']]) { await h.move('Común', -eur(100), d, `Alba Ejemplo ${a}`); await h.move('Ahorro', eur(100), d, `Alba Ejemplo entra ${a}`); }
  await h.move('Común', -eur(50), '2027-03-02', 'Supermercado'); await h.move('Ahorro', eur(50), '2027-03-06', 'Regalo'); await h.move('Común', -eur(5), '2027-03-02', 'Café'); await h.move('Ahorro', eur(5), '2027-03-02', 'Vecino'); await h.move('Común', -eur(70), '2027-03-01', 'Traspaso'); await h.move('Ahorro', eur(70), '2027-03-09', 'Muy tarde');
  const { pairs } = likelyPairs(h.model); assert.deepEqual(pairs.map(p => [p.out.description, p.into.description, p.sure]).sort(), [['Alba Ejemplo dos', 'Alba Ejemplo entra dos', true], ['Alba Ejemplo uno', 'Alba Ejemplo entra uno', true], ['Supermercado', 'Regalo', false]]);
  const key = p => `${p.out.id}:${p.into.id}`; await h.do(settlePairs(h.model, pairs.map(p => [p.out.id, p.into.id]), new Set(pairs.filter(p => p.sure).map(key)))); assert.deepEqual(likelyPairs(h.model).pairs.map(p => p.into.description), ['Regalo'], 'lo que se deja sin marcar se vuelve a proponer');
  const rest = likelyPairs(h.model).pairs.map(p => [p.out.id, p.into.id]); await h.do(settlePairs(h.model, rest, new Set(), { drop: { pairs: rest } })); assert.deepEqual([likelyPairs(h.model).pairs.length, likelyPairs(h.model).left.length], [0, 0]);
  // Las que antes se quedaron sin marcar en una lista no se descartaron a propósito: se preguntan una vez más.
  const mark = h.p.list('Config').find(r => r.key.startsWith('separados:')); await h.p.save('Config', { ...mark, value: '1' }); const { left } = likelyPairs(h.model); assert.equal(left.length, 1); await h.do(settlePairs(h.model, rest, new Set(), { drop: { pairs: rest } })); assert.equal(likelyPairs(h.model).left.length, 0); assert.equal(h.p.getTransactions().filter(t => t.type === 'transfer').length, 4); assert.equal(h.one('Regalo').type, 'income');
});
test('si falta la otra parte se anota allí, y el extracto que llega después no la duplica', async () => {
  const h = await family(); await h.load('Común', [['2027-03-10', 'Alba Ejemplo', -eur(300)], ['2027-03-11', 'Tienda', -eur(20)]]); await h.do(moveBetween(h.model, h.one('Alba Ejemplo'), h.id('Ahorro'))); assert.deepEqual([h.now.expense, h.saldo('Ahorro'), h.now.transit], [eur(20), eur(5300), 0]);
  assert.equal(h.plan('Común', [['2027-03-10', 'Alba Ejemplo', -eur(300)]]).rows[0].state, 'known'); assert.equal(h.plan('Ahorro', [['2027-03-11', 'Alba Ejemplo', eur(300)]]).rows[0].state, 'join'); await h.load('Ahorro', [['2027-03-11', 'Alba Ejemplo', eur(300)]]); assert.equal(h.saldo('Ahorro'), eur(5300)); assert.equal(h.p.getTransactions().length, 3);
  // La cuenta que empezó después ya tenía ese dinero en su saldo inicial.
  await h.load('Común', [['2027-03-03', 'Al nuevo banco', -eur(400)]]); const total = h.now.total; await h.do(moveBetween(h.model, h.one('Al nuevo banco'), h.id('Nueva'))); assert.deepEqual([h.one('Al nuevo banco').type, h.now.expense, h.saldo('Nueva'), h.now.total], ['adjustment', eur(20), eur(5000), total]);
  await h.do(splitTransfer(h.p, h.model, h.one('Al nuevo banco'))); assert.equal(h.now.expense, eur(420)); await h.move('Común', -eur(10), '2027-03-02', 'A mano'); assert.throws(() => moveBetween(h.model, h.one('A mano'), h.id('Nueva')), /empieza el 08\.03\.2027/); assert.throws(() => moveBetween(h.model, h.one('A mano'), ''), /otra cuenta/);
  // Al separar, lo que se anotó solo para completar la pareja desaparece.
  await h.do(moveBetween(h.model, h.one('A mano'), h.id('Ahorro'))); await h.do(splitTransfer(h.p, h.model, h.p.getTransactions().find(t => t.description === 'A mano' && t.amount < 0))); assert.equal(h.saldo('Ahorro'), eur(5300)); await h.move('Común', eur(60), '2027-03-12', 'Pasar', { type: 'transfer', toAccountId: h.id('Ahorro') }); assert.equal(canSplit(h.p, h.model, h.one('Pasar')), false);
});
test('volver a importar los dos extractos no duplica lo unido, y deshacer uno deja la otra parte como era', async () => {
  const h = await family(), a = [['2027-03-10', 'Alba Ejemplo', -eur(500)]], b = [['2027-03-11', 'Alba Ejemplo', eur(500)]], first = await h.load('Común', a); await h.load('Ahorro', b, new Map([[0, { apart: true }]])); assert.deepEqual([h.now.income, h.now.expense], [eur(500), eur(500)]);
  const { pairs: [p] } = likelyPairs(h.model); await h.do(joinPair(h.model, p.out, p.into)); assert.deepEqual([h.now.income, h.now.expense, h.plan('Común', a).rows[0].state, h.plan('Ahorro', b).rows[0].state], [0, 0, 'known', 'known']);
  await h.do(undoImport(h.p, h.model, first)); const [left] = h.p.getTransactions(); assert.deepEqual([h.p.getTransactions().length, left.type, left.transferId, h.now.income, h.now.transit], [1, 'income', null, eur(500), 0]);
});
test('una reserva recupera su dinero y un gasto fijo no vuelve a quedar pendiente', async () => {
  const h = await family(), reserve = newId(); await h.do(saveReserve(h.model, { id: reserve, name: 'Coche', status: 'active' })); await h.do(contribute(h.model, { reserveId: reserve, amount: eur(100), source: 'period' })); await h.move('Común', -eur(80), '2027-03-10', 'Con reserva', { reserveId: reserve }); await h.move('Ahorro', eur(80), '2027-03-10', 'Llega');
  assert.equal(likelyPairs(h.model).pairs.length, 0); assert.equal(h.now.reserved, eur(20)); await h.do(joinPair(h.model, h.one('Con reserva'), h.one('Llega'))); assert.equal(h.now.reserved, eur(100));
  await h.do(saveRule(h.model, 'expense', { id: newId(), name: 'Ahorro fijo', amount: eur(50), frequency: 'monthly', next: '2027-03-15', endDate: null, accountId: h.id('Común'), categoryId: null })); const o = h.now.due[0]; await h.do(saveMovement(h.model, { ...o, id: undefined, amount: eur(50), date: o.expectedDate, posted: true })); assert.equal(h.now.due.length, 0);
  await h.do(moveBetween(h.model, h.one('Ahorro fijo'), h.id('Ahorro'))); assert.deepEqual([h.now.due.length, h.now.expense], [0, 0]); await h.do(deleteMovement(h.model, h.p.getTransactions().find(t => t.description === 'Ahorro fijo').id)); assert.equal(h.p.getTransactions().some(t => t.description === 'Ahorro fijo'), false);
});
test('un gasto que acabó entre cuentas con una de inversión pasa a gasto del banco en un solo paso', async () => {
  const h = await family(); await h.p.save('Accounts', { name: 'Fondo', type: 'investment', openingBalance: eur(1000), openingDate: '2027-02-01', currency: 'EUR', liquid: false, status: 'active' });
  const turn = (t, more) => turnTransfer(h.p, h.model, t, { type: 'expense', amount: Math.abs(t.amount), accountId: h.id('Común'), date: t.bankDate, budgetDate: t.budgetDate, posted: true, description: t.description, ...more }), legs = text => h.p.getTransactions().filter(t => t.description === text);
  // Se guardó como gasto en la de inversión, antes de que la app lo impidiera, y al pasarlo a «Entre cuentas» se añadió la otra parte en el banco.
  await h.p.save('Transactions', { accountId: h.id('Fondo'), bankDate: '2027-03-10', budgetDate: '2027-03-10', status: 'posted', amount: -eur(155), type: 'expense', description: 'Gafas', categoryId: h.cat('Ocio') }); await h.do(moveBetween(h.model, h.one('Gafas'), h.id('Común'))); assert.deepEqual([h.saldo('Fondo'), h.saldo('Común')], [eur(845), eur(5155)]);
  for (const t of legs('Gafas')) { const x = turnInto(h.p, h.model, t, 'expense'); assert.deepEqual([x.keep.amount, x.accountId, x.refund, x.was.categoryId], [-eur(155), h.id('Común'), false, h.cat('Ocio')]); assert.equal(turnInto(h.p, h.model, t, 'income'), null); }
  assert.throws(() => turn(legs('Gafas')[0], { accountId: h.id('Fondo') }), /cuenta de inversión/);
  await h.do(turn(legs('Gafas').find(t => t.amount > 0), { categoryId: h.cat('Ocio') })); const [g, ...none] = legs('Gafas'); assert.deepEqual([none.length, g.type, g.amount, g.transferId, g.categoryId, h.saldo('Fondo'), h.saldo('Común'), h.now.expense, h.now.transit], [0, 'expense', -eur(155), null, h.cat('Ocio'), eur(1000), eur(4845), eur(155), 0]);
  // Un abono del banco mandado a inversión por error es una devolución: el saldo del banco no cambia.
  await h.load('Común', [['2027-03-12', 'Abono', eur(40)]], new Map([[0, { what: `t:${h.id('Fondo')}` }]])); const x = turnInto(h.p, h.model, legs('Abono').find(t => t.amount < 0), 'expense'); assert.deepEqual([x.refund, x.accountId], [true, h.id('Común')]);
  await h.do(turn(legs('Abono').find(t => t.amount < 0), { refund: true })); assert.deepEqual([legs('Abono').length, h.saldo('Común'), h.saldo('Fondo'), h.now.expense], [1, eur(4885), eur(1000), eur(115)]);
  // Uno anotado a mano sirve para los dos tipos. Dos movimientos de verdad se separan antes.
  await h.move('Común', eur(60), '2027-03-12', 'A mano', { type: 'transfer', toAccountId: h.id('Fondo') }); assert.equal(turnInto(h.p, h.model, h.one('A mano'), 'income').keep.amount, eur(60)); await h.do(turn(h.one('A mano'))); assert.deepEqual([legs('A mano').length, h.saldo('Común'), h.saldo('Fondo')], [1, eur(4825), eur(1000)]);
  await h.move('Común', -eur(90), '2027-03-10', 'Sale'); await h.move('Ahorro', eur(90), '2027-03-10', 'Entra'); await h.do(joinPair(h.model, h.one('Sale'), h.one('Entra'))); assert.equal(turnInto(h.p, h.model, h.one('Sale'), 'expense'), null); assert.throws(() => turn(h.one('Sale')), /Sepáralos antes/);
});
test('lo que solo está en una cuenta se junta por nombre y se decide de una vez', async () => {
  const h = await family(); await h.load('Común', [['2027-03-02', 'Alba Ejemplo', -eur(300)], ['2027-03-05', 'Alba Ejemplo', -eur(100)], ['2027-03-09', 'ALBA EJEMPLO', -eur(50)], ['2027-03-10', 'Alba Panadera', -eur(4)], ['2027-03-10', 'Umbuchung', -eur(7)], ['2027-03-11', 'Tienda', -eur(20)]]);
  // Con el nombre de quien usa la app, o si lo dice el texto. Compartir solo el nombre de pila no basta.
  const find = (...people) => likelyPairs(h.model, people).groups.map(g => [g.name, g.list.length, g.to]); assert.deepEqual(find('Alba Ejemplo'), [['ALBA EJEMPLO', 3, null], ['Umbuchung', 1, null]]);
  // Sin conocer a nadie, basta con marcar uno: los demás con ese nombre salen con la misma cuenta.
  assert.deepEqual(find(), [['Umbuchung', 1, null]]); await h.do(moveBetween(h.model, h.p.getTransactions().find(t => t.amount === -eur(300)), h.id('Ahorro'))); assert.deepEqual(find(), [['ALBA EJEMPLO', 2, h.id('Ahorro')], ['Umbuchung', 1, null]]);
  const [g, u] = likelyPairs(h.model).groups; await h.do(settlePairs(h.model, [], new Set(), { sent: new Map([...g.list.map(t => [t.id, g.to]), [u.list[0].id, OUTSIDE]]) }));
  assert.deepEqual([h.now.expense, h.now.income, h.saldo('Ahorro'), h.saldo('Común'), h.now.transit], [eur(24), 0, eur(5450), eur(4519), 0]); assert.deepEqual(find('Alba Ejemplo'), []); assert.equal(h.one('Umbuchung').type, 'adjustment'); assert.ok(canSplit(h.p, h.model, h.one('Umbuchung')));
  // Y lo que se importe después ya llega como traspaso, salvo que lo rechace una regla o descuadre un saldo comprobado.
  const next = () => h.plan('Común', [['2027-03-16', 'Alba Ejemplo', -eur(60)]]).rows[0].what; assert.equal(next(), `t:${h.id('Ahorro')}`); const rule = await h.p.save('CategoryRules', { pattern: 'Alba Ejemplo', categoryId: h.cat('Ocio') }); assert.equal(next(), `c:${h.cat('Ocio')}`); await h.p.remove('CategoryRules', rule);
  await h.p.save('BalanceChecks', { accountId: h.id('Ahorro'), date: '2027-03-17', balance: eur(5450) }); assert.equal(next(), ''); await h.load('Común', [['2027-03-16', 'Alba Ejemplo', -eur(60)]]); assert.deepEqual(find(), [['Alba Ejemplo', 1, null]]);
  const { groups: [x] } = likelyPairs(h.model); await h.do(settlePairs(h.model, [], new Set(), { drop: { groups: [x.key] } })); assert.deepEqual(find(), []);
});
test('si la otra parte estaba con otra fecha, se une con ella en vez de añadirla', async () => {
  const h = await family(); await h.load('Común', [['2027-03-02', 'Umbuchung', -eur(300)]]); await h.load('Ahorro', [['2027-03-11', 'Entrada', eur(300)]]); const { groups: [g], pairs } = likelyPairs(h.model); assert.equal(pairs.length, 0);
  await h.do(settlePairs(h.model, [], new Set(), { sent: new Map([[g.list[0].id, h.id('Ahorro')]]) })); assert.deepEqual([h.p.getTransactions().length, h.now.income, h.now.expense, h.saldo('Ahorro')], [2, 0, 0, eur(5300)]);
});
test('un traspaso completado por la app y traído también por el banco deja de contar dos veces', async () => {
  const h = await family(); await h.load('Común', [['2027-03-02', 'Alba Ejemplo', -eur(300)]]); await h.load('Ahorro', [['2027-03-06', 'Abono', eur(300)]], new Map([[0, { apart: true }]])); await h.do(moveBetween(h.model, h.one('Alba Ejemplo'), h.id('Ahorro'))); assert.deepEqual([h.saldo('Ahorro'), h.now.income], [eur(5600), eur(300)]);
  const { pairs, doubles: [d] } = likelyPairs(h.model); assert.deepEqual([pairs.length, d.sure, d.real.description], [0, true, 'Abono']); await h.do(settlePairs(h.model, [], new Set(), { doubles: [[d.extra.id, d.real.id]] }));
  assert.deepEqual([h.saldo('Ahorro'), h.now.income, h.now.expense, h.now.transit, h.p.getTransactions().length, likelyPairs(h.model).doubles.length], [eur(5300), 0, 0, 0, 2, 0]); assert.equal(new Set(h.p.getTransactions().map(t => t.transferId)).size, 1);
});
test('la última revisión se deshace entera, y no si algo cambió después', async () => {
  const h = await family(); await h.load('Común', [['2027-03-02', 'Alba Ejemplo', -eur(300)], ['2027-03-05', 'Umbuchung', -eur(70)], ['2027-03-09', 'Umbuchung', -eur(30)], ['2027-03-10', 'Alba Ejemplo', -eur(40)]]); await h.load('Ahorro', [['2027-03-06', 'Abono', eur(300)], ['2027-03-10', 'Alba Ejemplo', eur(40)]], new Map([[0, { apart: true }], [1, { apart: true }]])); await h.do(moveBetween(h.model, h.p.getTransactions().find(t => t.amount === -eur(300)), h.id('Ahorro')));
  const look = () => JSON.stringify([h.now.income, h.now.expense, h.now.total, h.saldo('Común'), h.saldo('Ahorro'), h.p.getTransactions().map(t => [t.description, t.amount, t.type, t.categoryId, t.bankDate].join()).sort()]), was = look();
  const { pairs, doubles, groups: [g] } = likelyPairs(h.model); await h.do([...settlePairs(h.model, pairs.map(p => [p.out.id, p.into.id]), new Set(pairs.map(p => `${p.out.id}:${p.into.id}`)), { doubles: doubles.map(p => [p.extra.id, p.real.id]), sent: new Map([[g.list[0].id, h.id('Ahorro')], [g.list[1].id, OUTSIDE]]) }), ...remember(h.model, 4)]);
  assert.deepEqual([h.now.income, h.now.expense, lastSettled(h.p).count], [0, 0, 4]); await h.do(undoSettled(h.p, h.model)); assert.equal(look(), was); assert.equal(lastSettled(h.p), null); assert.throws(() => undoSettled(h.p, h.model), /nada que deshacer/);
  // Se puede repetir después de deshacer.
  const again = likelyPairs(h.model); assert.deepEqual([again.pairs.length, again.doubles.length, again.groups.length], [1, 1, 1]); const [p] = again.pairs; await h.do([...settlePairs(h.model, [[p.out.id, p.into.id]], new Set([`${p.out.id}:${p.into.id}`])), ...remember(h.model, 1)]); await h.do(splitTransfer(h.p, h.model, h.p.get('Transactions', p.out.id))); assert.throws(() => undoSettled(h.p, h.model), /cambiado después/);
});
test('propone primero la cuenta más probable y dice por qué', async () => {
  const h = await family(), first = () => { const [x] = likelyPairs(h.model).groups.find(g => g.name.startsWith('Umbuchung')).places; return [h.p.get('Accounts', x.id).name, x.why, x.n]; }; await h.load('Común', [['2027-03-09', 'Umbuchung', -eur(30)]]); assert.equal(first()[1], null);
  await h.load('Ahorro', [['2027-03-18', 'Entrada', eur(30)]].map(([, ...x]) => ['2027-03-17', ...x])); assert.deepEqual(first(), ['Ahorro', 'equal', 1]);
  await h.load('Común', [['2027-03-12', 'Umbuchung', -eur(55)]]); await h.do(moveBetween(h.model, h.p.getTransactions().find(t => t.amount === -eur(55)), h.id('Nueva'))); assert.deepEqual(first(), ['Nueva', 'before', 1]);
});
test('comparar con el banco dice cuánto sobra o falta y qué lo explica', async () => {
  const h = await family(), run = (account, real, date = '2027-03-17') => { const r = compare(h.model, h.id(account), date, eur(real), likelyPairs(h.model)); return [r.diff, r.exact, ...r.found.map(x => `${x.why} ${x.t.description}`)]; };
  await h.load('Común', [['2027-03-02', 'Umbuchung', -eur(300)], ['2027-03-03', 'Tienda', -eur(20)], ['2027-03-03', 'Tienda', -eur(20)]]); assert.deepEqual(run('Común', 4660), [0, 0]);
  assert.deepEqual(run('Ahorro', 5300), [-eur(300), 1, 'missing Umbuchung'], 'falta la otra parte'); assert.deepEqual(run('Ahorro', 5300, '2027-03-01'), [-eur(300), 0], 'aún no había pasado');
  // Lo que sobra: una compra anotada a mano que el banco no trajo, y un ajuste que ya no hace falta.
  await h.move('Común', -eur(15), '2027-03-10', 'Kiosko'); await h.p.save('Transactions', { accountId: h.id('Común'), bankDate: '2027-03-11', budgetDate: '2027-03-11', status: 'posted', amount: eur(7), type: 'adjustment', description: 'Ajuste al saldo real' });
  assert.deepEqual(run('Común', 4667), [-eur(15), 1, 'manual Kiosko']); assert.deepEqual(run('Común', 4645), [eur(7), 1, 'adjust Ajuste al saldo real']); assert.deepEqual(run('Común', 4660), [-eur(8), 2, 'adjust Ajuste al saldo real', 'manual Kiosko']); assert.deepEqual(run('Común', 4000).slice(0, 2), [eur(652), 0]);
  // Desde el último día en que cuadraba no se mira lo anterior. Una comprobación que ya no coincide no cuenta.
  await h.p.save('BalanceChecks', { accountId: h.id('Común'), date: '2027-03-10', balance: eur(4645) }); assert.equal(checked(h.model, h.id('Común')), '2027-03-10'); assert.deepEqual(run('Común', 4667), [-eur(15), 0]); await h.p.save('BalanceChecks', { accountId: h.id('Común'), date: '2027-03-15', balance: eur(1) }); assert.equal(checked(h.model, h.id('Común')), '2027-03-10');
  await h.move('Común', -eur(20), '2027-03-12', 'Tienda'); await h.load('Común', [['2027-03-13', 'Tienda', -eur(20)]], new Map([[0, { apart: true }]])); assert.deepEqual(run('Común', 4632), [-eur(20), 1, 'twin Tienda']);
});
