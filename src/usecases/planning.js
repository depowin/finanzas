// Presupuestos, ingresos y gastos que se repiten, categorías y tipo de periodo. Devuelven cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { addDays, formatDate } from '../domain/dates.js';
import { dates, occurrences } from '../domain/recurrence.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record });
const remove = (table, { id, version }) => ({ table, op: 'delete', record: { id, version } });
const positive = a => { if (!(a > 0)) throw new AppError('Escribe un importe mayor que cero.'); };

/** Límite mensual de una categoría. onlyIndex: índice del periodo si solo vale para ese. amount null lo quita. */
export function saveBudget(model, { categoryId, amount, onlyIndex = null }) {
  if (amount !== null) positive(amount); if (!categoryId) throw new AppError('Elige una categoría.');
  const p = onlyIndex === null ? null : model.periods[onlyIndex]; if (p?.closed) throw new AppError(`${p.name} ya está cerrado.`);
  const changes = [], row = p && (p.row ?? { id: newId(), name: `${p.name} ${p.label}`, startDate: p.from, endDate: p.to, status: 'open' });
  const own = b => b.categoryId === categoryId && (p ? b.periodId === row.id : !b.periodId), old = model.data.budgets.find(own);
  if (amount === null) return old ? [remove('Budgets', old)] : [];
  if (p && !p.row) changes.push(change('FinancialPeriods', row));
  return [...changes, change('Budgets', { ...(old ?? { id: newId() }), categoryId, periodId: row?.id ?? null, amount })];
}

const TABLE = { income: 'IncomeRules', expense: 'RecurringExpenses' }, START = { income: 'startDate', expense: 'nextDate' };
const listOf = (data, kind) => kind === 'income' ? data.incomeRules : data.recurringExpenses;
/** Próxima fecha sin anotar de una regla, o null si ya no quedan. */
export function nextDate({ data, today }, kind, rule) {
  const only = { ...data, incomeRules: [], recurringExpenses: [], [kind === 'income' ? 'incomeRules' : 'recurringExpenses']: [rule] };
  return occurrences(only, '0000-01-01', addDays(today, 800))[0]?.expectedDate ?? null;
}
/** input: { id?, version?, name, amount, frequency, next, endDate, accountId, categoryId, userId, reserveId } */
export function saveRule(model, kind, { next, ...input }) {
  positive(input.amount); if (!input.accountId) throw new AppError('Elige una cuenta.');
  if (input.endDate && input.endDate < next) throw new AppError('La última fecha no puede ser anterior a la próxima.');
  const old = input.version ? listOf(model.data, kind).find(r => r.id === input.id) : null;
  // Conserva el inicio original (y su día 31) mientras no se cambien la fecha ni la frecuencia.
  const same = old && old.frequency === input.frequency && nextDate(model, kind, old) === next, anchor = same ? old[START[kind]] : next;
  return [change(TABLE[kind], { ...(old ?? {}), ...input, startDate: old && kind === 'expense' ? old.startDate : anchor, ...(kind === 'expense' ? { nextDate: anchor } : { day: same ? old.day : +next.slice(8) }) })];
}
/** Deja de repetirse. Si nunca se usó se borra; si ya tiene movimientos, termina antes de la próxima fecha. */
export function endRule(model, kind, id) {
  const rule = listOf(model.data, kind).find(r => r.id === id); if (!rule) throw new AppError('Eso ya no existe.');
  const field = kind === 'income' ? 'incomeRuleId' : 'recurringExpenseId';
  if (!model.data.transactions.some(t => t[field] === id)) return [remove(TABLE[kind], rule)];
  const next = nextDate(model, kind, rule); return next ? [change(TABLE[kind], { ...rule, endDate: addDays(next, -1) })] : [];
}
/** Una regla que ya no volverá a ocurrir. */
export const isOver = (model, kind, rule) => Boolean(rule.endDate) && nextDate(model, kind, rule) === null;

export function saveCategory(model, record) {
  if (model.data.categories.some(c => c.id !== record.id && c.kind === record.kind && c.name.toLowerCase() === record.name.toLowerCase())) throw new AppError('Ya existe una categoría con ese nombre.');
  return [change('Categories', record)];
}
/** entries: filas de la hoja Config. */
export function savePeriodType(entries, { type, startDay }) {
  if (type === 'customCycle' && !(startDay >= 1 && startDay <= 28)) throw new AppError('Elige un día entre 1 y 28.');
  const set = (key, value) => { const old = entries.find(e => e.key === key); return !old || old.value !== value ? [change('Config', { ...(old ?? { id: newId(), key }), value })] : []; };
  return [...set('periodType', type), ...(type === 'customCycle' ? set('cycleStartDay', String(startDay)) : [])];
}
export function saveManualPeriod(model, record) {
  if (record.endDate < record.startDate) throw new AppError('El último día no puede ser anterior al primero.');
  if (dates({ anchor: record.startDate, frequency: 'monthly' }, record.startDate, record.endDate).length > 13) throw new AppError('Un periodo puede durar como mucho un año.');
  const old = model.data.stored.find(p => p.id === record.id); if (old?.status === 'closed') throw new AppError('Ese periodo está cerrado.');
  const hit = model.data.stored.find(p => p.id !== record.id && p.startDate <= record.endDate && p.endDate >= record.startDate);
  if (hit) throw new AppError(`Se solapa con «${hit.name}», del ${formatDate(hit.startDate)} al ${formatDate(hit.endDate)}.`);
  return [change('FinancialPeriods', { ...record, status: 'open' })];
}
