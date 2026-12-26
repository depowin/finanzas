// Dinero que pasa de una cuenta vuestra a otra: une el gasto y el ingreso que lo contaban por separado y permite volver a separarlos.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { periodOf } from '../domain/periods.js';
import { formatDate } from '../domain/dates.js';
import { formatMoney } from '../domain/money.js';
import { alike } from '../import/classify.js';
import { BETWEEN, days, MINIMUM, soundsLikeTransfer } from '../import/match.js';
import { offAccounts } from '../domain/aside.js';
import { assertOpen, saveMovement } from './movements.js';
import { assertActive, canSpend } from './misplaced.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record }), remove = (table, { id, version }) => ({ table, op: 'delete', record: { id, version } });
const FAR = 20, said = t => [t.description, t.merchant, t.notes].filter(Boolean).join(' '), money = t => t.type === 'income' || t.type === 'expense' || (t.type === 'adjustment' && Boolean(t.importBatchId));
const closed = (model, t) => Boolean(periodOf(model.periods, t.budgetDate)?.closed), free = t => t.status === 'posted' && !t.transferId && money(t), gap = (a, b) => Math.abs(days(a.bankDate, b.bankDate));
/** Marca de que dos movimientos no son el mismo dinero, para no volver a proponerlos. Va en la tabla Config. */
const apartKey = (a, b) => `separados:${[a.id, b.id].sort().join(':')}`;

/** Parejas de gasto e ingreso que parecen el mismo dinero en dos cuentas, si al menos una se usa: unirlas quita un gasto que no lo es. sure: además lo dice su texto; si una de las cuentas está desactivada, hace falta. later: las que están en meses cerrados. */
export function likelyPairs(model, people = []) {
  const { data } = model, reserved = new Set(data.reserveMovements.filter(m => m.kind === 'use').map(m => m.transactionId)), names = new Map(data.accounts.map(a => [a.id, a.name])), into = new Map(), found = [], off = offAccounts(data);
  const list = data.transactions.filter(t => free(t) && !reserved.has(t.id)); for (const t of list) if (t.amount > 0) into.set(t.amount, [...(into.get(t.amount) || []), t]);
  for (const out of list) for (const t of (out.amount < 0 && into.get(-out.amount)) || []) {
    if (t.accountId === out.accountId || (off.has(t.accountId) && off.has(out.accountId)) || (t.type === 'adjustment' && out.type === 'adjustment') || gap(out, t) > BETWEEN || apartKey(out, t) in data.config) continue;
    const sure = soundsLikeTransfer(said(out)) || soundsLikeTransfer(said(t)) || alike(said(out), said(t)) || alike(said(out), names.get(t.accountId)) || alike(said(t), names.get(out.accountId)) || people.some(n => alike(said(out), n) || alike(said(t), n));
    if (sure || (t.amount >= MINIMUM && !off.has(t.accountId) && !off.has(out.accountId))) found.push({ out, into: t, sure, score: gap(out, t) + (sure ? 0 : 10) });
  }
  // Cada movimiento va en una sola pareja: gana la más próxima.
  const used = new Set(), pairs = found.sort((a, b) => a.score - b.score).filter(p => !used.has(p.out.id) && !used.has(p.into.id) && used.add(p.out.id) && used.add(p.into.id)), shut = p => closed(model, p.out) || closed(model, p.into);
  const byDate = (a, b) => b.out.bankDate.localeCompare(a.out.bankDate); return { pairs: pairs.filter(p => !shut(p)).sort(byDate), later: pairs.filter(shut).length };
}
/** Movimientos de otras cuentas que pueden ser la otra parte de este, del más próximo al más lejano. */
export const otherSides = (model, t) => t.status !== 'posted' ? [] : model.data.transactions.filter(x => free(x) && x.accountId !== t.accountId && x.amount === -t.amount && gap(x, t) <= FAR && !closed(model, x)).sort((a, b) => gap(a, t) - gap(b, t)).slice(0, 8);

/** Quita la categoría y, si lo pagaba una reserva, le devuelve el dinero. Lo que venía de un gasto o ingreso fijo sigue contando como hecho. */
const asTransfer = ({ data }, t, transferId) => [change('Transactions', { ...t, type: 'transfer', transferId, categoryId: null, merchant: null }), ...data.reserveMovements.filter(m => m.kind === 'use' && m.transactionId === t.id).map(m => remove('ReserveMovements', m))];
function usable(model, t) { if (!t) throw new AppError('Ese movimiento ya no existe.'); if (t.transferId || !money(t)) throw new AppError(`«${t.description}» ya no es un gasto ni un ingreso.`); assertOpen(model, t.budgetDate); }

/** Une dos movimientos ya anotados. Cada uno conserva su cuenta, su fecha y su importe: los saldos no cambian. */
export function joinPair(model, a, b) {
  usable(model, a); usable(model, b); if (a.accountId === b.accountId) throw new AppError('Los dos movimientos son de la misma cuenta.');
  if (a.amount !== -b.amount) throw new AppError(`Los importes no coinciden: ${formatMoney(a.amount)} y ${formatMoney(b.amount)}.`);
  const transferId = newId(); return [...asTransfer(model, a, transferId), ...asTransfer(model, b, transferId)];
}
/** ¿Qué pasa si la otra parte no está anotada? 'add': se anota también allí. 'before': esa cuenta empezó después y su saldo inicial ya cuenta con ese dinero. */
export const missingSide = (t, account) => t.bankDate && account.openingDate > t.bankDate ? 'before' : 'add';
export function moveBetween(model, t, accountId) {
  usable(model, t); const account = model.data.accounts.find(a => a.id === accountId); if (!account || accountId === t.accountId) throw new AppError('Elige la otra cuenta.', { at: 'other' }); [t.accountId, accountId].forEach(id => assertActive(model, id));
  if (missingSide(t, account) === 'before') {
    if (!t.importBatchId) throw new AppError(`«${account.name}» empieza el ${formatDate(account.openingDate)}. Lo anterior ya está en su saldo inicial.`, { at: 'other' });
    const [first, ...rest] = asTransfer(model, t, null); return [{ ...first, record: { ...first.record, type: 'adjustment' } }, ...rest];
  }
  const transferId = newId(), { bankDate, budgetDate, expectedDate, status, description } = t;
  return [...asTransfer(model, t, transferId), change('Transactions', { id: newId(), accountId, bankDate, budgetDate, expectedDate, status, description, amount: -t.amount, type: 'transfer', transferId })];
}

/** Lo que era un movimiento antes de unirse: su último registro como gasto o ingreso. Si llegó del banco ya unido, por su signo. null: se anotó solo para completar la pareja. */
function before(provider, t) {
  const last = provider.rows.Transactions.filter(r => r.id === t.id && !r.deleted && r.version < t.version && (r.type === 'income' || r.type === 'expense')).sort((a, b) => a.version - b.version).at(-1);
  if (!last && !t.importBatchId) return null;
  return { ...t, transferId: null, type: last?.type ?? (t.amount < 0 ? 'expense' : 'income'), categoryId: last?.categoryId && provider.get('Categories', last.categoryId) ? last.categoryId : null, merchant: last?.merchant ?? null };
}
const legs = (model, t) => t.transferId ? model.data.transactions.filter(x => x.transferId === t.transferId) : [t];
/** ¿Se puede separar? No, si es una transferencia anotada a mano: esa se borra. */
export const canSplit = (provider, model, t) => (t.type === 'transfer' || t.type === 'adjustment') && legs(model, t).some(x => before(provider, x));
/** Vuelve a contar cada parte por su lado, con la categoría que tenía. */
export function splitTransfer(provider, model, t) {
  const list = legs(model, t); list.forEach(x => { assertOpen(model, x.budgetDate); assertActive(model, x.accountId); }); if (!canSplit(provider, model, t)) throw new AppError('Esa transferencia se anotó a mano. Puedes borrarla.');
  return [...list.map(x => leftAlone(provider, x)), ...(list.length === 2 && list.every(x => before(provider, x)) ? keepApart(model, ...list) : [])];
}
/** Una parte, cuando deja de tener la otra: vuelve a ser lo que era o, si solo completaba la pareja, se borra. */
export const leftAlone = (provider, t) => { const was = before(provider, t); return was ? change('Transactions', was) : remove('Transactions', t); };
/**
 * En qué quedaría un movimiento entre cuentas si en realidad era un gasto o un ingreso. keep: la parte que se conserva, la que vino del banco o ya fue un gasto o ingreso; drop: la que solo completaba la pareja. was: lo que era antes.
 * accountId: la cuenta que se propone, nunca una de inversión para un gasto. null: no puede ser de ese tipo o las dos partes son movimientos de verdad, y entonces hay que separarlas.
 */
export function turnInto(provider, model, t, type) {
  if (t.type !== 'transfer' || !['income', 'expense'].includes(type)) return null;
  const list = legs(model, t), real = list.filter(x => before(provider, x)); if (real.length > 1) return null;
  const keep = real[0] ?? list.find(x => (x.amount > 0) === (type === 'income')) ?? list[0], drop = list.find(x => x !== keep) ?? null; if (type === 'income' && keep.amount < 0) return null;
  const fits = x => { const a = model.data.accounts.find(o => o.id === x?.accountId); return a?.status === 'active' && (type === 'income' || canSpend(a)); };
  return { keep, drop, was: real.length ? before(provider, keep) : null, accountId: [keep, drop].find(fits)?.accountId ?? null, refund: type === 'expense' && keep.amount > 0 };
}
/** Pasa un movimiento entre cuentas a gasto o ingreso en un solo paso. input: como en saveMovement. El primer cambio es el movimiento que queda. */
export function turnTransfer(provider, model, t, input) {
  const turn = turnInto(provider, model, t, input.type); if (!turn) throw new AppError('Son dos movimientos distintos. Sepáralos antes y cambia después cada uno.');
  const { keep, drop } = turn, same = input.date === (t.bankDate ?? t.expectedDate); if (drop) assertOpen(model, drop.budgetDate);
  // Lo que no se ha tocado en el formulario conserva la fecha y el texto que esa parte tenía del banco.
  const own = { date: same ? keep.bankDate ?? keep.expectedDate : input.date, budgetDate: same && input.budgetDate === t.budgetDate ? keep.budgetDate : input.budgetDate, description: input.description === t.description ? keep.description : input.description };
  const [first, ...rest] = saveMovement(model, { ...input, ...own, id: keep.id }); return [{ ...first, record: { ...first.record, transferId: null } }, ...rest, ...(drop ? [remove('Transactions', drop)] : [])];
}
/** Recuerda que esos dos no son el mismo dinero. */
export const keepApart = ({ data }, a, b) => apartKey(a, b) in data.config ? [] : [change('Config', { id: newId(), key: apartKey(a, b), value: '1' })];

/** Lo decidido al revisar las parejas: une las marcadas y no vuelve a proponer las demás. pairs: [[id, id]]. */
export function settlePairs(model, pairs, chosen) {
  const get = id => model.data.transactions.find(t => t.id === id);
  return pairs.flatMap(([x, y]) => { const a = get(x), b = get(y); return chosen.has(`${x}:${y}`) ? joinPair(model, a, b) : a && b ? keepApart(model, a, b) : []; });
}
