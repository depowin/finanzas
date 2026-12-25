// De qué se compone cada cifra de un mes: los movimientos o los apuntes de reservas que la suman. Sigue las mismas reglas que ledger.js.
import { categoryTree } from './categories.js';
import { sum } from './ledger.js';

const byDate = (a, b) => b.date.localeCompare(a.date), dayOf = t => t.bankDate || t.expectedDate || t.budgetDate;
/**
 * key: la cifra. id: la reserva o la categoría, si la cifra es suya.
 * Devuelve { total, rows, exact }. Cada fila lleva lo que aporta (amount) y su movimiento (t) o su apunte de reserva (m).
 * exact: las filas suman el total; en un mes cerrado puede que no, si algo ha cambiado después.
 */
export function breakdown(model, index, key, id = null) {
  const { data, periods, today } = model, r = model.result(index), { from, to } = periods[index], date = to < today ? to : today, inside = d => d >= from && d <= to;
  const tree = categoryTree(data.categories), byId = new Map(data.transactions.map(t => [t.id, t])), real = data.transactions.filter(t => t.status === 'posted' && t.type !== 'transfer'), now = real.filter(t => inside(t.budgetDate));
  const uses = data.reserveMovements.filter(m => m.kind === 'use' && byId.has(m.transactionId)), covered = new Map(); for (const m of uses) covered.set(m.transactionId, (covered.get(m.transactionId) || 0) + m.amount);
  const investments = new Set(data.accounts.filter(a => a.type === 'investment').map(a => a.id)), kept = t => t.importBatchId || investments.has(t.accountId);
  const row = (t, amount) => ({ t, amount, date: dayOf(t) }), ofType = (type, test = () => true) => now.filter(t => t.type === type && test(t)), paid = (test = () => true) => ofType('expense', test).map(t => row(t, -t.amount)), due = test => r.due.filter(test).map(t => row(t, t.type === 'expense' ? -t.amount - t.covered : t.amount));
  const apart = test => data.reserveMovements.filter(m => (m.kind === 'contribution' || m.kind === 'release') && inside(m.date) && test(m)).map(m => ({ m, amount: m.kind === 'contribution' ? m.amount : -m.amount, date: m.date }));
  const withReserve = test => uses.filter(m => test(m) && byId.get(m.transactionId).status === 'posted' && inside(byId.get(m.transactionId).budgetDate)).map(m => ({ ...row(byId.get(m.transactionId), m.amount), m }));
  const jar = r.reserves.find(x => x.id === id), limit = r.budgets.find(x => x.categoryId === id), mine = t => tree.within(id, t.categoryId);
  const [total, rows] = {
    income: () => [r.income, ofType('income').map(t => row(t, t.amount))],
    expense: () => [r.expense, paid()],
    category: () => [sum(r.spending.filter(x => tree.root(x.categoryId) === id), x => x.amount), paid(t => tree.root(t.categoryId) === id)],
    adjusted: () => [r.adjustments - r.kept, ofType('adjustment', t => !kept(t)).map(t => row(t, t.amount))],
    kept: () => [r.kept, ofType('adjustment', kept).map(t => row(t, t.amount))],
    due: () => [r.committed, due(t => t.type === 'expense')],
    expected: () => [r.expected, due(t => t.type !== 'expense')],
    apart: () => [r.resFromPeriod, apart(m => m.source === 'period')],
    'apart-savings': () => [r.resFromSavings, apart(m => m.source === 'savings')],
    used: () => [r.resUsed, withReserve(() => true)],
    savings: () => [r.savingsTransfer, data.reserveMovements.filter(m => m.kind === 'savingsTransfer' && inside(m.date)).map(m => ({ m, amount: m.amount, date: m.date }))],
    'jar-in': () => [jar?.added ?? 0, apart(m => m.reserveId === id)],
    'jar-out': () => [jar?.used ?? 0, withReserve(m => m.reserveId === id)],
    spent: () => [limit?.spent ?? 0, paid(mine).map(x => ({ ...x, amount: x.amount - (covered.get(x.t.id) || 0) }))],
    wait: () => [limit?.wait ?? 0, due(t => t.type === 'expense' && mine(t))],
    // Lo que el banco ya tiene y es de meses posteriores, menos lo que es de este mes o de antes y le llega después.
    shift: () => [r.shift, [...real.filter(t => t.budgetDate > to && t.bankDate <= date).map(t => row(t, t.amount)), ...real.filter(t => t.budgetDate <= to && t.bankDate > date).map(t => row(t, -t.amount))]]
  }[key]();
  return { total, rows: rows.sort(byDate), exact: sum(rows, x => x.amount) === total };
}
