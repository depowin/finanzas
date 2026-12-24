// Datos de un recibo a partir del texto reconocido en la foto o de su código QR fiscal. Ante la duda, un dato se deja vacío: nunca se inventa.
import { addDays, today as dayOf } from '../domain/dates.js';
import { plain, readDate, tidy } from './values.js';

const cents = (a, b) => Number(a.replace(/\D/g, '')) * 100 + Number(b), sum = list => list.reduce((a, b) => a + b, 0);

/** Código QR de los tiques alemanes: V0;caja;Kassenbeleg-V1;Beleg^importes por impuesto^pagos;…;inicio;fin;… */
export function readReceiptQr(text) {
  const f = String(text ?? '').split(';'); if (f[0] !== 'V0' || f[2] !== 'Kassenbeleg-V1') return null; const [type, taxes = '', paid = ''] = f[3].split('^'); if (type !== 'Beleg') return null;
  const value = t => { const m = /^(-?)(\d+)[.,](\d{2})$/.exec(t); return m ? (m[1] ? -1 : 1) * cents(m[2], m[3]) : NaN; }, gross = sum(taxes.split('_').map(value)), pays = paid.split('_').map(p => p.split(':')), foreign = pays.some(p => p[2] && p[2] !== 'EUR'), total = sum(pays.map(p => value(p[0])));
  const moment = [f[7], f[6]].map(t => /^\d{9,11}$/.test(t ?? '') ? new Date(Number(t) * 1000) : new Date(t ?? '')).find(d => !Number.isNaN(d.getTime()));
  return { amount: gross > 0 && (foreign || gross === total) ? gross : null, date: moment ? dayOf(moment) : null };
}

const MONEY = /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})|\d{1,4})\s?[,.]\s?(\d{2})(?![\d]|\s?%|[.,]\d)/g, amounts = line => [...line.matchAll(MONEY)].map(m => cents(m[1], m[2]));
/** El reconocimiento confunde alguna letra: SUMNE, 5UMME, T0TAL. */
const fix = w => w.replace(/0/g, 'o').replace(/5/g, 's').replace(/1/g, 'l'), nearly = (w, target) => { const x = fix(w); return x.includes(target) || (x.length === target.length && [...x].filter((c, i) => c !== target[i]).length <= 1); };
const says = (line, ...targets) => plain(line).split(/[^\p{L}\p{N}]+/u).some(w => targets.some(t => w.length >= 4 && nearly(w, t)));
const NOT_TOTAL = /zwischen|netto|brutto|mwst|\bust\b|steuer|rabatt|gespart|ersparnis|punkte|anzahl|posten|pfand|subtotal|\biva\b|ruckgeld|rueckgeld|gegeben|cambio/, PAID = /karte|girocard|\bec\b|visa|mastercard|maestro|kredit|kontaktlos|betrag|tarjeta/, CASH = /\bbar\b|gegeben|efectivo|entregado/, CHANGE = /ruckgeld|rueckgeld|zuruck|zurueck|wechselgeld|cambio/;
const ADDRESS = /\btel\b|telefon|str\.|strasse|platz\b|\bweg\b|\b\d{5}\b|\buid\b|\bust\b|steuer|kunden|beleg|\bbon\b|quittung|rechnung|kasse|willkommen|filiale|www|http|offnungszeiten|\bnr\b|datum|\beur\b/;

/** Quita los restos sueltos que deja el fondo de la foto a los lados del nombre. */
function trimEdges(name) { const w = name.split(' '), junk = t => t.replace(/[^\p{L}]/gu, '').length < 2; while (w.length > 1 && junk(w[0])) w.shift(); while (w.length > 1 && junk(w.at(-1))) w.pop(); return w.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)]+$/gu, ''); }

export function readReceipt(text, { qr = null, today }) {
  const lines = String(text ?? '').split('\n').map(tidy).filter(Boolean), code = readReceiptQr(qr), totals = [], paid = [], cash = [], change = [];
  lines.forEach((line, i) => {
    const l = plain(line), found = amounts(line), last = found.at(-1) ?? null;
    if (CHANGE.test(l)) { if (last !== null) change.push(last); return; } if (CASH.test(l) && last !== null) { cash.push(last); return; }
    if (says(line, 'summe', 'gesamt', 'total', 'zahlen', 'zahlbetrag', 'endbetrag', 'gesamtbetrag') && !NOT_TOTAL.test(l)) { const next = lines[i + 1] ?? '', value = last ?? (/^(eur|€)?\s?[\d., ]+\s?(eur|€)?$/i.test(next) ? amounts(next).at(-1) ?? null : null); if (value) totals.push(value); return; }
    if (PAID.test(l) && !NOT_TOTAL.test(l) && last) paid.push(last);
  });
  const proof = new Set([...paid, ...cash, ...cash.flatMap(c => change.map(x => c - x))]), backed = totals.filter(t => proof.has(t)), one = list => new Set(list).size === 1 ? list[0] : null;
  // El total impreso manda; si hay varios distintos, solo vale el que confirma la línea de pago.
  const amount = code?.amount ?? one(backed) ?? one(totals) ?? (totals.length ? null : one(paid));
  const dates = [...lines.join('\n').matchAll(/(?<!\d)(\d{2}[./-]\d{2}[./-](?:20)?\d{2}|20\d{2}-\d{2}-\d{2})(?!\d)/g)].map(m => readDate(m[1])).filter(d => d && d <= today && d >= addDays(today, -400)), date = code?.date && code.date <= today ? code.date : dates[0] ?? null;
  const name = lines.slice(0, 6).find(l => { const letters = (l.match(/\p{L}/gu) ?? []).length; return letters >= 4 && letters / l.length > 0.6 && !ADDRESS.test(plain(l)) && !amounts(l).length; });
  return { amount: amount > 0 ? amount : null, date, merchant: name ? trimEdges(name).slice(0, 60) : '', sure: Boolean(code?.amount) || (amount !== null && backed.includes(amount)) };
}
/** Dos lecturas de la misma foto con distinto contraste: lo que coincide es fiable y lo que se contradice se deja vacío. */
export function joinReads(a, b) {
  const pick = k => a[k] === b[k] || b[k] === null ? a[k] : a[k] === null ? b[k] : null, amount = a.sure ? a.amount : b.sure ? b.amount : pick('amount');
  return { amount, date: pick('date'), merchant: a.merchant || b.merchant, sure: a.sure || b.sure || (amount !== null && a.amount === b.amount) };
}
