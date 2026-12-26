// Compara una cuenta con el saldo que dice su banco y busca qué puede explicar la diferencia. No cambia nada.
import { balances } from '../domain/ledger.js';
import { days } from '../import/match.js';
import { alike } from '../import/classify.js';

const TWIN = 3, SHOWN = 8, PAIRS = 300, at = (data, id, date) => balances({ accounts: data.accounts.filter(a => a.id === id), transactions: data.transactions.filter(t => t.accountId === id) }, date)[0].balance;
/** Último día en que el saldo comprobado con el banco sigue siendo el de la app, o null. */
export function checked({ data, today }, id, until = today) {
  return data.balanceChecks.filter(c => c.accountId === id && c.date <= until).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)).find((c, i, all) => all.findIndex(x => x.date === c.date) === i && at(data, id, c.date) === c.balance)?.date ?? null;
}
/**
 * real: saldo del banco al acabar ese día. likely: lo que devuelve likelyPairs.
 * Devuelve { balance, diff, since, found, exact }. diff: lo que sobra en la app. since: cuándo cuadraba; antes no se busca. found: [{ t, why, other }].
 * exact: 1 si cada uno de found explica solo toda la diferencia, 2 si la explican los dos juntos y 0 si son solo sospechosos.
 */
export function compare(model, id, date, real, likely) {
  const { data } = model, balance = at(data, id, date), diff = balance - real, since = checked(model, id, date), seen = new Set(), all = [], inside = d => d && d <= date && (!since || d > since);
  if (!diff) return { balance, diff, since, found: [], exact: 0 };
  // moves: cuánto cambiaría el saldo si se corrigiera. Cada movimiento sale una vez, con el motivo más claro.
  const add = (t, why, moves, other = null) => { if (!seen.has(t.id)) { seen.add(t.id); all.push({ t, why, moves, other }); } };
  const mine = data.transactions.filter(t => t.accountId === id), posted = mine.filter(t => t.status === 'posted' && inside(t.bankDate)), banked = mine.some(t => t.importBatchId), said = t => t.merchant || t.description;
  for (const p of likely.doubles) if (p.extra.accountId === id && inside(p.extra.bankDate)) { add(p.extra, 'double', -p.extra.amount); seen.add(p.real.id); }
  const same = new Map(); for (const t of posted) same.set(t.amount, [...(same.get(t.amount) ?? []), t]);
  // Dos compras iguales del mismo archivo son dos compras: solo se duda si llegaron por caminos distintos.
  for (const list of same.values()) for (const [i, t] of list.entries()) { const other = list.find((x, k) => k < i && x.importBatchId !== t.importBatchId && !seen.has(x.id) && Math.abs(days(x.bankDate, t.bankDate)) <= TWIN && alike(said(x), said(t))); if (other) { const [extra, stays] = other.importBatchId ? [t, other] : [other, t]; add(extra, 'twin', -extra.amount, stays); } }
  for (const t of posted) if (t.type === 'adjustment' && !t.importBatchId) add(t, 'adjust', -t.amount);
  if (banked) for (const t of posted) if (!t.importBatchId && t.type !== 'adjustment') add(t, t.type === 'transfer' ? 'added' : 'manual', -t.amount);
  for (const g of likely.groups) if (g.accountId !== id && (!g.to || g.to === id)) for (const t of g.list) if (inside(t.bankDate)) add(t, 'missing', -t.amount);
  for (const t of mine) if (t.status !== 'posted' && inside(t.expectedDate ?? t.budgetDate)) add(t, 'pending', t.amount);
  const newest = list => list.sort((a, b) => (b.t.bankDate ?? b.t.budgetDate).localeCompare(a.t.bankDate ?? a.t.budgetDate)), one = all.filter(x => x.moves === -diff); if (one.length) return { balance, diff, since, found: one.slice(0, SHOWN), exact: 1 };
  const few = all.slice(0, PAIRS), byMove = new Map(few.map(x => [x.moves, x])); for (const x of few) { const y = byMove.get(-diff - x.moves); if (y && y !== x) return { balance, diff, since, found: [x, y], exact: 2 }; }
  // Los que irían en el sentido correcto, sin los que se pasan.
  return { balance, diff, since, found: newest(all.filter(x => Math.sign(x.moves) === -Math.sign(diff) && Math.abs(x.moves) <= Math.abs(diff))).slice(0, SHOWN), exact: 0 };
}
