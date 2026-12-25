import test from 'node:test'; import assert from 'node:assert/strict';
import { KEY, TOKEN, URL_, chatOf, mailbox, read } from './fake-mailbox.js';
import { MemoryProvider } from '../src/data/memory.js';
import { newId } from '../src/data/schema.js';
import { buildModel, readData } from '../src/domain/model.js';
import { buildBook } from '../src/import/classify.js';
import { draftOf, newest, registerNotes } from '../src/usecases/notes.js';
import { notedDone, unreviewed } from '../src/usecases/noted.js';
import { deleteMovement } from '../src/usecases/movements.js';
import { best, understand } from '../src/note/understand.js';
import { makeScript, secret } from '../src/note/script.js';

const TODAY = '2027-03-17', idOf = c => c.repeat(15), plainly = x => JSON.parse(JSON.stringify(x));
const note = (text, more = {}) => { const { many, ...said } = understand(text, TODAY); return { id: newId(), n: 1, at: '2027-03-17T10:00:00.000Z', day: TODAY, text, ...said, date: said.date ?? TODAY, ...more }; };

test('el buzón solo atiende a quien tiene clave, y un móvil solo puede añadir', async () => {
  const box = await mailbox(), id = idOf('m'), own = 's'.repeat(40), phone = `${id}.${own}`, n = note('12 euros en la panadería');
  for (const key of [undefined, '', 'otra', `${id}.${own}`, KEY.slice(1), {}]) assert.deepEqual(box.ask({ do: 'take', key }), { ok: false, why: 'key' });
  assert.equal(box.master('phone', { id, secret: own, name: 'Persona A' }).phones.length, 1); assert.equal(box.ask({ do: 'note', key: phone, notes: [n] }).ok, true);
  for (const what of ['take', 'hello', 'drop', 'phone', 'forget', 'bot', 'code']) assert.equal(box.ask({ do: what, key: phone }).why, 'forbidden', what);
  assert.equal(box.ask({ do: 'note', key: `${id}.${'x'.repeat(40)}`, notes: [n] }).why, 'key'); const { notes: [kept] } = box.master('take', { who: 'a' }); assert.deepEqual([kept.id, kept.amount, kept.description, kept.by], [n.id, 1200, 'Panadería', 'Persona A']);
  assert.doesNotMatch(JSON.stringify(box.master('hello')), new RegExp(own)); assert.equal(box.master('forget', { id }).phones.length, 0); assert.equal(box.ask({ do: 'note', key: phone, notes: [n] }).why, 'key');
});
test('el buzón no se fía de lo que recibe ni se llena sin límite', async () => {
  const box = await mailbox({ telegram: false }), good = note('5 euros de pan'); box.master('note', { notes: [{ ...good, extra: 'x', description: 'y'.repeat(5000), amount: '5', date: 'mañana' }, { ...good, id: '../x' }, { ...good, id: idOf('b'), n: 'uno' }] });
  const { notes } = box.master('take', { who: 'a' }); assert.equal(notes.length, 1); assert.equal('extra' in notes[0], false); assert.deepEqual([notes[0].amount, notes[0].date, notes[0].description.length], [null, null, 120]);
  assert.equal(JSON.parse(box.post('esto no es nada').text).ok, false); assert.equal(JSON.parse(box.post('x'.repeat(70000)).text).why, 'long'); for (let i = 0; i < 9; i++) box.master('note', { notes: Array.from({ length: 100 }, () => ({ ...good, id: newId() })) }); assert.ok(box.store.size <= 602); assert.equal(box.master('note', { notes: Array.from({ length: 100 }, () => ({ ...good, id: newId() })) }).why, 'full');
});
test('dos personas a la vez: solo una recoge las notas, y una corrección no se pierde', async () => {
  const box = await mailbox(), n = note('20 euros en el cine'); box.master('note', { notes: [n] }); assert.equal(box.master('take', { who: 'a' }).notes.length, 1); assert.deepEqual(box.master('take', { who: 'b' }), { ok: true, busy: true, notes: [] }); assert.equal(box.master('take', { who: 'a' }).notes.length, 1);
  box.master('note', { notes: [{ ...n, n: 2, amount: 2500 }] }); box.master('drop', { notes: [{ id: n.id, n: 1 }] }); assert.deepEqual(box.master('take', { who: 'b' }).notes.map(x => [x.n, x.amount]), [[2, 2500]]); box.master('note', { notes: [n] }); assert.equal(box.master('take', { who: 'b' }).notes[0].n, 2, 'un reenvío antiguo no pisa la corrección');
  box.clock.now += 91000; assert.equal(box.master('take', { who: 'c' }).notes.length, 1, 'si quien las tenía no acabó, pasan a otra persona'); box.master('drop', { notes: [{ id: n.id, n: 2 }] }); assert.equal(box.master('take', { who: 'a' }).notes.length, 0);
});
test('sin Telegram, el código no pide ningún permiso; con él, lee igual que la app', async () => {
  const [off, on] = await Promise.all([false, true].map(telegram => makeScript({ key: KEY, telegram, read }))); assert.doesNotMatch(off, /UrlFetchApp|HtmlService|TELEGRAM|telegram\.org|understand|(Drive|Spreadsheet|Gmail|Script)App/); assert.doesNotMatch(on, /(Drive|Spreadsheet|Gmail|Script)App|^(import|export) /m); assert.ok(!off.includes('__CLAVE__') && !on.includes('__CLAVE__'));
  assert.equal((await mailbox({ telegram: false })).master('hello').telegram, false); assert.match(secret(), /^[a-z0-9]{40}$/); assert.notEqual(secret(), secret()); await assert.rejects(makeScript({ key: "'; alert(1)", telegram: true, read }));
});
test('bot de Telegram: se vincula con un código, anota, corrige y deshace', async () => {
  const box = await mailbox(); assert.equal(box.master('bot', { token: '1:malo', url: URL_, secret: 'q'.repeat(40) }).why, 'token'); const set = box.master('bot', { token: TOKEN, url: URL_, secret: 'q'.repeat(40) }); assert.equal(set.bot, 'ejemplo_bot'); const hook = box.sent.find(x => x.method === 'setWebhook'); assert.equal(hook.url, `${URL_}?t=${'q'.repeat(40)}`); box.sent.length = 0;
  const chat = chatOf(box), other = chatOf(box, 88), code = 'c'.repeat(24); assert.equal(chat.say('12 euros de pan').said.length, 0, 'a un desconocido no se le contesta'); assert.match(chat.say('/start').said[0].text, /privado/); assert.match(chat.say(`/start ${code}`).said[0].text, /privado/);
  box.master('code', { code, name: 'Persona B' }); assert.match(chat.say(`/start ${code}`).said[0].text, /^Listo/); assert.match(other.say(`/start ${code}`).said[0].text, /privado/, 'el código vale una vez'); assert.equal(box.master('hello').chats[0].name, 'Persona B');
  const first = chat.say('doce con cincuenta en la panadería ayer'), [reply] = first.said; assert.equal(first.r.kind, 'html'); assert.match(reply.text, /^Apuntado: 12,50 €, Panadería, el \d\d\.\d\d\.\d{4}\.$/); const id = reply.reply_markup.inline_keyboard[0][0].callback_data.split(':')[1], notes = () => box.master('take', { who: 'a' }).notes;
  assert.deepEqual(notes().map(x => [x.id, x.amount, x.by]), [[id, 1250, 'Persona B']]); assert.match(chat.edit(first.n, '1.013,50 en la panadería').said[0].text, /^Corregido: 1\.013,50 €/); assert.deepEqual(notes().map(x => [x.id, x.amount]), [[id, 101350]]);
  assert.match(chat.press(`deshacer:${id}`, reply.text).said[1].text, /^Deshecho: 12,50/); assert.deepEqual(notes().map(x => [x.id, x.void]), [[id, true]]); assert.equal(other.press(`deshacer:${id}`).said.length, 0);
});
test('bot de Telegram: si falta el importe o hay varios, pregunta', async () => {
  const box = await mailbox(); box.master('bot', { token: TOKEN, url: URL_, secret: 'q'.repeat(40) }); box.master('code', { code: 'c'.repeat(24), name: 'Persona B' }); box.sent.length = 0; const chat = chatOf(box); chat.say(`/start ${'c'.repeat(24)}`); const notes = () => box.master('take', { who: 'a' }).notes;
  assert.match(chat.say('gasolina en Aral').said[0].text, /Cuánto/); assert.equal(notes().length, 0); assert.match(chat.say('45').said[0].text, /^Apuntado: 45,00 €, Gasolina en Aral, hoy\.$/); assert.equal(notes().length, 1); assert.match(chat.say('20 euros de pan y 3 euros de leche').said[0].text, /varios importes/); assert.match(chat.say('23 euros').said[0].text, /^Apuntado: 23,00 €/);
  const asked = chat.say('farmacia'); assert.match(asked.said[0].text, /Cuánto/); assert.match(chat.edit(asked.n, 'farmacia 9').said[0].text, /^Corregido: 9,00 €, Farmacia/); assert.match(chat.say('7').said[0].text, /^Apuntado: 7,00 €, hoy\. Si quieres/); assert.equal(notes().length, 4);
  assert.match(chat.voice().said[0].text, /notas de voz/); assert.equal(chat.deliver({ message: { message_id: 5, date: 1, chat: { id: 77, type: 'group' }, from: { id: 77 }, text: '5 pan' } }).said.length, 0); assert.equal(box.post({ update_id: 1, message: {} }, { t: 'otro' }).kind, 'html'); chat.again({ message: { message_id: 900, date: 1, chat: { id: 77, type: 'private' }, from: { id: 77 }, text: '5 pan' } }); assert.equal(box.sent.length, 0, 'un aviso repetido no se atiende otra vez');
  box.master('bot'); assert.equal(box.master('hello').bot, null); assert.equal(box.master('hello').chats.length, 0);
});

async function family({ closed = false } = {}) {
  const p = new MemoryProvider({ author: 'a@example.com' }); await p.seed({ name: 'Persona A', email: 'a@example.com' }); const [bank, cash, fund] = await p.commit([['Banco Ejemplo', 'bank'], ['Efectivo', 'cash'], ['Fondo', 'investment']].map(([name, type]) => ({ table: 'Accounts', op: 'create', record: { name, type, openingBalance: 100000, openingDate: '2027-01-01', currency: 'EUR', liquid: type !== 'investment', status: 'active' } }))), food = p.list('Categories').find(c => c.name === 'Supermercado');
  await p.save('Transactions', { accountId: bank.id, bankDate: '2027-02-10', budgetDate: '2027-02-10', description: 'Tienda de Koke', amount: -900, type: 'expense', status: 'posted', categoryId: food.id }); if (closed) await p.save('FinancialPeriods', { name: 'Febrero', startDate: '2027-02-01', endDate: '2027-02-28', status: 'closed' });
  const run = async notes => { const model = buildModel(readData(p), TODAY), r = registerNotes(model, notes, { rowOf: id => p.state.Transactions.current.get(id), account: bank.id, book: buildBook(model.data), me: 'Persona A' }); if (r.changes.length) await p.commit(r.changes); return r; };
  return { p, bank, cash, fund, food, run, get: id => p.get('Transactions', id) };
}
test('una nota pasa a ser un movimiento, con la cuenta y los comercios de la familia', async () => {
  const f = await family(), a = note('12 euros en la tienda de coque ayer', { by: 'Persona B' }), b = note('3 euros de pan en efectivo'), c = note('me han devuelto 20 euros en Zara'), d = note('he cobrado 50 euros de Ana'), e = note('30 euros en el cine mañana'); const r = await f.run([a, b, c, d, e]); assert.equal(r.stuck.length, 0); assert.equal(r.added.length, 5);
  const t = f.get(a.id); assert.deepEqual([t.amount, t.bankDate, t.status, t.accountId, t.description, t.categoryId, t.type], [-1200, '2027-03-16', 'posted', f.bank.id, 'Tienda de Koke', f.food.id, 'expense']); assert.equal(t.notes, 'Anotado por Persona B: «12 euros en la tienda de coque ayer»');
  assert.deepEqual([f.get(b.id).accountId, f.get(b.id).description], [f.cash.id, 'Pan']); assert.deepEqual([f.get(c.id).amount, f.get(c.id).type], [2000, 'expense']); assert.deepEqual([f.get(d.id).amount, f.get(d.id).type], [5000, 'income']); assert.deepEqual([f.get(e.id).status, f.get(e.id).bankDate, f.get(e.id).expectedDate], ['pending', null, '2027-03-18']);
});
test('repetir una nota no la duplica; corregirla o deshacerla vale hasta que alguien la toca en la app', async () => {
  const f = await family(), a = note('12 euros en el cine'), n = () => f.p.list('Transactions').length; await f.run([a]); const before = n(); assert.deepEqual([(await f.run([a])).changes.length, n()], [0, before]); await f.run([{ ...a, n: 2, amount: 1500, edited: true }]); assert.deepEqual([f.get(a.id).amount, f.get(a.id).version, n()], [-1500, 2, before]);
  await f.run([{ ...a, n: 3, void: true }]); assert.ok(f.get(a.id), 'con más de una versión ya no se deshace sola'); const b = note('8 euros en un bar'); await f.run([b]); await f.run([{ id: b.id, n: 1e12, at: b.at, void: true }]); assert.equal(f.get(b.id), null); await f.run([b]); assert.equal(f.get(b.id), null, 'lo deshecho no vuelve'); const c = note('9 euros en un bar'); assert.equal((await f.run([c, { ...c, n: 2, void: true }])).changes.length, 0);
  const same = note('4 euros de pan'); await f.run([same]); assert.equal((await f.run([{ ...same, n: 2 }])).changes.length, 0); assert.equal(newest([a, { ...a, n: 5 }, { ...a, n: 2 }])[0].n, 5);
});
test('lo que no se puede guardar solo espera a que alguien lo mire, sin parar a lo demás', async () => {
  const f = await family({ closed: true }), late = note('10 euros en el cine el 20 de febrero'), old = note('10 euros en el cine el 5 de diciembre'), bare = note('algo', { amount: null }), good = note('7 euros en el cine'), r = await f.run([late, old, bare, good]);
  assert.deepEqual([f.get(late.id).bankDate, f.get(late.id).budgetDate], ['2027-02-20', '2027-03-01'], 'con el mes cerrado cuenta para el primero abierto'); assert.ok(f.get(good.id)); assert.deepEqual(r.stuck.map(x => x.note.id).sort(), [old.id, bare.id].sort()); assert.match(r.stuck.find(x => x.note.id === old.id).why, /empieza el 01\.01\.2027/); assert.equal(r.done.length, 2);
  const empty = new MemoryProvider(); await empty.seed(); const model = buildModel(readData(empty), TODAY); assert.match(registerNotes(model, [good], { rowOf: () => undefined, account: undefined, book: buildBook(model.data) }).stuck[0].why, /cuenta/);
});
test('lo corregido a mano en la pantalla manda sobre lo dicho', async () => {
  const f = await family(), model = buildModel(readData(f.p), TODAY), d = n => draftOf(model, n, { accounts: [f.bank, f.cash], account: f.bank.id, names: ['Tienda de Koke'], book: buildBook(model.data), me: 'Persona A' }), said = note('12 euros en la tienda de coque');
  assert.equal(d(said).description, 'Tienda de Koke'); assert.deepEqual([d({ ...said, edited: true, description: 'Regalo', amount: 1300, date: '2027-03-10' }).description, d({ ...said, edited: true, amount: 1300 }).amount], ['Regalo', 1300]); assert.equal(d(note('5 euros')).description, 'Gasto'); assert.equal(d({ ...note('5 euros de pan en efectivo'), edited: true }).accountId, f.cash.id);
  assert.deepEqual(plainly(best(['dos en panadería', '12 euros en la panadería'], TODAY)).amount, 200); assert.equal(best(['panadería', '12 euros panadería'], TODAY).amount, 1200);
});

test('la categoría y la cuenta dichas al anotar valen al registrar, y si no se dicen se deciden solas', async () => {
  const f = await family(), cats = f.p.list('Categories'), id = n => cats.find(c => c.name === n).id, sub = await f.p.save('Categories', { name: 'Cine', kind: 'expense', parentId: id('Ocio') }), a = note('12 euros en la panadería categoría transporte en efectivo'), b = note('9 euros en el cine categoría ocio'), c = note('8 euros categoría salud'), d = note('12 euros en la tienda de coque'), e = note('5 euros de pan categoría mascotas'), x = note('6 euros de pan con la cuenta del Banco Lejano');
  assert.deepEqual([a.category, a.cash, a.account, x.account], ['Transporte', true, '', 'Banco Lejano']); const r = await f.run([a, b, c, d, e, x]), got = n => { const t = f.get(n.id); return [t.description, t.categoryId, t.accountId]; };
  assert.deepEqual([got(a), got(b), got(c), got(d), got(e)], [['Panadería', id('Transporte'), f.cash.id], ['Cine', sub.id, f.bank.id], ['Salud', id('Salud'), f.bank.id], ['Tienda de Koke', f.food.id, f.bank.id], ['Pan', null, f.bank.id]], 'dentro de la categoría dicha se afina la subcategoría');
  assert.equal(r.added.find(t => t.id === e.id).unknown.category, 'Mascotas'); assert.equal(f.get(x.id), null, 'en otra cuenta descuadraría los saldos'); assert.match(r.stuck[0].why, /«Banco Lejano»/); assert.equal(r.stuck[0].draft.description, 'Pan');
  await f.run([{ ...d, n: 2, edited: true, category: 'ocio', account: '', cash: true }]); assert.deepEqual(got(d), ['Tienda de coque', id('Ocio'), f.cash.id], 'corregir solo la categoría o la cuenta también cuenta');
  const old = { ...note('7 euros de pan categoría salud'), edited: true, amount: 750 }; delete old.category; delete old.account; await f.run([old]); assert.deepEqual([f.get(old.id).amount, f.get(old.id).categoryId], [-750, id('Salud')], 'un buzón anterior no guarda los nombres');
});
test('lo anotado queda por repasar hasta que se da por bueno, se corrige o se borra', async () => {
  const f = await family(), a = note('12 euros en el cine'), b = note('12 euros en el cine'), c = note('9 euros en un bar'), left = () => unreviewed(buildModel(readData(f.p), TODAY)), ids = () => left().map(x => x.t.id).sort(); await f.run([a, b, c]); assert.deepEqual(ids(), [a.id, b.id, c.id].sort()); assert.deepEqual(left().map(x => [x.t.id === c.id, x.twin]).sort(), [[false, true], [false, true], [true, false]], 'avisa si hay dos iguales');
  await f.run([a, { ...c, n: 2, amount: 950, edited: true }]); assert.equal(ids().length, 3, 'repetir o corregir no lo apunta dos veces'); await f.p.commit(notedDone(buildModel(readData(f.p), TODAY), [a.id])); assert.deepEqual(ids(), [b.id, c.id].sort()); await f.run([a]); assert.equal(ids().length, 2, 'lo repasado no vuelve');
  await f.p.commit(deleteMovement(buildModel(readData(f.p), TODAY), b.id)); assert.deepEqual(ids(), [c.id]); assert.deepEqual(notedDone(buildModel(readData(f.p), TODAY), [b.id]), [], 'al borrar el movimiento se borra la marca');
});
test('bot de Telegram: dice la categoría y la cuenta que ha entendido', async () => {
  const box = await mailbox(); box.master('bot', { token: TOKEN, url: URL_, secret: 'q'.repeat(40) }); box.master('code', { code: 'c'.repeat(24), name: 'Persona B' }); const chat = chatOf(box); chat.say(`/start ${'c'.repeat(24)}`);
  assert.equal(chat.say('12,50 panadería, categoría ocio, con la cuenta común').said[0].text, 'Apuntado: 12,50 €, Panadería, hoy. Categoría: Ocio. Cuenta: Común.'); assert.match(chat.say('gasolina categoría transporte').said[0].text, /Cuánto/); assert.equal(chat.say('45 en efectivo').said[0].text, 'Apuntado: 45,00 €, Gasolina, hoy. Categoría: Transporte. En efectivo.');
  assert.deepEqual(box.master('take', { who: 'a' }).notes.map(n => [n.category, n.account, n.cash]), [['Ocio', 'Común', false], ['Transporte', '', true]]); assert.equal(box.master('hello').version, Number(/LATEST = (\d+)/.exec(await read('src/note/mailbox.js'))[1]));
});

/** Caja del navegador. */
class Caches { constructor() { this.all = new Map(); } async has(n) { return this.all.has(n); } async open(n) { const m = this.all.get(n) ?? new Map(); this.all.set(n, m); return { put: async (k, r) => { m.set(String(k), await r.text()); }, match: async k => m.has(k.url ?? k) ? new Response(m.get(k.url ?? k)) : undefined, delete: async k => m.delete(k.url ?? k), keys: async () => [...m.keys()].map(url => ({ url })) }; } }
test('lo anotado espera en el dispositivo hasta que llega al buzón', async () => {
  const server = await mailbox(), id = idOf('m'), own = 's'.repeat(40); let online = true; Object.assign(globalThis, { self: globalThis, caches: new Caches(), location: { origin: 'https://app.example.com' }, fetch: async (url, { body }) => { if (!online) throw new TypeError('sin red'); assert.equal(url, URL_); return new Response(server.post(body).text); } }); await import('../src/note/box.js'); const box = globalThis.NoteBox;
  const a = note('12 euros en el cine'), b = note('5 euros de pan', { at: '2027-03-17T11:00:00.000Z' }); assert.equal(await box.used(), false); await box.add(a); assert.equal(await box.used(), true); assert.equal(await box.send(), 'local'); assert.equal((await box.list()).length, 1, 'sin buzón se queda aquí');
  server.master('phone', { id, secret: own, name: 'Persona A' }); await box.setKey({ url: URL_, key: `${id}.${own}`, id }); online = false; await box.add(b); await assert.rejects(box.send()); assert.deepEqual((await box.list()).map(x => x.id), [a.id, b.id]); online = true; assert.equal(await box.send(), 'sent'); assert.equal((await box.list()).length, 0); assert.equal(server.master('take', { who: 'a' }).notes.length, 2);
  await box.add({ ...a, n: 2 }); await box.drop([a]); assert.equal((await box.list()).length, 1, 'no se borra una corrección más nueva'); server.master('forget', { id }); assert.equal(await box.send(), 'local', 'si se retira el móvil, lo anotado no se pierde'); assert.equal(await box.key(), null); assert.equal((await box.list()).length, 1); await box.forget(); assert.equal(await box.used(), false);
});
test('el icono, el arranque y la app hablan de la misma pantalla', async () => {
  const [manifest, start, screen, worker, page] = await Promise.all(['manifest.webmanifest', 'src/start.js', 'src/ui/note.js', 'sw.js', 'index.html'].map(read)); const [{ url, icons }] = JSON.parse(manifest).shortcuts; assert.equal(url, './#anotar'); for (const t of [start, screen]) assert.ok(t.includes("NOTE = '#anotar'")); assert.ok((await import('node:fs')).existsSync(new URL(`../${icons[0].src}`, import.meta.url))); assert.ok(screen.includes("register('notas')") && worker.includes("e.tag === 'notas'")); for (const host of ['script.google.com', 'script.googleusercontent.com']) assert.ok(page.includes(`https://${host}`));
});
