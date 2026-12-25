// Cuentas desactivadas: se pueden consultar, pero ni cuentan ni se usan. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { accountHistory } from '../src/domain/history.js'; import { breakdown } from '../src/domain/breakdown.js'; import { forecast } from '../src/domain/forecast.js'; import { addDays } from '../src/domain/dates.js';
import { checkBalance, deleteMovement, reserveBalance, saveMovement } from '../src/usecases/movements.js'; import { saveReserve } from '../src/usecases/reserves.js'; import { closePeriod } from '../src/usecases/closing.js'; import { saveRule } from '../src/usecases/planning.js'; import { joinPair, likelyPairs, moveBetween } from '../src/usecases/transfers.js'; import { unsorted } from '../src/usecases/sorting.js'; import { twins } from '../src/usecases/categories.js'; import { looksOver, newAside, offPlaces, proposeAccounts, rememberGathered, reviewed, SKIP, statementFor, withNew } from '../src/usecases/gathered.js'; import { beginAt, startingAt } from '../src/usecases/starting.js';
import { asideEffect, bringBack, dependents, setAside } from '../src/usecases/aside.js'; import { importChanges, undoImport } from '../src/usecases/importing.js'; import { planImport } from '../src/import/match.js'; import { dueBooks } from '../src/domain/dues.js'; import { saveDue } from '../src/usecases/dues.js';

const eur = c => c * 100;
/** Familia ficticia: la cuenta de siempre, con 5.000 €, y otra que ya no se usa, con 1.000 €. */
async function family(today = '2027-03-17', opening = '2027-01-01') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today;
  const h = { p, at: d => { day = d; return h; }, get model() { return buildModel(readData(p), day); }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n).id, get now() { const m = h.model, r = m.result(m.current); assert.ok(r.ok, 'las partes suman el total'); return r; } };
  for (const [name, openingBalance] of [['Común', eur(5000)], ['Antigua', eur(1000)]]) await p.save('Accounts', { name, type: 'bank', openingBalance, openingDate: opening, currency: 'EUR', liquid: true, status: 'active' });
  h.main = p.getAccounts().find(a => a.name === 'Común').id; h.old = p.getAccounts().find(a => a.name === 'Antigua').id;
  h.move = (type, amount, date, more = {}) => h.do(saveMovement(h.model, { type, amount, accountId: h.main, date, budgetDate: date, posted: true, description: type, ...more }));
  h.off = (to, id = h.old) => h.do(setAside(h.model, id, to)); h.on = (id = h.old) => h.do(bringBack(h.model, id)); return h;
}
const figures = ({ total, income, expense, available, saved, reserved, committed, shift }) => ({ total, income, expense, available, saved, reserved, committed, shift });

test('una cuenta desactivada no cuenta en ninguna cifra, tampoco en meses pasados, y conserva lo que tiene', async () => {
  const h = await family(); await h.move('income', eur(2000), '2027-03-01'); await h.move('expense', eur(300), '2027-03-05'); await h.move('income', eur(700), '2027-02-10', { accountId: h.old }); await h.move('expense', eur(150), '2027-03-06', { accountId: h.old });
  const before = figures(h.now); assert.equal(before.total, eur(8250)); const rows = JSON.stringify(h.p.getTransactions());
  await h.off(); const m = h.model, r = h.now, feb = m.result(m.periods.findIndex(p => p.from === '2027-02-01'));
  assert.deepEqual(figures(r), { total: eur(6700), income: eur(2000), expense: eur(300), available: eur(1700), saved: eur(5000), reserved: 0, committed: 0, shift: 0 }); assert.deepEqual([feb.income, feb.total, feb.ok], [0, eur(5000), true]);
  assert.deepEqual(r.accounts.map(a => a.name), ['Común']); assert.equal(m.accounts.find(a => a.id === h.old).balance, eur(1550), 'su saldo se sigue viendo');
  assert.deepEqual(accountHistory(m, [h.old]).map(x => x.closing), [eur(1000), eur(1700), eur(1550)]); assert.equal(JSON.stringify(h.p.getTransactions()), rows, 'no se toca ningún movimiento');
  await h.on(); assert.deepEqual(figures(h.now), before, 'al volver a activarla todo queda como estaba');
});
test('lo que pasó a una cuenta desactivada, o vino de ella, va al ahorro y nunca a «Disponible hoy»', async () => {
  const h = await family(); await h.move('transfer', eur(400), '2027-02-03', { accountId: h.old, toAccountId: h.main }); await h.move('transfer', eur(100), '2027-03-04', { toAccountId: h.old }); await h.off();
  const m = h.model, r = h.now, i = m.current; assert.deepEqual([r.total, r.transit, r.income, r.expense, r.available, r.saved, r.kept], [eur(5300), 0, 0, 0, 0, eur(5300), eur(-100)]); assert.equal(m.accounts.find(a => a.id === h.main).balance, eur(5300));
  const kept = breakdown(m, i, 'kept'); assert.ok(kept.exact); assert.deepEqual(kept.rows.map(x => [x.t.type, x.amount]), [['transfer', eur(-100)]], 'se enseña el movimiento guardado');
  await h.do([{ table: 'Transactions', op: 'create', record: { id: newId(), accountId: h.main, bankDate: null, budgetDate: '2027-03-20', expectedDate: '2027-03-20', description: 'Pase', amount: eur(-50), type: 'transfer', transferId: 'x'.repeat(15), status: 'pending' } }, { table: 'Transactions', op: 'create', record: { id: newId(), accountId: h.old, bankDate: null, budgetDate: '2027-03-20', expectedDate: '2027-03-20', description: 'Pase', amount: eur(50), type: 'transfer', transferId: 'x'.repeat(15), status: 'pending' } }]);
  assert.deepEqual([h.now.due.length, h.now.expected, h.now.committed], [0, 0, 0], 'un traspaso sin hacer no es un pago pendiente');
});
test('lo que una reserva pagó desde esa cuenta no vuelve a la reserva', async () => {
  const h = await family('2027-02-10'), id = newId(); await h.do(saveReserve(h.model, { id, name: 'Seguros', status: 'active' }, eur(500))); await h.move('expense', eur(200), '2027-02-10', { accountId: h.old, reserveId: id }); assert.equal(h.now.reserved, eur(300));
  await h.off(); assert.deepEqual([h.now.reserved, h.now.total, h.now.saved, h.now.available], [eur(300), eur(5000), eur(4700), 0]); assert.equal(reserveBalance(h.model, id), eur(300)); h.at('2027-03-05'); assert.deepEqual([h.now.reserved, h.now.saved], [eur(300), eur(4700)]);
});
test('sus pagos fijos y previstos pasan a otra cuenta sin repetir los ya hechos, o dejan de contar', async () => {
  const h = await family('2027-03-10'); await h.do(saveRule(h.model, 'expense', { id: newId(), name: 'Alquiler', amount: eur(900), frequency: 'monthly', next: '2027-02-05', endDate: null, accountId: h.old, categoryId: null }));
  const paid = h.now.due[0]; assert.equal(paid.expectedDate, '2027-02-05'); await h.do(saveMovement(h.model, { ...paid, id: undefined, amount: eur(900), date: '2027-02-05', posted: true })); await h.move('expense', eur(60), '2027-03-20', { accountId: h.old, posted: false });
  assert.deepEqual([h.now.due.length, h.now.committed], [2, eur(960)]); assert.deepEqual([dependents(h.model, h.old).fixed.length, dependents(h.model, h.old).planned.length], [1, 1]);
  assert.throws(() => setAside(h.model, h.old), e => e.at === 'moveTo'); assert.throws(() => setAside(h.model, h.old, h.old), e => e.at === 'moveTo');
  await h.off(h.main); assert.deepEqual([h.now.due.map(t => [t.description, t.expectedDate, t.accountId]), h.now.committed], [[['Alquiler', '2027-03-05', h.main], ['expense', '2027-03-20', h.main]], eur(960)]); await h.on();
  const other = await family('2027-03-10'); await other.do(saveRule(other.model, 'expense', { id: newId(), name: 'Alquiler', amount: eur(900), frequency: 'monthly', next: '2027-03-05', endDate: null, accountId: other.old, categoryId: null }));
  await other.off('none'); const m = other.model, r = other.now; assert.deepEqual([r.due.length, r.committed], [0, 0]); assert.deepEqual(forecast(m.counted, r, m.periods[m.current], { months: 2 }).map(x => x.end), [eur(5000), eur(5000), eur(5000)]); await other.on(); assert.equal(other.now.committed, eur(900));
});
test('no se puede usar para nada hasta que se vuelve a activar', async () => {
  const h = await family(); await h.move('expense', eur(20), '2027-03-02', { accountId: h.old, description: 'Compra' }); await h.move('transfer', eur(30), '2027-03-03', { toAccountId: h.old }); await h.move('expense', eur(40), '2027-03-04'); const [buy, pass, mine] = ['Compra', 'Transferencia propia', 'expense'].map(d => h.p.getTransactions().find(t => t.description === d) ?? h.p.getTransactions().find(t => t.type === 'transfer'));
  await h.off(); const no = /desactivada/, base = { type: 'expense', amount: 100, date: '2027-03-10', budgetDate: '2027-03-10', posted: true, description: 'x' };
  assert.throws(() => saveMovement(h.model, { ...base, accountId: h.old }), no); assert.throws(() => saveMovement(h.model, { ...base, type: 'transfer', accountId: h.main, toAccountId: h.old }), no); assert.throws(() => saveMovement(h.model, { ...base, id: buy.id, accountId: h.main }), no, 'ni sacar de ella un movimiento'); assert.throws(() => deleteMovement(h.model, buy.id), no); assert.throws(() => deleteMovement(h.model, pass.id), no);
  assert.throws(() => checkBalance(h.model, h.old, 0), no); assert.throws(() => moveBetween(h.model, mine, h.old), no); assert.throws(() => saveRule(h.model, 'income', { name: 'Sueldo', amount: 100, frequency: 'monthly', next: '2027-04-01', accountId: h.old }), no);
  await h.on(); await h.do(deleteMovement(h.model, buy.id)); assert.equal(h.p.getTransactions().some(t => t.id === buy.id), false);
});
test('no aparece en lo que hay que revisar, salvo para unir un gasto vuestro con su otra parte', async () => {
  const h = await family(); await h.move('expense', eur(20), '2027-03-02', { accountId: h.old, description: 'Panaderia Sol' }); await h.move('expense', eur(25), '2027-03-03', { description: 'Panaderia Sol' }); await h.move('expense', eur(500), '2027-03-04', { description: 'Traspaso' }); await h.move('income', eur(500), '2027-03-05', { accountId: h.old, description: 'Traspaso' });
  const mine = h.p.getTransactions().find(t => t.amount === eur(-25)); assert.equal(unsorted(h.model).length, 4); assert.equal(twins(h.model, mine).length, 1); await h.off(); assert.equal(unsorted(h.model).length, 2); assert.equal(twins(h.model, mine).length, 0);
  const { pairs } = likelyPairs(h.model); assert.equal(pairs.length, 1); assert.equal(h.now.expense, eur(525)); await h.do(joinPair(h.model, pairs[0].out, pairs[0].into)); assert.deepEqual([h.now.expense, h.now.total, h.now.available], [eur(25), eur(4475), eur(-25)]);
});
test('un mes cerrado antes conserva sus cifras, y no se avisa de que ha cambiado', async () => {
  const h = await family('2027-02-10'); await h.move('income', eur(700), '2027-01-10', { accountId: h.old }); await closePeriod(h.p, h.model, 0); await h.off(); let m = h.model;
  assert.deepEqual([m.result(0).total, m.result(0).income, m.drifted(0)], [eur(6700), eur(700), false]); const list = breakdown(m, 0, 'income'); assert.ok(list.exact); assert.equal(list.rows.length, 1); assert.deepEqual([h.now.total, h.now.saved], [eur(5000), eur(5000)]);
  await h.on(); assert.equal(h.model.drifted(0), false); await h.off(); await h.p.save('Transactions', { ...h.p.getTransactions()[0], amount: eur(800) }); assert.equal(h.model.drifted(0), true, 'un cambio de verdad sí se avisa');
});
test('antes de desactivarla se ve cómo quedarán las cifras', async () => {
  const h = await family(); await h.move('expense', eur(150), '2027-03-06', { accountId: h.old }); await h.move('income', eur(10), '2027-02-06', { accountId: h.old }); const e = asideEffect(h.model, h.old);
  assert.deepEqual([e.count, e.months, e.before.total, e.after.total, e.before.available, e.after.available, e.closed], [2, 2, eur(5860), eur(5000), eur(-150), 0, 0]); assert.equal(h.now.total, eur(5860), 'no guarda nada');
});
test('en un archivo con varias cuentas se reconoce, y se puede elegir no traerla', async () => {
  const h = await family(), set = [{ key: 'a', name: 'Común', tail: '', statement: { rows: [] } }, { key: 'b', name: 'Antigua', tail: '', statement: { rows: [] } }]; await h.off(); const who = proposeAccounts(h.model, set); assert.deepEqual([...who].sort(), [['a', h.main], ['b', h.old]]);
  who.set('b', SKIP); await h.do(rememberGathered(h.model, who, new Map(), 'csv')); assert.deepEqual([...proposeAccounts(h.model, set)].sort(), [['a', h.main], ['b', SKIP]], 'lo elegido se recuerda'); assert.equal(reviewed(h.model, { accounts: set, pairs: [] }).accounts, true); assert.deepEqual([...offPlaces(h.model, set)], [['b', h.old]], 'aunque no se traiga, se sabe cuál es');
});
test('en un archivo con varias cuentas, lo que fue a la desactivada no es un gasto ni se anota en ella', async () => {
  const h = await family(), rows = [{ n: 0, date: '2027-03-05', payee: 'Alba', text: 'Umbuchung', amount: eur(-90), kind: '', iban: null, balance: null, own: true, partner: 'b', pair: 'x' }], set = { accounts: [{ key: 'a', name: 'Común', tail: '', statement: { from: '2027-03-01', to: '2027-03-10', opening: null, closing: null, iban: null, unread: [], rows } }, { key: 'b', name: 'Antigua', tail: '', statement: { rows: [] } }] }; await h.off();
  const who = proposeAccounts(h.model, set.accounts).set('b', SKIP), statement = statementFor(set, 'a', who, new Map(), offPlaces(h.model, set.accounts)), plan = planImport(h.model, { statement, accountId: h.main }); assert.deepEqual([plan.rows[0].on, plan.rows[0].before.id, plan.rows[0].problem], [true, h.old, null]);
  await h.do(importChanges(h.model, plan).changes); assert.deepEqual([h.p.getTransactions().map(t => [t.accountId, t.type, t.amount]), h.now.expense, h.now.available, h.now.saved], [[[h.main, 'adjustment', eur(-90)]], 0, 0, eur(4910)]);
});

let n = 0; const row = (date, amount, payee, more = {}) => ({ n: n++, date, payee, text: '', amount: eur(amount), kind: '', iban: null, balance: null, ...more }), paper = (rows, more = {}) => ({ from: rows[0].date, to: rows.at(-1).date, opening: null, closing: null, iban: null, unread: [], rows, ...more });
/** Lo que hace la pantalla al guardar el historial de una cuenta desactivada. */
async function bring(h, id, statement, model = h.model) {
  const a = model.data.accounts.find(x => x.id === id), date = !a.version || statement.from < a.openingDate ? statement.from : '', from = date ? startingAt(model, [id], date) : model, plan = planImport(from, { statement, accountId: id }), made = plan.rows.some(r => r.on) ? importChanges(from, plan).changes : [];
  const begin = date ? beginAt(model, statement, made, { date, accountId: id, investmentId: null }).changes : []; if (!made.length) return { plan }; const saved = importChanges(from, plan, { begin }); await h.do(saved.changes); return { plan, batchId: saved.batchId };
}
test('se le puede guardar el historial de varios años sin que cambie ninguna cifra', async () => {
  const h = await family(); await h.move('expense', eur(30), '2027-03-02'); await h.p.save('Accounts', { ...h.p.get('Accounts', h.old), openingBalance: 0, openingDate: '2027-03-17' }); await h.off(); const before = figures(h.now), months = h.model.periods.length;
  const { plan, batchId } = await bring(h, h.old, paper([row('2020-05-04', 900, 'Taller Ejemplo'), row('2020-05-06', -40, 'Mercado Sol'), row('2021-07-01', -660, 'Alquiler')], { closing: eur(200), to: '2027-03-17' })); assert.ok(plan.rows.every(r => r.on && !r.problem));
  assert.deepEqual(figures(h.now), before); assert.equal(h.model.periods.length, months, 'no añade meses vacíos a los resúmenes'); const own = h.model.accounts.find(a => a.id === h.old); assert.deepEqual([own.status, own.openingDate, own.openingBalance, own.balance], ['closed', '2020-05-04', 0, eur(200)]);
  const past = accountHistory(h.model, [h.old]); assert.deepEqual([past[0].period.from, past[0].closing, past.at(-1).index, past.at(-1).closing], ['2020-05-01', eur(860), h.model.current, eur(200)]); assert.deepEqual([...new Set((await bring(h, h.old, paper([row('2020-05-04', 900, 'Taller Ejemplo'), row('2020-05-06', -40, 'Mercado Sol')]))).plan.rows.map(r => r.state))], ['known'], 'repetirlo no añade nada');
  await h.do(undoImport(h.p, h.model, batchId)); assert.equal(h.p.getTransactions().length, 1); assert.equal(h.p.get('Accounts', h.old).openingDate, '2027-03-17');
});
test('una cuenta del archivo que ya no se usa se crea desactivada al guardar su historial, y se va al deshacerlo', async () => {
  const h = await family(), old = { key: 'v', tail: '4444444444', name: 'Tagesgeld', statement: paper([row('2020-05-04', 900, 'Taller Ejemplo'), row('2021-07-01', -900, 'Salida')], { closing: 0, to: '2027-03-17' }) }, recent = { ...old, key: 'w', name: 'Antigua', statement: paper([row('2027-02-01', 5, 'X')], { closing: 0 }) };
  assert.deepEqual([looksOver(old, h.model.today), looksOver(recent, h.model.today), looksOver({ statement: { ...old.statement, closing: 5 } }, h.model.today)], [true, false, false]); const fresh = newAside(h.model, [old, recent]); assert.deepEqual([...fresh.values()].map(a => [a.name, a.type, a.status]), [['Tagesgeld', 'savings', 'closed'], ['Antigua 4444', 'bank', 'closed']]);
  const before = figures(h.now), id = fresh.get('v').id, model = withNew(h.model, fresh, new Map([['v', id], ['w', SKIP]])); assert.deepEqual(model.data.accounts.map(a => a.name), ['Común', 'Antigua', 'Tagesgeld']); assert.equal(h.p.getAccounts().length, 2, 'todavía no se guarda');
  const { batchId } = await bring(h, id, old.statement, model); assert.deepEqual([h.p.get('Accounts', id).status, h.p.get('Accounts', id).openingDate, h.p.getTransactions().length], ['closed', '2020-05-04', 2]); assert.deepEqual(figures(h.now), before); const m = h.model; assert.equal(withNew(m, fresh, new Map([['v', id]])), m, 'guardada, ya no hace falta'); await h.do(undoImport(h.p, h.model, batchId)); assert.equal(h.p.get('Accounts', id), null);
});
test('su historial se une con la otra parte de cada traspaso y no añade nada en las demás cuentas', async () => {
  const own = { own: true }, main = h => paper([row('2027-02-03', 300, 'Alba', { ...own, to: h.old }), row('2027-02-10', 50, 'Devolución Ejemplo')], { iban: 'x' }), old = h => paper([row('2027-02-03', -300, 'Alba', { ...own, to: h.main }), row('2027-02-11', -50, 'Mercado Sol'), row('2027-02-20', -70, 'Alba', { ...own, to: h.main }), row('2027-02-21', -8, 'Otra', own)]);
  for (const first of ['main', 'old']) {
    const h = await family(); await h.off(); for (const k of first === 'main' ? ['main', 'old'] : ['old', 'main']) await bring(h, h[k], k === 'main' ? main(h) : old(h));
    const list = h.p.getTransactions(), at = id => list.filter(t => t.accountId === id).map(t => [t.type, t.amount]).sort((a, b) => a[1] - b[1]); assert.deepEqual(at(h.main), [['income', eur(50)], ['transfer', eur(300)]], first); assert.deepEqual(at(h.old), [['transfer', eur(-300)], ['adjustment', eur(-70)], ['expense', eur(-50)], ['adjustment', eur(-8)]], first); assert.ok(h.now); const m = h.model, feb = m.result(1); assert.deepEqual([feb.income, feb.expense, feb.kept, m.accounts.find(a => a.id === h.main).balance], [eur(50), 0, eur(300), eur(5350)]);
  }
  const h = await family(); await h.move('expense', eur(300), '2027-02-04', { description: 'Sin explicar' }); await h.off(); const { plan } = await bring(h, h.old, paper([row('2027-02-03', 300, 'Alba', { ...own, to: h.main })])); assert.equal(plan.rows[0].state, 'pair'); assert.deepEqual([h.model.result(1).expense, h.model.result(1).kept], [0, eur(-300)], 'lo que se contaba como gasto era un traspaso');
});
test('traer su historial no toca los meses cerrados, y se puede deshacer', async () => {
  let tick = Date.parse('2027-02-10T10:00:00Z'); const h = await family('2027-02-10'); h.p.now = () => new Date(tick += 1000); await h.move('income', eur(700), '2027-01-10', { accountId: h.old }); await closePeriod(h.p, h.model, 0); const was = h.model.result(0).total; await h.off(); const { plan, batchId } = await bring(h, h.old, paper([row('2026-12-04', 90, 'Taller Ejemplo'), row('2027-01-15', -40, 'Mercado Sol')]));
  assert.ok(plan.rows.every(r => r.on && !r.moved)); assert.deepEqual(h.p.getTransactions().map(t => t.budgetDate).sort(), ['2026-12-04', '2027-01-10', '2027-01-15']); const m = h.model; assert.deepEqual([m.periods[0].from, m.result(0).total, m.result(0).income, m.drifted(0)], ['2027-01-01', was, eur(700), false]); assert.ok(breakdown(m, 0, 'expense').exact); assert.ok(breakdown(m, 0, 'income').exact);
  await h.do(undoImport(h.p, h.model, batchId)); assert.equal(h.p.getTransactions().length, 1); assert.equal(h.model.drifted(0), false);
});
test('la parte del sueldo sigue contando lo cobrado y pagado en ella', async () => {
  const h = await family(), pay = h.cat('Sueldo'), gift = h.cat('Otros gastos'); await h.move('income', eur(1000), '2027-02-01', { accountId: h.old, categoryId: pay }); await h.move('income', eur(1000), '2027-03-01', { categoryId: pay }); await h.move('expense', eur(100), '2027-02-05', { categoryId: gift }); await h.do(saveDue(h.model, { id: newId(), name: 'Alba', rate: 1000, incomes: [pay], category: gift, from: '2027-02-01' }));
  const state = () => dueBooks(h.model).list[0].months.map(m => [m.period.from, m.due, m.paid]), before = state(); assert.deepEqual(before, [['2027-02-01', eur(100), eur(100)], ['2027-03-01', eur(100), 0]]); await h.off(); assert.deepEqual(state(), before);
});
test('la igualdad se mantiene en casos al azar con cuentas desactivadas', async () => {
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 40; k++) {
    const h = await family('2027-04-15'), id = newId(); await h.do(saveReserve(h.model, { id, name: 'Bote', status: 'active' }, eur(rnd(400)))); await h.p.save('Accounts', { name: 'Tercera', type: ['investment', 'savings'][rnd(2)], openingBalance: eur(rnd(900)), openingDate: '2027-01-01', currency: 'EUR', liquid: true, status: 'active' });
    const third = h.p.getAccounts().find(a => a.name === 'Tercera').id, banks = [h.main, h.old], all = [...banks, third];
    for (let i = 0; i < 14; i++) {
      const date = addDays('2027-01-02', rnd(100)), budgetDate = addDays(date, rnd(20) - 5), type = ['income', 'expense', 'transfer'][rnd(3)], from = type === 'expense' ? banks[rnd(2)] : all[rnd(3)], to = all.filter(a => a !== from)[rnd(2)], posted = rnd(5) > 0;
      const reserveId = type === 'expense' && rnd(3) === 0 && reserveBalance(h.model, id) > 0 ? id : null; await h.move(type, 1 + rnd(eur(300)), date, { accountId: from, toAccountId: to, posted, budgetDate: budgetDate < '2027-01-01' ? '2027-01-01' : budgetDate, reserveId });
    }
    const jar = h.now.reserved; await h.off('none'); if (rnd(2)) await h.off('none', third); const m = h.model; for (let i = 0; i < m.periods.length; i++) assert.ok(m.result(i).ok); const r = h.now;
    assert.equal(r.reserved, jar, 'las reservas no cambian'); assert.equal(r.total - r.transit, r.accounts.reduce((a, x) => a + x.balance, 0)); assert.equal(r.total, m.accounts.filter(a => a.status === 'active').reduce((a, x) => a + x.balance, 0) + r.transit);
    for (const key of ['income', 'expense', 'kept', 'adjusted', 'due', 'expected', 'used', 'apart-savings', 'shift']) assert.ok(breakdown(m, m.current, key).exact, key);
  }
});
