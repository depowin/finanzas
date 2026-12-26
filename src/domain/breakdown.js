// De qué se compone cada cifra de un mes: los movimientos o los apuntes de reservas que la suman. Sigue las mismas reglas que ledger.js.
import { categoryTree } from './categories.js';
import { investedIn, sum } from './ledger.js';
import { tripBook } from './trips.js';

const byDate = (a, b) => b.date.localeCompare(a.date), dayOf = t => t.bankDate || t.expectedDate || t.budgetDate;
/**
 * key: la cifra. id: la reserva o la categoría, si la cifra es suya. online(t): si un gasto se compró por internet.
 * Devuelve { total, rows, exact }. Cada fila lleva lo que aporta (amount) y su movimiento (t) o su apunte de reserva (m).
 * exact: las filas suman el total; en un mes cerrado puede que no, si algo ha cambiado después.
 */
export function breakdown(model, index, key, id = null, online = () => false) {
  const { periods, today } = model, data = model.dataOf(index), saved = new Map(model.data.transactions.map(t => [t.id, t])), r = model.result(index), { from, to } = periods[index], date = to < today ? to : today, inside = d => d >= from && d <= to;
  const tree = categoryTree(data.categories), byId = new Map(data.transactions.map(t => [t.id, t])), real = data.transactions.filter(t => t.status === 'posted' && t.type !== 'transfer'), now = real.filter(t => inside(t.budgetDate));
  const uses = data.reserveMovements.filter(m => m.kind === 'use' && byId.has(m.transactionId)), covered = new Map(); for (const m of uses) covered.set(m.transactionId, (covered.get(m.transactionId) || 0) + m.amount);
  const investments = new Set(data.accounts.filter(a => a.type === 'investment').map(a => a.id)), kept = t => t.apart || t.importBatchId || investments.has(t.accountId);
  // Se enseña el movimiento como está guardado: un traspaso con una cuenta desactivada cuenta como ajuste, pero sigue siendo un traspaso.
  const row = (t, amount) => ({ t: saved.get(t.id) ?? t, amount, date: dayOf(t) }), ofType = (type, test = () => true) => now.filter(t => t.type === type && test(t)), paid = (test = () => true) => ofType('expense', test).map(t => row(t, -t.amount)), due = test => r.due.filter(test).map(t => row(t, t.type === 'expense' ? -t.amount - t.covered : t.amount));
  const apart = test => data.reserveMovements.filter(m => (m.kind === 'contribution' || m.kind === 'release') && inside(m.date) && test(m)).map(m => ({ m, amount: m.kind === 'contribution' ? m.amount : -m.amount, date: m.date }));
  const withReserve = test => uses.filter(m => test(m) && byId.get(m.transactionId).status === 'posted' && inside(byId.get(m.transactionId).budgetDate)).map(m => ({ ...row(byId.get(m.transactionId), m.amount), m }));
  const jar = r.reserves.find(x => x.id === id), limit = r.budgets.find(x => x.categoryId === id), mine = x => tree.within(id, x.categoryId), inRoot = x => tree.root(x.categoryId) === id;
  // De un pago dividido solo cuenta la parte de esas categorías.
  const some = (list, test, covered) => list.flatMap(t => { const own = data.sharesOf(t, covered(t)).filter(test); return own.length ? [row(t, sum(own, x => -x.amount - x.covered))] : []; }), bought = ofType('expense', online), { of: tripOf } = tripBook(data.config), away = paid(t => tripOf(t)), spentAway = sum(away, x => x.amount);
  const [total, rows] = {
    income: () => [r.income, ofType('income').map(t => row(t, t.amount))],
    expense: () => [r.expense, paid()],
    category: () => [sum(r.spending.filter(x => tree.root(x.categoryId) === id), x => x.amount), some(ofType('expense'), inRoot, () => 0)],
    // Lo que es para un viaje y lo demás. En un mes cerrado, los dos suman lo que se guardó.
    trips: () => [spentAway, away],
    daily: () => [r.expense - spentAway, paid(t => !tripOf(t))],
    online: () => { const list = bought.map(t => row(t, -t.amount)); return [sum(list, x => x.amount), list]; },
    'online-in': () => { const list = some(bought, inRoot, () => 0); return [sum(list, x => x.amount), list]; },
    adjusted: () => [r.adjustments - r.kept, ofType('adjustment', t => !kept(t)).map(t => row(t, t.amount))],
    kept: () => [r.kept, ofType('adjustment', kept).map(t => row(t, t.amount))],
    invested: () => [r.invested, r.invested ? data.transactions.filter(t => investedIn(t, investments) && inside(t.budgetDate)).map(t => row(t, t.amount)) : []],
    // Lo comprado con la bonificación de la tarjeta, que no sale del dinero del mes.
    funded: () => { const list = data.transactions.filter(t => t.funded && investments.has(t.accountId) && inside(t.budgetDate)).map(t => row(t, t.amount)); return [sum(list, x => x.amount), list]; },
    due: () => [r.committed, due(t => t.type === 'expense')],
    expected: () => [r.expected, due(t => t.type !== 'expense')],
    apart: () => [r.resFromPeriod, apart(m => m.source === 'period')],
    'apart-savings': () => [r.resFromSavings, apart(m => m.source === 'savings')],
    used: () => [r.resUsed, withReserve(() => true)],
    savings: () => [r.savingsTransfer, data.reserveMovements.filter(m => m.kind === 'savingsTransfer' && inside(m.date)).map(m => ({ m, amount: m.amount, date: m.date }))],
    'jar-in': () => [jar?.added ?? 0, apart(m => m.reserveId === id)],
    'jar-out': () => [jar?.used ?? 0, withReserve(m => m.reserveId === id)],
    spent: () => [limit?.spent ?? 0, some(ofType('expense'), mine, t => covered.get(t.id) || 0)],
    wait: () => [limit?.wait ?? 0, some(r.due.filter(t => t.type === 'expense'), mine, t => t.covered)],
    // Lo que el banco ya tiene y es de meses posteriores, menos lo que es de este mes o de antes y le llega después.
    shift: () => [r.shift, [...real.filter(t => t.budgetDate > to && t.bankDate <= date).map(t => row(t, t.amount)), ...real.filter(t => t.budgetDate <= to && t.bankDate > date).map(t => row(t, -t.amount))]]
  }[key]();
  return { total, rows: rows.sort(byDate), exact: sum(rows, x => x.amount) === total };
}
