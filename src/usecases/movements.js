// Anotar, editar y borrar movimientos. Devuelven listas de cambios para DataProvider.commit().
import { notedDone } from './noted.js';
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { periodOf } from '../domain/periods.js';
import { formatDate } from '../domain/dates.js';
import { ACCOUNT_ORDER } from '../domain/accounts.js';
import { isOff } from '../domain/aside.js';
import { assertActive, assertSpends } from './misplaced.js';
import { readySplit, setParts } from './split.js';
import { forgetTrip } from './trips.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record });
const remove = (table, { id, version }) => ({ table, op: 'delete', record: { id, version } });

/** Un periodo cerrado no admite cambios: hay que usar el abierto o reabrirlo con un motivo. */
export function assertOpen(model, date) { const p = periodOf(model.periods, date); if (p?.closed) throw new AppError(`${p.name} ya está cerrado. Asigna el movimiento a otro mes o reábrelo en Informes.`); }
function assertAccount(model, accountId, bankDate) {
  const a = model.data.accounts.find(x => x.id === accountId); if (!a) throw new AppError('Elige una cuenta.', { at: 'accountId' }); assertActive(model, accountId);
  if (bankDate && bankDate < a.openingDate) throw new AppError(`«${a.name}» empieza el ${formatDate(a.openingDate)}. Lo anterior ya está en su saldo inicial.`);
}
/** Fecha presupuestaria para que un movimiento cuente en el periodo elegido, conservando la fecha del banco. */
export const budgetDateFor = (date, period) => date < period.from ? period.from : date > period.to ? period.to : date;

/** Un movimiento o, si es un traspaso, sus dos partes. */
const sidesOf = ({ data }, t) => t.transferId ? data.transactions.filter(x => x.transferId === t.transferId) : [t];
/** input: { id?, version?, type, amount (céntimos, positivo), refund, accountId, toAccountId, date, posted, budgetDate, description, categoryId, merchant, notes, reserveId, incomeRuleId, recurringExpenseId, expectedDate, parts: [{ key, categoryId, amount }] si se divide } */
export function saveMovement(model, input) {
  const { data, today } = model, old = input.id ? data.transactions.find(t => t.id === input.id) : null;
  if (!(input.amount > 0)) throw new AppError('Escribe un importe mayor que cero, por ejemplo 25,00.');
  if (input.posted && input.date > today) throw new AppError('Un movimiento ya hecho no puede tener fecha futura. Desmarca «Ya está hecho» si es un previsto.');
  if (old) { assertOpen(model, old.budgetDate); sidesOf(model, old).forEach(t => assertActive(model, t.accountId)); } assertOpen(model, input.budgetDate); assertAccount(model, input.accountId, input.posted && input.date); if (input.type === 'expense') assertSpends(model, input.accountId);
  const common = { bankDate: input.posted ? input.date : null, budgetDate: input.budgetDate, expectedDate: input.expectedDate || (input.posted ? old?.expectedDate ?? null : input.date), status: input.posted ? 'posted' : 'pending', notes: input.notes || null };
  if (input.type === 'transfer') {
    if (input.accountId === input.toAccountId) throw new AppError('Elige dos cuentas distintas.'); assertAccount(model, input.toAccountId, input.posted && input.date);
    const pair = old ? data.transactions.filter(t => t.transferId === old.transferId) : [], transferId = old?.transferId ?? newId(), out = pair.find(t => t.amount < 0), into = pair.find(t => t.amount > 0);
    pair.forEach(t => assertOpen(model, t.budgetDate));
    // Cada parte puede tener su fecha y su texto del banco: solo cambia lo que se ha cambiado en el formulario.
    const shown = { ...common, description: input.description || 'Transferencia propia' }, own = prev => Object.fromEntries(Object.entries(shown).map(([k, v]) => [k, prev && v === (old[k] ?? null) ? prev[k] : v]));
    const leg = (prev, accountId, amount) => change('Transactions', { ...(prev ?? { id: newId() }), ...own(prev), type: 'transfer', transferId, accountId, amount, categoryId: null });
    return [leg(out, input.accountId, -input.amount), leg(into, input.toAccountId, input.amount)];
  }
  const id = input.id ?? newId(), amount = input.type === 'income' || input.refund ? input.amount : -input.amount;
  const { categoryId, parts } = readySplit(input.amount, input.categoryId || null, input.type === 'expense' ? input.parts ?? [] : []);
  const tx = { ...(old ?? {}), id, ...common, type: input.type, accountId: input.accountId, amount, description: input.description, categoryId, merchant: input.merchant || null, incomeRuleId: input.incomeRuleId ?? old?.incomeRuleId ?? null, recurringExpenseId: input.recurringExpenseId ?? old?.recurringExpenseId ?? null };
  const changes = [change('Transactions', tx), ...(input.parts || input.type !== 'expense' ? setParts(model, id, parts) : [])], use = data.reserveMovements.find(m => m.kind === 'use' && m.transactionId === id);
  const reserveId = input.type === 'expense' && !input.refund ? input.reserveId || null : null;
  if (reserveId) {
    const inside = reserveBalance(model, reserveId, id), covered = Math.min(input.amount, inside);
    if (covered <= 0) throw new AppError('Esa reserva está vacía.');
    changes.push(change('ReserveMovements', { ...(use ?? { id: newId() }), reserveId, date: input.budgetDate, amount: covered, kind: 'use', source: 'period', transactionId: id }));
  } else if (use) changes.push(remove('ReserveMovements', use));
  return changes;
}
/** Dinero de una reserva sin contar lo que ya va a pagar otros gastos. */
export function reserveBalance({ counted }, reserveId, exceptTransaction) { return counted.reserveMovements.filter(m => m.reserveId === reserveId && !(m.transactionId && m.transactionId === exceptTransaction)).reduce((a, m) => a + (m.kind === 'contribution' ? m.amount : -m.amount), 0); }

export function deleteMovement(model, id) {
  const t = model.data.transactions.find(x => x.id === id); if (!t) throw new AppError('Ese movimiento ya no existe.'); assertOpen(model, t.budgetDate);
  const group = sidesOf(model, t); group.forEach(x => assertActive(model, x.accountId));
  return [...model.data.reserveMovements.filter(m => m.transactionId === id).map(m => remove('ReserveMovements', m)), ...group.map(x => remove('Transactions', x)), ...setParts(model, id, []), ...forgetTrip(model, id), ...notedDone(model, group.map(x => x.id))];
}
/** «Esta vez no»: la ocurrencia deja de estar prevista. */
export const skipOccurrence = o => [{ table: 'Transactions', op: 'discard', record: { accountId: o.accountId, budgetDate: o.budgetDate, expectedDate: o.expectedDate, description: o.description, amount: o.amount, type: o.type, status: 'planned', categoryId: o.categoryId, incomeRuleId: o.incomeRuleId ?? null, recurringExpenseId: o.recurringExpenseId ?? null } }];

/** Compara con el saldo real del banco y anota la diferencia como ajuste: ni ingreso ni gasto. */
export function checkBalance(model, accountId, real) {
  const a = model.accounts.find(x => x.id === accountId), diff = real - a.balance; assertOpen(model, model.today); assertAccount(model, accountId, model.today);
  return { diff, changes: [{ table: 'BalanceChecks', op: 'create', record: { accountId, date: model.today, balance: real } }, ...(diff ? [{ table: 'Transactions', op: 'create', record: { accountId, bankDate: model.today, budgetDate: model.today, description: a.type === 'investment' ? 'Cambio de valor de las inversiones' : 'Ajuste al saldo real', amount: diff, type: 'adjustment', status: 'posted' } }] : [])] };
}
/** Guarda en qué orden se ven las cuentas. Es el mismo para toda la familia. */
export function orderAccounts({ data }, ids) {
  const value = ids.join(','), old = data.configRows.find(r => r.key === ACCOUNT_ORDER); if (value.length > 1000) throw new AppError('Hay demasiadas cuentas para guardar su orden.');
  return old?.value === value ? [] : [change('Config', { ...(old ?? { id: newId(), key: ACCOUNT_ORDER }), value })];
}
export function saveAccount(model, record) {
  const old = record.version ? model.data.accounts.find(a => a.id === record.id) : null, moved = !old || old.openingBalance !== record.openingBalance || old.openingDate !== record.openingDate;
  // Lo de una cuenta desactivada no cuenta en ningún mes, tampoco en los cerrados.
  const closed = !isOff(record) && model.data.stored.some(p => p.status === 'closed' && p.endDate >= (old && old.openingDate < record.openingDate ? old.openingDate : record.openingDate));
  if (moved && closed) throw new AppError('El saldo inicial afectaría a un mes ya cerrado. Usa una fecha posterior al último cierre o «Ajustar saldo».');
  const first = model.data.transactions.filter(t => t.accountId === record.id && t.bankDate).map(t => t.bankDate).sort()[0];
  if (first && record.openingDate > first) throw new AppError(`La cuenta tiene movimientos desde el ${formatDate(first)}. El saldo inicial no puede ser posterior.`);
  return [change('Accounts', record)];
}
