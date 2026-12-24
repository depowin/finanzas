// Texto de un PDF, línea a línea y con su posición. La biblioteca se descarga de esta misma web la primera vez que se usa.
import { AppError } from '../data/errors.js';
import { tidy } from './values.js';

const HOME = new URL('../../vendor/pdfjs-6.5.438/', import.meta.url);
/** Trozos de texto sueltos → líneas con celdas. Una celda termina donde hay un hueco mayor que un espacio normal. */
export function linesOf(items, page) {
  const pieces = items.filter(i => i.str.trim() && Math.abs(i.transform[1]) < 0.01).map(i => ({ x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width, size: Math.abs(i.transform[3]) || 9, text: i.str })).sort((a, b) => b.y - a.y), rows = [];
  for (const p of pieces) { const row = rows.at(-1); if (row && Math.abs(row.y - p.y) < Math.max(2, p.size * 0.3)) row.parts.push(p); else rows.push({ y: p.y, parts: [p] }); }
  return rows.map(({ y, parts }) => {
    const cells = []; for (const p of parts.sort((a, b) => a.x - b.x)) { const c = cells.at(-1), gap = c ? p.x - c.end : 0; if (c && gap < p.size * 0.8) { c.text += (gap > p.size * 0.12 ? ' ' : '') + p.text; c.end = Math.max(c.end, p.end); } else cells.push({ x: p.x, end: p.end, text: p.text }); }
    for (const c of cells) c.text = tidy(c.text); return { page, y, size: parts[0].size, cells, text: cells.map(c => c.text).join(' ') };
  });
}
export async function readPdf(bytes, library = null) {
  const pdf = library ?? await import(new URL('pdf.min.js', HOME).href).catch(() => { throw new AppError('No se ha podido cargar el lector de PDF. Comprueba la conexión y vuelve a intentarlo.'); });
  if (!library) pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', HOME).href;
  // Se le pasa una copia: la biblioteca se queda con los bytes que recibe.
  const task = pdf.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, verbosity: 0 });
  try { const doc = await task.promise, lines = []; for (let i = 1; i <= doc.numPages; i++) lines.push(...linesOf((await (await doc.getPage(i)).getTextContent()).items, i)); return lines; }
  catch (e) { throw new AppError(e?.name === 'PasswordException' ? 'El PDF tiene contraseña. Guárdalo sin ella y vuelve a elegirlo.' : 'No se puede leer este PDF. Prueba a descargarlo de nuevo.'); }
  finally { await task.destroy(); }
}
