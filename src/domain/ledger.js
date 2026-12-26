// Núcleo financiero. Recibe registros y devuelve importes en céntimos; no conoce pantallas ni Google.
// Total = ahorro libre + reservas + comprometido + disponible + desfase. Las fórmulas están en docs/FINANCIAL_RULES.md.
import { categoryTree } from './categories.js';
import { occurrences } from './recurrence.js';
import { sharing } from './shares.js';

export const sum = (list, f = x => x) => list.reduce((a, x) => a + f(x), 0);
const minDate = (a, b) => a < b ? a : b;
const when = t => t.bankDate || t.expectedDate || t.budgetDate;

/** Movimientos que forman lo invertido en un mes: la parte de los traspasos que está en una cuenta de inversión y los intereses del banco que se invierten solos, que restan. */
export const investedIn = (t, investments) => t.status === 'posted' && (t.type === 'transfer' ? investments.has(t.accountId) : Boolean(t.reinvested) && !investments.has(t.accountId));

/** Saldo de cada cuenta en una fecha, solo con movimientos contabilizados. */
export function balances({ accounts, transactions }, date) {
  const moved = new Map();
  for (const t of transactions) if (t.status === 'posted' && t.bankDate <= date) moved.set(t.accountId, (moved.get(t.accountId) || 0) + t.amount);
  return accounts.map(a => ({ ...a, balance: a.openingDate <= date ? a.openingBalance + (moved.get(a.id) || 0) : 0 }));
}

/** Lo gastado en cada categoría, de más a menos. shares: lo que devuelve sharesOf. */
export function byCategory(shares) { const all = new Map(); for (const x of shares) all.set(x.categoryId, (all.get(x.categoryId) ?? 0) - x.amount); return [...all].map(([categoryId, amount]) => ({ categoryId, amount })).sort((a, b) => b.amount - a.amount); }

export function computePeriod(data, period, today) {
  const { transactions, reserves, reserveMovements } = data, { from, to } = period, isCurrent = from <= today && today <= to, date = minDate(to, today);
  const byId = new Map(transactions.map(t => [t.id, t])), uses = reserveMovements.filter(m => m.kind === 'use' && byId.has(m.transactionId));
  const useOf = new Map(); for (const m of uses) useOf.set(m.transactionId, (useOf.get(m.transactionId) || 0) + m.amount);

  // Las transferencias propias no cambian el total: lo que salió de una cuenta y aún no llegó a la otra es dinero en tránsito.
  const real = transactions.filter(t => t.status === 'posted' && t.type !== 'transfer');
  const now = real.filter(t => t.budgetDate >= from && t.budgetDate <= to), before = real.filter(t => t.budgetDate < from), later = real.filter(t => t.budgetDate > to && t.bankDate <= date);
  const accounts = balances(data, date), started = data.accounts.filter(a => a.openingDate <= date), base = sum(started, a => a.openingBalance);
  const total = base + sum(real.filter(t => t.bankDate <= date), t => t.amount), transit = total - sum(accounts, a => a.balance);
  // Desfase: lo ya cobrado o pagado de periodos posteriores, menos lo que es de este y llegó al banco después.
  const shift = sum(later, t => t.amount) - sum([...now, ...before].filter(t => t.bankDate > date), t => t.amount);
  const income = sum(now.filter(t => t.type === 'income'), t => t.amount), expense = 0 - sum(now.filter(t => t.type === 'expense'), t => t.amount), adjustments = sum(now.filter(t => t.type === 'adjustment'), t => t.amount);
  // Lo que suben o bajan las inversiones, y lo que llega de una cuenta vuestra que la app aún no llevaba o que está desactivada, es ahorro: no se puede gastar este mes. También lo que sale hacia una desactivada.
  const investments = new Set(data.accounts.filter(a => a.type === 'investment').map(a => a.id)), kept = sum(now.filter(t => t.type === 'adjustment' && (t.apart || t.importBatchId || investments.has(t.accountId))), t => t.amount);

  // Lo que pasa de una cuenta del banco a una de inversión, sin lo que vuelve de ella, sale del dinero del mes y va al ahorro. Lo comprado con intereses que ya iban al ahorro no se resta otra vez.
  // Si vuelve más de lo que se invierte, se queda en el ahorro: la app no lo pasa sola al mes.
  const invested = Math.max(0, sum(transactions.filter(t => investedIn(t, investments) && t.budgetDate >= from && t.budgetDate <= to), t => t.type === 'transfer' ? t.amount : -t.amount));

  // Reservas. Un uso pertenece a la fecha presupuestaria de su gasto y solo cuenta cuando el gasto está pagado.
  const plain = reserveMovements.filter(m => m.kind === 'contribution' || m.kind === 'release'), signed = m => m.kind === 'contribution' ? m.amount : -m.amount, inside = d => d >= from && d <= to;
  const paidUses = uses.filter(m => byId.get(m.transactionId).status === 'posted'), budgetDate = m => byId.get(m.transactionId).budgetDate;
  const reserveRows = reserves.map(r => {
    const mine = plain.filter(m => m.reserveId === r.id), used = paidUses.filter(m => m.reserveId === r.id);
    const open = sum(mine.filter(m => m.date < from), signed) - sum(used.filter(m => budgetDate(m) < from), m => m.amount);
    const added = sum(mine.filter(m => inside(m.date)), signed), spent = sum(used.filter(m => inside(budgetDate(m))), m => m.amount);
    return { id: r.id, name: r.name, status: r.status, targetAmount: r.targetAmount, targetDate: r.targetDate, monthlyAmount: r.monthlyAmount, open, added, contributed: sum(mine.filter(m => inside(m.date) && m.source === 'period' && m.kind === 'contribution'), m => m.amount), used: spent, now: open + added - spent };
  });
  const reservesOpen = sum(reserveRows, r => r.open), reserved = sum(reserveRows, r => r.now), resUsed = sum(reserveRows, r => r.used);
  const net = source => sum(plain.filter(m => inside(m.date) && m.source === source), signed), resFromPeriod = net('period'), resFromSavings = net('savings');
  const savingsTransfer = sum(reserveMovements.filter(m => m.kind === 'savingsTransfer' && inside(m.date)), m => m.amount);

  // Lo pendiente solo compromete el periodo actual, atrasos incluidos. Un periodo terminado pasa sus pendientes al siguiente.
  // ahead: ingresos que llegarán al banco en este periodo pero son del siguiente, como el sueldo de final de mes. No cuentan en lo previsto.
  let due = [], ahead = [];
  if (isCurrent) {
    const left = new Map(reserveRows.map(r => [r.id, r.now]));
    const open = transactions.filter(t => t.status !== 'posted' && t.type !== 'transfer' && t.budgetDate <= to).map(t => ({ ...t, covered: useOf.get(t.id) || 0 }));
    for (const m of uses) if (byId.get(m.transactionId).status !== 'posted') left.set(m.reserveId, (left.get(m.reserveId) || 0) - m.amount);
    const coming = occurrences(data, '0000-01-01', to), next = t => t.type !== 'expense' && t.budgetDate > to && when(t) <= to;
    ahead = [...transactions.filter(t => t.status !== 'posted' && t.type !== 'transfer' && next(t)), ...coming.filter(next)].sort((a, b) => when(a).localeCompare(when(b)));
    const virtual = coming.filter(o => o.budgetDate <= to).map(o => { const covered = o.reserveId ? Math.max(0, Math.min(-o.amount, left.get(o.reserveId) || 0)) : 0; if (covered) left.set(o.reserveId, left.get(o.reserveId) - covered); return { ...o, covered }; });
    due = [...open, ...virtual].sort((a, b) => when(a).localeCompare(when(b)));
  }
  const committed = sum(due.filter(t => t.type === 'expense'), t => -t.amount - t.covered), expected = sum(due.filter(t => t.type !== 'expense'), t => t.amount);

  const openingSavings = base + sum(before, t => t.amount), saved = openingSavings + kept + invested - reservesOpen - resFromSavings - savingsTransfer;
  const available = income - expense + adjustments - kept - invested - resFromPeriod + resUsed + savingsTransfer - committed;

  // El límite de una categoría incluye el gasto de sus subcategorías. inside: además está dentro del límite de su categoría, así que no se suma otra vez.
  const tree = categoryTree(data.categories ?? []), of = cat => x => tree.within(cat, x.categoryId), sharesOf = data.sharesOf ?? sharing(data.config);
  // Un pago dividido cuenta en cada categoría por su parte.
  const paid = now.filter(t => t.type === 'expense').flatMap(t => sharesOf(t, useOf.get(t.id) || 0)), owed = due.filter(t => t.type === 'expense').flatMap(t => sharesOf(t, t.covered));
  const spentIn = cat => 0 - sum(paid.filter(of(cat)), x => x.amount + x.covered), waitIn = cat => sum(owed.filter(of(cat)), x => -x.amount - x.covered);
  const limits = new Map(); for (const b of data.budgets) if (!b.periodId) limits.set(b.categoryId, b); for (const b of data.budgets) if (b.periodId && b.periodId === period.row?.id) limits.set(b.categoryId, b);
  const budgets = [...limits.values()].map(b => { const spent = spentIn(b.categoryId), wait = waitIn(b.categoryId); return { categoryId: b.categoryId, limit: b.amount, spent, wait, left: b.amount - spent - wait, ...(limits.has(tree.parent(b.categoryId)) ? { inside: true } : {}) }; });
  const spending = byCategory(paid);

  return { date, accounts, total, transit, illiquid: sum(accounts.filter(a => !a.liquid), a => a.balance), income, expense, adjustments, kept, invested, saving: income - expense, reserves: reserveRows, reservesOpen, reserved, resFromPeriod, resFromSavings, resUsed, savingsTransfer, due, ahead, committed, expected, openingSavings, saved, available, projected: available + expected, shift, budgets, spending,
    ok: total === saved + reserved + committed + available + shift };
}
