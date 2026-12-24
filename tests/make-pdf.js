// Escribe PDF sencillos con datos inventados, para probar la lectura de extractos sin usar ninguno real.
const CP = { '€': 0x80, '–': 0x96, '·': 0xb7 }, code = c => CP[c] ?? c.charCodeAt(0), safe = t => [...t].map(c => { const n = code(c); return n > 126 || '()\\'.includes(c) ? `\\${n.toString(8).padStart(3, '0')}` : c; }).join('');
const wide = t => [...t].reduce((a, c) => a + (/[.,: ]/.test(c) ? 0.278 : c === '-' ? 0.333 : 0.556), 0);
/** pages: listas de [x, y, texto, { size, right, turn }]. right alinea el final del texto en x. */
export function makePdf(pages) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]/Count ${pages.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'];
  for (const texts of pages) {
    const body = texts.map(([x, y, t, { size = 9, right, turn } = {}]) => `BT /F1 ${size} Tf ${turn ? '0 1 -1 0' : '1 0 0 1'} ${(right ? x - wide(t) * size : x).toFixed(2)} ${y} Tm (${safe(t)}) Tj ET`).join('\n');
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${objects.length + 2} 0 R>>`, `<</Length ${body.length}>>stream\n${body}\nendstream`);
  }
  let out = '%PDF-1.4\n'; const at = []; objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj${o}endobj\n`; });
  const start = out.length; out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}
const R = { right: true }, NUM = c => { const t = (Math.abs(c) / 100).toFixed(2).split('.'); return `${c < 0 ? '-' : ''}${t[0].replace(/\B(?=(\d{3})+$)/g, '.')},${t[1]}`; };
/** Reparte movimientos en páginas. draw(página, y, movimiento) devuelve la altura que ocupa. */
function flow(rows, head, draw, top, bottom = 90) { const pages = []; let p = null, y = 0; const open = () => { p = []; pages.push(p); y = head(p, pages.length); }; open(); for (const r of rows) { if (y - 40 < bottom) { p.end = y; open(); } y -= draw(p, y, r); } p.end = y; return pages; }

/** Maqueta de «Alter Saldo». rows: [fecha, valor, tipo, quién, concepto[], céntimos] */
export function saldoPdf({ month = 'März 2027', opening, closing, rows, breakAt }) {
  const pages = flow(rows, (p, n) => { p.push([20, 400, '34XYZ1234567890_T', { size: 6, turn: true }], [56, 800, n === 1 ? 'Girokonto Nummer 1234567890' : `Girokonto Nummer 1234567890`], [500, 800, `Seite ${n} von 9`]); let y = 760; if (n === 1) { p.push([56, 780, `Kontoauszug ${month}`, { size: 14 }], [330, 740, 'Alter Saldo'], [540, 740, `${NUM(opening)} Euro`, R], [330, 726, 'Neuer Saldo'], [540, 726, `${NUM(closing)} Euro`, R], [56, 726, 'IBAN DE12 3456 7890 1234 5678 90']); y = 690; } p.push([56, y, 'Buchung'], [110, y, 'Buchung / Verwendungszweck'], [540, y, 'Betrag (EUR)', R], [56, y - 12, 'Valuta']); return y - 30; },
    (p, y, [date, value, kind, who, notes, amount]) => { p.push([56, y, date], [110, y, `${kind} ${who}`], [540, y, breakAt === who ? 'xx' : NUM(amount), R], [56, y - 11, value]); notes.forEach((t, i) => p.push([110, y - 11 * (i + 1), t])); return 11 * (Math.max(1, notes.length) + 1) + 4; });
  const p = pages.at(-1); p.push([110, p.end, 'Neuer Saldo'], [540, p.end, NUM(closing), R], [56, p.end - 30, 'Kunden-Information'], [56, p.end - 42, '01.01.2027 Aviso de ejemplo que no es un movimiento 5,00']); pages.forEach(q => q.push([56, 40, 'Banco de ejemplo, calle inventada 1', { size: 7 }])); return makePdf(pages);
}
/** Maqueta de «alter Kontostand». rows: [dd.mm., dd.mm., tipo, quién, concepto[], céntimos] */
export function kontostandPdf({ from, to, opening, closing, rows }) {
  const S = c => `${NUM(Math.abs(c))} ${c < 0 ? 'S' : 'H'}`; let sum = opening; const marks = [];
  const pages = flow(rows, (p, n) => { p.push([56, 800, 'Kontoauszug Nr. 3/2027'], [400, 800, `erstellt am 01.04.2027 08:00 Blatt ${n} von 9`], [56, 780, 'IBAN: DE12 3456 7890 1234 5678 90'], [56, 740, 'Bu-Tag'], [92, 740, 'Wert'], [128, 740, 'Vorgang']); if (n === 1) p.push([128, 722, `alter Kontostand vom ${from}`], [540, 722, S(opening), R]); else { p.push([128, 722, `Übertrag von Blatt ${n - 1}`], [540, 722, S(sum), R]); marks.push([n - 2, S(sum)]); } return 704; },
    (p, y, [d, v, kind, who, notes, amount]) => { sum += amount; p.push([56, y, d], [92, y, v], [128, y, `${kind} PN:931`], [540, y, S(amount), R]); [who, ...notes].forEach((t, i) => p.push([140, y - 11 * (i + 1), t])); return 11 * (notes.length + 2) + 2; });
  for (const [i, t] of marks) pages[i].push([128, pages[i].end - 6, `Übertrag auf Blatt ${i + 2}`], [540, pages[i].end - 6, t, R]);
  const p = pages.at(-1); p.push([128, p.end - 6, `neuer Kontostand vom ${to}`], [540, p.end - 6, S(closing), R], [56, p.end - 60, '05.03. 05.03. Texto legal de ejemplo 9,99 S']); return makePdf(pages);
}
/** Maqueta en columnas con saldo por fila. rows: [dd, mes, aaaa, tipo, descripción[], céntimos] */
export function columnsPdf({ from, to, opening, rows, english = false }) {
  const w = english ? { a: 'ACCOUNT STATEMENT SUMMARY', b: ['PRODUCT', 'OPENING BALANCE', 'MONEY IN', 'MONEY OUT', 'ENDING BALANCE'], c: 'ACCOUNT TRANSACTIONS', d: ['DATE', 'TYPE', 'DESCRIPTION', 'MONEY IN', 'MONEY OUT', 'BALANCE'], e: 'BALANCE OVERVIEW', p: 'Cash account' } : { a: 'KONTOÜBERSICHT', b: ['PRODUKT', 'ANFANGSSALDO', 'ZAHLUNGSEINGANG', 'ZAHLUNGSAUSGANG', 'ENDSALDO'], c: 'UMSATZÜBERSICHT', d: ['DATUM', 'TYP', 'BESCHREIBUNG', 'ZAHLUNGSEINGANG', 'ZAHLUNGSAUSGANG', 'SALDO'], e: 'BARMITTELÜBERSICHT', p: 'Cashkonto' };
  const E = c => english ? `€${NUM(c).replace(/[.,]/g, x => x === '.' ? ',' : '.')}` : `${NUM(c)} €`; let sum = opening; const into = rows.filter(r => r[5] > 0).reduce((a, r) => a + r[5], 0), paid = -rows.filter(r => r[5] < 0).reduce((a, r) => a + r[5], 0), s7 = { size: 7 };
  const pages = flow(rows, (p, n) => { let y = 780; if (n === 1) { p.push([56, 800, 'BANCO DE EJEMPLO'], [400, 800, `DATUM ${from} - ${to}`], [400, 788, 'IBAN DE12345678901234567890'], [56, 750, w.a], ...w.b.map((t, i) => [[56, 160, 260, 370, 480][i], 735, t, s7]), [56, 720, w.p], [160, 720, E(opening)], [260, 720, E(into)], [370, 720, E(paid)], [480, 720, E(opening + into - paid)], [56, 690, w.c]); y = 675; } p.push(...w.d.map((t, i) => [[56, 100, 180, 345, 425, 505][i], y, t, s7])); return y - 26; },
    (p, y, [d, m, a, kind, text, amount]) => { sum += amount; const h = Math.max(2, text.length) * 10, mid = y - h / 2; p.push([56, mid + 5, `${d} ${m}`], [56, mid - 5, a], [100, mid, kind], [amount > 0 ? 345 : 425, mid, E(Math.abs(amount))], [505, mid, E(sum)]); text.forEach((t, i) => p.push([180, mid + (text.length - 1) * 5 - i * 10, t])); return h + 14; });
  const p = pages.at(-1); p.push([56, p.end - 20, w.e], [56, p.end - 34, '05 März 2027 TREUHAND 99,99 € 1,00 €']); pages.forEach((q, i) => q.push([56, 40, 'Banco de ejemplo GmbH www.example.com', s7], [500, 40, `Seite ${i + 1} von ${pages.length}`, s7])); return makePdf(pages);
}
