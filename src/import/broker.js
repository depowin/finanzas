// Exportación de transacciones de una cuenta con inversiones: una fila por operación, con categoría, tipo, comisión e impuesto aparte y sin saldo.
import { ibanTail, micros, plain, readDate, tidy, toCents } from './values.js';
import { finish } from './statement.js';

const NEEDED = ['date', 'category', 'type', 'amount', 'fee', 'tax', 'transaction_id'];
export const isBrokerExport = header => { const names = header.map(plain); return NEEDED.every(n => names.includes(n)); };

/** Dinero que pasa a valores o vuelve de ellos: sigue siendo de la familia, así que es una transferencia propia. */
const INVEST = /^(PRIVATE_MARKET_(BUY|SELL)|FINAL_MATURITY|LIQUIDATION_PROCEEDS|IPO_SUBSCRIPTION)$/;
const TAX = /^(EARNINGS|TAX_OPTIMIZATION|PRE_DETERMINED_TAX_BASE|SEC_ACCOUNT)$/;
const LABEL = { INTEREST_PAYMENT: () => 'Intereses', DIVIDEND: n => `Dividendo de ${n || 'valores'}`, DISTRIBUTION: n => `Reparto de ${n || 'valores'}`, BUY: n => `Compra de ${n || 'valores'}`, PRIVATE_MARKET_BUY: n => `Compra de ${n || 'valores'}`, SELL: n => `Venta de ${n || 'valores'}`, PRIVATE_MARKET_SELL: n => `Venta de ${n || 'valores'}`, FEE: () => 'Comisión', CARD_ORDERING_FEE: () => 'Comisión de la tarjeta', BENEFITS_SAVEBACK: () => 'Bonificación de la tarjeta', BONUS: () => 'Bonificación', STOCKPERK: () => 'Bonificación en acciones' };
const KIND = [[/^CARD_/, 'Pago con tarjeta'], [/INBOUND/, 'Transferencia recibida'], [/OUTBOUND/, 'Transferencia enviada'], [/DIRECT_DEBIT/, 'Recibo domiciliado']];
const FILLER = /^(no sepa description provided|(\w+ )?card transaction)$/i;

export function readBrokerExport(header, body) {
  const names = header.map(plain), rows = [], unread = [], types = new Map(), at = (r, k) => { const i = names.indexOf(k); return i < 0 ? '' : r[i] ?? ''; };
  for (const r of body) types.set(at(r, 'account_type'), (types.get(at(r, 'account_type')) || 0) + 1);
  const main = [...types].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const r of body) {
    const date = readDate(at(r, 'date')) ?? readDate(at(r, 'datetime')), parts = ['amount', 'fee', 'tax'].map(k => at(r, k) === '' ? 0 : micros(at(r, k), '.')), type = tidy(at(r, 'type')).toUpperCase(), category = tidy(at(r, 'category')).toUpperCase();
    if (!date || parts.includes(null) || !type) { unread.push(tidy(r.filter(Boolean).join(' ')).slice(0, 160)); continue; }
    // El efectivo que se mueve es el importe con su comisión y su impuesto, que ya traen signo.
    const amount = toCents(parts[0] + parts[1] + parts[2]), currency = tidy(at(r, 'currency')).toUpperCase(), name = tidy(at(r, 'name')), note = [at(r, 'payment_reference'), at(r, 'description')].map(tidy).find(t => t && !FILLER.test(t)) ?? '', who = tidy(at(r, 'counterparty_name'));
    const invest = category === 'TRADING' || INVEST.test(type), label = LABEL[type]?.(name) ?? (TAX.test(type) ? 'Impuestos de inversiones' : ''), payee = label || who || name || note || 'Movimiento';
    const row = { date, valueDate: null, payee, text: label || note === payee ? '' : note, kind: KIND.find(([re]) => re.test(type))?.[1] ?? '', amount, balance: null, iban: ibanTail(at(r, 'counterparty_iban')), mcc: tidy(at(r, 'mcc_code')) || null };
    if (invest) row.invest = true;
    // La entrega de un fondo privado llega semanas después de pagarlo: es el mismo dinero y no se cuenta dos veces.
    if (type === 'BUY' && plain(at(r, 'asset_class')) === 'private_fund') row.skip = 'Es la entrega de algo ya pagado'; else if (!amount) row.skip = 'No mueve dinero';
    else if (at(r, 'account_type') !== main) row.skip = 'Es de otra cuenta del mismo archivo'; else if (currency && currency !== 'EUR') row.skip = 'Está en otra moneda';
    else if (!['CASH', 'TRADING'].includes(category) || /_CANCELLED$/.test(type)) row.doubt = 'No está claro si movió dinero de la cuenta';
    rows.push(row);
  }
  return finish({ rows, unread, broker: true });
}
