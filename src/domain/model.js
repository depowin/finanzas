// Reúne los registros del documento en un modelo listo para las pantallas. Cada periodo se calcula solo cuando se pide.
import { buildPeriods } from './periods.js';
import { balances, computePeriod } from './ledger.js';
import { counted as countedData } from './aside.js';
import { addMonths } from './dates.js';
import { fromClosure } from './closing.js';
import { salaryRule } from './salaries.js';
import { sharing } from './shares.js';
import { readCategory } from './icons.js';

export function readData(provider) {
  const list = t => provider.list(t);
  return { accounts: list('Accounts'), transactions: list('Transactions'), categories: list('Categories').map(readCategory), reserves: list('Reserves'), reserveMovements: list('ReserveMovements'), incomeRules: list('IncomeRules'), recurringExpenses: list('RecurringExpenses'), budgets: list('Budgets'), stored: list('FinancialPeriods'), closures: list('PeriodClosures'), categoryRules: list('CategoryRules'), importProfiles: list('ImportProfiles'), importBatches: list('ImportBatches'), config: provider.getConfig(), configRows: list('Config'), balanceChecks: list('BalanceChecks'),
    // Un previsto borrado sin llegar a pagarse significa «esta vez no».
    skipped: provider.discarded('Transactions').filter(t => t.status === 'planned') };
}
/** Meses que se calculan por delante: los que abarca la previsión y algo más. */
const AHEAD = 15;
export function buildModel(records, today) {
  let data = records;
  const starts = [today, ...data.accounts.map(a => a.openingDate), ...data.transactions.filter(t => t.status === 'posted').map(t => t.budgetDate), ...data.stored.filter(p => p.status === 'closed').map(p => p.startDate)];
  const first = starts.reduce((a, b) => a < b ? a : b), startDay = Number(data.config.cycleStartDay) || 1;
  const calendar = buildPeriods({ type: data.config.periodType, startDay, stored: data.stored, first, last: addMonths(today, AHEAD) }), periods = calendar.filter(p => p.from <= today), next = calendar[periods.length];
  // Las ocurrencias de un ingreso fijo necesitan saber para qué mes cuenta un sueldo.
  const salaries = salaryRule(data, calendar); data = { ...data, salaries, sharesOf: sharing(data.config) };
  // counted: lo que ven los cálculos, sin las cuentas desactivadas. data lo tiene todo.
  const counted = countedData(data), memo = new Map(), live = i => { if (!memo.has(i)) memo.set(i, computePeriod(counted, periods[i], today)); return memo.get(i); };
  const closureOf = i => periods[i].closed ? data.closures.find(c => c.periodId === periods[i].row.id) ?? null : null;
  const differs = (c, r) => c.income !== r.income || c.expenses !== r.expense || c.adjustments !== r.adjustments;
  /** Un cierre hecho cuando contaba una cuenta que ahora está desactivada: conserva sus cifras y se explica con todos los datos. */
  const older = i => { const c = closureOf(i); return Boolean(c) && differs(c, live(i)) && !differs(c, computePeriod(data, periods[i], today)); };
  return { data, counted, today, periods, next, calendar, salaries, current: periods.length - 1, accounts: balances(data, today), live, closureOf,
    result: i => { const c = closureOf(i); return c ? fromClosure(c) : live(i); },
    /** El cierre guardado ya no coincide con los movimientos de su periodo. */
    drifted: i => { const c = closureOf(i); return Boolean(c) && differs(c, live(i)) && !older(i); },
    /** Los datos de los que salen las cifras de un mes. */
    dataOf: i => older(i) ? data : counted };
}
