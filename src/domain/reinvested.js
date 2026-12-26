// Bonificación de la tarjeta: el banco la abona y con ella compra valores, así que no es dinero para gastar. Sigue en el saldo de su cuenta, pero va al ahorro y no a los ingresos. Los intereses de la cuenta se quedan en ella y son un ingreso.
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** El nombre que le pone la app (import/broker.js) o el del banco. */
const BONUS = /\bbonificacion de la tarjeta\b|\bsaveback\b/;
/** ¿Es una bonificación que se invierte sola? */
export const isReinvested = t => t.type === 'income' && t.status === 'posted' && BONUS.test(plain([t.description, t.merchant, t.notes].filter(Boolean).join(' ')));

/** Días que pueden pasar entre el abono y la compra que se hace con él. */
const SOON = 7, gap = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/** Los traspasos que son una compra hecha con una bonificación: sale de la misma cuenta, por el mismo importe y a los pocos días. Cada una paga una sola compra. */
function fundedBy(data) {
  const invest = new Set(data.accounts.filter(a => a.type === 'investment').map(a => a.id)), into = new Set(data.transactions.filter(t => t.transferId && invest.has(t.accountId) && t.amount > 0).map(t => t.transferId)), buys = new Map(), funded = new Set();
  for (const t of data.transactions) if (t.type === 'transfer' && t.status === 'posted' && t.amount < 0 && !invest.has(t.accountId) && into.has(t.transferId)) { const key = `${t.accountId} ${-t.amount}`; buys.set(key, [...(buys.get(key) ?? []), t]); }
  for (const t of data.transactions.filter(isReinvested).sort((a, b) => a.bankDate.localeCompare(b.bankDate))) { const buy = (buys.get(`${t.accountId} ${t.amount}`) ?? []).filter(x => !funded.has(x.transferId) && gap(t.bankDate, x.bankDate) >= 0 && gap(t.bankDate, x.bankDate) <= SOON).sort((a, b) => a.bankDate.localeCompare(b.bankDate))[0]; if (buy) funded.add(buy.transferId); }
  return funded;
}
/** Los datos como los ven los cálculos: las bonificaciones van al ahorro, como un cambio de valor (apart, ver ledger.js), y lo comprado con ellos no sale del dinero del mes (funded). No cambia nada de lo guardado. */
export function withoutReinvested(data) {
  if (!data.transactions.some(isReinvested)) return data; const funded = fundedBy(data);
  return { ...data, transactions: data.transactions.map(t => isReinvested(t) ? { ...t, type: 'adjustment', apart: true } : funded.has(t.transferId) ? { ...t, funded: true } : t) };
}
