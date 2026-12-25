// Lee la foto de un recibo en el propio dispositivo. La foto no se guarda ni se envía: se descarta al terminar.
import { AppError } from '../data/errors.js';
import { readPdf } from '../import/pdf.js';
import { flatten } from '../import/photo.js';
import { joinReads, readReceipt } from '../import/receipt.js';
import { toRows } from '../import/rows.js';

const HOME = new URL('../../vendor/tesseract-7.0.0/', import.meta.url).href;
const SIMD = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);
/** Lleva la foto a un tamaño que se lee bien: reduce las grandes y amplía las pequeñas, como las que llegan por mensaje. Suavizarla un poco quita el grano sin borrar las letras. */
async function prepare(file) {
  let photo; try { photo = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new AppError('No se puede abrir esa imagen. Haz la foto en JPG o PNG.'); }
  const k = Math.min(2, 1800 / Math.min(photo.width, photo.height), 3600 / Math.max(photo.width, photo.height)), page = Object.assign(document.createElement('canvas'), { width: Math.round(photo.width * k), height: Math.round(photo.height * k) }), c = page.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high'; return { page, paint: (blur, even) => { c.filter = `blur(${blur}px)`; c.drawImage(photo, 0, 0, page.width, page.height); if (even) { const all = c.getImageData(0, 0, page.width, page.height); flatten(all.data, page.width, page.height); c.putImageData(all, 0, 0); } return page; }, clear: () => { photo.close(); page.width = page.height = 0; } };
}
async function readCode(file) { try { if (!('BarcodeDetector' in self)) return null; const image = await createImageBitmap(file), found = await new self.BarcodeDetector({ formats: ['qr_code'] }).detect(image); image.close(); return found.map(x => x.rawValue).find(t => t.startsWith('V0;')) ?? null; } catch { return null; } }

/** Con menos palabras claras, lo que falla es la foto; con más, es que el recibo no dice el total o la fecha de una forma conocida. */
const ENOUGH = 10;
/** tell(texto) avisa del progreso. Devuelve { amount, date, merchant, sure, legible } con null o vacío en lo que no se lea claro. */
export async function scanReceipt(file, today, tell) {
  if (file.type === 'application/pdf') { tell('Leyendo el recibo…'); return { ...readReceipt((await readPdf(new Uint8Array(await file.arrayBuffer()))).map(l => l.text).join('\n'), { today }), legible: true }; }
  tell('Preparando el lector…'); if (!WebAssembly.validate(SIMD)) throw new AppError('Este dispositivo no puede leer recibos. Escribe el importe a mano.');
  const [photo, qr] = await Promise.all([prepare(file), readCode(file)]); let worker = null, doing = '', said = '', clear = 0;
  try {
    const { createWorker } = (await import(`${HOME}tesseract.esm.min.js`)).default;
    worker = await createWorker('deu', 1, { workerPath: `${HOME}worker.min.js`, corePath: `${HOME}tesseract-core-simd-lstm.wasm.js`, langPath: HOME.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', logger: m => { if (m.status !== 'recognizing text') return; const part = Math.floor(m.progress * 4) * 25, now = part ? `${doing} ${part} %` : doing; if (now !== said) tell(said = now); } });
    // Se buscan las palabras sueltas y se juntan después en renglones, porque el papel casi nunca está plano. Primero con el papel blanqueado, que aguanta sombras y tinta gastada; si el total no queda confirmado, se lee otra vez la foto tal cual, con el contraste calculado por zonas.
    const read = async (says, blur, even, method) => {
      doing = says; await worker.setParameters({ tessedit_pageseg_mode: '11', thresholding_method: method }); const { blocks } = (await worker.recognize(photo.paint(blur, even), {}, { blocks: true })).data;
      const rows = toRows((blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.map(l => ({ base: l.baseline, words: l.words }))))); clear = Math.max(clear, rows.reduce((n, r) => n + r.clear.split(' ').filter(w => w.length > 2).length, 0)); return readReceipt(rows, { qr, today });
    }, first = await read('Leyendo el recibo…', 1.6, true, '0'), r = first.sure && first.date ? first : joinReads(first, await read('Leyendo otra vez para confirmarlo…', 0.7, false, '2'));
    return { ...r, legible: clear >= ENOUGH };
  } catch (e) { if (qr) return { ...readReceipt('', { qr, today }), legible: true }; throw e instanceof AppError ? e : new AppError('No se ha podido leer el recibo. Comprueba la conexión la primera vez o escríbelo a mano.'); }
  finally { photo.clear(); await worker?.terminate(); }
}
