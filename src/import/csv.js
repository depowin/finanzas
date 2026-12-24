// Archivos de texto separados por comas, puntos y comas o tabuladores.
/** Los bancos alemanes alternan entre UTF-8 y Windows-1252 sin avisar. */
export function decodeText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
export function parseCsv(text, delimiter, limit = Infinity) {
  const rows = []; let row = [], cell = '', quoted = false, was = false;
  const endCell = () => { row.push(was ? cell : cell.trim()); cell = ''; was = false; }, endRow = () => { endCell(); if (row.length > 1 || row[0]) rows.push(row); row = []; };
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    // Unas comillas en mitad de un texto sin entrecomillar son parte del texto.
    else if (c === '"' && !cell.trim()) { quoted = was = true; cell = ''; } else if (c === delimiter) endCell(); else if (c === '\n') endRow(); else if (c === '\r') { if (text[i + 1] !== '\n') endRow(); } else if (!was) cell += c;
  }
  if (cell || row.length) endRow(); return rows;
}
/** El separador que reparte más filas en el mismo número de columnas. */
export function guessDelimiter(text) {
  const score = d => { const counts = new Map(); for (const r of parseCsv(text, d, 80)) if (r.length > 1) counts.set(r.length, (counts.get(r.length) || 0) + 1); return Math.max(0, ...[...counts].map(([n, times]) => times * Math.min(n, 12))); };
  return [';', ',', '\t', '|'].map(d => [d, score(d)]).sort((a, b) => b[1] - a[1])[0][0];
}
export const readCsv = bytes => { const text = decodeText(bytes).replace(/^\ufeff/, ''); return parseCsv(text, guessDelimiter(text)); };
