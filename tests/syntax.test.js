// Las pantallas no se cargan en las demás pruebas: aquí se comprueba al menos que todo el código se puede leer.
import test from 'node:test'; import assert from 'node:assert/strict'; import { execFile } from 'node:child_process'; import { readdirSync } from 'node:fs'; import { promisify } from 'node:util';
test('todos los archivos de código se pueden leer', async () => {
  const run = promisify(execFile), files = [...readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js')).map(f => `src/${f}`), 'sw.js', 'buzon/codigo.js']; assert.ok(files.length > 60);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let f; (f = files.pop());) await run(process.execPath, ['--check', f]); }));
});
