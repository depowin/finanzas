// El trabajador de la app (sw.js) abre siempre lo guardado, y solo descarga una versión nueva si cambia su nombre. El nombre sale del contenido, así que no se puede publicar un cambio sin renovarlo.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createHash } from 'node:crypto'; import { readdirSync, readFileSync } from 'node:fs';
const sw = readFileSync('sw.js', 'utf8'), files = [.../const FILES = \[(.+?)\];/s.exec(sw)[1].matchAll(/'([^']+)'/g)].map(m => m[1]), hash = b => createHash('sha256').update(b).digest();

test('sw.js guarda todo el código de la app', () => { const code = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js')).map(f => `src/${f.replaceAll('\\', '/')}`); assert.deepEqual(code.filter(f => !files.includes(f)), []); assert.equal(new Set(files).size, files.length); });
test('la versión de sw.js corresponde al contenido', () => { const version = hash(Buffer.concat(files.map(f => hash(readFileSync(f === './' ? 'index.html' : f))))).toString('hex').slice(0, 16); assert.equal(/const VERSION = '(\w+)'/.exec(sw)?.[1], version, `Ha cambiado algún archivo: pon VERSION = '${version}' en sw.js`); });
