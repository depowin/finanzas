// Del archivo elegido a algo que la app entiende. Todo ocurre en el dispositivo.
import { AppError } from '../data/errors.js';
import { readCsv } from './csv.js';
import { readXlsx } from './xlsx.js';
import { readPdf } from './pdf.js';
import { readStatementPdf } from './layouts.js';
import { defaultSettings, findHeader, readTable, signature } from './table.js';
import { gatheredHeader, readGathered } from './gathered.js';

/** Devuelve { format, statement } o, si no se reconocen las columnas, { format, table, settings }. Si trae varias cuentas, { format, set }. saved: formatos ya guardados. */
export async function readFile(file, saved = [], today = new Date().toISOString().slice(0, 10)) {
  if (file.size > 20e6) throw new AppError('El archivo pesa demasiado para ser un extracto.');
  const bytes = new Uint8Array(await file.arrayBuffer()), is = (...codes) => codes.every((c, i) => bytes[i] === c); if (!bytes.length) throw new AppError('El archivo está vacío.');
  if (is(0x25, 0x50, 0x44, 0x46)) {
    const statement = readStatementPdf(await readPdf(bytes)); if (!statement) throw new AppError('No se encuentran movimientos en el PDF. Si es una foto o un escaneado, descarga el extracto original del banco.');
    return { format: 'pdf', sign: `pdf:${statement.layout}`, statement };
  }
  const excel = is(0x50, 0x4b) || is(0xd0, 0xcf); let table, sheet = '';
  if (excel) { const sheets = await readXlsx(bytes), best = sheets.find(s => findHeader(s.rows) >= 0) ?? sheets.sort((a, b) => b.rows.length - a.rows.length)[0]; table = best?.rows; sheet = best?.name; }
  else { if (bytes.subarray(0, 2000).filter(b => b === 0).length > 20 && !is(0xff, 0xfe) && !is(0xfe, 0xff)) throw new AppError('Ese tipo de archivo no se puede importar. Elige un PDF, un CSV o un Excel.'); table = readCsv(bytes); }
  if (!table?.length || Math.max(...table.map(r => r.length)) < 2) throw new AppError('No se encuentran columnas en el archivo. Elige un PDF, un CSV o un Excel del banco.');
  if (gatheredHeader(table) >= 0) { const set = readGathered(table, { names: [file.name, sheet], today }); if (!set.accounts.length) throw new AppError('El archivo no trae ningún movimiento.'); return { format: excel ? 'xlsx' : 'csv', sign: `${excel ? 'xlsx' : 'csv'}:varias`, set }; }
  const format = excel ? 'xlsx' : 'csv', guess = defaultSettings(table), known = saved.find(p => p.columns && p.sign === `${format}:${guess.signature}`) ?? saved.find(p => p.columns && table.slice(0, 40).some(r => p.sign === `${format}:${signature(r)}`));
  const settings = known ? { ...guess, ...known, header: table.findIndex(r => known.sign === `${format}:${signature(r)}`), known: true } : guess, result = { format, sign: known?.sign ?? `${format}:${guess.signature}`, table, settings };
  return settings.known ? { ...result, ...useColumns(result) } : result;
}
export function useColumns({ table, settings }) {
  const statement = readTable(table, settings); if (!statement.rows.length) throw new AppError('Con esas columnas no sale ningún movimiento. Revisa la fecha y el importe.'); return { statement };
}
