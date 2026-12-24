// Lee la foto de un recibo en el propio dispositivo. La foto no se guarda ni se envía: se descarta al terminar.
import { AppError } from '../data/errors.js';
import { readPdf } from '../import/pdf.js';
import { joinReads, readReceipt } from '../import/receipt.js';

const HOME = new URL('../../vendor/tesseract-7.0.0/', import.meta.url).href;
const SIMD = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);
/** Reduce la foto a un tamaño que se lee bien. Suavizarla un poco quita el grano sin borrar las letras. */
async function prepare(file) {
  let photo; try { photo = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new AppError('No se puede abrir esa imagen. Haz la foto en JPG o PNG.'); }
  const k = Math.min(1, 1800 / Math.min(photo.width, photo.height), 3600 / Math.max(photo.width, photo.height)), page = Object.assign(document.createElement('canvas'), { width: Math.round(photo.width * k), height: Math.round(photo.height * k) }), c = page.getContext('2d');
  c.imageSmoothingQuality = 'high'; return { page, paint: blur => { c.filter = `blur(${blur}px)`; c.drawImage(photo, 0, 0, page.width, page.height); return page; }, clear: () => { photo.close(); page.width = page.height = 0; } };
}
async function readCode(file) { try { if (!('BarcodeDetector' in self)) return null; const image = await createImageBitmap(file), found = await new self.BarcodeDetector({ formats: ['qr_code'] }).detect(image); image.close(); return found.map(x => x.rawValue).find(t => t.startsWith('V0;')) ?? null; } catch { return null; } }

/** tell(texto) avisa del progreso. Devuelve { amount, date, merchant, sure } con null o vacío en lo que no se lea claro. */
export async function scanReceipt(file, today, tell) {
  if (file.type === 'application/pdf') { tell('Leyendo el recibo…'); return readReceipt((await readPdf(new Uint8Array(await file.arrayBuffer()))).map(l => l.text).join('\n'), { today }); }
  tell('Preparando el lector…'); if (!WebAssembly.validate(SIMD)) throw new AppError('Este dispositivo no puede leer recibos. Escribe el importe a mano.');
  const [photo, qr] = await Promise.all([prepare(file), readCode(file)]); let worker = null;
  try {
    const { createWorker } = (await import(`${HOME}tesseract.esm.min.js`)).default;
    worker = await createWorker('deu', 1, { workerPath: `${HOME}worker.min.js`, corePath: `${HOME}tesseract-core-simd-lstm.wasm.js`, langPath: HOME.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', logger: m => { if (m.status === 'recognizing text') tell('Leyendo el recibo…'); } });
    // Primero con el contraste calculado por zonas, que aguanta sombras. Si el total no queda confirmado, se lee otra vez de otra forma.
    const read = async (blur, method) => { await worker.setParameters({ tessedit_pageseg_mode: '6', thresholding_method: method }); return readReceipt((await worker.recognize(photo.paint(blur))).data.text, { qr, today }); }, first = await read(0.7, '2');
    return first.sure && first.date ? first : joinReads(first, await read(1.6, '0'));
  } catch (e) { if (qr) return readReceipt('', { qr, today }); throw e instanceof AppError ? e : new AppError('No se ha podido leer el recibo. Comprueba la conexión la primera vez o escríbelo a mano.'); }
  finally { photo.clear(); await worker?.terminate(); }
}
