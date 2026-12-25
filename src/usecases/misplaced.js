// Un gasto sale siempre de una cuenta del banco, nunca de una de inversión: ahí el dinero llega o sale como traspaso. Encuentra los que se guardaron en una y los pasa a la que diga la persona.
import { AppError } from '../data/errors.js';
import { isOff } from '../domain/aside.js';
import { formatDate } from '../domain/dates.js';
import { periodOf } from '../domain/periods.js';

const change = (table, record) => ({ table, op: 'update', record }), NEAR = 3, near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= NEAR * 864e5;
export const canSpend = account => account?.type !== 'investment';
/** Una cuenta desactivada solo se consulta: no admite altas, cambios ni borrados. */
export function assertActive({ data }, accountId) { const a = data.accounts.find(x => x.id === accountId); if (isOff(a)) throw new AppError(`«${a.name}» está desactivada. Vuelve a activarla en Cuentas para usarla o cambiar lo que contiene.`, { at: 'accountId' }); }
/** Comprueba la cuenta de un gasto antes de guardarlo. */
export function assertSpends({ data }, accountId) { const a = data.accounts.find(x => x.id === accountId); if (!canSpend(a)) throw new AppError(`«${a.name}» es una cuenta de inversión. Elige la cuenta del banco de la que sale el gasto o, si es dinero invertido, «Entre cuentas».`, { at: 'accountId' }); }

/**
 * list: gastos de meses abiertos; twin es otro igual que ya está en una cuenta del banco, por si se guardó dos veces. rules: gastos fijos que siguen. closed: cuántos hay en meses cerrados, que no se tocan.
 * usual: la cuenta del banco de la que suele salir ese dinero, si se sabe por lo que se ha importado.
 */
export function misplaced({ counted: data, periods, today }) {
  const invest = new Set(data.accounts.filter(a => !canSpend(a)).map(a => a.id)), shut = t => periodOf(periods, t.budgetDate)?.closed, when = t => t.bankDate || t.expectedDate || t.budgetDate, all = data.transactions.filter(t => t.type === 'expense' && invest.has(t.accountId));
  const list = all.filter(t => !shut(t)).sort((a, b) => when(b).localeCompare(when(a))).map(t => ({ t, twin: data.transactions.find(x => x.type === 'expense' && x.amount === t.amount && !invest.has(x.accountId) && near(when(x), when(t))) ?? null }));
  const rules = data.recurringExpenses.filter(r => invest.has(r.accountId) && !(r.endDate && r.endDate < today)), from = new Set([...list.map(x => x.t.accountId), ...rules.map(r => r.accountId)]);
  const feeds = p => { try { return from.has(JSON.parse(p.settings || '{}').investmentId); } catch { return false; } };
  return { list, rules, closed: all.length - list.length, usual: data.importProfiles.find(feeds)?.accountId ?? null };
}
/** ids: los marcados, de movimientos o de gastos fijos. Conservan fecha, importe y categoría; cambia el saldo de las dos cuentas. */
export function moveExpenses(model, ids, accountId) {
  const { data } = model, account = data.accounts.find(a => a.id === accountId), chosen = new Set(ids); if (!account) throw new AppError('Elige la cuenta de la que salieron.', { at: 'accountId' }); assertActive(model, accountId); assertSpends(model, accountId);
  const { list, rules } = misplaced(model), moves = list.filter(x => chosen.has(x.t.id)).map(x => x.t), early = moves.find(t => t.bankDate && t.bankDate < account.openingDate);
  if (early) throw new AppError(`«${account.name}» empieza el ${formatDate(account.openingDate)} y «${early.description}» es del ${formatDate(early.bankDate)}. Elige otra cuenta o déjalo sin marcar.`, { at: 'accountId' });
  return [...moves.map(t => change('Transactions', { ...t, accountId })), ...rules.filter(r => chosen.has(r.id)).map(r => change('RecurringExpenses', { ...r, accountId }))];
}
