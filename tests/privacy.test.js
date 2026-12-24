// El repositorio es público: esta prueba falla si se cuela un correo real, un token o un secreto.
import test from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { readFileSync } from 'node:fs';
test('sin correos, tokens ni secretos en el repositorio', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n').filter(f => /\.(js|json|html|css|md|yml|webmanifest|txt)$/.test(f) && !f.endsWith('privacy.test.js') && !f.startsWith('vendor/')); assert.ok(files.length > 10);
  for (const f of files) { const t = readFileSync(f, 'utf8'); for (const m of t.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi) || []) assert.match(m, /@example\.com$/i, `${f}: ${m}`); assert.doesNotMatch(t, /ya29\.[\w-]{10}|GOCSPX-|AIza[\w-]{30}|-----BEGIN/, f); }
});
