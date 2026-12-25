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
/** El reconocimiento confunde alguna letra (SUMNE, 5UMME, T0TAL) y, si el borde está cortado, se come la primera (OTAL). */
const fix = w => w.replace(/0/g, 'o').replace(/5/g, 's').replace(/1/g, 'l'), nearly = (w, target) => { const x = fix(w); return x.includes(target) || x === target.slice(1) || (x.length === target.length && [...x].filter((c, i) => c !== target[i]).length <= 1); };
/** «Total» con el principio fuera de la foto. */
const CUT_TOTAL = /^\W*[ou]?tal\b/;
const says = (line, ...targets) => plain(line).split(/[^\p{L}\p{N}]+/u).some(w => targets.some(t => w.length >= 4 && nearly(w, t)));
/** ¿Es el renglón del total? */
const isTotal = (l, text) => (CUT_TOTAL.test(l) || says(text, 'summe', 'gesamt', 'total', 'zahlen', 'zahlbetrag', 'endbetrag', 'gesamtbetrag', 'payer')) && !notTotal(l);
const TAX = /\bht\b|hors taxe|\btva\b|netto|brutto|mwst|\bust\b|steuer|\biva\b|\bbase\b/, NOT_TOTAL = /zwischen|rabatt|gespart|ersparnis|remise|economi|punkte|\bpoints\b|fidelite|cagnotte|anzahl|posten|pfand|subtotal|sous.?total|ruckgeld|rueckgeld|gegeben|cambio/, notTotal = l => TAX.test(l) || NOT_TOTAL.test(l);
/** Renglones que no son un artículo más: subtotales, impuestos y el precio de cada unidad («2 x 1,19»). */
const NOT_ITEM = /zwischen|subtotal|sous.?total|\d.* ?[x*×] ?\d+[.,]\d{2}$/;
const PAID = /karte|\bcarte\b|bancaire|\bcb\b|girocard|\bec\b|visa|mastercard|maestro|kredit|kontaktlos|betrag|tarjeta/, CASH = /\bbar\b|gegeben|efectivo|entregado|especes/, CHANGE = /ruckgeld|rueckgeld|zuruck|zurueck|wechselgeld|cambio|\brendu\b|a rendre|monnaie/;
const ADDRESS = /\btel\b|telefon|str\.|strasse|platz\b|\bweg\b|\b\d{5}\b|\buid\b|\bust\b|steuer|kunden|beleg|\bbon\b|quittung|rechnung|kasse|willkommen|filiale|www|http|offnungszeiten|\bnr\b|datum|\beur\b|\brue\b|\bavenue\b|\broute\b|\bplace\b|boulevard|\bsiret\b|\btva\b|ticket|caiss|bienvenue|\bcalle\b|\bc\/|\b[nc]if\b|factura/;

/** Fechas en el orden en que salen. Con espacios (25 12 2026) o con el mes en letra solo valen con el año entero, para no confundirlas con un teléfono. */
const DATES = /(?<![\d.,])(?:(20\d{2}-\d{2}-\d{2})|(\d{2}[./-]\d{2}[./-]\d{2})|(\d{1,2})(?: ?[./-] ?| )(\d{1,2})(?: ?[./-] ?| )(20\d{2})|(\d{1,2})(?:\.|er)? ?(\p{L}{3,10})\.? ?(20\d{2}))(?!\d)/gu;
const datesIn = line => [...line.matchAll(DATES)].map(m => readDate(m[1] ?? m[2] ?? (m[3] ? `${m[3]}.${m[4]}.${m[5]}` : `${m[6]} ${m[7]} ${m[8]}`))).filter(Boolean);

/** Quita los restos sueltos que deja el fondo de la foto a los lados del nombre. */
function trimEdges(name) { const w = name.split(' '), junk = t => t.replace(/[^\p{L}]/gu, '').length < 2; while (w.length > 1 && junk(w[0])) w.shift(); while (w.length > 1 && junk(w.at(-1))) w.pop(); return w.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)]+$/gu, ''); }

/** Renglón que solo lleva un importe. */
const alone = r => r && /^[-–]?\s?(eur|€)?\s?[-\d., ]+\s?(eur|€)?$/i.test(r.text) ? r.last : null;

/** Totales que salen también de sumar: los artículos de encima, uno a uno hacia arriba, o la base más el impuesto. */
function addsUp(rows) {
  const found = new Set();
  rows.forEach((r, i) => {
    if (!r.last) return; let total = 0, items = 0;
    for (let k = i - 1; k >= 0 && total < r.last; k--) { const o = rows[k]; if (!o.last || o.tax || o.total || NOT_ITEM.test(o.l) || !/\p{L}{3}/u.test(o.l)) continue; total += o.last; if (++items > 1 && total === r.last) found.add(r.last); }
  });
  const taxes = rows.filter(r => r.tax && r.last).map(r => r.last); for (const [i, a] of taxes.entries()) for (const b of taxes.slice(i + 1)) found.add(a + b);
  for (const { amounts: list } of rows) if (list.length >= 3 && list.at(-3) + list.at(-2) === list.at(-1)) found.add(list.at(-1));
  return found;
}

/** Acepta el texto seguido o los renglones de toRows, que dicen además qué parte se lee bien. */
export function readReceipt(source, { qr = null, today }) {
  const rows = (Array.isArray(source) ? source : String(source ?? '').split('\n').map(text => ({ text }))).map(r => { const text = tidy(r.text).replace(/(\d ?[.,]) ?['’‘´`]+ ?(\d{2})/g, '$1$2'), l = plain(text), found = amounts(text); return { text, l, clear: tidy(r.clear ?? text), amounts: found, last: found.at(-1) ?? null, tax: TAX.test(l), aside: notTotal(l), total: isTotal(l, text) }; }).filter(r => r.text), code = readReceiptQr(qr), totals = [], maybe = [], paid = [], cash = [], change = [];
  rows.forEach(({ text, l, last, aside, total }, i) => {
    if (CHANGE.test(l)) { if (last !== null) change.push(last); return; } if (CASH.test(l) && last !== null) { cash.push(last); return; }
    if (total) {
      // En un papel curvado el importe queda a veces un renglón por encima o por debajo. El de encima puede ser de un artículo: solo vale si se confirma.
      const above = alone(rows[i - 1]), below = alone(rows[i + 1]); if (last) totals.push(last); else if (last === null && below && (above ?? below) === below) totals.push(below); maybe.push(...[above, below].filter(Boolean)); return;
    }
    if ((PAID.test(l) || says(text, 'carte', 'karte')) && !aside && last) paid.push(last);
  });
  const proof = new Set([...paid, ...cash, ...cash.flatMap(c => change.map(x => c - x))]), sums = addsUp(rows), one = list => new Set(list).size === 1 ? list[0] : null, backed = one(totals.filter(t => proof.has(t))) ?? one([...totals, ...maybe].filter(t => sums.has(t))) ?? one(paid.filter(t => sums.has(t)));
  // El total impreso manda; si hay varios distintos, vale el que confirma la línea de pago o, si no, la suma. Lo pagado también vale si sale de sumar, porque entonces el total es lo que se ha leído mal.
  const amount = code?.amount ?? backed ?? one(totals) ?? (totals.length || maybe.length ? null : one(paid));
  const dates = rows.flatMap(r => datesIn(r.text)).filter(d => d <= today && d >= addDays(today, -400)), date = code?.date && code.date <= today ? code.date : dates[0] ?? null;
  const name = rows.slice(0, 8).map(r => r.clear).find(t => { const letters = (t.match(/\p{L}/gu) ?? []).length; return letters >= 4 && letters / t.length > 0.6 && !ADDRESS.test(plain(t)) && !amounts(t).length && !datesIn(t).length; });
  return { amount: amount > 0 ? amount : null, date, merchant: name ? trimEdges(name).slice(0, 60) : '', sure: Boolean(code?.amount) || (amount !== null && backed !== null), sums: [...sums] };
}
/** Dos lecturas de la misma foto con distinto contraste: lo que coincide es fiable y lo que se contradice se deja vacío. La suma de una sirve para confirmar el total de la otra. */
export function joinReads(a, b) {
  const pick = k => a[k] === b[k] || b[k] === null ? a[k] : a[k] === null ? b[k] : null, sums = [...a.sums ?? [], ...b.sums ?? []], summed = [a.amount, b.amount].filter(x => x !== null && sums.includes(x)), proved = summed.length && new Set(summed).size === 1 ? summed[0] : null;
  const known = a.sure && b.sure ? pick('amount') : a.sure ? a.amount : b.sure ? b.amount : proved, amount = known ?? (a.sure && b.sure ? null : pick('amount'));
  return { amount, date: pick('date'), merchant: a.merchant || b.merchant, sure: known !== null || (amount !== null && a.amount === b.amount) };
}
