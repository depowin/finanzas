// Cambiar algo que otra persona tocó después de lo que se estaba viendo. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { ConflictError } from '../src/data/errors.js'; import { ifUnseen, view } from '../src/data/unseen.js';

test('no se pisa lo que otra persona cambió después de lo que se veía', async () => {
  const p = new MemoryProvider({ author: 'alba@example.com' }), add = (name, kind = 'expense') => p.save('Categories', { name, kind }), a = await add('Ocio'), b = await add('Casa'), seen = view(p), update = [{ table: 'Categories', op: 'update', record: { ...a, name: 'Otra' } }], check = list => ifUnseen(p, seen, list, 'Ha cambiado');
  assert.equal(check(update), update, 'sin cambios ajenos, sigue');
  await p.save('Categories', { ...b, name: 'Hogar' }); assert.equal(check(update), update, 'lo que cambió es otra cosa'); assert.doesNotThrow(() => check([{ table: 'Categories', op: 'update', record: { ...b } }]), 'lo cambió la misma persona');
  p.author = 'bruno@example.com'; await p.save('Categories', { ...a, name: 'Cine' }); p.author = 'alba@example.com';
  assert.throws(() => check(update), e => e instanceof ConflictError && e.message === 'Ha cambiado'); assert.throws(() => check([{ table: 'Categories', op: 'delete', record: a }]), ConflictError);
  assert.throws(() => check([{ table: 'Categories', op: 'update', record: { ...p.get('Categories', a.id), name: 'Encima' } }]), ConflictError, 'tampoco con la versión nueva, si no se ha visto');
  const fresh = await add('Nueva'); assert.doesNotThrow(() => check([{ table: 'Categories', op: 'update', record: fresh }, { table: 'Categories', op: 'create', record: { name: 'Más', kind: 'expense' } }])); assert.doesNotThrow(() => ifUnseen(p, view(p), update, ''));
});
