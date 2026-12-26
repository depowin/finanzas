// Intereses que se invierten solos: el banco los abona y con ellos compra valores, así que no son dinero para gastar. Siguen en el saldo de su cuenta, pero van al ahorro y no a los ingresos.
import { isOff } from './aside.js';

/** Clave de la tabla Config: `intereses:<cuenta>` → '1' si se invierten o '0' si son un ingreso. Solo está cuando la persona lo ha dicho. */
export const REINVEST = 'intereses:';
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const INTEREST = /\b(interes(es)?|interests?|zins(en|zahlung|gutschrift|ertrage?)?|habenzins(en)?)\b/, DIVIDEND = /dividend|ausschuttung/;
/** Nombre que pone la app a las operaciones con valores que trae el banco (import/broker.js). */
const TRADE = /^(Compra|Venta) de /;

/**
 * Qué cuentas invierten sus intereses y qué movimientos lo son. Si nadie lo ha dicho, lo hacen las de inversión y las que traen del banco compras de valores.
 * on(cuenta): ¿los invierte? is(t): ¿es un interés que no cuenta como ingreso? interest(t): ¿es un interés cobrado?
 */
export function reinvestRule({ accounts, transactions, categories = [], config = {} }) {
  const invest = new Set(accounts.filter(a => a.type === 'investment').map(a => a.id)), legs = new Set(transactions.filter(t => t.transferId && invest.has(t.accountId)).map(t => t.transferId));
  const trades = new Set(transactions.filter(t => t.transferId && t.importBatchId && legs.has(t.transferId) && TRADE.test(t.description ?? '')).map(t => t.accountId)), usual = id => invest.has(id) || trades.has(id), names = new Map(categories.map(c => [c.id, plain(c.name)]));
  const ids = new Set(accounts.filter(a => !isOff(a) && (['0', '1'].includes(config[REINVEST + a.id]) ? config[REINVEST + a.id] === '1' : usual(a.id))).map(a => a.id));
  // Manda el texto. La categoría solo decide si es de intereses y nada habla de dividendos, que pueden compartirla.
  const interest = t => { if (t.type !== 'income' || t.status !== 'posted') return false; const said = plain([t.description, t.merchant, t.notes].filter(Boolean).join(' ')), name = names.get(t.categoryId) ?? ''; return !DIVIDEND.test(said) && (INTEREST.test(said) || (INTEREST.test(name) && !DIVIDEND.test(name))); };
  return { usual, on: id => ids.has(id), interest, is: t => ids.has(t.accountId) && interest(t) };
}
/** Los datos como los ven los cálculos: los intereses de esa regla van al ahorro, como un cambio de valor (apart, ver ledger.js). No cambia nada de lo guardado. */
export function withoutReinvested(data, { is }) {
  return data.transactions.some(is) ? { ...data, transactions: data.transactions.map(t => is(t) ? { ...t, type: 'adjustment', apart: true, reinvested: true } : t) } : data;
}
