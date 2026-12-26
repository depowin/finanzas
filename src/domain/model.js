// Reúne los registros del documento en un modelo listo para las pantallas. Cada periodo se calcula solo cuando se pide.
import { buildPeriods } from './periods.js';
import { balances, computePeriod } from './ledger.js';
import { counted as countedData, offAccounts } from './aside.js';
import { reinvestRule, withoutReinvested } from './reinvested.js';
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
  const start = ({ accounts, transactions, stored }) => [today, ...accounts.map(a => a.openingDate), ...transactions.filter(t => t.status === 'posted').map(t => t.budgetDate), ...stored.filter(p => p.status === 'closed').map(p => p.startDate)].reduce((a, b) => a < b ? a : b);
  const first = start(data), startDay = Number(data.config.cycleStartDay) || 1;
  const calendar = buildPeriods({ type: data.config.periodType, startDay, stored: data.stored, first, last: addMonths(today, AHEAD) }), past = calendar.filter(p => p.from <= today), next = calendar[past.length];
  // Las ocurrencias de un ingreso fijo necesitan saber para qué mes cuenta un sueldo.
  const salaries = salaryRule(data, calendar); data = { ...data, salaries, sharesOf: sharing(data.config) };
  // counted: lo que ven los cálculos, sin las cuentas desactivadas ni los intereses que se invierten solos como ingreso. data lo tiene todo.
  const active = countedData(data), reinvested = reinvestRule(data), counted = withoutReinvested(active, reinvested), off = offAccounts(data), memo = new Map();
  // past: todos los meses con algo guardado. periods: desde el primero que cuenta. El historial de una cuenta desactivada no añade meses vacíos a los resúmenes.
  const from = off.size ? start(counted) : first, periods = past.filter(p => p.to >= from);
  const live = i => { if (!memo.has(i)) memo.set(i, computePeriod(counted, periods[i], today)); return memo.get(i); };
  const closureOf = i => periods[i].closed ? data.closures.find(c => c.periodId === periods[i].row.id) ?? null : null;
  /** Lo que se trajo a una cuenta desactivada después de cerrar el mes. No contaba al cerrarlo ni cuenta ahora. */
  const added = (t, c) => off.has(t.accountId) && t.updatedAt > c.updatedAt, atClosing = c => off.size ? { ...data, transactions: data.transactions.filter(t => !added(t, c)) } : data;
  const differs = (c, r) => c.income !== r.income || c.expenses !== r.expense || c.adjustments !== r.adjustments;
  /**
   * Los datos con los que se hizo un cierre cuando contaba una cuenta que ahora está desactivada, o unos intereses que ahora no son ingreso: conserva sus cifras y se explica con los datos de entonces.
   * null si las cifras son las de ahora o si han cambiado por otra cosa.
   */
  const older = i => { const c = closureOf(i); return c && differs(c, live(i)) ? [active, atClosing(c), withoutReinvested(atClosing(c), reinvested)].find(d => !differs(c, computePeriod(d, periods[i], today))) ?? null : null; };
  return { data, counted, today, periods, past, next, calendar, salaries, reinvested, current: periods.length - 1, accounts: balances(data, today), live, closureOf,
    result: i => { const c = closureOf(i); return c ? fromClosure(c) : live(i); },
    /** El cierre guardado ya no coincide con los movimientos de su periodo. */
    drifted: i => { const c = closureOf(i); return Boolean(c) && differs(c, live(i)) && !older(i); },
    /** Los datos de los que salen las cifras de un mes. */
    dataOf: i => older(i) ?? counted,
    /** El mes cerrado del que forma parte un movimiento, o null. */
    sealed: t => { const i = periods.findIndex(p => p.closed && p.from <= t.budgetDate && t.budgetDate <= p.to), c = i >= 0 && closureOf(i); return i < 0 || (c && added(t, c)) ? null : periods[i]; } };
}
