// Lo que pasó en unas cuentas, mes a mes y por la fecha del banco: con cuánto empezó cada mes, qué entró y salió y con cuánto terminó.
import { sum } from './ledger.js';

export function accountHistory({ data, periods }, ids) {
  const own = new Set(ids), accounts = data.accounts.filter(a => own.has(a.id)), first = accounts.map(a => a.openingDate).sort()[0], lists = periods.map(() => []); if (!first) return [];
  for (const t of data.transactions) if (own.has(t.accountId) && t.status === 'posted') lists[periods.findIndex(p => p.from <= t.bankDate && t.bankDate <= p.to)]?.push(t);
  let closing = 0;
  return periods.map((period, index) => {
    const opening = closing, started = sum(accounts.filter(a => a.openingDate >= period.from && a.openingDate <= period.to), a => a.openingBalance), list = lists[index].sort((a, b) => b.bankDate.localeCompare(a.bankDate) || b.updatedAt.localeCompare(a.updatedAt));
    closing += started + sum(list, t => t.amount); return { index, period, opening, started, closing, list };
  }).filter(m => m.period.to >= first);
}
