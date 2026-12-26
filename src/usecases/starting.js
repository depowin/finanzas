// Empezar una cuenta antes de lo que se indicó, para traer su historial. Calcula qué saldo tenía aquel día; no guarda nada.
import { newId } from '../data/schema.js';
import { addDays, addMonths } from '../domain/dates.js';
import { buildModel } from '../domain/model.js';
import { checkStatement } from '../import/statement.js';
import { saveAccount } from './movements.js';

const monthOf = iso => addMonths(iso, 0, 1), before = iso => addDays(iso, -1);
/** Primer día posible: ni antes del mes en que empieza el extracto ni dentro de un mes cerrado. */
export function earliestStart(model, statement) {
  const closed = model.data.stored.filter(p => p.status === 'closed').map(p => p.endDate).sort().at(-1), from = monthOf(statement.from); return closed && closed >= from ? addDays(closed, 1) : from;
}
/** Días que se ofrecen: principio del mes y del año en que empieza la cuenta y principio del extracto. */
export function startChoices(model, account, statement) {
  const min = earliestStart(model, statement), month = monthOf(before(account.openingDate)), year = `${month.slice(0, 4)}-01-01`;
  return { min, max: before(account.openingDate), dates: [['month', month], ['year', year], ['file', statement.from]].filter(([, d], i, all) => d >= min && d < account.openingDate && all.findIndex(x => x[1] === d) === i) };
}
/** El modelo como si esas cuentas empezaran ese día. Sirve para comparar el extracto; los saldos se calculan después. */
export function startingAt(model, ids, date) {
  return buildModel({ ...model.data, accounts: model.data.accounts.map(a => ids.includes(a.id) && a.openingDate > date ? { ...a, openingDate: date } : a) }, model.today);
}
const posted = (changes, id, until) => changes.reduce((n, { table, record: r }) => n + (table === 'Transactions' && r.accountId === id && r.status === 'posted' && r.bankDate < until ? r.amount : 0), 0);

/**
 * Saldos iniciales nuevos. made: movimientos que se guardarían. typed: lo que ha escrito la persona, { cash, worth } en céntimos o null.
 * - Si el extracto trae saldo y cuadra, manda el del banco. Si no, se parte del saldo que ya tenía la cuenta y se descuentan los movimientos.
 * - Un saldo inicial de 0 se toma como «sin rellenar»: la cuenta empieza en 0 y crece con los movimientos, salvo que el archivo diga cuánto tiene ahora.
 * - En la inversión, lo que no explican las compras y ventas es lo que ha subido o bajado, y se anota como ajuste el día en que empezaba.
 */
export function beginAt(model, statement, made, { date, accountId, investmentId, typed = {} }) {
  const find = id => model.data.accounts.find(a => a.id === id), account = find(accountId), invest = find(investmentId), check = checkStatement(statement);
  const known = check.ok ? statement.opening + statement.rows.reduce((n, r) => n + (!r.skip && r.date < date ? r.amount : 0), 0) : null;
  const cash = { account, exact: known !== null, opening: typed.cash ?? known ?? (account.openingBalance ? account.openingBalance - posted(made, accountId, account.openingDate) : statement.opening === null && statement.closing !== null ? statement.closing - statement.rows.reduce((n, r) => n + (!r.skip && r.date >= date && r.date <= statement.to ? r.amount : 0), 0) : 0) }, changes = saveAccount(model, { ...account, openingDate: date, openingBalance: cash.opening });
  // Si el archivo no trae compras ni ventas de antes, la de inversión se queda como está: con otra fecha, las que llegaran después en otro archivo se sumarían a un valor que ya las incluye.
  const trades = made.some(({ table, record: r }) => table === 'Transactions' && r.accountId === investmentId && r.bankDate < invest?.openingDate);
  if (!invest || invest.openingDate <= date || (!trades && typeof typed.worth !== 'number')) return { cash, worth: null, changes };
  const had = invest.openingBalance, bought = posted(made, investmentId, invest.openingDate), opening = typed.worth ?? (had && cash.opening ? Math.max(0, had - bought) : 0), gain = had ? had - bought - opening : 0, day = invest.openingDate < model.today ? invest.openingDate : model.today;
  changes.push(...saveAccount(model, { ...invest, openingDate: date, openingBalance: opening }));
  if (gain) changes.push({ table: 'Transactions', op: 'create', record: { id: newId(), accountId: investmentId, bankDate: day, budgetDate: day, description: 'Cambio de valor de las inversiones', amount: gain, type: 'adjustment', status: 'posted' } });
  return { cash, worth: { account: invest, opening, bought, gain }, changes };
}
const LISTS = { Accounts: 'accounts', Transactions: 'transactions', ReserveMovements: 'reserveMovements', IncomeRules: 'incomeRules', RecurringExpenses: 'recurringExpenses' };
/** Cómo quedaría todo si se guardaran esos cambios. */
export function modelAfter(model, changes) {
  const data = { ...model.data }; for (const [table, key] of Object.entries(LISTS)) { const all = new Map(data[key].map(r => [r.id, r])); for (const c of changes) if (c.table === table) all.set(c.record.id ?? newId(), c.record); data[key] = [...all.values()]; }
  return buildModel(data, model.today);
}
