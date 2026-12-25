// Sueldos de final de mes: configurar la regla, revisar los ya guardados y rescatar el que quedó dentro del saldo inicial. Devuelven cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { addDays, formatDate } from '../domain/dates.js';
import { DAYS, ownMonth, SALARIES } from '../domain/salaries.js';
import { budgetDateFor, saveAccount } from './movements.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record }), dayOf = t => t.bankDate || t.expectedDate;
const setting = ({ data }, key, value) => { const old = data.configRows.find(r => r.key === key); return old?.value === value ? [] : [change('Config', { ...(old ?? { id: newId(), key }), value })]; };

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
export function strays({ data, salaries }) {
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

/** Marca de que no hace falta el sueldo con el que empezó ese mes. */
const enough = p => `sin-sueldo:${p.from}`, NEAR = 5;
/**
 * El primer mes: su sueldo entró antes de que empezara la cuenta, así que está dentro del saldo inicial y no cuenta como ingreso.
 * Solo se propone si las cuentas empiezan con el mes, o unos días antes cuando ya se ha rescatado otro sueldo. Si empiezan más tarde, parte de ese dinero ya se había gastado y hay que traer antes el historial.
 */
export function firstSalary({ data, salaries, periods, current }) {
  const period = periods[current], began = id => { const a = data.accounts.find(x => x.id === id); return a && a.openingDate >= addDays(period.from, -salaries.days) && a.openingDate <= addDays(period.from, NEAR); };
  if (!salaries.days || period.closed || enough(period) in data.config) return null;
  const pays = data.incomeRules.filter(r => !r.endDate && began(r.accountId) && salaries.is({ type: 'income', categoryId: r.categoryId, description: r.name })), other = data.transactions.filter(t => salaries.is(t) && began(t.accountId)), counted = data.transactions.filter(t => salaries.is(t) && t.budgetDate >= period.from && t.budgetDate <= period.to).length;
  if (counted >= Math.max(1, pays.length) || !(pays.length || other.length)) return null;
  const rule = pays[Math.min(counted, pays.length - 1)], accountId = rule?.accountId ?? other[0].accountId;
  return { period, accountId, name: rule?.name ?? other[0].description, categoryId: rule?.categoryId ?? other[0].categoryId, date: addDays(period.from, -1), from: addDays(period.from, -salaries.days) };
}
/** Saca ese sueldo del saldo inicial y lo anota como ingreso del mes. La cuenta pasa a empezar ese día, si empezaba después; su saldo de hoy no cambia. */
export function addFirstSalary(model, { amount, date, accountId, description, categoryId }) {
  const period = model.periods[model.current], account = model.data.accounts.find(a => a.id === accountId), from = addDays(period.from, -usualDays(model));
  if (!(amount > 0)) throw new AppError('Escribe un importe mayor que cero, por ejemplo 1500,00.', { at: 'amount' }); if (!account) throw new AppError('Elige una cuenta.', { at: 'accountId' });
  if (date >= account.openingDate && date >= period.from) throw new AppError(`«${account.name}» empieza el ${formatDate(account.openingDate)}. Si el sueldo entró después, anótalo con «Añadir».`, { at: 'date' });
  if (date < from) throw new AppError(`Escribe un día desde el ${formatDate(from)}.`, { at: 'date' });
  return [...saveAccount(model, { ...account, openingDate: date < account.openingDate ? date : account.openingDate, openingBalance: account.openingBalance - amount }), change('Transactions', { id: newId(), accountId, bankDate: date, budgetDate: budgetDateFor(date, period), description, merchant: null, notes: 'Estaba dentro del saldo inicial de la cuenta', amount, type: 'income', status: 'posted', categoryId: categoryId ?? null })];
}
export const noFirstSalary = model => setting(model, enough(model.periods[model.current]), '1');
