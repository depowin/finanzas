// Copia de los datos en el dispositivo: se abre sin Google y, antes de guardar, se vuelve a leer el documento. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { FakeGoogle } from './fake-google.js'; import { googleApi } from '../src/data/google-api.js'; import { SheetsProvider } from '../src/data/sheets.js'; import { AccessError, ConflictError, SessionError } from '../src/data/errors.js'; import { asOf } from '../src/domain/dates.js';

const ALBA = { name: 'Alba', email: 'alba@example.com' }, BRUNO = { name: 'Bruno', email: 'bruno@example.com' };
async function family() {
  const g = new FakeGoogle(), asked = [], link = (email, token = () => email) => googleApi({ getToken: token, fetch: (url, o) => { asked.push(url); return g.as(email)(url, o); }, wait: async () => {} });
  const alba = await SheetsProvider.create({ call: link(ALBA.email), user: ALBA }), account = await alba.save('Accounts', { name: 'Común', type: 'bank', openingBalance: 1000, openingDate: '2027-01-01', currency: 'EUR', liquid: true, status: 'active' });
  const doc = g.docs.get(alba.documentId); doc.roles[BRUNO.email] = 'writer'; doc.granted.add(BRUNO.email); const bruno = new SheetsProvider({ call: link(BRUNO.email), documentId: alba.documentId, author: BRUNO.email }); await bruno.open(BRUNO);
  /** Lo que vuelve del dispositivo es una copia, no los mismos objetos. */
  const reopen = (token = () => ALBA.email, kept = structuredClone(alba.snapshot())) => SheetsProvider.restore(kept, { call: link(ALBA.email, token), author: ALBA.email });
  return { g, doc, asked, alba, bruno, account, reopen };
}

test('la copia muestra lo mismo sin preguntar nada a Google', async () => {
  const { alba, asked, account, reopen } = await family(); asked.length = 0; const p = reopen(() => null);
  assert.deepEqual(p.exportAll().tables, alba.exportAll().tables); assert.deepEqual(p.get('Accounts', account.id), account); assert.deepEqual(p.capabilities, alba.capabilities); assert.deepEqual(p.getConfig(), alba.getConfig()); assert.equal(p.loadedAt, alba.loadedAt); assert.equal(p.opened, false); assert.equal(asked.length, 0);
});
test('la copia no lleva el permiso de Google', async () => { const { alba } = await family(); assert.doesNotMatch(JSON.stringify(alba.snapshot()), /Bearer|token/i); });
test('sin sesión no se puede guardar desde la copia', async () => { const { account, reopen } = await family(); await assert.rejects(reopen(() => null).save('Accounts', { ...account, name: 'Otra' }), SessionError); });
test('al actualizar llega lo que guardó la otra persona, y entonces se puede guardar', async () => {
  const { bruno, account, reopen, alba } = await family(), kept = structuredClone(alba.snapshot()); await bruno.save('Accounts', { ...account, name: 'De los dos' }); const p = reopen(undefined, kept); assert.equal(p.get('Accounts', account.id).name, 'Común');
  await p.refresh(ALBA); assert.equal(p.opened, true); assert.equal(p.get('Accounts', account.id).name, 'De los dos'); await assert.rejects(p.save('Accounts', { ...account, name: 'Mía' }), ConflictError);
  await p.save('Accounts', { ...p.get('Accounts', account.id), name: 'Mía' }); assert.equal(p.conflicts().length, 0); assert.equal(p.list('Users').length, 2, 'no se apunta dos veces a la misma persona');
});
test('la primera vez comprueba el acceso y después solo lee', async () => {
  const { asked, reopen, doc } = await family(), p = reopen(); asked.length = 0; await p.refresh(ALBA); assert.equal(asked.length, 3); asked.length = 0; await p.refresh(ALBA); assert.equal(asked.length, 1);
  doc.roles[ALBA.email] = 'reader'; const q = reopen(); assert.equal(q.capabilities.canEdit, true); await q.refresh(ALBA); assert.equal(q.capabilities.canEdit, false); delete doc.roles[ALBA.email]; await assert.rejects(reopen().refresh(ALBA), AccessError);
});
test('una copia de otra versión del modelo no se usa', async () => { const { alba, reopen } = await family(); assert.equal(reopen(undefined, { ...alba.snapshot(), shape: 'antigua' }), null); assert.equal(reopen(undefined, null), null); });
test('avisa cada vez que hay datos nuevos, y la hora solo cambia al leerlo todo', async () => {
  const { alba, bruno, account } = await family(); let n = 0, clock = Date.UTC(2027, 0, 5, 10); const p = new SheetsProvider({ call: alba.call, documentId: alba.documentId, author: ALBA.email, onLoad: x => { assert.equal(x, p); n++; }, now: () => new Date(clock) });
  await p.open(ALBA); assert.equal(n, 1); assert.equal(p.loadedAt, clock); const before = clock; clock += 60000; await p.save('Accounts', { ...account, name: 'Casa' }); assert.equal(n, 2); assert.equal(p.loadedAt, before); await p.load(); assert.equal(p.loadedAt, clock); assert.ok(bruno);
});
test('de cuándo son los datos, en hora de Berlín', () => {
  const now = new Date('2027-03-17T09:00:00Z'), of = iso => asOf(Date.parse(iso), now); assert.equal(of('2027-03-17T07:05:00Z'), 'de hoy, 08:05'); assert.equal(of('2027-03-16T22:59:00Z'), 'de ayer, 23:59'); assert.equal(of('2027-03-16T23:01:00Z'), 'de hoy, 00:01'); assert.equal(of('2027-02-28T12:00:00Z'), 'del 28.02.2027');
});
