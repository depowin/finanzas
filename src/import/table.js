// De una tabla (CSV o Excel) a un extracto. Reconoce las columnas por su nombre; si no puede, la persona las indica.
import { findIban, guessDecimal, guessOrder, ibanTail, micros, plain, readDate, tidy, toCents } from './values.js';
import { isBrokerExport, readBrokerExport } from './broker.js';
import { finish } from './statement.js';

/** Para cada dato, los nombres de columna que lo contienen, del más claro al menos claro. */
const NAMES = {
  date: [/^(buchungstag|buchungsdatum|buchung|fecha (de )?operacion|f\.? ?operacion|fecha contable|booking date|completed date|transaction date)$/, /^(datum|fecha|date|umsatzdatum|belegdatum)$/],
  valueDate: [/^(valuta|valutadatum|valutatag|wertstellung|wertstellungsdatum|wert|fecha (de )?valor|f\.? ?valor|value date)$/],
  payee: [/^empfanger ?\/ ?zahlungspflichtiger$/, /zahlungsbeteiligter|zahlungsempfanger|auftraggeber|empfanger|beguenstigter|begunstigter|zahlungspflichtiger|counterparty|partner name|beneficiario|ordenante|^payee$/, /^(name|merchant|comercio|haendler|handler)$/],
  text: [/verwendungszweck|payment reference|^concepto$|^purpose$/, /^(descripcion|description|beschreibung|memo|betreff|detalles?|details|umsatztext|text|movimiento)$/, /referen(z|ce|cia)/],
  kind: [/^(buchungstext|umsatztyp|umsatzart|buchungsart|vorgang|transaction type|tipo|type|art)$/],
  amount: [/^(betrag|umsatz|importe|amount|cantidad)( ?\(?(in )?(eur|euro|€)\)?)?$/, /^(betrag|umsatz|importe|amount)/],
  debit: [/^(soll|belastung|abgang|ausgang|zahlungsausgang|debit|money out|cargos?|salidas?|debe)( ?\(?(eur|€)\)?)?$/],
  credit: [/^(haben|gutschrift|zugang|eingang|zahlungseingang|credit|money in|abonos?|entradas?|haber)( ?\(?(eur|€)\)?)?$/],
  sign: [/^(soll ?\/ ?haben|s ?\/ ?h|sollhaben(kennzeichen)?|debit\/credit)$/],
  balance: [/^(saldo|kontostand|balance)/],
  currency: [/^(wahrung|waehrung|currency|divisa|moneda)$/],
  iban: [/^(iban|kontonummer).*(zahlungsbeteiligter|empfanger|beguenstigter)|kontonummer ?\/ ?iban|counterparty_iban/, /^iban$/],
  own: [/^iban auftragskonto|^auftragskonto$/],
  status: [/^(status|state|estado)$/]
};
const IS_CODE = /iban|bic|swift|kontonummer|\bblz\b/;
export const signature = header => header.map(plain).join('|');

/** Columnas que se reconocen por su nombre: { date: 0, amount: 11, … } */
export function guessColumns(header) {
  const names = header.map(plain), taken = new Set(), out = {};
  for (const [role, tests] of Object.entries(NAMES)) for (const test of tests) {
    let found = names.map((n, i) => i).filter(i => !taken.has(i) && test.test(names[i]) && !(['payee', 'text'].includes(role) && IS_CODE.test(names[i])));
    // Con dos columnas de divisa, la del importe es la que va detrás de él.
    if (role === 'currency' && found.length > 1) found = [found.find(i => i > (out.amount ?? -1)) ?? found[0]];
    if (found.length) { out[role] = found[0]; taken.add(found[0]); break; }
  }
  return out;
}
const usable = c => c.date !== undefined && (c.amount !== undefined || (c.debit !== undefined && c.credit !== undefined));
/** Fila de cabecera: la que más columnas conocidas tiene. Algunos bancos escriben antes una docena de líneas. */
export function findHeader(rows) {
  let best = -1, most = 0; rows.slice(0, 40).forEach((r, i) => { const c = guessColumns(r), n = Object.keys(c).length; if (usable(c) && n > most) { best = i; most = n; } }); return best;
}
/** Sin nombres reconocibles, la cabecera es la fila anterior a la primera que tiene una fecha. */
export function likelyHeader(rows) { const first = rows.findIndex(r => r.some(c => readDate(c) ?? readDate(c, 'mdy'))); return first > 0 && rows[first - 1].length >= rows[first].length - 1 ? first - 1 : -1; }

/** Sin nombres conocidos se propone por el contenido: la primera columna de fechas, la primera de importes y la primera de texto. */
function guessByContent(body) {
  const sample = body.slice(0, 50), width = Math.max(0, ...sample.map(r => r.length)), most = (i, test) => { const list = sample.map(r => r[i]).filter(x => x !== undefined && x !== ''); return list.length > 0 && list.filter(test).length >= list.length * 0.8; }, cols = Array.from({ length: width }, (_, i) => i), isDay = x => Boolean(readDate(x) ?? readDate(x, 'mdy')), isSum = x => typeof x === 'number' || (/[.,]\d{2}\D*$/.test(x) && (micros(x) ?? micros(x, '.')) !== null);
  const date = cols.find(i => most(i, isDay)), sums = cols.filter(i => i !== date && most(i, x => !isDay(x) && isSum(x))), payee = cols.find(i => most(i, x => /\p{L}{3}/u.test(x)) && !most(i, isDay));
  return Object.fromEntries(Object.entries({ date, payee, amount: sums[0], balance: sums[1] }).filter(([, v]) => v !== undefined));
}
export function defaultSettings(rows) {
  const known = findHeader(rows), at = known >= 0 ? known : likelyHeader(rows), header = at >= 0 ? rows[at] : [], body = rows.slice(at + 1), columns = known >= 0 ? guessColumns(header) : guessByContent(body), cells = role => columns[role] === undefined ? [] : body.map(r => r[columns[role]]);
  // Una columna sin nombre con solo S o H indica el signo del importe.
  if (known >= 0 && columns.sign === undefined) { const width = Math.max(...body.slice(0, 50).map(r => r.length), 0); for (let i = 0; i < width; i++) if (!Object.values(columns).includes(i) && body.length && body.filter(r => r.length >= header.length - 1).every(r => /^[SH]$/.test(r[i] ?? ''))) columns.sign = i; }
  return { known: known >= 0, header: at, signature: signature(header), columns, order: guessOrder(cells('date')), decimal: guessDecimal([...cells('amount'), ...cells('debit'), ...cells('credit'), ...cells('balance')]) };
}

/** Lee la tabla con una correspondencia de columnas ya decidida. */
export function readTable(rows, settings) {
  const { header: at, columns: c, order, decimal } = settings, header = at >= 0 ? rows[at] : [], body = rows.slice(at + 1), before = rows.slice(0, Math.max(at, 0)).map(r => r.join(' ')).join('\n');
  if (isBrokerExport(header)) return readBrokerExport(header, body);
  const out = [], unread = [], cell = (r, role) => c[role] === undefined || c[role] === '' ? '' : r[c[role]] ?? '';
  for (const r of body) {
    const text = tidy(r.filter(x => x !== '').join(' ')), date = readDate(cell(r, 'date'), order); if (!text) continue;
    let value = c.amount !== undefined && c.amount !== '' ? micros(cell(r, 'amount'), decimal) : null;
    if (value === null && (c.debit ?? '') !== '' && (c.credit ?? '') !== '') { const paid = micros(cell(r, 'debit'), decimal), got = micros(cell(r, 'credit'), decimal); if (paid !== null || got !== null) value = Math.abs(got ?? 0) - Math.abs(paid ?? 0); }
    if (value !== null && (c.sign ?? '') !== '') value = /^(s|soll|d|debit)$/i.test(tidy(cell(r, 'sign'))) ? -Math.abs(value) : Math.abs(value);
    if (!date || value === null) { if (r.filter(x => x !== '').length > 2) unread.push(text.slice(0, 160)); continue; }
    const kind = tidy(cell(r, 'kind')), purpose = tidy(cell(r, 'text')), payee = tidy(cell(r, 'payee')), money = plain(cell(r, 'currency')), state = plain(cell(r, 'status')), balance = c.balance === undefined || c.balance === '' ? null : toCents(micros(cell(r, 'balance'), decimal));
    out.push({ date, valueDate: readDate(cell(r, 'valueDate'), order), payee: payee || purpose || kind, text: payee ? purpose : kind, kind, amount: toCents(value), balance, iban: ibanTail(cell(r, 'iban')), ...(money && !['eur', 'euro', '€'].includes(money) ? { skip: 'Está en otra moneda' } : /vorgemerkt|pending|pendiente|revert|cancel|declin/.test(state) ? { skip: 'El banco aún no lo ha contabilizado' } : {}) });
  }
  const own = c.own === undefined ? null : ibanTail(body.find(r => ibanTail(r[c.own]))?.[c.own]);
  return finish({ iban: own ?? findIban(before), rows: out, unread });
}
