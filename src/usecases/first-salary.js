// El sueldo con el que empezó el mes actual, cuando no figura como ingreso. Primero se busca entre lo guardado; solo si no está se saca del saldo inicial. Devuelven cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { isOff } from '../domain/aside.js';
import { addDays, formatDate } from '../domain/dates.js';
import { formatMoney } from '../domain/money.js';
import { categoryTree } from '../domain/categories.js';
import { budgetDateFor, saveAccount } from './movements.js';
import { recategorize } from './categories.js';
import { samePayee, unsorted } from './sorting.js';
import { dayOf, setting, usualDays } from './salaries.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record });
/** Marca de que no hace falta el sueldo con el que empezó ese mes. */
const enough = p => `sin-sueldo:${p.from}`, NEAR = 5, MOST = 6;
/** Primer día en que pudo entrar ese sueldo. */
const since = (model, period) => addDays(period.from, -usualDays(model));

/**
 * Ingresos ya guardados que entraron en esos días y no figuran como sueldo, los mayores primero.
 * closed: cuántos hay en un mes cerrado, que no se tocan.
 */
function unnoticed(model, period) {
  const { counted: data, salaries } = model, from = since(model, period), to = addDays(period.from, NEAR - 1), found = data.transactions.filter(t => { const day = t.bankDate; return t.type === 'income' && t.amount > 0 && day >= from && day <= to && !salaries.is(t); });
  const shut = t => salaries.periodOf(t.budgetDate)?.closed;
  return { found: found.filter(t => !shut(t)).sort((a, b) => b.amount - a.amount || dayOf(b).localeCompare(dayOf(a))).slice(0, MOST), closed: found.filter(shut).length };
}
/**
 * Qué falta para que el mes tenga el sueldo con el que empezó, o null si no falta nada.
 * found: movimientos guardados que pueden serlo. write: ninguno lo es y puede estar dentro del saldo inicial de una cuenta, así que cabe anotarlo.
 * Solo cabe si las cuentas empiezan con el mes, o unos días antes cuando ya se ha rescatado otro sueldo. Si empiezan más tarde, parte de ese dinero ya se había gastado y hay que traer antes el historial.
 */
export function firstSalary(model) {
  const { data, salaries, periods, current } = model, period = periods[current], began = id => { const a = data.accounts.find(x => x.id === id); return a && !isOff(a) && a.openingDate >= since(model, period) && a.openingDate <= addDays(period.from, NEAR); };
  if (!salaries.days || period.closed || enough(period) in data.config) return null;
  const known = data.transactions.filter(t => salaries.is(t)), pays = data.incomeRules.filter(r => !r.endDate && salaries.is({ type: 'income', categoryId: r.categoryId, description: r.name })); if (!known.length && !pays.length) return null;
  // Un sueldo de esos días que alguien dejó en su mes, o que está en un mes cerrado, también está ya anotado.
  const counted = known.filter(t => t.budgetDate >= period.from && t.budgetDate <= period.to || dayOf(t) >= since(model, period) && dayOf(t) < period.from).length; if (counted >= Math.max(1, pays.length)) return null;
  const { found, closed } = unnoticed(model, period), rule = pays.filter(r => began(r.accountId))[counted] ?? pays.findLast(r => began(r.accountId)), other = known.find(t => began(t.accountId)), write = Boolean(rule || other) && counted < Math.max(1, pays.filter(r => began(r.accountId)).length);
  if (!write && !found.some(t => !t.categoryId)) return null;
  const like = rule ?? other ?? pays[0] ?? known[0];
  return { period, found, closed, write, accountId: like.accountId, name: rule?.name ?? like.description ?? like.name, categoryId: like.categoryId ?? null, date: addDays(period.from, -1), from: since(model, period), later: known.filter(t => dayOf(t) >= period.from && t.budgetDate > period.to) };
}
/** Categorías entre las que elegir la del sueldo; la primera de la lista es la principal. */
export const salaryCategories = ({ data, salaries }) => categoryTree(data.categories).list('income').filter(c => salaries.ids.has(c.id));
/** Otros movimientos sin categoría de quien pagó ese ingreso. */
export const alike = (model, t) => t.categoryId ? [] : unsorted(model).filter(x => x.id !== t.id && samePayee(x, t));
/**
 * Los elegidos son sueldos y cuentan para el mes. picked: Map de identificador a categoría, vacía si no hay ninguna de sueldo.
 * No cambia la fecha del banco. Lo que falte por clasificar de quien los pagó recibe la misma categoría.
 */
export function chooseFirstSalary(model, picked) {
  const { data, periods, current, salaries } = model, period = periods[current], done = new Set(picked.keys()); if (!done.size) throw new AppError('Elige qué ingreso fue el sueldo.');
  const chosen = [...picked].map(([id, categoryId]) => { const t = data.transactions.find(x => x.id === id), day = dayOf(t); return { ...t, categoryId: categoryId || t.categoryId, budgetDate: t.budgetDate >= period.from && t.budgetDate <= period.to ? t.budgetDate : day > period.from ? day : period.from }; });
  const more = chosen.filter(t => t.categoryId).flatMap(t => alike(model, data.transactions.find(x => x.id === t.id)).filter(x => !done.has(x.id) && done.add(x.id)).flatMap(x => recategorize(model, [x], t.categoryId)));
  return [...chosen.map(t => change('Transactions', t)), ...more, ...(chosen.some(t => salaries.is(t)) ? [] : noFirstSalary(model))];
}
/** Saca ese sueldo del saldo inicial y lo anota como ingreso del mes. La cuenta pasa a empezar ese día, si empezaba después; su saldo de hoy no cambia. */
export function addFirstSalary(model, { amount, date, accountId, description, categoryId }) {
  const period = model.periods[model.current], account = model.data.accounts.find(a => a.id === accountId), from = since(model, period);
  if (!(amount > 0)) throw new AppError('Escribe un importe mayor que cero, por ejemplo 1500,00.', { at: 'amount' }); if (!account) throw new AppError('Elige una cuenta.', { at: 'accountId' });
  const twin = unnoticed(model, period).found.find(t => t.amount === amount); if (twin) throw new AppError(`Ya está guardado: «${twin.description}», ${formatMoney(amount)} del ${formatDate(twin.bankDate)}. Ponle la categoría de sueldo en vez de anotarlo otra vez.`, { at: 'amount' });
  if (date >= account.openingDate && date >= period.from) throw new AppError(`«${account.name}» empieza el ${formatDate(account.openingDate)}. Si el sueldo entró después, anótalo con «Añadir».`, { at: 'date' });
  if (date < from) throw new AppError(`Escribe un día desde el ${formatDate(from)}.`, { at: 'date' });
  return [...saveAccount(model, { ...account, openingDate: date < account.openingDate ? date : account.openingDate, openingBalance: account.openingBalance - amount }), change('Transactions', { id: newId(), accountId, bankDate: date, budgetDate: budgetDateFor(date, period), description, merchant: null, notes: 'Estaba dentro del saldo inicial de la cuenta', amount, type: 'income', status: 'posted', categoryId: categoryId ?? null })];
}
export const noFirstSalary = model => setting(model, enough(model.periods[model.current]), '1');
