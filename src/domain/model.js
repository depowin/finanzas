// Reúne los registros del documento en un modelo listo para las pantallas. Cada periodo se calcula solo cuando se pide.
import { buildPeriods } from './periods.js';
import { balances, computePeriod } from './ledger.js';
import { addDays } from './dates.js';
import { fromClosure } from './closing.js';

export function readData(provider) {
  const list = t => provider.list(t);
  return { accounts: list('Accounts'), transactions: list('Transactions'), categories: list('Categories'), reserves: list('Reserves'), reserveMovements: list('ReserveMovements'), incomeRules: list('IncomeRules'), recurringExpenses: list('RecurringExpenses'), budgets: list('Budgets'), stored: list('FinancialPeriods'), closures: list('PeriodClosures'), categoryRules: list('CategoryRules'), importProfiles: list('ImportProfiles'), importBatches: list('ImportBatches'), config: provider.getConfig(),
    // Un previsto borrado sin llegar a pagarse significa «esta vez no».
    skipped: provider.discarded('Transactions').filter(t => t.status === 'planned') };
}
export function buildModel(data, today) {
  const starts = [today, ...data.accounts.map(a => a.openingDate), ...data.transactions.filter(t => t.status === 'posted').map(t => t.budgetDate), ...data.stored.filter(p => p.status === 'closed').map(p => p.startDate)];
  const first = starts.reduce((a, b) => a < b ? a : b), startDay = Number(data.config.cycleStartDay) || 1;
  const periods = buildPeriods({ type: data.config.periodType, startDay, stored: data.stored, first, last: today }), next = buildPeriods({ type: data.config.periodType, startDay, stored: data.stored, first, last: addDays(periods.at(-1).to, 1) }).at(-1), memo = new Map(), live = i => { if (!memo.has(i)) memo.set(i, computePeriod(data, periods[i], today)); return memo.get(i); };
  const closureOf = i => periods[i].closed ? data.closures.find(c => c.periodId === periods[i].row.id) ?? null : null;
  return { data, today, periods, next, current: periods.length - 1, accounts: balances(data, today), live, closureOf,
    result: i => { const c = closureOf(i); return c ? fromClosure(c) : live(i); },
    /** El cierre guardado ya no coincide con los movimientos de su periodo. */
    drifted: i => { const c = closureOf(i); if (!c) return false; const r = live(i); return c.income !== r.income || c.expenses !== r.expense || c.adjustments !== r.adjustments; } };
}
