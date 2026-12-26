// De dónde sale el saldo de una cuenta, y si lo que se importó después lo ha separado del que puso la persona. No cambia nada hasta que ella lo confirma.
import { newId } from '../data/schema.js';
import { isOff } from '../domain/aside.js';
import { sum } from '../domain/ledger.js';
import { saveAccount } from './movements.js';

/** Las partes que suman el saldo de una cuenta al acabar un día: { opening, from, parts: [{ key, other, count, added, amount }], balance }. En los traspasos, other es la otra cuenta y added, cuántos no trajo el banco de esta. */
export function originOf({ data }, id, date) {
  const a = data.accounts.find(x => x.id === id), other = new Map(), list = data.transactions.filter(t => t.accountId === id && t.status === 'posted' && t.bankDate <= date), groups = new Map();
  for (const t of data.transactions) if (t.transferId && t.accountId !== id) other.set(t.transferId, t.accountId);
  for (const t of list) {
    const moved = t.type === 'transfer', key = moved ? t.amount > 0 ? 'in' : 'out' : t.type === 'adjustment' ? t.importBatchId ? 'before' : 'adjusted' : t.type, place = moved ? other.get(t.transferId) ?? null : null, k = `${key} ${place}`, g = groups.get(k) ?? { key, other: place, count: 0, added: 0, amount: 0 };
    g.count++; g.amount += t.amount; if (moved && !t.importBatchId) g.added++; groups.set(k, g);
  }
  const order = ['income', 'expense', 'in', 'out', 'before', 'adjusted'], parts = [...groups.values()].sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key) || Math.abs(y.amount) - Math.abs(x.amount));
  return { opening: a.openingBalance, from: a.openingDate, parts, balance: a.openingBalance + sum(parts, p => p.amount) };
}

/**
 * La persona puso que un día había un saldo. Al traer historial, la cuenta empieza antes, pero aquel día debería seguir habiendo lo mismo. Si no, algo de antes se ha sumado sin descontarlo del saldo inicial.
 * Devuelve { account, date, stated, now, excess, count } o null. excess: lo que sobra (o falta, si es negativo) desde entonces.
 * null también si puso 0, que es «sin rellenar», o si después ajustó el saldo al de verdad: ya está corregido.
 */
export function drift(provider, model, id) {
  const { data } = model, account = data.accounts.find(a => a.id === id); if (!account || isOff(account)) return null;
  const imports = new Set(provider.rows.ImportBatches.map(b => b.commitId)), first = new Map(), versions = provider.rows.Accounts.filter(r => r.id === id && !r.deleted).sort((a, b) => a.version - b.version);
  const said = versions.filter((r, i) => !imports.has(r.commitId) && (!i || r.openingDate !== versions[i - 1].openingDate || r.openingBalance !== versions[i - 1].openingBalance)).at(-1);
  if (!said?.openingBalance || said.openingDate <= account.openingDate) return null;
  for (const r of provider.rows.Transactions) if (r.version === 1) first.set(r.id, r);
  const { openingDate: date, openingBalance: stated } = said, mine = data.transactions.filter(t => t.accountId === id && t.status === 'posted'), early = mine.filter(t => t.bankDate < date);
  const gains = mine.filter(t => t.bankDate === date && t.type === 'adjustment' && !t.importBatchId && imports.has(first.get(t.id)?.commitId)), now = account.openingBalance + sum([...early, ...gains], t => t.amount), excess = now - stated; if (!excess) return null;
  const last = early.map(t => first.get(t.id)?.updatedAt ?? '').sort().at(-1) ?? ''; if (data.balanceChecks.some(c => c.accountId === id && c.updatedAt > last)) return null;
  return { account, date, stated, now, excess, count: early.length };
}
/** Las cuentas de inversión a las que les pasa: el valor que se puso ya incluía las compras que se han vuelto a sumar. */
export const drifts = (provider, model) => model.data.accounts.filter(a => a.type === 'investment').map(a => drift(provider, model, a.id)).filter(Boolean);
/** Descuenta la diferencia del saldo inicial, para que aquel día haya lo que se puso. Una inversión no empieza en negativo: lo que falte es lo que había perdido de valor. */
export function fixDrift(model, { account, date, excess }) {
  const wanted = account.openingBalance - excess, opening = account.type === 'investment' ? Math.max(0, wanted) : wanted, rest = wanted - opening;
  return [...saveAccount(model, { ...account, openingBalance: opening }), ...(rest ? [{ table: 'Transactions', op: 'create', record: { id: newId(), accountId: account.id, bankDate: date, budgetDate: date, description: 'Cambio de valor de las inversiones', amount: rest, type: 'adjustment', status: 'posted' } }] : [])];
}

/**
 * Suma y resta de todo lo guardado en una cuenta, sin ninguna regla: ni tipos, ni categorías, ni meses. Se hace aparte del cálculo de los saldos, para poder compararlos.
 * waiting: lo que aún no ha pasado por el banco, que no está sumado.
 */
export function plainSum(provider, { id, openingBalance, openingDate, balance }, today) {
  const all = provider.list('Transactions').filter(t => t.accountId === id), out = { opening: openingBalance, from: openingDate, plus: 0, plusCount: 0, minus: 0, minusCount: 0, waiting: 0, shown: balance };
  for (const t of all) { if (t.status !== 'posted' || t.bankDate > today) out.waiting++; else if (t.amount > 0) { out.plus += t.amount; out.plusCount++; } else { out.minus += t.amount; out.minusCount++; } }
  out.moves = out.plus + out.minus; out.total = out.opening + out.moves; return out;
}
