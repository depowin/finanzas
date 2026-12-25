// Guardar o deshacer una importación. Como los demás casos de uso, devuelve cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { formatDate } from '../domain/dates.js';
import { periodOf } from '../domain/periods.js';
import { plain } from '../import/values.js';
import { realPayee } from '../import/classify.js';
import { budgetDateFor, reserveBalance } from './movements.js';
import { follow } from './salaries.js';
import { leftAlone } from './transfers.js';
import { assertSpends } from './misplaced.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record }), cut = (t, n) => t ? t.slice(0, n) : null;

/**
 * Fecha con la que contará una fila de la revisión. Un previsto que se paga unos días antes o después sigue contando para su mes, y un sueldo de final de mes, para el siguiente.
 * Si su mes está cerrado, cuenta para el primero abierto. En una cuenta desactivada, cada una queda en su día.
 */
export function countsOn(model, { row, state, target, what, before, aside }) {
  if (aside) return row.date;
  const periods = [...model.periods, model.next], { date } = row, planned = state === 'expected' || (state === 'join' && target.status !== 'posted'), income = state === 'new' && !before && row.amount > 0 && !['r', 't'].includes(what[0]);
  const wanted = planned ? target.budgetDate : income ? model.salaries.dateFor({ type: 'income', categoryId: what.slice(2) || null, description: realPayee(row) }, date) : date, own = periodOf(periods, date), p = periodOf(periods, wanted);
  return p && p !== own && !p.closed ? budgetDateFor(date, p) : own && !own.closed ? date : budgetDateFor(date, periods.find(x => !x.closed && x.from > date));
}

/** plan: resultado de planImport. profile: { id?, version?, name, accountId, format, settings } o null. begin: cambios para que las cuentas empiecen antes. */
export function importChanges(model, plan, { fileName = '', profile = null, begin = [] } = {}) {
  const { account, statement } = plan, rows = plan.rows.filter(r => r.on && ['new', 'fill', 'join', 'expected', 'pair'].includes(r.state)), batchId = newId(), left = new Map(), changes = [...begin];
  if (!rows.length) throw new AppError('No hay ningún movimiento marcado para guardar.');
  const saved = profile && { id: newId(), ...profile, settings: JSON.stringify(profile.settings) };
  if (saved && !(saved.version && model.data.importProfiles?.some(p => p.id === saved.id && p.settings === saved.settings && p.accountId === saved.accountId))) changes.push(change('ImportProfiles', saved));
  changes.push(change('ImportBatches', { id: batchId, profileId: saved?.id ?? null, fileName: cut(fileName, 200), importedAt: model.today, accepted: rows.length, rejected: plan.rows.filter(r => r.state === 'new' && !r.on).length }));
  for (const r of rows) {
    const { row, state, target: t, what, before, alone } = r, budgetDate = countsOn(model, r), [mode, ref] = [what[0], what.slice(2) || null], name = realPayee(row), base = { bankDate: row.date, status: 'posted', amount: row.amount, importBatchId: batchId }, category = ['c', 'r'].includes(mode) ? ref : null;
    const fresh = { ...base, accountId: account.id, budgetDate, description: cut(name, 300) || 'Movimiento', merchant: cut(name, 120), notes: cut(row.text, 300) };
    if (state === 'fill') changes.push(change('Transactions', follow(model, t, { ...t, categoryId: category })));
    else if (state === 'join') {
      changes.push(change('Transactions', { ...t, ...base, budgetDate: t.status === 'posted' ? t.budgetDate : budgetDate, ...(t.type === 'transfer' ? {} : { categoryId: t.categoryId ?? category, merchant: t.merchant ?? cut(name, 120), notes: t.notes ?? cut(row.text, 300) }) }));
      const use = model.data.reserveMovements.find(m => m.kind === 'use' && m.transactionId === t.id); if (use && use.amount > Math.abs(row.amount)) changes.push(change('ReserveMovements', { ...use, amount: Math.abs(row.amount) }));
    } else if (state === 'expected') {
      const id = newId(); changes.push(change('Transactions', { ...fresh, id, expectedDate: t.expectedDate, type: t.type, description: t.description, categoryId: t.categoryId ?? category, incomeRuleId: t.incomeRuleId ?? null, recurringExpenseId: t.recurringExpenseId ?? null }));
      if (t.reserveId) { const inside = left.get(t.reserveId) ?? reserveBalance(model, t.reserveId), covered = Math.min(-row.amount, inside); if (covered > 0) { left.set(t.reserveId, inside - covered); changes.push(change('ReserveMovements', { id: newId(), reserveId: t.reserveId, date: budgetDate, amount: covered, kind: 'use', source: 'period', transactionId: id })); } }
    } else if (before || alone) changes.push(change('Transactions', { ...fresh, id: newId(), type: 'adjustment' }));
    else if (state === 'pair' || mode === 't') {
      const transferId = newId(), leg = { ...fresh, id: newId(), type: 'transfer', transferId, merchant: null }; changes.push(change('Transactions', leg));
      if (state === 'pair') changes.push(change('Transactions', { ...t, type: 'transfer', transferId, categoryId: null, merchant: null }));
      else changes.push(change('Transactions', { ...leg, id: newId(), accountId: ref, amount: -row.amount, importBatchId: null }));
    } else changes.push(change('Transactions', { ...fresh, id: newId(), type: mode === 'r' ? 'expense' : row.amount < 0 ? 'expense' : 'income', categoryId: category }));
  }
  if (changes.some(c => c.table === 'Transactions' && c.record.type === 'expense' && c.record.accountId === account.id)) assertSpends(model, account.id);
  const result = balanceAfter(model, account, changes, statement.to);
  if (statement.closing !== null && result === statement.closing) changes.push(change('BalanceChecks', { accountId: account.id, date: statement.to, balance: statement.closing }));
  const filled = rows.filter(r => r.state === 'fill').length; return { changes, batchId, count: rows.length - filled, filled };
}
/** Saldo que tendría la cuenta en una fecha si se guardaran esos cambios. */
export function balanceAfter(model, account, changes, date) {
  const all = new Map(model.data.transactions.map(t => [t.id, t])); for (const { table, record } of changes) if (table === 'Transactions') all.set(record.id, record);
  let total = account.openingBalance; for (const t of all.values()) if (t.accountId === account.id && t.status === 'posted' && t.bankDate <= date) total += t.amount; return total;
}

/** Deshace todo lo que se guardó con la importación: borra lo añadido y devuelve lo unido a como estaba. */
export function undoImport(provider, model, batchId) {
  const batch = provider.get('ImportBatches', batchId); if (!batch) throw new AppError('Esa importación ya no existe.');
  const changes = [{ table: 'ImportBatches', op: 'delete', record: { id: batch.id, version: batch.version } }], gone = new Set(), touch = t => { const p = model.sealed(t); if (p) throw new AppError(`${p.name} ya está cerrado. Reábrelo en Informes para deshacer esta importación.`); };
  for (const row of provider.rows.Transactions.filter(r => r.commitId === batch.commitId)) {
    const now = provider.get('Transactions', row.id); if (!now) continue; touch(now);
    if (row.version === 1) { gone.add(row.id); changes.push({ table: 'Transactions', op: 'delete', record: { id: row.id, version: now.version } }); }
    else { const before = provider.rows.Transactions.find(r => r.id === row.id && r.version === row.version - 1); touch(before); changes.push({ table: 'Transactions', op: 'update', record: { ...before, version: now.version } }); }
  }
  // Si lo que se deshace era una parte de un movimiento entre cuentas, la otra vuelve a ser lo que era.
  const after = new Map(changes.filter(c => c.table === 'Transactions').map(c => [c.record.id, c])), all = model.data.transactions.filter(t => t.transferId), stays = t => !after.has(t.id) || after.get(t.id).record.transferId === t.transferId;
  for (const t of all) if (!after.has(t.id) && all.some(x => x.transferId === t.transferId && x !== t && !stays(x))) { touch(t); const c = leftAlone(provider, t); if (c.op === 'delete') gone.add(t.id); changes.push(c); }
  for (const row of provider.rows.Accounts.filter(r => r.commitId === batch.commitId && r.version > 1)) {
    const now = provider.get('Accounts', row.id), before = provider.rows.Accounts.find(r => r.id === row.id && r.version === row.version - 1); if (!now || now.openingDate !== row.openingDate || now.openingBalance !== row.openingBalance) continue;
    if (model.data.transactions.some(t => t.accountId === row.id && t.bankDate && t.bankDate < before.openingDate && !gone.has(t.id))) throw new AppError(`«${now.name}» tiene otros movimientos anteriores al ${formatDate(before.openingDate)}. Deshaz antes las importaciones más recientes.`);
    changes.push({ table: 'Accounts', op: 'update', record: { ...now, openingDate: before.openingDate, openingBalance: before.openingBalance } });
  }
  for (const table of ['ReserveMovements', 'BalanceChecks']) for (const r of provider.list(table)) if (gone.has(r.transactionId) || provider.rows[table].some(x => x.id === r.id && x.version === 1 && x.commitId === batch.commitId)) changes.push({ table, op: 'delete', record: { id: r.id, version: r.version } });
  // Una cuenta que nació con la importación se va con ella, salvo que ya se use para algo más.
  for (const { id } of provider.rows.Accounts.filter(r => r.commitId === batch.commitId && r.version === 1)) {
    const account = provider.get('Accounts', id), leaving = new Set(changes.filter(c => c.op === 'delete').map(c => c.record.id)), stays = (table, test) => provider.list(table).filter(r => test(r) && !leaving.has(r.id)), mine = r => r.accountId === id, profiles = stays('ImportProfiles', mine);
    if (account && !['Transactions', 'IncomeRules', 'RecurringExpenses', 'BalanceChecks'].some(t => stays(t, mine).length) && !stays('ImportBatches', b => profiles.some(p => p.id === b.profileId)).length) changes.push(...profiles.map(p => ({ table: 'ImportProfiles', op: 'delete', record: { id: p.id, version: p.version } })), { table: 'Accounts', op: 'delete', record: { id, version: account.version } });
  }
  return changes;
}

/** Regla de la familia: si el texto del banco contiene algo, esta categoría. */
export function saveCategoryRule(model, record) {
  const find = plain(record.pattern); if (find.length < 3) throw new AppError('Escribe al menos tres letras del texto que pone el banco.');
  if (!record.categoryId) throw new AppError('Elige una categoría.');
  if (model.data.categoryRules.some(r => r.id !== record.id && plain(r.pattern) === find)) throw new AppError('Ya hay una regla para ese texto.');
  return [change('CategoryRules', record)];
}
