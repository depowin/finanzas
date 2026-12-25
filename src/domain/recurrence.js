// Ingresos y gastos que se repiten. Cada fecha prevista es una «ocurrencia» que se da por cumplida al anotar su movimiento.
import { addDays, addMonths } from './dates.js';

const STEP = { monthly: 1, bimonthly: 2, quarterly: 3, halfyearly: 6, yearly: 12 };
export const PER_YEAR = { weekly: 365.25 / 7, monthly: 12, bimonthly: 6, quarterly: 4, halfyearly: 2, yearly: 1 };

export function dates({ anchor, frequency, day, endDate }, from, to) {
  const out = [], stop = endDate && endDate < to ? endDate : to, wanted = day || +anchor.slice(8);
  for (let i = 0; i < 5000; i++) {
    const d = frequency === 'weekly' ? addDays(anchor, 7 * i) : addMonths(anchor, STEP[frequency] * i, wanted);
    if (d > stop) break;
    if (d >= from && d >= anchor) out.push(d);
  }
  return out;
}
/** Ocurrencias entre dos fechas que aún no tienen movimiento ni se han omitido. Los importes llevan signo. Un sueldo de final de mes cuenta para el mes siguiente (salaries.js). */
export function occurrences({ incomeRules, recurringExpenses, transactions, skipped = [], salaries = null }, from, to) {
  const done = new Set([...transactions, ...skipped].filter(t => t.expectedDate && (t.incomeRuleId || t.recurringExpenseId)).map(t => `${t.incomeRuleId || t.recurringExpenseId} ${t.expectedDate}`));
  const expand = (rule, anchor, kind, sign) => dates({ ...rule, anchor }, from, to).filter(d => !done.has(`${rule.id} ${d}`)).map(d => ({ id: `${rule.id}:${d}`, virtual: true, type: kind, status: 'planned', [kind === 'income' ? 'incomeRuleId' : 'recurringExpenseId']: rule.id, description: rule.name, amount: sign * rule.amount, budgetDate: salaries?.dateFor({ type: kind, categoryId: rule.categoryId, description: rule.name }, d) ?? d, expectedDate: d, bankDate: null, accountId: rule.accountId, categoryId: rule.categoryId, reserveId: rule.reserveId ?? null }));
  return [...incomeRules.flatMap(r => expand(r, r.startDate, 'income', 1)), ...recurringExpenses.flatMap(r => expand(r, r.nextDate, 'expense', -1))].sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
}
