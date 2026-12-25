// Desactivar una cuenta que ya no se usa y volver a activarla. No se borra ni se cambia ningún movimiento hecho. Devuelven cambios para DataProvider.commit().
import { AppError } from '../data/errors.js';
import { isOff } from '../domain/aside.js';
import { periodOf } from '../domain/periods.js';
import { canSpend } from './misplaced.js';
import { isOver } from './planning.js';
import { modelAfter } from './starting.js';

const change = (table, record) => ({ table, op: 'update', record }), NONE = 'none';
function find(model, id) { const a = model.data.accounts.find(x => x.id === id); if (!a) throw new AppError('Esa cuenta ya no existe.'); return a; }

/** Lo que aún tiene que pasar en una cuenta: { income, fixed, planned }, sus ingresos y gastos fijos que siguen y lo previsto que falta por hacer. */
export function dependents(model, id) {
  const { data, periods } = model, here = x => x.accountId === id;
  return { income: data.incomeRules.filter(r => here(r) && !isOver(model, 'income', r)), fixed: data.recurringExpenses.filter(r => here(r) && !isOver(model, 'expense', r)), planned: data.transactions.filter(t => here(t) && t.status !== 'posted' && !t.transferId && !periodOf(periods, t.budgetDate)?.closed) };
}
/** Cuentas a las que puede pasar lo que falta por cobrar o pagar. */
export const heirs = (model, id) => model.data.accounts.filter(a => a.id !== id && !isOff(a) && canSpend(a));

/** moveTo: la cuenta a la que pasa lo que falta por cobrar o pagar, o 'none' si deja de contar. Solo hace falta si hay algo. */
export function setAside(model, id, moveTo = '') {
  const account = find(model, id), { income, fixed, planned } = dependents(model, id), some = income.length + fixed.length + planned.length > 0;
  if (some && moveTo !== NONE && !heirs(model, id).some(a => a.id === moveTo)) throw new AppError('Elige qué pasa con lo que falta por cobrar o pagar en esta cuenta.', { at: 'moveTo' });
  const to = r => ({ ...r, accountId: moveTo }), moved = some && moveTo !== NONE ? [...income.map(r => change('IncomeRules', to(r))), ...fixed.map(r => change('RecurringExpenses', to(r))), ...planned.map(t => change('Transactions', to(t)))] : [];
  return [change('Accounts', { ...account, status: 'closed' }), ...moved];
}
export const bringBack = (model, id) => [change('Accounts', { ...find(model, id), status: 'active' })];

/** Cómo cambiarían las cifras de hoy: { before, after, count, months, closed }. count: movimientos que dejan de contar y en cuántos meses. closed: cuántos de esos meses están cerrados y conservan sus cifras. */
export function asideEffect(model, id, moveTo = NONE) {
  const then = modelAfter(model, setAside(model, id, moveTo)), own = model.data.transactions.filter(t => t.accountId === id && t.status === 'posted'), months = new Set(own.map(t => periodOf(model.periods, t.budgetDate)).filter(Boolean));
  return { before: model.live(model.current), after: then.live(then.current), count: own.length, months: months.size, closed: [...months].filter(p => p.closed).length };
}
