// Lector mínimo de Excel (.xlsx): un ZIP con archivos XML. Solo lee valores; el navegador ya sabe descomprimir, así que no hace falta ninguna biblioteca.
import { AppError } from '../data/errors.js';

const LIMIT = 60e6;
async function inflate(data) { const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')), out = [], r = s.getReader(); let size = 0; for (;;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > LIMIT) { await r.cancel(); throw new AppError('El Excel es demasiado grande. Guárdalo con menos filas.'); } out.push(value); } return new Uint8Array(await new Blob(out).arrayBuffer()); }
async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let end = bytes.length - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--; if (end < 0) throw new Error('No es un ZIP');
  const files = new Map(); let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0 && v.getUint32(at, true) === 0x02014b50; i--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), n = v.getUint16(at + 28, true), offset = v.getUint32(at + 42, true), name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + n));
    files.set(name.toLowerCase(), async () => { const from = offset + 30 + v.getUint16(offset + 26, true) + v.getUint16(offset + 28, true), data = bytes.subarray(from, from + size); return new TextDecoder().decode(method === 8 ? await inflate(data) : data); });
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
const unescape = t => t.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, h, d, n) => n ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()] : String.fromCodePoint(parseInt(h ?? d, h ? 16 : 10)));
/** Recorre las etiquetas: { name, close, empty, attrs, text que sigue }. Ignora los prefijos de espacio de nombres. */
function* tags(xml) { for (const m of xml.matchAll(/<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>([^<]*)/g)) yield { name: m[2], close: Boolean(m[1]), empty: Boolean(m[4]), attr: k => { const a = new RegExp(`(?:^|[\\s:])${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(m[3]); return a ? unescape(a[1] ?? a[2]) : null; }, text: unescape(m[5]) }; }
const isDateFormat = f => /[dmy]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/^general$/i.test(f);
const column = ref => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Devuelve [{ name, rows }]. Las fechas salen como AAAA-MM-DD; los números, como números. */
export async function readXlsx(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new AppError('Es un Excel antiguo (.xls) o protegido con contraseña. Ábrelo y guárdalo como .xlsx o CSV.');
  let files; try { files = await unzip(bytes); } catch (e) { if (e instanceof AppError) throw e; throw new AppError('No se puede leer el Excel. Guárdalo de nuevo como .xlsx o CSV.'); }
  const read = async name => files.has(name) ? files.get(name)() : null, book = await read('xl/workbook.xml'); if (!book) throw new AppError('El archivo no es un libro de Excel.');
  const shared = []; { const xml = await read('xl/sharedstrings.xml'); let skip = false; for (const t of tags(xml ?? '')) { if (t.name === 'si' && !t.close) shared.push(''); if (t.name === 'rPh') skip = !t.close; if (t.name === 't' && !t.close && !skip) shared[shared.length - 1] += t.text; } }
  const formats = new Map(), dated = []; { let inside = false; for (const t of tags(await read('xl/styles.xml') ?? '')) { if (t.name === 'numFmt') formats.set(Number(t.attr('numFmtId')), t.attr('formatCode') ?? ''); if (t.name === 'cellXfs') inside = !t.close; if (inside && t.name === 'xf' && !t.close) { const id = Number(t.attr('numFmtId')); dated.push((id >= 14 && id <= 17) || id === 22 || (formats.has(id) && isDateFormat(formats.get(id)))); } } }
  const links = new Map(); for (const t of tags(await read('xl/_rels/workbook.xml.rels') ?? '')) if (t.name === 'Relationship') links.set(t.attr('Id'), t.attr('Target').replace(/^\/?(xl\/)?/, 'xl/').toLowerCase());
  let epoch = Date.UTC(1899, 11, 30); const sheets = []; for (const t of tags(book)) { if (t.name === 'workbookPr' && /^(1|true)$/.test(t.attr('date1904') ?? '')) epoch = Date.UTC(1904, 0, 1); if (t.name === 'sheet' && !t.close) sheets.push({ name: t.attr('name'), path: links.get(t.attr('id')) }); }
  const out = [];
  for (const { name, path } of sheets) {
    const xml = await read(path); if (!xml) continue; const rows = []; let row = null, cell = null, on = false;
    const finish = () => { if (!cell || !row) return; const { type, style, text, at } = cell; row[at] = type === 's' ? shared[Number(text)] ?? '' : type === 'str' || type === 'inlineStr' || type === 'e' || type === 'd' ? text : text === '' ? '' : type === 'b' ? text : dated[style] && Number(text) > 0 ? new Date(epoch + Math.floor(Number(text)) * 864e5).toISOString().slice(0, 10) : Number(text); cell = null; };
    for (const t of tags(xml)) {
      if (t.name === 'row') { if (!t.close) { row = []; rows.push(row); } }
      else if (t.name === 'c') { if (t.close) finish(); else { finish(); cell = { type: t.attr('t'), style: Number(t.attr('s') ?? 0), text: '', at: t.attr('r') ? column(t.attr('r')) : row.length }; if (t.empty) finish(); } }
      else if (t.name === 'v' || t.name === 't') { on = !t.close; if (on && cell) cell.text += t.text; }
    }
    out.push({ name, rows: rows.map(r => Array.from(r, c => c ?? '')).filter(r => r.some(c => c !== '')) });
  }
  return out.filter(s => s.rows.length);
}
