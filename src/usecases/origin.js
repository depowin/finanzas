// De dónde sale el saldo de una cuenta, y si lo que se importó después lo ha separado del que puso la persona. No cambia nada hasta que ella lo confirma.
import { newId } from '../data/schema.js';
import { isOff } from '../domain/aside.js';
import { sum } from '../domain/ledger.js';
import { saveAccount } from './movements.js';

/** Las partes que suman el saldo de una cuenta al acabar un día: { opening, from, parts: [{ key, count, amount }], balance }. */
export function originOf({ data }, id, date) {
  const a = data.accounts.find(x => x.id === id), other = new Map(), list = data.transactions.filter(t => t.accountId === id && t.status === 'posted' && t.bankDate <= date), types = new Map(data.accounts.map(x => [x.id, x.type]));
  for (const t of data.transactions) if (t.transferId && t.accountId !== id) other.set(t.transferId, types.get(t.accountId));
  // Un traspaso se separa según quién lo trajo: el banco de esta cuenta, o la app al completar el de la otra.
  const kind = t => t.type === 'adjustment' ? t.importBatchId ? 'before' : 'adjusted' : t.type !== 'transfer' ? t.type : a.type === 'investment' ? t.amount > 0 ? 'bought' : 'sold' : other.get(t.transferId) === 'investment' ? t.amount < 0 ? 'bought' : 'sold' : t.importBatchId ? t.amount > 0 ? 'in' : 'out' : 'added';
  const parts = ['income', 'expense', 'in', 'out', 'added', 'bought', 'sold', 'before', 'adjusted'].map(key => { const own = list.filter(t => kind(t) === key); return { key, count: own.length, amount: sum(own, t => t.amount) }; }).filter(p => p.count);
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
