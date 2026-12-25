// Archivo de una app que reúne las cuentas de varios bancos: todas en una tabla, cada fila con su cuenta y con una categoría en alemán. Se separa en un extracto por cuenta.
import { guessDecimal, ibanTail, micros, plain, readDate, tidy, toCents } from './values.js';
import { finish } from './statement.js';

/** Igual que plain, y además «ae», «oe» y «ue» valen lo mismo que la vocal: hay archivos que escriben las diéresis con dos letras. */
export const fold = t => plain(t).replace(/([aou])e/g, '$1');
const COLUMNS = { date: 'Buchungstag', account: 'Referenzkonto', name: 'Name Referenzkonto', amount: 'Betrag', balance: 'Kontostand', currency: 'Waehrung', payee: 'Beguenstigter/Auftraggeber', iban: 'IBAN Beguenstigter/Auftraggeber', text: 'Verwendungszweck', main: 'Analyse-Hauptkategorie', sub: 'Analyse-Unterkategorie', own: 'Analyse-Umbuchung', kind: 'Analyse-Umsatzart', id: 'Buchungs-ID', whole: 'Referenz-Original-ID', split: 'Split-Typ', note: 'Notiz' };
const FOLDED = Object.entries(COLUMNS).map(([k, name]) => [k, fold(name)]), NEAR = 5, day = iso => Date.parse(iso) / 864e5;
/** Clave de una categoría del archivo: la principal y la de dentro. */
export const pairKey = (main, sub) => `${fold(main)}|${fold(sub)}`;

const columnsOf = header => { const names = header.map(fold); return Object.fromEntries(FOLDED.map(([k, name]) => [k, names.indexOf(name)]).filter(([, i]) => i >= 0)); };
/** Fila con los nombres de las columnas, o -1 si no es un archivo de este tipo. */
export const gatheredHeader = rows => rows.slice(0, 40).findIndex(r => { const c = columnsOf(r); return ['date', 'account', 'amount', 'main'].every(k => k in c); });
/** Día en que se hizo el archivo, si lo dice su nombre o el de la hoja: «20270317_Export…». */
const madeOn = names => { for (const n of names) { const m = /(?<!\d)(20\d\d)(\d\d)(\d\d)(?!\d)/.exec(n ?? ''), iso = m && readDate(`${m[1]}-${m[2]}-${m[3]}`); if (iso) return iso; } return null; };

/**
 * Devuelve { exported, accounts: [{ key, tail, name, statement }], pairs: [{ key, main, sub, count, example }], unread }.
 * Cada fila lleva además pair (su categoría en el archivo), own (el archivo dice que es dinero entre cuentas propias) y partner (la cuenta del archivo donde está la otra mitad).
 * El saldo de cada fila no es fiable como saldo de ese momento; solo vale el de la última anterior al día del archivo, que es el de la cuenta.
 */
export function readGathered(rows, { names = [], today }) {
  const at = gatheredHeader(rows), c = columnsOf(rows[at]), body = rows.slice(at + 1), cell = (r, k) => c[k] === undefined ? '' : r[c[k]] ?? '', decimal = guessDecimal(body.flatMap(r => [cell(r, 'amount'), cell(r, 'balance')]));
  const accounts = new Map(), seen = new Set(), parts = new Map(), originals = new Set(), unread = [], made = madeOn(names), exported = made && made <= today ? made : today;
  for (const r of body) if (fold(cell(r, 'split')) === 'original') originals.add(tidy(cell(r, 'id')));
  for (const r of body) {
    const date = readDate(cell(r, 'date')), value = toCents(micros(cell(r, 'amount'), decimal)), tail = ibanTail(cell(r, 'account')), key = tail ?? plain(cell(r, 'account')).slice(0, 60), id = tidy(cell(r, 'id')); if (!date || value === null || !key) { if (r.filter(x => x !== '').length > 2) unread.push(tidy(r.filter(x => x !== '').slice(0, 8).join(' ')).slice(0, 160)); continue; }
    if (id && seen.has(id)) continue; seen.add(id);
    const account = accounts.get(key) ?? { key, tail, name: '', rows: [], last: null }, payee = tidy(cell(r, 'payee')), text = tidy(cell(r, 'text')), kind = tidy(cell(r, 'kind')), note = tidy(cell(r, 'note')), money = plain(cell(r, 'currency')), main = tidy(cell(r, 'main')), sub = tidy(cell(r, 'sub')); accounts.set(key, account); account.name ||= tidy(cell(r, 'name'));
    const row = { date, payee: payee || text || kind || 'Movimiento', text: [note, payee ? text : ''].filter(Boolean).join('. '), kind, amount: value, balance: null, iban: ibanTail(cell(r, 'iban')), main, sub, pair: pairKey(main, sub), own: /^(ja|yes|true|1)$/.test(plain(cell(r, 'own'))), ...(money && !['eur', 'euro', '€'].includes(money) ? { skip: 'Está en otra moneda' } : {}) };
    // Un movimiento repartido trae el original y sus partes. Cuenta el original, que es lo que pone el banco; si faltara, se juntan las partes.
    const from = /^(teilbuchung|restbetrag)$/.test(fold(cell(r, 'split'))) ? tidy(cell(r, 'whole')) : ''; if (from && originals.has(from)) continue;
    if (from && parts.has(from)) { parts.get(from).amount += value; continue; } if (from) parts.set(from, row);
    account.rows.push(row); const balance = toCents(micros(cell(r, 'balance'), decimal)); if (balance !== null && date <= exported) account.balances = [...(account.balances ?? []), [date, balance]];
  }
  const list = [...accounts.values()].filter(a => a.rows.length); for (const a of list) a.rows = a.rows.filter(r => r.amount); pairUp(list);
  const newestFirst = list.every(a => a.rows.length < 2 || a.rows[0].date >= a.rows.at(-1).date), pairs = new Map();
  for (const a of list) for (const r of a.rows) if (!r.own && !r.skip && r.main) { const p = pairs.get(r.pair) ?? { key: r.pair, main: r.main, sub: r.sub, income: 0, count: 0, example: r.payee }; p.count++; if (r.amount > 0) p.income++; pairs.set(r.pair, p); }
  return {
    exported, unread, pairs: [...pairs.values()].sort((a, b) => b.count - a.count),
    accounts: list.filter(a => a.rows.length).map(({ key, tail, name, rows, balances = [] }) => { const last = balances.reduce((best, b) => !best || b[0] > best[0] || (b[0] === best[0] && !newestFirst) ? b : best, null); return { key, tail, name: name || 'Cuenta sin nombre', statement: finish({ rows, iban: tail, closing: last?.[1] ?? null, to: exported }) }; })
  };
}
/** Une las dos mitades del dinero que pasó de una cuenta del archivo a otra: mismo importe con signo contrario y casi el mismo día. */
function pairUp(accounts) {
  const into = new Map(), found = []; for (const a of accounts) for (const r of a.rows) if (r.amount > 0 && !r.skip) into.set(r.amount, [...(into.get(r.amount) ?? []), [a, r]]);
  for (const a of accounts) for (const r of a.rows) if (r.amount < 0 && !r.skip) for (const [b, x] of into.get(-r.amount) ?? []) { const gap = Math.abs(day(r.date) - day(x.date)); if (a !== b && gap <= NEAR && (r.own || x.own)) found.push([gap + (r.own && x.own ? 0 : 10), r, x, a, b]); }
  for (const [, r, x, a, b] of found.sort((p, q) => p[0] - q[0])) if (!r.partner && !x.partner) { r.partner = b.key; x.partner = a.key; r.own = x.own = true; }
}
