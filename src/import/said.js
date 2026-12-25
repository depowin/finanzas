// Reconoce el nombre de una cuenta o de una categoría dicho con la voz, aunque el reconocimiento lo escriba de otra forma o solo se diga una parte.
import { plain } from './values.js';

/** Un texto reducido a cómo suena en español: «Volksbank» y «bolks bank» coinciden. */
export const sound = t => plain(t).replace(/&/g, 'y').replace(/[^\p{L}\p{N}]/gu, '').replace(/qu(?=[ei])|ck|c(?![eih])/g, 'k').replace(/gu(?=[ei])/g, 'g').replace(/c(?=[ei])|z/g, 's').replace(/[wv]/g, 'b').replace(/y/g, 'i').replace(/h/g, '').replace(/(.)\1+/g, '$1');
const LINK = new Set('de del la el los las y e mi nuestra nuestro categoria subcategoria'.split(' ')), COMMON = new Set('cuenta cuentas tarjeta banco gasto gastos ingreso ingresos otro otra otros otras varios cosas'.split(' '));
const parts = t => plain(t).split(/[^\p{L}\p{N}]+/u).filter(w => w && !LINK.has(w)), key = list => sound(list.join(' '));
/** Letras que hay que cambiar para pasar de un texto a otro. Deja de contar al pasar de max. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1; let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))); row = next; }
  return row.at(-1);
}
const near = (a, b) => { const n = Math.min(a.length, b.length), max = n > 7 ? 2 : n > 4 ? 1 : 0; return max > 0 && distance(a, b, max) <= max; };
/** Trozos seguidos de un nombre que lo distinguen: de «Banco Ejemplo Común», «común» y «ejemplo común». */
function pieces(name) { const w = parts(name), out = []; for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) { const some = w.slice(i, j); if (some.some(x => x.length > 2 && !COMMON.has(x))) out.push(key(some)); } return out; }

/**
 * Busca al principio de words uno de los nombres. options: [{ id, name, under }], con under si está dentro de otra: «limpieza» y «casa limpieza» valen para «Casa › Limpieza».
 * Primero el nombre entero, después lo que casi suena igual y al final una parte que no comparta con otro. whole: solo el nombre entero.
 * Devuelve { option, used }, con cuántas palabras ocupa, o null si no hay ninguno o no se sabe cuál.
 */
export function findName(words, options, { whole = false } = {}) {
  const list = options.map(option => { const { name, under } = option, own = parts(name).length ? parts(name) : [plain(name)]; return { option, full: [own, ...(under ? [[...parts(under), ...own], [...own, ...parts(under)]] : [])].map(key), some: whole ? [] : pieces(name) }; });
  const heard = []; for (let n = Math.min(words.length, 8); n > 0; n--) if (parts(words[n - 1]).length) heard.push([n, key(parts(words.slice(0, n).join(' ')))]);
  for (const fits of [(x, t) => x.full.includes(t), (x, t) => x.full.some(k => near(k, t)), (x, t) => x.some.includes(t), (x, t) => x.some.some(k => near(k, t))]) for (const [used, text] of heard) {
    const found = list.filter(x => fits(x, text)), main = found.filter(x => !x.option.under), hit = found.length === 1 ? found[0] : main.length === 1 ? main[0] : null; if (hit) return { option: hit.option, used }; if (found.length) return null;
  }
  return null;
}
