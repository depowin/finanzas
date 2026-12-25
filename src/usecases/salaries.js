// Sueldos de final de mes: configurar la regla y revisar los ya guardados. Devuelven cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { DAYS, ownMonth, SALARIES } from '../domain/salaries.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record });
export const dayOf = t => t.bankDate || t.expectedDate;
export const setting = ({ data }, key, value) => { const old = data.configRows.find(r => r.key === key); return old?.value === value ? [] : [change('Config', { ...(old ?? { id: newId(), key }), value })]; };

/** days: cuántos días del final del mes; 0 si cada sueldo cuenta para su propio mes. categories: las que son sueldo, con sus subcategorías. */
export function saveSalaryRule(model, { days, categories }) {
  if (days && !(Number.isInteger(days) && days >= 1 && days <= 20)) throw new AppError('Escribe un número de días entre 1 y 20.', { at: 'days' });
  if (days && !categories.length) throw new AppError('Marca al menos una categoría de sueldo.');
  return setting(model, SALARIES, JSON.stringify({ days, categories }));
}
export const usualDays = model => model.salaries.days || DAYS;

/** Cambia un movimiento sin perder la regla: si contaba para el mes que le tocaba, sigue contando para el que le toque ahora. */
export function follow({ salaries }, t, next) {
  const date = dayOf(t); if (next.type !== 'income' || !date || t.budgetDate !== salaries.dateFor(t, date)) return next;
  const budgetDate = salaries.dateFor(next, date); return salaries.periodOf(budgetDate)?.closed ? next : { ...next, budgetDate };
}
/** Sueldos guardados que entraron a final de mes y siguen contando para ese mes. closed: los de meses cerrados, que no se tocan. */
export function strays({ counted: data, salaries }) {
  const found = data.transactions.filter(t => { const date = dayOf(t); return date && salaries.is(t) && salaries.nextOf(date) && salaries.periodOf(t.budgetDate) === salaries.periodOf(date) && !(ownMonth(t.id) in data.config); });
  const shut = t => salaries.periodOf(t.budgetDate).closed;
  return { list: found.filter(t => !shut(t)).map(t => ({ t, from: salaries.periodOf(t.budgetDate), to: salaries.nextOf(dayOf(t)) })).sort((a, b) => dayOf(b.t).localeCompare(dayOf(a.t))), closed: found.filter(shut).length };
}
/** Recuerda que ese sueldo se deja a propósito en su mes. */
export const keepInMonth = ({ data }, id) => ownMonth(id) in data.config ? [] : [change('Config', { id: newId(), key: ownMonth(id), value: '1' })];
/** Los marcados pasan al mes siguiente, sin cambiar la fecha del banco. Los demás se quedan y no se vuelven a proponer. ids: los que se enseñaron. */
export function settleStrays(model, ids, chosen) {
  return strays(model).list.filter(x => ids.includes(x.t.id)).flatMap(({ t, to }) => chosen.has(t.id) ? [change('Transactions', { ...t, budgetDate: to.from })] : keepInMonth(model, t.id));
}
