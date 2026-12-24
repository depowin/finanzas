import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { SheetsProvider, whoAmI } from '../src/data/sheets.js'; import { googleApi } from '../src/data/google-api.js';
import { TABLES, columns, isId, newId } from '../src/data/schema.js'; import { AccessError, ConflictError, InvalidDataError, NetworkError, SessionError } from '../src/data/errors.js'; import { FakeGoogle } from './fake-google.js';

const account = (more = {}) => ({ name: 'Cuenta A', type: 'bank', openingBalance: 100000, openingDate: '2027-03-01', currency: 'EUR', liquid: true, status: 'active', ...more });
const alba = { name: 'Alba', email: 'alba@example.com' }, bruno = { name: 'Bruno', email: 'bruno@example.com' };
const callAs = (g, email, more = {}) => googleApi({ getToken: () => email, fetch: g.as(email), wait: async () => {}, ...more });
const openAs = (g, user, documentId) => new SheetsProvider({ call: callAs(g, user.email), documentId, author: user.email }).open(user);
async function shared() { const g = new FakeGoogle(), a = await SheetsProvider.create({ call: callAs(g, alba.email), user: alba }), doc = g.docs.get(a.documentId); doc.roles[bruno.email] = 'writer'; doc.granted.add(bruno.email); return { g, a, b: await openAs(g, bruno, a.documentId), doc }; }

test('el modelo está bien formado', () => {
  assert.equal(Object.keys(TABLES).length, 18);
  for (const [t, f] of Object.entries(TABLES)) { assert.equal(new Set(columns(t)).size, columns(t).length); for (const x of Object.values(f)) if (x.type === 'ref') assert.ok(TABLES[x.table], x.table); }
  const ids = new Set(Array.from({ length: 5000 }, newId)); assert.equal(ids.size, 5000); assert.ok([...ids].every(isId));
});
test('valida antes de guardar', async () => {
  const p = new MemoryProvider();
  for (const bad of [{ name: '' }, { openingBalance: 10.5 }, { openingBalance: '10' }, { openingDate: '2027-02-30' }, { type: 'x' }, { sorpresa: 1 }]) await assert.rejects(p.save('Accounts', account(bad)), InvalidDataError);
  await assert.rejects(p.saveTransaction({ accountId: newId(), budgetDate: '2027-03-02', description: 'x', amount: -1, type: 'expense', status: 'posted' }), InvalidDataError);
  assert.equal(p.getAccounts().length, 0);
});
test('editar y borrar conserva el historial', async () => {
  const p = new MemoryProvider({ author: 'a' }), one = await p.save('Accounts', account()), two = await p.save('Accounts', { ...one, name: 'Otra' });
  assert.equal(two.version, 2); await p.remove('Accounts', two); assert.equal(p.getAccounts().length, 0); assert.deepEqual(p.rows.Accounts.map(r => [r.version, r.name, r.deleted]), [[1, 'Cuenta A', false], [2, 'Otra', false], [3, 'Otra', true]]);
});
test('no deja borrar algo que otros datos usan', async () => {
  const p = new MemoryProvider(), a = await p.save('Accounts', account()), t = await p.saveTransaction({ accountId: a.id, budgetDate: '2027-03-02', description: 'x', amount: -1, type: 'expense', status: 'posted' });
  await assert.rejects(p.remove('Accounts', a), InvalidDataError);
  await p.commit([{ table: 'Transactions', op: 'delete', record: t }, { table: 'Accounts', op: 'delete', record: a }]); assert.equal(p.getAccounts().length, 0);
});
test('un guardado de varias partes es todo o nada', async () => {
  const { a, doc } = await shared(), before = JSON.stringify(doc.sheets), id = newId();
  await assert.rejects(a.commit([{ table: 'Accounts', op: 'create', record: account({ id }) }, { table: 'Accounts', op: 'create', record: account({ type: 'mal' }) }]), InvalidDataError); assert.equal(JSON.stringify(doc.sheets), before);
  await a.commit([{ table: 'Accounts', op: 'create', record: account({ id }) }, { table: 'Transactions', op: 'create', record: { accountId: id, budgetDate: '2027-03-02', description: 'x', amount: -1, type: 'expense', status: 'posted' } }]); assert.equal(a.getTransactions()[0].accountId, id);
});
test('crear el documento prepara hojas, configuración y categorías', async () => {
  const g = new FakeGoogle(), a = await SheetsProvider.create({ call: callAs(g, alba.email), user: alba });
  assert.deepEqual(a.getConfig(), { schemaVersion: '1', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'es', periodType: 'calendarMonth' }); assert.equal(a.list('Categories').length, 15); assert.deepEqual(a.list('Users').map(u => u.email), [alba.email]); assert.deepEqual(a.capabilities, { canEdit: true, owner: true });
  const again = await openAs(g, alba, a.documentId); assert.equal(again.list('Config').length, 5); assert.equal(again.list('Users').length, 1);
});
test('dos cuentas trabajan sobre el mismo documento', async () => {
  const { a, b } = await shared(); assert.equal(b.list('Users').length, 2);
  await a.save('Accounts', account()); await b.save('Accounts', account({ name: 'Cuenta B' }));
  assert.deepEqual(b.getAccounts().map(x => [x.name, x.updatedBy]), [['Cuenta A', alba.email], ['Cuenta B', bruno.email]]);
});
test('si dos personas editan lo mismo, no se pierde ninguna versión', async () => {
  const { a, b } = await shared(), x = await a.save('Accounts', account()); await b.load();
  await a.save('Accounts', { ...x, name: 'De Alba' }); await b.save('Accounts', { ...x, name: 'De Bruno' });
  const [c] = b.conflicts(); assert.equal(c.options.length, 2); await b.resolve('Accounts', c.id, c.options.find(o => o.name === 'De Bruno').commitId); await a.load();
  assert.equal(a.conflicts().length, 0); assert.equal(a.getAccounts()[0].name, 'De Bruno'); assert.equal(a.getAccounts()[0].version, 3);
  await assert.rejects(a.save('Accounts', { ...x, name: 'Vieja' }), ConflictError);
});
test('si se corta la red, no duplica ni da por guardado lo que no lo está', async () => {
  const { g, a } = await shared(), id = newId();
  g.fail = 'after'; await a.save('Accounts', account({ id })); assert.equal(a.getAccounts().length, 1);
  await a.save('Accounts', account({ id })); assert.equal(a.rows.Accounts.length, 1);
  g.fail = 'before'; await assert.rejects(a.save('Accounts', account({ name: 'No llega' })), NetworkError); assert.equal(a.getAccounts().length, 1);
});
test('Google decide quién entra', async () => {
  const { g, a, doc } = await shared(), eva = { name: 'Eva', email: 'eva@example.com' };
  await assert.rejects(openAs(g, eva, a.documentId), AccessError);
  doc.roles[eva.email] = 'reader'; await assert.rejects(openAs(g, eva, a.documentId), AccessError);
  doc.granted.add(eva.email); const r = await openAs(g, eva, a.documentId); assert.equal(r.capabilities.canEdit, false); await assert.rejects(r.save('Accounts', account()), AccessError); assert.equal(doc.sheets.find(s => s.title === 'Accounts').rows.length, 1);
  delete doc.roles[bruno.email]; await assert.rejects(openAs(g, bruno, a.documentId), AccessError);
  doc.trashed = true; await assert.rejects(openAs(g, alba, a.documentId), AccessError);
});
test('sesión ausente o caducada', async () => {
  const g = new FakeGoogle(); let dropped = 0; await assert.rejects(googleApi({ getToken: () => null, fetch: g.as('x') })('https://www.googleapis.com/drive/v3/about'), SessionError);
  await assert.rejects(googleApi({ getToken: () => 'viejo', dropToken: () => dropped++, fetch: g.as('x') })('https://www.googleapis.com/drive/v3/about'), SessionError); assert.equal(dropped, 1);
  assert.deepEqual(await whoAmI(callAs(g, alba.email)), { name: 'alba', email: alba.email });
});
test('las lecturas se reintentan; las escrituras no', async () => {
  let n = 0; const busy = async () => { n++; return { ok: false, status: 503, json: async () => ({}) }; }, call = googleApi({ getToken: () => 't', fetch: busy, wait: async () => {} });
  await assert.rejects(call('https://x'), NetworkError); assert.equal(n, 3); await assert.rejects(call('https://x', { method: 'POST', body: {} }), NetworkError); assert.equal(n, 4);
});
test('un texto que parece fórmula se guarda como texto', async () => { const { a, b } = await shared(); await a.save('Accounts', account({ name: '=IMPORTDATA("x")' })); await b.load(); assert.equal(b.getAccounts()[0].name, '=IMPORTDATA("x")'); });
test('avisa de filas estropeadas a mano sin perder las demás', async () => { const { a, doc } = await shared(); await a.save('Accounts', account()); doc.sheets.find(s => s.title === 'Accounts').rows.push(['hola']); await a.load(); assert.equal(a.getAccounts().length, 1); assert.deepEqual(a.damaged, [{ table: 'Accounts', row: 3 }]); });
test('rechaza archivos que no son de la app', async () => { const { g, a, doc } = await shared(); doc.sheets = [{ id: 0, title: 'prueba', rows: [] }]; await assert.rejects(openAs(g, alba, a.documentId), /no es un documento/); });
test('la copia de seguridad incluye el historial', async () => { const { a } = await shared(), x = await a.save('Accounts', account()); await a.save('Accounts', { ...x, name: 'B' }); const e = a.exportAll(); assert.equal(e.tables.Accounts.length, 2); assert.equal(Object.keys(e.tables).length, 18); });
test('el cierre y el estado del periodo se guardan juntos', async () => {
  const p = new MemoryProvider(), per = await p.save('FinancialPeriods', { name: 'Marzo', startDate: '2027-03-01', endDate: '2027-03-31', status: 'open' });
  await p.closePeriod(per, { openingBalance: 1, income: 2, expenses: 1, adjustments: 0, saving: 1, shift: 0, closingBalance: 2, reserves: 0, available: 1, fingerprint: 'x' }); assert.equal(p.getPeriods()[0].status, 'closed'); assert.equal(p.list('PeriodClosures').length, 1);
});
test('repetir un cambio que sí se guardó no da error ni duplica', async () => {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); const c = p.list('Categories')[0], edit = [{ table: 'Categories', op: 'update', record: { ...c, name: 'Otra' } }]; await p.commit(edit); await p.commit(edit); assert.equal(p.get('Categories', c.id).version, 2); assert.equal(p.conflicts().length, 0);
  await assert.rejects(p.commit([{ table: 'Categories', op: 'update', record: { ...c, name: 'Distinta' } }]), /Otra persona/);
});
test('la app sin conexión incluye todos los archivos de código', async () => {
  const { readFile, readdir } = await import('node:fs/promises'), sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8'); for (const f of await readdir(new URL('../src/', import.meta.url), { recursive: true })) if (f.endsWith('.js')) assert.ok(sw.includes(`'src/${f}'`), f);
});
