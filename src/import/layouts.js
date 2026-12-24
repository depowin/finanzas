// Perfiles de lectura de extractos en PDF. Cada uno reconoce una maqueta por sus rótulos, no por el banco.
import { findIban, isoDate, monthNumber, plain, readAmount, readDate, tidy } from './values.js';
import { finish } from './statement.js';

const MONEY = '[\\d.]*\\d,\\d{2}', day = (d, m, y) => isoDate(Number(y), Number(m), Number(d));
const TYPES = /^(gutschrift(?:\s?\/\s?dauerauftrag| aus dauerauftrag)?|lastschrift|(?:echtzeit)?(?:überweisung|ueberweisung)|dauerauftrag(?:\s?\/\s?terminueberw\.?)?|terminüberweisung|gehalt\s?\/\s?rente|gehalt|entgelt|abschluss|zinsertrag|retoure|bargeldauszahlung|bargeldeinzahlung|kartenzahlung)\s+(?=\S)/i;

/** Con día y mes sueltos, el año es el que cae dentro del extracto. */
function near(d, m, from, to) { const y = Number(to.slice(0, 4)); return [y, y - 1, y + 1].map(k => day(d, m, k)).filter(Boolean).sort((a, b) => out(a, from, to) - out(b, from, to))[0] ?? null; }
const out = (d, from, to) => d < from ? Date.parse(from) - Date.parse(d) : d > to ? Date.parse(d) - Date.parse(to) : 0;
/** Une una línea de continuación al movimiento abierto, salvo que quede demasiado lejos: entonces es pie de página. */
const follows = (last, line) => last && last.page === line.page && last.y - line.y < line.size * 2.6 && last.y > line.y;
const describe = (kind, lines) => { const [first = '', ...rest] = lines.filter(Boolean); return { kind, payee: first || kind, text: tidy(rest.join(' ')) }; };

/** Maqueta con «Alter Saldo» y «Neuer Saldo»: fecha, tipo y nombre, importe; debajo, fecha valor y concepto. */
function readSaldo(lines) {
  const all = lines.map(l => l.text).join('\n'), balance = word => readAmount(new RegExp(`${word} (-?${MONEY})(?: (?:Euro|EUR|€))?`, 'i').exec(all)?.[1] ?? ''), rows = [], unread = [], start = new RegExp(`^(\\d{2}\\.\\d{2}\\.\\d{4}) (.+?) (-?${MONEY}-?)$`);
  let table = false, page = 0, open = null, last = null;
  for (const l of lines) {
    if (l.page !== page) { page = l.page; table = false; last = null; }
    if (/^Buchung\b.*\bBetrag\b/i.test(l.text)) { table = true; last = null; continue; } if (!table || /^Valuta$/i.test(l.text)) continue;
    if (/^(Neuer Saldo|Kunden-?Information)/i.test(l.text)) { table = false; open = null; continue; }
    const m = start.exec(l.text), right = l.cells.at(-1), isRow = m && (l.cells.length === 1 || new RegExp(`^-?${MONEY}-?$`).test(right.text));
    if (isRow) { const type = TYPES.exec(m[2])?.[1] ?? ''; open = { date: readDate(m[1]), valueDate: null, kind: type, payee: m[2].slice(type.length).trim() || type, notes: [], amount: readAmount(m[3]), balance: null }; rows.push(open); last = l; continue; }
    if (open && follows(last, l)) { const v = !open.valueDate && /^(\d{2}\.\d{2}\.\d{4})\s?(.*)$/.exec(l.text); if (v) open.valueDate = readDate(v[1]); if (!v && /^\d{2}\.\d{2}\.\d{4} /.test(l.text)) { unread.push(l.text.slice(0, 160)); open = { notes: [], valueDate: null }; } else open.notes.push(v ? v[2] : l.text); last = l; }
    else if (new RegExp(`^\\d{2}\\.\\d{2}\\..*${MONEY}`).test(l.text)) unread.push(l.text.slice(0, 160)); else open = null;
  }
  const period = /Kontoauszug (\p{L}+) (\d{4})/iu.exec(all), m = period && monthNumber(period[1]), from = m ? isoDate(period[2], m, 1) : null;
  return finish({ layout: 'saldo', iban: findIban(all), opening: balance('Alter Saldo'), closing: balance('Neuer Saldo'), from, to: from && new Date(Date.UTC(Number(period[2]), m, 0)).toISOString().slice(0, 10), rows: rows.map(({ notes, ...r }) => ({ ...r, text: tidy(notes.join(' ')) })), unread });
}

/** Maqueta con «alter Kontostand vom»: día y mes de contabilización y valor, tipo, importe con S o H; debajo, quién y concepto. */
function readKontostand(lines) {
  const all = lines.map(l => l.text).join('\n'), edge = word => { const m = new RegExp(`${word} Kontostand vom (\\d{2})\\.(\\d{2})\\.(\\d{4}) (?:EUR )?(${MONEY}) ?([SH])`, 'i').exec(all); return m ? { date: day(m[1], m[2], m[3]), amount: readAmount(m[4] + m[5]) } : { date: null, amount: null }; };
  const first = edge('alter'), end = edge('neuer'), rows = [], unread = [], start = new RegExp(`^(\\d{2})\\.(\\d{2})\\. (\\d{2})\\.(\\d{2})\\. (.+?) (${MONEY}) ?([SH])$`), from = first.date ?? end.date, to = end.date ?? first.date;
  let table = false, open = null, last = null;
  for (const l of lines) {
    if (/^alter Kontostand/i.test(l.text) || /^Übertrag von/i.test(l.text)) { table = true; open = null; continue; } if (/^neuer Kontostand/i.test(l.text)) break; if (/^Übertrag auf/i.test(l.text)) { table = false; open = null; continue; }
    const m = start.exec(l.text); if (m && from) { open = { date: near(m[1], m[2], from, to), valueDate: near(m[3], m[4], from, to), kind: tidy(m[5].replace(/\bPN:?\s?\d+/, '')), notes: [], amount: readAmount(m[6] + m[7]), balance: null }; rows.push(open); last = l; table = true; continue; }
    if (table && open && follows(last, l)) { if (/^\d{2}\.\d{2}\. \d{2}\.\d{2}\. /.test(l.text)) unread.push(l.text.slice(0, 160)); open.notes.push(l.text); last = l; } else if (table && new RegExp(`^\\d{2}\\.\\d{2}\\..*${MONEY}`).test(l.text)) unread.push(l.text.slice(0, 160)); else open = null;
  }
  return finish({ layout: 'kontostand', iban: findIban(all), opening: first.amount, closing: end.amount, from: first.date && first.date < (rows[0]?.date ?? '9') ? first.date : null, to: end.date, rows: rows.map(({ notes, kind, ...r }) => ({ ...r, ...describe(kind, notes) })), unread });
}

/** Maqueta en columnas con saldo en cada fila y filas de varias líneas, en alemán, inglés o español. */
const FLOW = { start: /UMSATZÜBERSICHT|ACCOUNT TRANSACTIONS|TRANSACCIONES DE CUENTA/, end: /^(BARMITTELÜBERSICHT|TRANSAKTIONSÜBERSICHT|CASH OVERVIEW|BALANCE OVERVIEW|TRANSACTION OVERVIEW|RESUMEN DEL? (EFECTIVO|BALANCE)|HINWEISE ZUM|NOTES (TO|ON)|NOTAS SOBRE)/i, head: /^(DATUM|DATE|FECHA)\b/, text: /^(BESCHREIBUNG|DESCRIPTION|DESCRIPCIÓN)/, noise: /^(ZAHLUNGS|DINERO|EINGANG|AUSGANG)/, invest: /^(handel|trade|operar|comercio)$/ };
const COIN = /^(?:€\s?-?[\d.,]*\d|-?[\d.,]*\d\s?€)$/, COINS = /€\s?-?[\d.,]*\d|-?[\d.,]*\d\s?€/g, coin = t => readAmount(t, /[.,]\d{2}\D*$/.exec(t)?.[0][0] ?? ',');

/** Fechas de la primera columna. Pueden ocupar una, dos o tres líneas: «08 Feb.» y debajo «2025». */
function flowDates(lines, limit) {
  const marks = []; let d = null;
  for (const l of lines) for (const c of l.cells) if (c.x < limit) for (const w of c.text.split(' ')) {
    if (/^\d{1,2}$/.test(w)) d = { day: w, month: null, ys: [l.y] };
    else if (d && !d.month && monthNumber(w)) { d.month = monthNumber(w); d.ys.push(l.y); }
    else if (d?.month && /^\d{4}$/.test(w)) { d.ys.push(l.y); marks.push({ date: isoDate(w, d.month, d.day), y: d.ys.reduce((a, b) => a + b) / d.ys.length, cells: [] }); d = null; }
  }
  return marks;
}
/** Reparte las líneas de una página entre sus fechas. El corte entre dos filas es el hueco más grande que haya entre ellas. */
function flowRows(lines, limit) {
  const marks = flowDates(lines, limit);
  marks.forEach((m, i) => {
    const next = marks[i + 1]; m.floor = -Infinity; if (!next) return;
    const ys = [m.y, ...lines.map(l => l.y).filter(y => y < m.y && y > next.y), next.y]; let gap = 0; ys.forEach((y, j) => { if (j && ys[j - 1] - y > gap + 0.5) { gap = ys[j - 1] - y; m.floor = (ys[j - 1] + y) / 2; } });
  });
  let last = null;
  for (const l of lines) {
    const m = marks.find(x => l.y > x.floor), far = l.size * 4; if (!m || (m === marks[0] && l.y - m.y > far) || (m === marks.at(-1) && last && last.y - l.y > far * 0.75)) continue;
    m.cells.push(...l.cells.filter(c => c.x >= limit || COIN.test(c.text))); last = l;
  }
  return marks;
}
/** El signo sale de cómo cambia el saldo; si no cuadra, de la columna en la que caen los demás ingresos o gastos. */
function flowSigns(rows, opening) {
  let before = opening; const list = rows.map(r => { const delta = before === null ? 0 : r.balance - before; before = r.balance; return { ...r, amount: delta && Math.abs(delta) === r.size ? delta : null }; });
  const column = sign => { const xs = list.filter(r => r.amount * sign > 0).map(r => r.x); return xs.length ? xs.reduce((a, b) => a + b) / xs.length : null; }, into = column(1), paid = column(-1);
  const enters = x => into !== null && (paid === null ? Math.abs(x - into) < 8 : Math.abs(x - into) < Math.abs(x - paid)) || (into === null && paid !== null && Math.abs(x - paid) >= 8);
  return list.map(({ size, x, amount, ...r }) => amount !== null ? { ...r, amount } : { ...r, amount: enters(x) ? size : -size, doubt: 'El saldo no confirma si entra o sale' });
}
function readFlow(lines) {
  const all = lines.map(l => l.text).join('\n'), begin = lines.findIndex(l => FLOW.start.test(l.text)), until = lines.findIndex((l, i) => i > begin && FLOW.end.test(l.text)), body = lines.slice(begin + 1, until < 0 ? undefined : until);
  const summary = lines.slice(0, begin).map(l => l.text.match(COINS)).find(m => m?.length === 4)?.map(coin) ?? null, head = body.find(l => FLOW.head.test(l.text)), kindAt = (head?.cells[1]?.x ?? 100) - 4, textAt = (head?.cells.find(c => FLOW.text.test(c.text))?.x ?? Infinity) - 4, rows = [], unread = [];
  for (const page of new Set(body.map(l => l.page))) {
    const list = body.filter(l => l.page === page), top = list.findIndex(l => FLOW.head.test(l.text));
    for (const m of flowRows(list.slice(top + 1).filter(l => !FLOW.noise.test(l.text)), kindAt)) {
      const money = m.cells.filter(c => COIN.test(c.text)).sort((a, b) => a.x - b.x), words = m.cells.filter(c => !COIN.test(c.text)), join = list => tidy(list.map(c => c.text).join(' ')), kind = join(words.filter(c => c.x < textAt)), text = join(words.filter(c => c.x >= textAt));
      if (money.length < 2 || !m.date) { if (words.length) unread.push(`${kind} ${text}`.trim().slice(0, 160)); continue; }
      rows.push({ date: m.date, valueDate: null, kind, payee: text || kind, text: '', balance: coin(money.at(-1).text), size: Math.abs(coin(money.at(-2).text)), x: money.at(-2).end, ...(FLOW.invest.test(plain(kind)) ? { invest: true } : {}) });
    }
  }
  const range = /(\d{1,2}) (\p{L}{3,})\.? (\d{4}) ?[-–] ?(\d{1,2}) (\p{L}{3,})\.? (\d{4})/u.exec(all);
  return finish({ layout: 'columnas', iban: findIban(all), opening: summary?.[0] ?? null, closing: summary?.[3] ?? null, from: range && isoDate(range[3], monthNumber(range[2]), range[1]), to: range && isoDate(range[6], monthNumber(range[5]), range[4]), rows: flowSigns(rows, summary?.[0] ?? null), unread });
}

/** Cualquier otro PDF con texto: líneas que empiezan por una fecha y terminan en un importe. */
function readPlain(lines) {
  const rows = [], unread = [], start = new RegExp(`^(\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})\\s+(?:\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}\\s+)?(.+?)\\s+([+-]?\\s?${MONEY}\\s?[SH+-]?)(?:\\s?(?:€|EUR))?$`); let open = null, last = null;
  for (const l of lines) { const m = start.exec(l.text), amount = m && readAmount(m[3]), date = m && readDate(m[1]); if (m && date && amount !== null) { open = { date, valueDate: null, kind: '', payee: m[2], notes: [], amount, balance: null }; rows.push(open); last = l; } else if (open && follows(last, l) && open.notes.length < 4) { open.notes.push(l.text); last = l; } else open = null; }
  return finish({ layout: 'otra', warn: 'No conocemos esta maqueta. Comprueba la fecha, el signo y el importe de cada fila.', iban: findIban(lines.map(l => l.text).join('\n')), rows: rows.map(({ notes, ...r }) => ({ ...r, text: tidy(notes.join(' ')) })), unread });
}

/** Elige el perfil. Devuelve null si el PDF no tiene texto (un escaneado) o no parece un extracto. */
export function readStatementPdf(lines) {
  if (!lines.length) return null; const all = lines.map(l => l.text).join('\n');
  const s = /(alter|neuer) Kontostand vom/i.test(all) ? readKontostand(lines) : /Alter Saldo/i.test(all) && /Neuer Saldo/i.test(all) && lines.some(l => /^Buchung\b.*\bBetrag\b/i.test(l.text)) ? readSaldo(lines) : lines.some(l => FLOW.start.test(l.text)) ? readFlow(lines) : readPlain(lines);
  return s.rows.length || s.unread.length || s.opening !== null ? s : null;
}
