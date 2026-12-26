// Dinero que pasa de una cuenta vuestra a otra: une el gasto y el ingreso que lo contaban por separado y permite volver a separarlos.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { periodOf } from '../domain/periods.js';
import { formatDate } from '../domain/dates.js';
import { formatMoney } from '../domain/money.js';
import { alike } from '../import/classify.js';
import { BETWEEN, days, MINIMUM, soundsLikeTransfer } from '../import/match.js';
import { isPerson, ownBook, ownKey, saysOwn } from '../import/own.js';
import { offAccounts } from '../domain/aside.js';
import { assertOpen, saveMovement } from './movements.js';
import { assertActive, canSpend } from './misplaced.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record }), remove = (table, { id, version }) => ({ table, op: 'delete', record: { id, version } });
/** Días entre una parte y la otra: al buscarla a mano, si el texto dice que es un traspaso y si la app ya había añadido una parte. */
const FAR = 20, SURE = 7, DOUBLE = 10, said = t => [t.description, t.merchant, t.notes].filter(Boolean).join(' '), money = t => t.type === 'income' || t.type === 'expense' || (t.type === 'adjustment' && Boolean(t.importBatchId));
const closed = (model, t) => Boolean(periodOf(model.periods, t.budgetDate)?.closed), free = t => t.status === 'posted' && !t.transferId && money(t), gap = (a, b) => Math.abs(days(a.bankDate, b.bankDate));
/** Marca de que dos movimientos no son el mismo dinero. Va en la tabla Config. Con el valor '1' solo se dejaron sin marcar en una lista, y se preguntan una vez más; con SURELY, alguien dijo que no. */
const SURELY = '2';
const apartKey = (a, b) => `separados:${[a.id, b.id].sort().join(':')}`;

/** Grupo que la persona ha dicho que no es dinero entre cuentas. Va en la tabla Config, cuya clave admite 60 letras. */
const notOwn = key => `no-traspaso:${key}`.slice(0, 60);

/**
 * Dinero entre cuentas que ahora cuenta como gasto o ingreso, o dos veces. Un movimiento solo sale en un sitio.
 * pairs: gasto e ingreso que parecen el mismo dinero en dos cuentas, si al menos una se usa. sure: además lo dice su texto; si una de las cuentas está desactivada, hace falta.
 * doubles: { extra, real }, un traspaso al que la app le añadió la otra parte y ese mismo dinero traído del banco. Sobra extra. sure: casi el mismo día.
 * groups: los que no tienen la otra parte en la app, juntos por nombre, cuenta y sentido: { key, accountId, name, list, total, to }. to: la otra cuenta, si siempre ha sido la misma.
 *   places: las demás cuentas en uso, la más probable primero: { id, why, n }, con el motivo.
 * left: parejas que se dejaron sin unir otra vez. later: parejas en meses cerrados.
 */
export function likelyPairs(model, people = []) {
  const { data } = model, reserved = new Set(data.reserveMovements.filter(m => m.kind === 'use').map(m => m.transactionId)), names = new Map(data.accounts.map(a => [a.id, a.name])), into = new Map(), found = [], old = [], off = offAccounts(data), book = ownBook(data), who = t => t.merchant || t.description;
  const list = data.transactions.filter(t => free(t) && !reserved.has(t.id)), family = t => isPerson(who(t), people) || book.known(who(t)); for (const t of list) if (t.amount > 0) into.set(t.amount, [...(into.get(t.amount) || []), t]);
  for (const out of list) for (const t of (out.amount < 0 && into.get(-out.amount)) || []) {
    if (t.accountId === out.accountId || (off.has(t.accountId) && off.has(out.accountId)) || (t.type === 'adjustment' && out.type === 'adjustment') || gap(out, t) > SURE) continue;
    const sure = soundsLikeTransfer(said(out)) || soundsLikeTransfer(said(t)) || alike(said(out), said(t)) || alike(said(out), names.get(t.accountId)) || alike(said(t), names.get(out.accountId)) || people.some(n => alike(said(out), n) || alike(said(t), n)) || family(out) || family(t);
    if (sure || (gap(out, t) <= BETWEEN && t.amount >= MINIMUM && !off.has(t.accountId) && !off.has(out.accountId))) (!(apartKey(out, t) in data.config) ? found : data.config[apartKey(out, t)] === SURELY ? [] : old).push({ out, into: t, sure, score: gap(out, t) + (sure ? 0 : 20) });
  }
  // Lo que la app añadió en la otra cuenta para completar un traspaso, cuando el banco también lo trae.
  const real = new Map(); for (const t of list) if (t.importBatchId && !off.has(t.accountId)) { const key = `${t.accountId} ${t.amount}`; real.set(key, [...(real.get(key) || []), t]); }
  for (const extra of data.transactions) if (extra.type === 'transfer' && extra.transferId && !extra.importBatchId && extra.status === 'posted') for (const t of real.get(`${extra.accountId} ${extra.amount}`) || []) if (gap(extra, t) <= DOUBLE && !(apartKey(extra, t) in data.config)) found.push({ extra, real: t, sure: gap(extra, t) <= BETWEEN, score: gap(extra, t) + 8 });
  // Cada movimiento va en un solo sitio: gana lo más próximo.
  const used = new Set(), ids = p => p.extra ? [p.extra.id, p.real.id] : [p.out.id, p.into.id], shut = p => (p.extra ? [p.extra, p.real, ...legs(model, p.extra)] : [p.out, p.into]).some(t => closed(model, t));
  const best = all => all.sort((a, b) => a.score - b.score).filter(p => ids(p).every(id => !used.has(id)) && ids(p).every(id => used.add(id))), all = best(found), byDate = (a, b) => (b.out ?? b.real).bankDate.localeCompare((a.out ?? a.real).bankDate), open = all.filter(p => !shut(p)).sort(byDate);
  const groups = new Map(), left = best(old).filter(p => !shut(p)).sort(byDate); left.flatMap(ids).forEach(id => used.delete(id));
  // Sin la otra parte solo se mira lo que viene del banco: su texto dice quién es.
  for (const t of list) if (t.importBatchId && t.type !== 'adjustment' && !used.has(t.id) && !off.has(t.accountId) && !t.incomeRuleId && !t.recurringExpenseId && !closed(model, t) && (family(t) || saysOwn(said(t)))) {
    const key = ownKey(t.accountId, t.amount, who(t)) || `${t.accountId}:${t.amount < 0 ? '-' : '+'}:`, g = groups.get(key) ?? { key, accountId: t.accountId, name: who(t), list: [], total: 0 }; if (notOwn(key) in data.config) continue; g.list.push(t); g.total += t.amount; groups.set(key, g);
  }
  const usable = id => { const a = data.accounts.find(x => x.id === id); return a?.status === 'active' ? id : null; }, checked = (id, date) => data.balanceChecks.some(c => c.accountId === id && c.date >= date);
  // Si el saldo de la otra cuenta ya se comprobó con el banco después, añadirle algo lo descuadraría: no se propone.
  for (const g of groups.values()) { g.list.sort((a, b) => b.bankDate.localeCompare(a.bankDate)); g.name = who(g.list[0]); const to = usable(book.place(g.accountId, g.total, g.name)); g.to = to && !checked(to, g.list.at(-1).bankDate) ? to : null; g.places = placesFor(model, g, book, used); }
  return { pairs: open.filter(p => p.out), doubles: open.filter(p => p.extra), groups: [...groups.values()].sort((a, b) => b.list.length - a.list.length), left, later: all.filter(shut).length };
}
/** A qué cuentas pudo ir un grupo. Pesa más lo que ya se decidió con ese nombre; después, que allí haya importes iguales sin unir, y que el texto nombre la cuenta. */
function placesFor(model, g, book, used) {
  const accounts = model.data.accounts.filter(a => a.status === 'active' && a.id !== g.accountId), { here, all } = book.times(g.accountId, g.total, g.name), equal = new Map(), free = new Set();
  for (const t of g.list) for (const id of new Set(otherSides(model, t).filter(x => gap(x, t) <= DOUBLE && !used.has(x.id) && !free.has(x.id) && free.add(x.id)).map(x => x.accountId))) equal.set(id, (equal.get(id) ?? 0) + 1);
  const reason = a => here.get(a.id) ? ['before', here.get(a.id), 4000] : equal.get(a.id) ? ['equal', equal.get(a.id), 3000] : alike(said(g.list[0]), a.name) ? ['named', 0, 2000] : all.get(a.id) ? ['elsewhere', all.get(a.id), 1000] : accounts.length === 1 ? ['only', 0, 1] : [null, 0, 0];
  return accounts.map(a => { const [why, n, weight] = reason(a); return { id: a.id, why, n, weight: weight + n }; }).sort((a, b) => b.weight - a.weight).map(({ id, why, n }) => ({ id, why, n }));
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
export const keepApart = ({ data }, a, b) => { const key = apartKey(a, b), old = data.configRows.find(r => r.key === key); return old?.value === SURELY ? [] : [change('Config', { ...(old ?? { id: newId(), key }), value: SURELY })]; };

/** El banco trajo la otra parte de un traspaso que la app ya había completado: ocupa su lugar, y la añadida se borra. */
export function dropDouble(model, extra, real) {
  if (!extra?.transferId || extra.importBatchId || !real) throw new AppError('Ese movimiento ha cambiado. Vuelve a abrir la revisión.');
  usable(model, real); legs(model, extra).forEach(t => assertOpen(model, t.budgetDate)); return [...asTransfer(model, real, extra.transferId), remove('Transactions', extra)];
}
/** Otra cuenta vuestra que no se lleva en la app. */
export const OUTSIDE = 'fuera';
/** Un movimiento sin su otra parte: se une con ella si estaba en esa cuenta con otra fecha; si no, se añade allí. Con una cuenta que no está en la app, solo deja de ser gasto o ingreso. taken: los que ya se unen con otro. */
function sendTo(model, t, to, taken) {
  usable(model, t); if (to === OUTSIDE) { const [first, ...rest] = asTransfer(model, t, null); return [{ ...first, record: { ...first.record, type: 'adjustment' } }, ...rest]; }
  const other = otherSides(model, t).find(x => x.accountId === to && gap(x, t) <= DOUBLE && !taken.has(x.id)); if (!other) return moveBetween(model, t, to); taken.add(other.id); return joinPair(model, t, other);
}

/**
 * Lo decidido en la revisión. pairs: [[id, id]] y chosen, las marcadas. doubles: [[la que sobra, la del banco]] marcadas. sent: Map de movimiento → cuenta (u OUTSIDE).
 * Lo que se deja sin marcar se vuelve a proponer, salvo que se diga lo contrario: drop: { pairs, doubles, groups } con lo que no hay que enseñar más.
 */
export function settlePairs(model, pairs, chosen, { doubles = [], sent = new Map(), drop = null } = {}) {
  const get = id => model.data.transactions.find(t => t.id === id), picked = pairs.filter(([x, y]) => chosen.has(`${x}:${y}`)), taken = new Set([...picked.flat(), ...doubles.flat()]), apart = [...drop?.pairs ?? [], ...drop?.doubles ?? []].map(([x, y]) => [get(x), get(y)]).filter(([a, b]) => a && b);
  return [...picked.flatMap(([x, y]) => joinPair(model, get(x), get(y))), ...doubles.flatMap(([x, y]) => dropDouble(model, get(x), get(y))), ...[...sent].flatMap(([id, to]) => taken.has(id) ? [] : sendTo(model, get(id), to, taken.add(id))),
    ...apart.flatMap(([a, b]) => keepApart(model, a, b)), ...(drop?.groups ?? []).filter(key => !(notOwn(key) in model.data.config)).map(key => change('Config', { id: newId(), key: notOwn(key), value: '1' }))];
}

/** Lo último que se corrigió en la revisión: cuántos traspasos. El registro se guarda con ellos, y así se sabe qué filas deshacer. */
const LAST = 'traspasos-ultimos';
export const lastSettled = provider => { const row = provider.list('Config').find(r => r.key === LAST), count = Number(row?.value); return count ? { row, count } : null; };
export const remember = ({ data }, n) => n ? [change('Config', { ...(data.configRows.find(r => r.key === LAST) ?? { id: newId(), key: LAST }), value: String(n) })] : [];
/** Deja como estaban los movimientos de la última revisión: borra lo que se añadió, y lo que se borró vuelve a anotarse. */
export function undoSettled(provider, model) {
  const last = lastSettled(provider); if (!last) throw new AppError('No hay nada que deshacer.'); const { commitId } = last.row, changes = [change('Config', { ...last.row, value: '0' })];
  for (const table of ['Transactions', 'ReserveMovements', 'Config']) for (const row of provider.rows[table].filter(r => r.commitId === commitId && r.id !== last.row.id)) {
    const now = provider.state[table].current.get(row.id), was = provider.rows[table].find(r => r.id === row.id && r.version === row.version - 1);
    if (now.version !== row.version) throw new AppError(`${table === 'Transactions' ? `«${row.description}» ha` : 'Algo ha'} cambiado después. Abre el movimiento y corrígelo allí.`);
    if (table === 'Transactions') for (const t of [row, was]) if (t) { assertOpen(model, t.budgetDate); assertActive(model, t.accountId); }
    if (!was) changes.push(remove(table, row)); else if (row.deleted) changes.push({ table, op: 'create', record: { ...was, id: newId(), version: undefined } });
    else changes.push(change(table, { ...was, version: row.version, ...(table === 'Transactions' && was.categoryId && !provider.get('Categories', was.categoryId) ? { categoryId: null } : {}) }));
  }
  return changes;
}
