// Prepara el código del buzón que se pega en Google Apps Script: pone la clave y, si se quiere el bot, añade el lector de frases de la app.
const FILES = ['src/domain/dates.js', 'src/domain/icons.js', 'src/import/values.js', 'src/import/said.js', 'src/import/spoken.js', 'src/note/understand.js'], name = path => `_${path.split('/').at(-1).replace('.js', '')}`;
/** Apps Script no admite módulos: cada archivo pasa a ser una función que devuelve lo que exportaba. */
function wrap(path, source) {
  const out = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]);
  return `const ${name(path)} = (() => {\n${source.replace(/^import \{([^}]+)\} from '([^']+)';$/gm, (_, list, from) => `const {${list}} = ${name(from)};`).replace(/^export /gm, '')}\nreturn { ${out.join(', ')} };\n})();`;
}
/** read(ruta) → texto del archivo. */
export async function makeScript({ key, telegram, read }) {
  if (!/^[a-z0-9]{30,60}$/.test(key)) throw new Error('Clave no válida'); const base = (await read('buzon/codigo.js')).replace('__CLAVE__', key);
  if (!telegram) return base.replace(/^ *\/\/ TELEGRAM\n[^]*?^ *\/\/ FIN TELEGRAM\n?/gm, '');
  const parts = []; for (const f of FILES) parts.push(wrap(f, await read(f))); return `${base}\n// Lector de frases, copiado de la app.\n${parts.join('\n')}\nconst { understand } = _understand;\n`;
}
/** Clave al azar, de letras y cifras. */
export const secret = (length = 40) => { let out = ''; while (out.length < length) out += [...crypto.getRandomValues(new Uint8Array(length))].filter(b => b < 252).map(b => (b % 36).toString(36)).join(''); return out.slice(0, length); };
