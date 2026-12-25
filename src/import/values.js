// Textos, importes y fechas tal como los escriben los bancos. Los importes salen en céntimos y las fechas como AAAA-MM-DD.
import { isDate } from '../domain/dates.js';
import { withoutIcons } from '../domain/icons.js';

export const tidy = t => String(t ?? '').replace(/\s+/g, ' ').trim();
/** Sin tildes, mayúsculas, emoticonos ni espacios de más: para comparar, nunca para mostrar. */
export const plain = t => tidy(withoutIcons(String(t ?? ''))).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLowerCase();

/** Importe en millonésimas, para sumar sin perder decimales antes de redondear. null si no es un importe. */
export function micros(cell, decimal = ',') {
  if (typeof cell === 'number') return Number.isFinite(cell) ? Math.round(cell * 1e6) : null;
  let t = String(cell ?? '').replace(/[\s\u00a0\u202f'’]|€|eur$|^eur/gi, '').replace(/[\u2212\u2013]/g, '-'), sign = 1;
  const side = /^([\d.,+-]+)([SH])$/i.exec(t); if (side) { t = side[1]; if (side[2].toUpperCase() === 'S') sign = -1; }
  const m = /^([+-]?)([\d.,]*\d)([+-]?)$/.exec(t); if (!m || (m[1] && m[3])) return null;
  if (m[1] === '-' || m[3] === '-') sign = -sign;
  const parts = m[2].split(decimal), group = decimal === ',' ? '.' : ','; if (parts.length > 2) return null;
  if (parts[0].includes(group) && !/^\d{1,3}([.,]\d{3})+$/.test(parts[0])) return null;
  const whole = parts[0].split(group).join('') || '0', rest = parts[1] ?? ''; if (!/^\d{1,11}$/.test(whole) || !/^\d*$/.test(rest)) return null;
  return sign * (Number(whole) * 1e6 + Number(rest.slice(0, 6).padEnd(6, '0'))) || 0;
}
/** Redondeo al céntimo, alejándose del cero en los medios. */
export const toCents = m => m === null ? null : Math.sign(m) * Math.round(Math.abs(m) / 1e4) || 0;
export const readAmount = (cell, decimal) => toCents(micros(cell, decimal));

/** Qué signo separa los decimales en una columna. Un valor como 1.234 no decide nada por sí solo. */
export function guessDecimal(cells) {
  let comma = 0, dot = 0;
  for (const c of cells) {
    if (typeof c === 'number') continue; const t = String(c ?? '').replace(/[^\d.,]/g, ''), last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.')); if (last < 0) continue;
    const both = t.includes(',') && t.includes('.'), many = t.split(t[last]).length > 2, tail = t.length - last - 1; if (many && !both) { if (t[last] === ',') dot++; else comma++; continue; }
    if (both || tail !== 3) { if (t[last] === ',') comma++; else dot++; }
  }
  return dot > comma ? '.' : ',';
}

const MONTH = { jan: 1, ene: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, avr: 4, mai: 5, may: 5, jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, ago: 8, aou: 8, sep: 9, set: 9, okt: 10, oct: 10, nov: 11, dez: 12, dic: 12, dec: 12 };
export const monthNumber = word => { const w = plain(word); return MONTH[w.slice(0, 4)] ?? MONTH[w.slice(0, 3)] ?? null; };
export const isoDate = (y, m, d) => { const t = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isDate(t) ? t : null; };
const year = y => y.length === 2 ? 2000 + Number(y) : Number(y);
/** order: 'dmy' o 'mdy', solo para fechas con números sueltos. Las que empiezan por el año no dejan duda. */
export function readDate(cell, order = 'dmy') {
  const t = tidy(cell); let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(t); if (m) return isoDate(m[1], m[2], m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(t); if (m) return order === 'mdy' ? isoDate(year(m[3]), m[1], m[2]) : isoDate(year(m[3]), m[2], m[1]);
  m = /^(\d{1,2})\.? (\p{L}{3,})\.? (\d{4})$/u.exec(t); return m && monthNumber(m[2]) ? isoDate(m[3], monthNumber(m[2]), m[1]) : null;
}
/** Solo hay que leer mes/día si alguna fecha no puede ser día/mes. */
export const guessOrder = cells => cells.some(c => readDate(c, 'dmy') === null && readDate(c, 'mdy')) ? 'mdy' : 'dmy';

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g;
/** Final del IBAN: basta para reconocer una cuenta propia y no hace falta guardar más. */
export const ibanTail = t => { const s = String(t ?? '').replace(/\s/g, '').toUpperCase(); return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) ? s.slice(-10) : null; };
export function findIban(text) { for (const m of String(text ?? '').matchAll(IBAN)) { const s = m[0].replace(/\s/g, ''), cut = s.startsWith('DE') ? s.slice(0, 22) : s, tail = ibanTail(cut); if (tail) return tail; } return null; }
