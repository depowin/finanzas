// Extractos guardados en Drive. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { FakeGoogle } from './fake-google.js'; import { googleApi } from '../src/data/google-api.js'; import { SheetsProvider } from '../src/data/sheets.js'; import { DriveFiles, FolderError } from '../src/data/drive-files.js'; import { buildModel, readData } from '../src/domain/model.js'; import { saveMovement } from '../src/usecases/movements.js';
import { balanceOn, compare, coverage, FOLDER, monthInName, monthsOf, overdue, savedStatements, statementName } from '../src/domain/statements.js'; import { forgetStatement, keepStatement, recordStatement } from '../src/usecases/statements.js';

const eur = n => n * 100, ALBA = 'alba@example.com', BRUNO = 'bruno@example.com', DAY = '2027-03-17';
test('de qué mes es un extracto, por sus fechas', () => {
  const of = (from, to, rows) => { const x = monthsOf({ from, to, rows }); return x && `${x.from} ${x.month}`; };
  assert.equal(of('2027-02-01', '2027-02-28'), '2027-02 2027-02'); assert.equal(of('2027-01-29', '2027-02-26'), '2027-02 2027-02', 'el saldo inicial es del final del mes anterior'); assert.equal(of('2027-02-01', '2027-03-01'), '2027-02 2027-02', 'el final es del primero del siguiente'); assert.equal(of('2026-01-01', '2026-12-31'), '2026-01 2026-12', 'un año entero');
  assert.equal(of(null, null, [{ date: '2027-02-03' }, { date: '2027-02-20' }]), '2027-02 2027-02'); assert.equal(of(null, null, []), null); assert.equal(of('2027-03-01', '2027-03-02'), '2027-03 2027-03');
});
test('de qué mes es un extracto, por el nombre del archivo', () => {
  for (const [name, month] of [['Girokonto_5412345678_Kontoauszug_20270303.pdf', '2027-02'], ['Kontoauszug_31.01.2027.pdf', '2027-01'], ['Kontoauszug 2026-11.pdf', '2026-11'], ['auszug_11_2026.pdf', '2026-11'], ['Extracto noviembre de 2026.pdf', '2026-11'], ['Kontoauszug März 2027.pdf', '2027-03'], ['2026 Dezember.PDF', '2026-12'], ['202611_auszug.pdf', '2026-11'], ['Auszug_20270101.pdf', '2026-12'], ['documento.pdf', null], ['1234567890123.pdf', null], ['2027-13.pdf', null]]) assert.equal(monthInName(name), month, name);
  assert.equal(statementName({ from: '2026-11', month: '2026-11', account: 'Cuenta: común / casa' }), '2026-11 Cuenta común casa.pdf'); assert.equal(statementName({ from: '2026-01', month: '2026-12', account: 'X' }), '2026-01 a 2026-12 X.pdf'); assert.equal(statementName({ month: '2026-11', account: 'X' }, new Set(['2026-11 X.pdf', '2026-11 X (2).pdf'])), '2026-11 X (3).pdf');
});

/** Dos personas con el mismo documento. */
async function family() {
  const g = new FakeGoogle(), open = async email => { const call = googleApi({ getToken: () => email, fetch: g.as(email), wait: async () => {} }), h = { call, drive: new DriveFiles(call), email }; h.join = async data => { h.data = data; h.model = () => buildModel(readData(data), DAY); h.keep = (x, model = h.model) => keepStatement({ drive: h.drive, data, email, model }, { blob: new Blob([`%PDF-${x.hash}`]), ...x }); h.list = () => savedStatements(data.getConfig()); return h; }; return h; };
  const alba = await open(ALBA); await alba.join(await SheetsProvider.create({ call: alba.call, user: { name: 'Alba', email: ALBA } })); const doc = g.docs.get(alba.data.documentId); doc.roles[BRUNO] = 'writer'; doc.granted.add(BRUNO);
  for (const [name, type, openingDate] of [['Común', 'bank', '2027-02-01'], ['Efectivo', 'cash', '2027-02-01']]) await alba.data.save('Accounts', { name, type, openingBalance: eur(100), openingDate, currency: 'EUR', liquid: true, status: 'active' }); await alba.data.commit(saveMovement(alba.model(), { type: 'expense', amount: eur(30), accountId: alba.data.getAccounts()[0].id, date: '2027-02-10', budgetDate: '2027-02-10', posted: true, description: 'Compra' }));
  const bruno = await open(BRUNO), p = new SheetsProvider({ call: bruno.call, documentId: alba.data.documentId, author: BRUNO }); await p.open({ name: 'Bruno', email: BRUNO }); await bruno.join(p);
  const names = () => [...g.files.values()].filter(f => !f.trashed).map(f => `${f.parent ? `${g.files.get(f.parent).name}/` : ''}${f.name}`).sort(); return { g, alba, bruno, names, account: alba.data.getAccounts().find(a => a.name === 'Común').id };
}
test('guarda el PDF en la carpeta de su año, lo apunta y comprueba el saldo', async () => {
  const { g, alba, names, account } = await family(); await alba.keep({ hash: 'a'.repeat(32), account, month: '2027-02', to: '2027-02-28', closing: eur(70) }); await alba.keep({ hash: 'b'.repeat(32), account, month: '2026-12', closing: eur(5) }); await alba.keep({ hash: 'c'.repeat(32), account, month: '2027-02', closing: eur(71) });
  assert.deepEqual(names(), ['2026/2026-12 Común.pdf', '2027/2027-02 Común (2).pdf', '2027/2027-02 Común.pdf', 'Extractos de Remanso', 'Extractos de Remanso/2026', 'Extractos de Remanso/2027']); assert.equal([...g.files.values()].find(f => f.name === '2027-02 Común.pdf').content, `%PDF-${'a'.repeat(32)}`, 'el archivo llega entero');
  assert.deepEqual(alba.list().map(x => [x.month, x.closing]), [['2027-02', 7000], ['2027-02', 7100], ['2026-12', 500]]); assert.deepEqual(alba.data.list('BalanceChecks').map(c => [c.date, c.balance]), [['2027-02-28', 7000]], 'solo se da por comprobado lo que coincide');
  const [x, y, z] = alba.list(); assert.deepEqual(compare(alba.model(), x), { date: '2027-02-28', has: 7000, diff: 0 }); assert.equal(compare(alba.model(), y).diff, -100); assert.equal(compare(alba.model(), z), null, 'la cuenta empieza después'); assert.equal(balanceOn(alba.model(), account, '2027-02-09'), 10000);
  assert.deepEqual(await alba.drive.audience(alba.data.getConfig()[FOLDER]), { mine: true, open: false, people: [] }); assert.deepEqual(alba.model().data.transactions.length, 1, 'no añade movimientos');
});
test('si se pierde la respuesta a mitad, repetirlo no duplica ni el archivo ni las carpetas', async () => {
  const { g, alba, names, account } = await family(), x = { hash: 'a'.repeat(32), account, month: '2027-02', closing: null, blob: new Blob(['%PDF-1']) };
  // Falla cada una de las peticiones que escriben: carpeta, su apunte, la del año, su apunte, el archivo y el suyo.
  let posts = 0; const real = g.as(ALBA), args = { drive: alba.drive, data: alba.data, email: ALBA, model: alba.model }; alba.drive.call = alba.data.call = googleApi({ getToken: () => ALBA, wait: async () => {}, fetch: (u, o) => { if (o.method === 'POST') { posts++; if (posts % 2) g.fail = 'after'; } return real(u, o); } });
  let tries = 0; for (;;) { tries++; try { await keepStatement(args, x); break; } catch (e) { assert.equal(e.name, 'NetworkError'); if (tries > 12) throw e; } }
  assert.ok(tries > 1); assert.deepEqual(names(), ['2027/2027-02 Común.pdf', 'Extractos de Remanso', 'Extractos de Remanso/2027']); assert.equal(alba.list().length, 1); assert.equal(alba.data.list('Config').filter(c => c.key.startsWith('carpeta')).length, 2);
});
test('otra persona guarda en la misma carpeta después de abrirla, y no crea otra', async () => {
  const { g, alba, bruno, names, account } = await family(); await alba.keep({ hash: 'a'.repeat(32), account, month: '2027-01' }); await bruno.data.load(); const x = { hash: 'b'.repeat(32), account, month: '2027-02' }, id = alba.data.getConfig()[`${FOLDER}:2027`];
  await assert.rejects(bruno.keep(x), e => e instanceof FolderError && e.folder === id); assert.equal(names().length, 3); assert.deepEqual(bruno.list().map(o => o.month), ['2027-01'], 've cuáles hay aunque no tenga la carpeta');
  g.files.get(alba.data.getConfig()[FOLDER]).own[BRUNO] = 'reader'; g.files.get(id).granted.add(BRUNO); await assert.rejects(bruno.keep(x), /como editor/);
  g.files.get(alba.data.getConfig()[FOLDER]).own[BRUNO] = 'writer'; await bruno.keep(x); assert.ok(names().includes('2027/2027-02 Común.pdf')); await assert.rejects(bruno.keep({ ...x, hash: 'c'.repeat(32), month: '2026-05' }), e => e instanceof FolderError && e.folder === alba.data.getConfig()[FOLDER], 'para otro año hace falta la carpeta principal');
  assert.deepEqual((await alba.drive.audience(alba.data.getConfig()[FOLDER])).people, ['bruno']);
});
test('si quien creó la carpeta la borra, se crea otra; quitar un extracto lo manda a la papelera', async () => {
  const { g, alba, names, account } = await family(); await alba.keep({ hash: 'a'.repeat(32), account, month: '2027-01' }); for (const f of g.files.values()) f.trashed = true; await alba.keep({ hash: 'b'.repeat(32), account, month: '2027-02' }); assert.deepEqual(names(), ['2027/2027-02 Común.pdf', 'Extractos de Remanso', 'Extractos de Remanso/2027']);
  for (const id of [alba.data.getConfig()[FOLDER], alba.data.getConfig()[`${FOLDER}:2027`]]) g.files.delete(id); g.files.clear(); await alba.keep({ hash: 'c'.repeat(32), account, month: '2027-02' }); assert.equal(names().length, 3, 'también si se borró del todo');
  const x = alba.list().find(o => o.hash[0] === 'c'); assert.equal(await alba.drive.trash(x.file), true); await alba.data.commit(forgetStatement(alba.model(), x.hash)); assert.equal(alba.list().length, 2); assert.equal(names().length, 2); assert.equal(await alba.drive.trash('noexiste'), false); assert.throws(() => forgetStatement(alba.model(), x.hash), /ya no está/);
  await assert.rejects(alba.keep({ hash: 'd'.repeat(32), account, month: '2027-02', blob: new Blob([new Uint8Array(5e6 + 1)]) }), /5 MB/); assert.throws(() => recordStatement(alba.model(), { hash: 'x', account: 'nada', month: '2027-02', file: 'f', name: 'n' }), /Elige la cuenta/);
});
test('qué meses faltan y cuándo se avisa', () => {
  const accounts = [{ id: 'a', type: 'bank', status: 'active' }, { id: 'b', type: 'cash', status: 'active' }, { id: 'c', type: 'bank', status: 'closed' }, { id: 'd', type: 'savings', status: 'active' }], x = (account, month, from = month) => ({ account, from, month }), saved = [x('a', '2027-01'), x('a', '2026-11'), x('c', '2026-06', '2026-04')], [now, before] = coverage(accounts, saved, DAY), row = (y, id) => y.rows.find(r => r.account.id === id)?.months.map(m => m.state[0]).join('');
  assert.equal(row(now, 'a'), 'smllllllllll'); assert.equal(row(now, 'b'), undefined); assert.equal(row(now, 'd'), undefined, 'las que no tienen ninguno no salen'); assert.equal(row(before, 'a'), 'nnnnnnnnnnsm'); assert.equal(row(before, 'c'), 'nnnsssnnnnnn', 'uno de varios meses cubre los tres'); assert.equal(row(before, 'd'), undefined);
  assert.deepEqual(overdue(accounts, saved, DAY), { month: '2027-02', list: [accounts[0]] }); assert.deepEqual(overdue(accounts, saved, '2027-03-02').list, []); assert.deepEqual(overdue(accounts, [...saved, x('a', '2027-02')], DAY).list, []); assert.deepEqual(overdue(accounts, saved, '2027-07-10').list, [], 'si se dejó de usar, no insiste');
});
