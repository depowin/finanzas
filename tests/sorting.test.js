// Asignación automática de categoría y subcategoría, y movimientos guardados sin ella. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { categoryTree } from '../src/domain/categories.js'; import { buildModel, readData } from '../src/domain/model.js'; import { buildBook, guess } from '../src/import/classify.js'; import { planImport } from '../src/import/match.js'; import { saveCategory } from '../src/usecases/categories.js'; import { closePeriod } from '../src/usecases/closing.js'; import { saveCategoryRule } from '../src/usecases/importing.js'; import { saveMovement } from '../src/usecases/movements.js'; import { assign, toRefine, toSort, unsorted } from '../src/usecases/sorting.js';

const eur = c => c * 100, SUBS = { Ocio: ['Restaurantes', 'Cine y cultura'], Suministros: ['Luz', 'Gas'], Salud: ['Farmacia', 'Dentista'], Transporte: ['Combustible'], Supermercado: ['Comida', 'Droguería'] };
async function family(today = '2027-03-17') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today;
  const h = { p, get model() { return buildModel(readData(p), day); }, get book() { return buildBook(h.model.data); }, at: d => { day = d; }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n)?.id };
  await p.save('Accounts', { name: 'Común', type: 'bank', openingBalance: eur(5000), openingDate: '2027-02-01', currency: 'EUR', liquid: true, status: 'active' }); h.account = p.getAccounts()[0].id;
  for (const [root, names] of Object.entries(SUBS)) for (const name of names) await h.do(saveCategory(h.model, { id: newId(), name, kind: 'expense', parentId: h.cat(root) }));
  h.move = async (merchant, amount, date, category = null, more = {}) => { await h.do(saveMovement(h.model, { type: 'expense', amount: eur(amount), accountId: h.account, date, budgetDate: date, posted: true, description: merchant, merchant, categoryId: category && h.cat(category), ...more })); return p.getTransactions().find(t => t.merchant === merchant && t.bankDate === date); };
  h.label = id => id ? categoryTree(h.model.data.categories).label(id) : null; h.guess = (payee, text = '', amount = -10, more = {}) => { const g = guess({ payee, text, kind: '', amount: eur(amount), ...more }, h.book); return { ...g, name: h.label(g.id) }; }; return h;
}

test('un movimiento nuevo recibe categoría y subcategoría por su nombre, su concepto o el código del comercio', async () => {
  const h = await family(), name = (...a) => h.guess(...a).name;
  assert.equal(name('Apotheke am Ejemplo'), 'Salud › Farmacia'); assert.equal(name('Zahnarzt Ejemplo'), 'Salud › Dentista'); assert.equal(name('Pizzeria Ejemplo'), 'Ocio › Restaurantes'); assert.equal(name('Tankstelle Ejemplo'), 'Transporte › Combustible'); assert.equal(name('Supermarkt Ejemplo'), 'Supermercado › Comida');
  assert.equal(name('Ejemplo SL', 'factura de la luz'), 'Suministros › Luz'); assert.equal(name('Ejemplo SL', '', -10, { mcc: '5912' }), 'Salud › Farmacia'); assert.equal(name('Empresa Ejemplo', 'Gehalt', 1500), 'Sueldo');
});
test('lo que no reconoce queda sin asignar, y si solo sabe la categoría lo dice', async () => {
  const h = await family(), nobody = h.guess('Persona Inventada', 'gracias'), some = h.guess('Stadtwerke Ejemplo'); assert.deepEqual([nobody.id, nobody.whole], [null, false]);
  assert.deepEqual([some.name, some.whole], ['Suministros', true]); assert.equal(h.guess('Apotheke am Ejemplo').whole, false);
});
test('manda la regla de la familia, después lo que eligió para ese nombre y al final lo que la app reconoce', async () => {
  const h = await family(); await h.move('Apotheke Ejemplo', 9, '2027-03-02', 'Droguería'); assert.equal(h.guess('APOTHEKE EJEMPLO 0042').name, 'Supermercado › Droguería');
  await h.do(saveCategoryRule(h.model, { id: newId(), pattern: 'apotheke', categoryId: h.cat('Ropa') })); assert.equal(h.guess('Apotheke Ejemplo').name, 'Ropa');
  await h.move('Pizzeria Ejemplo', 20, '2027-03-02', 'Ocio'); assert.equal(h.guess('Pizzeria Ejemplo').name, 'Ocio › Restaurantes', 'busca la subcategoría dentro de la que eligió la familia');
  await h.move('Zahnarzt Ejemplo', 20, '2027-03-02', 'Ropa'); assert.equal(h.guess('Zahnarzt Ejemplo').name, 'Ropa', 'no la cambia de categoría');
});
test('los guardados sin categoría se juntan por nombre, y asignarlos no toca los demás ni los importes', async () => {
  const h = await family(); await h.move('Kiosco Ejemplo', 4, '2027-03-01'); await h.move('KIOSCO EJEMPLO', 5, '2027-03-08'); await h.move('Apotheke Ejemplo', 9, '2027-03-09'); const mine = await h.move('Kiosco Ejemplo', 6, '2027-02-27', 'Ropa');
  const list = toSort(h.model, h.book), kiosk = list.find(g => g.list.length === 2), known = list.find(g => g.name === 'Apotheke Ejemplo'); assert.equal(list.length, 2); assert.equal(kiosk.total, -eur(9)); assert.equal(h.label(known.proposal), 'Salud › Farmacia');
  const before = h.model.result(h.model.current); await h.do(assign(h.model, [[kiosk, h.cat('Comida')], [known, known.proposal]])); const now = h.model.result(h.model.current); assert.equal(unsorted(h.model).length, 0); assert.equal(h.p.get('Transactions', mine.id).categoryId, h.cat('Ropa'));
  assert.deepEqual([now.expense, now.available], [before.expense, before.available]); assert.equal(h.p.getTransactions().filter(t => t.categoryId === h.cat('Comida')).length, 2); assert.equal(h.guess('Kiosco Ejemplo 77').name, 'Supermercado › Comida');
});
test('no se piden los de meses cerrados ni los que ya se proponen como dinero entre cuentas', async () => {
  const h = await family('2027-02-20'); await h.move('Antiguo Ejemplo', 4, '2027-02-10'); h.at('2027-03-02'); await closePeriod(h.p, h.model, 0); h.at('2027-03-17'); const a = await h.move('Persona Inventada', 50, '2027-03-05'), b = await h.move('Otra Persona', 5, '2027-03-06');
  assert.deepEqual(unsorted(h.model).map(t => t.id).sort(), [a.id, b.id].sort()); assert.deepEqual(toSort(h.model, h.book, new Set([a.id])).map(g => g.name), ['Otra Persona']);
});
test('concretar: solo propone subcategorías de la misma categoría', async () => {
  const h = await family(); await h.move('Pizzeria Ejemplo', 20, '2027-03-02', 'Ocio'); await h.move('Apotheke Ejemplo', 9, '2027-03-03', 'Ocio'); await h.move('Zahnarzt Ejemplo', 9, '2027-03-04', 'Dentista'); await h.move('Persona Inventada', 9, '2027-03-04', 'Salud');
  assert.deepEqual(toRefine(h.model, h.book).map(g => [g.name, h.label(g.root), h.label(g.proposal)]), [['Pizzeria Ejemplo', 'Ocio', 'Ocio › Restaurantes']]);
});
test('al importar, cada fila nueva dice si le falta la categoría o la subcategoría', async () => {
  const h = await family(), rows = [['Apotheke Ejemplo', -9], ['Stadtwerke Ejemplo', -80], ['Persona Inventada', -7]].map(([payee, x], n) => ({ n, date: '2027-03-05', payee, text: '', kind: '', amount: eur(x) })), plan = planImport(h.model, { statement: { from: '2027-03-01', to: '2027-03-31', opening: null, closing: null, rows }, accountId: h.account });
  assert.deepEqual(plan.rows.map(r => [r.what ? h.label(r.what.slice(2)) : null, Boolean(r.vague)]), [['Salud › Farmacia', false], ['Suministros', true], [null, false]]);
});
