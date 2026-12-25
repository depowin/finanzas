// Categorías y subcategorías, y presupuesto cargado como lista. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { categoryTree, costOf } from '../src/domain/categories.js'; import { forecast } from '../src/domain/forecast.js';
import { addSubs, deleteCategory, joinCategories, recategorize, removal, saveCategory, twins, usualSubs } from '../src/usecases/categories.js'; import { loadBudgetList, mergeList, readBudgetList, rootLimit } from '../src/usecases/budget-list.js'; import { saveBudget, saveRule } from '../src/usecases/planning.js'; import { saveMovement } from '../src/usecases/movements.js'; import { closePeriod } from '../src/usecases/closing.js'; import { saveCategoryRule } from '../src/usecases/importing.js'; import { buildBook, suggest } from '../src/import/classify.js';

const eur = c => c * 100;
async function family(today = '2027-03-17') {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); let day = today;
  const h = { p, get model() { return buildModel(readData(p), day); }, at: d => { day = d; }, do: c => p.commit(c), cat: n => p.list('Categories').find(c => c.name === n)?.id, get now() { const m = h.model, r = m.result(m.current); assert.ok(r.ok, 'las partes suman el total'); return r; } };
  await p.save('Accounts', { name: 'Común', type: 'bank', openingBalance: eur(5000), openingDate: '2027-02-01', currency: 'EUR', liquid: true, status: 'active' }); const accountId = p.getAccounts()[0].id;
  h.sub = async (name, parent, kind = 'expense') => { const id = newId(); await h.do(saveCategory(h.model, { id, name, kind, parentId: h.cat(parent) })); return id; };
  h.move = (amount, date, categoryId, more = {}) => h.do(saveMovement(h.model, { type: 'expense', amount, accountId, date, budgetDate: date, posted: true, description: 'Gasto', categoryId, ...more })); h.account = accountId; return h;
}
const budget = (h, id) => h.now.budgets.find(b => b.categoryId === id);

test('subcategorías: dos niveles, mismo tipo y sin nombres repetidos dentro de una categoría', async () => {
  const h = await family(), ocio = h.cat('Ocio'), cine = await h.sub('Cine', 'Ocio'), save = r => () => saveCategory(h.model, { id: newId(), kind: 'expense', ...r });
  await h.move(eur(5), '2027-03-02', cine); assert.throws(save({ name: 'cine', parentId: ocio }), e => e.message === 'Ya existe «Cine» dentro de «Ocio», con 1 movimiento.' && e.at === 'name' && e.clash === cine); assert.throws(save({ name: 'Estrenos', parentId: cine }), /principal/); assert.throws(save({ name: 'Nómina', parentId: h.cat('Sueldo') }), /principal/); assert.throws(save({ name: 'ÓCIO' }), /Ya existe «Ocio» en Gastos, con 1 subcategoría/); assert.throws(save({ name: '', parentId: ocio }), /nombre/);
  assert.doesNotThrow(save({ name: 'Cine', parentId: h.cat('Hijos') })); assert.doesNotThrow(save({ name: 'Cine' }));
  assert.throws(() => saveCategory(h.model, { ...h.p.get('Categories', ocio), parentId: h.cat('Hijos') }), /tiene subcategorías/); const tree = categoryTree(h.model.data.categories); assert.equal(tree.label(cine), 'Ocio › Cine'); assert.equal(tree.root(cine), ocio);
});
test('una jerarquía rota a mano en la hoja no esconde ninguna categoría', () => {
  const tree = categoryTree([{ id: 'a', name: 'A', kind: 'expense', parentId: 'b' }, { id: 'b', name: 'B', kind: 'expense', parentId: 'a' }, { id: 'c', name: 'C', kind: 'expense', parentId: 'c' }, { id: 'd', name: 'D', kind: 'expense', parentId: 'no' }, { id: 'e', name: 'E', kind: 'expense', parentId: 'd' }, { id: 'f', name: 'F', kind: 'expense', parentId: 'e' }]);
  assert.deepEqual(tree.list('expense').map(c => c.id).sort(), ['a', 'b', 'c', 'd', 'e', 'f']); assert.equal(tree.parent('e'), 'd'); assert.equal(tree.parent('f'), null);
});
test('el límite de una categoría incluye sus subcategorías y nada se suma dos veces', async () => {
  const h = await family(), ocio = h.cat('Ocio'), cine = await h.sub('Cine', 'Ocio'), comer = await h.sub('Restaurantes', 'Ocio');
  await h.do(saveBudget(h.model, { categoryId: ocio, amount: eur(200) })); await h.do(saveBudget(h.model, { categoryId: cine, amount: eur(50) }));
  await h.move(eur(30), '2027-03-04', cine); await h.move(eur(60), '2027-03-05', comer); await h.move(eur(10), '2027-03-06', ocio); await h.move(eur(15), '2027-03-20', cine, { posted: false });
  assert.deepEqual(budget(h, ocio), { categoryId: ocio, limit: eur(200), spent: eur(100), wait: eur(15), left: eur(85) }); assert.deepEqual(budget(h, cine), { categoryId: cine, limit: eur(50), spent: eur(30), wait: eur(15), left: eur(5), inside: true });
  assert.equal(h.now.spending.reduce((n, x) => n + x.amount, 0), h.now.expense);
  const m = h.model, [a, b] = forecast(m.data, m.result(m.current), m.periods[m.current], { months: 1 }); assert.equal(a.end, eur(5000 - 100 - 15 - 85)); assert.equal(b.end, a.end - eur(200));
});
test('previsión: en cada categoría cuenta lo mayor entre su límite y lo que suman sus partes', () => {
  const tree = categoryTree([{ id: 'r', name: 'R', kind: 'expense' }, { id: 'x', name: 'X', kind: 'expense', parentId: 'r' }, { id: 'y', name: 'Y', kind: 'expense', parentId: 'r' }, { id: 's', name: 'S', kind: 'expense' }]), cost = (l, k) => costOf(tree, new Map(l), new Map(k));
  assert.equal(cost([['r', 100], ['x', 40]], [['y', 30], ['r', 20]]), 100); assert.equal(cost([['x', 40]], [['x', 55], ['y', 30]]), 85); assert.equal(cost([['r', 50], ['x', 40], ['y', 40]], []), 80); assert.equal(cost([['s', 10]], [['s', 25], [null, 7]]), 32);
});
test('borrar una subcategoría devuelve lo suyo a la categoría; una principal en uso no se borra', async () => {
  const h = await family(), ocio = h.cat('Ocio'), cine = await h.sub('Cine', 'Ocio'); await h.move(eur(30), '2027-03-04', cine); await h.do(saveBudget(h.model, { categoryId: cine, amount: eur(50) })); await h.do(saveCategoryRule(h.model, { id: newId(), pattern: 'Filmoteca', categoryId: cine }));
  await h.do(saveRule(h.model, 'expense', { id: newId(), name: 'Abono', amount: eur(9), frequency: 'monthly', next: '2027-03-25', endDate: null, accountId: h.account, categoryId: cine }));
  assert.throws(() => deleteCategory(h.model, ocio), /tiene subcategorías/); assert.deepEqual([removal(h.model, cine).count, removal(h.model, cine).parent.name], [1, 'Ocio']); await h.do(deleteCategory(h.model, cine));
  assert.equal(h.p.getTransactions()[0].categoryId, ocio); assert.equal(h.p.list('CategoryRules')[0].categoryId, ocio); assert.equal(h.p.list('RecurringExpenses')[0].categoryId, ocio); assert.equal(h.p.getBudgets().length, 0); assert.throws(() => deleteCategory(h.model, ocio), /1 movimiento/);
});
test('unir dos categorías conserva movimientos, reglas y subcategorías, y no duplica límites', async () => {
  const h = await family('2027-02-20'), ocio = h.cat('Ocio'), hijos = h.cat('Hijos'), ropa = h.cat('Ropa'), cineA = await h.sub('Cine', 'Ocio'), cineB = await h.sub('Cine', 'Hijos'), solo = await h.sub('Museos', 'Ocio'); await h.move(eur(7), '2027-02-10', ropa); h.at('2027-03-02'); await closePeriod(h.p, h.model, 0);
  await h.move(eur(10), '2027-03-01', ocio); await h.move(eur(20), '2027-03-01', cineA); await h.do(saveBudget(h.model, { categoryId: ocio, amount: eur(90) })); await h.do(saveBudget(h.model, { categoryId: hijos, amount: eur(50) })); await h.do(saveBudget(h.model, { categoryId: solo, amount: eur(15) })); await h.do(saveCategoryRule(h.model, { id: newId(), pattern: 'Filmoteca', categoryId: cineA }));
  const spent = h.now.expense; await h.do(joinCategories(h.model, ocio, hijos)); const tree = categoryTree(h.model.data.categories); assert.equal(h.cat('Ocio'), undefined); assert.equal(tree.label(solo), 'Hijos › Museos'); assert.equal(h.p.get('Categories', cineA), null); assert.equal(h.p.list('CategoryRules')[0].categoryId, cineB);
  assert.equal(h.now.expense, spent); assert.deepEqual([budget(h, hijos).limit, budget(h, hijos).spent, budget(h, solo).limit], [eur(50), eur(30), eur(15)]); assert.throws(() => joinCategories(h.model, ropa, hijos), /meses ya cerrados/); assert.throws(() => joinCategories(h.model, hijos, h.cat('Sueldo')), /no se pueden/); assert.throws(() => joinCategories(h.model, hijos, h.cat('Museos')), /subcategorías/);
});
test('un mes cerrado no cambia al reorganizar categorías', async () => {
  const h = await family('2027-02-20'), ocio = h.cat('Ocio'), cine = await h.sub('Cine', 'Ocio'); await h.do(saveBudget(h.model, { categoryId: cine, amount: eur(50) })); await h.move(eur(30), '2027-02-10', cine); h.at('2027-03-02'); await closePeriod(h.p, h.model, 0);
  const before = JSON.stringify(h.model.result(0)); await h.do(saveBudget(h.model, { categoryId: ocio, amount: eur(90) })); await h.do(saveCategory(h.model, { ...h.p.get('Categories', cine), name: 'Películas', parentId: h.cat('Hijos') }));
  assert.equal(JSON.stringify(h.model.result(0)), before); assert.throws(() => deleteCategory(h.model, cine), /meses ya cerrados/);
});
test('cambiar la categoría de todos los que se llaman igual respeta los que ya eran distintos y los meses cerrados', async () => {
  const h = await family('2027-02-20'), ocio = h.cat('Ocio'), cine = await h.sub('Cine', 'Ocio'), buy = (date, cat, more) => h.move(eur(8), date, cat, { merchant: 'Sala Ejemplo', ...more }); await buy('2027-02-10', ocio); h.at('2027-03-02'); await closePeriod(h.p, h.model, 0); h.at('2027-03-17');
  await buy('2027-03-01', ocio); await buy('2027-03-08', ocio, { merchant: 'SALA EJEMPLO 0042 GMBH' }); await buy('2027-03-09', h.cat('Hijos')); await buy('2027-03-10', ocio, { merchant: 'Otra cosa' });
  const mine = h.p.getTransactions().find(t => t.bankDate === '2027-03-01'), same = twins(h.model, mine); assert.deepEqual(same.map(t => t.bankDate), ['2027-03-08']); await h.do(recategorize(h.model, same, cine)); assert.equal(h.p.getTransactions().filter(t => t.categoryId === cine).length, 1);
});
test('subcategorías habituales: solo se proponen las que faltan', async () => {
  const h = await family(), of = n => usualSubs(h.model).find(x => x.root.name === n).names, before = of('Ocio'); assert.ok(before.includes('Restaurantes')); await h.do(addSubs(h.model, [{ rootId: h.cat('Ocio'), name: 'Restaurantes' }, { rootId: h.cat('Salud'), name: 'Farmacia' }])); assert.deepEqual(of('Ocio'), before.filter(n => n !== 'Restaurantes')); assert.throws(() => addSubs(h.model, []), /Marca/);
});
test('al importar se propone la subcategoría si solo hay una que encaje', async () => {
  const h = await family(), what = (payee, amount = -1200) => { const id = suggest({ payee, text: '', kind: '', amount }, buildBook(h.model.data)); return categoryTree(h.model.data.categories).label(id); };
  assert.equal(what('PIZZERIA EJEMPLO'), 'Ocio'); await h.sub('Restaurantes', 'Ocio'); await h.sub('Salud', 'Seguros'); await h.sub('Luz', 'Vivienda');
  assert.equal(what('PIZZERIA EJEMPLO'), 'Ocio › Restaurantes'); assert.equal(what('Apotheke am Ejemplo'), 'Salud'); assert.equal(what('STROM EJEMPLO'), 'Vivienda › Luz', 'aunque esté en otra categoría'); await h.sub('Luz del garaje', 'Vivienda'); assert.equal(what('STROM EJEMPLO'), 'Vivienda', 'con dos posibles se queda en su categoría'); await h.sub('Luz', 'Ocio'); assert.equal(what('STROM EJEMPLO'), 'Vivienda', 'una que no viene al caso no cuenta'); await h.sub('Luz', 'Suministros'); assert.equal(what('STROM EJEMPLO'), 'Suministros › Luz', 'gana la categoría más propia'); await h.sub('Regalos', 'Ocio'); await h.sub('Regalos', 'Hijos'); assert.equal(what('Blumen Ejemplo'), null, 'repartidas entre dos categorías no se adivina');
});

const LIST = 'Hogar\t140,00 €\nAlquiler plaza\t100,00 €\nLuz\t40,00 €\n\nCoche\nGasolina 60\nRevisión (pago anual): 15,50 €\nPeajes\n\nVarios 80\n- Comisiones 5,00\n- Fondo indexado 50,00\n\nIngresos\nNómina 1.000,00\n\nRopa 30,00';
test('lista de presupuesto: lee texto y hojas de cálculo', () => {
  const b = readBudgetList(LIST); assert.deepEqual(b.map(x => [x.name, x.amount, x.lines.length]), [['Hogar', 14000, 2], ['Coche', null, 3], ['Varios', 8000, 2], ['Ingresos', null, 1], ['Ropa', 3000, 0]]);
  assert.deepEqual(b[1].lines, [{ name: 'Gasolina', amount: 6000, what: 'limit' }, { name: 'Revisión (pago anual)', amount: 1550, what: 'reserve' }, { name: 'Peajes', amount: null, what: 'none' }]); assert.equal(b[2].lines[1].what, 'skip'); assert.deepEqual(readBudgetList('Índice 500 50,00')[0], { name: 'Índice 500', amount: 5000, lines: [], listed: 0 });
  assert.deepEqual(readBudgetList('Comida 40\nRopa 50\nOcio 10').map(x => x.name), ['Comida', 'Ropa', 'Ocio'], 'sin cabecera, cada línea es una categoría');
});
test('lista de presupuesto: aprovecha las categorías que ya hay y no duplica al repetir', async () => {
  const h = await family(), home = h.cat('Vivienda'), blocks = (text = LIST) => mergeList(h.model, readBudgetList(text));
  assert.deepEqual(blocks().map(b => [b.mode, b.kind]), [['rename', 'expense'], ['rename', 'expense'], ['rename', 'expense'], ['new', 'income'], ['use', 'expense']]); await h.move(eur(20), '2027-03-03', home); const { changes, count } = loadBudgetList(h.model, blocks()); await h.do(changes);
  assert.equal(h.p.get('Categories', home).name, 'Hogar'); assert.equal(h.p.getTransactions()[0].categoryId, home); assert.deepEqual(count, { categories: 8, limits: 8, reserves: 1 }); assert.equal(h.cat('Fondo indexado'), undefined); assert.equal(h.p.get('Categories', h.cat('Nómina')).kind, 'income');
  const limit = n => budget(h, h.cat(n))?.limit; assert.deepEqual(['Hogar', 'Alquiler plaza', 'Coche', 'Gasolina', 'Revisión (pago anual)', 'Varios', 'Ropa', 'Nómina'].map(limit), [14000, 10000, 6000, 6000, undefined, 3000, 3000, undefined]); assert.equal(h.p.list('Reserves')[0].monthlyAmount, 1550); assert.equal(h.now.available, eur(-20), 'apartar en una reserva sigue siendo decisión vuestra');
  assert.throws(() => loadBudgetList(h.model, blocks()), /ya está en la app/); const again = blocks(); again[0].lines[1].amount = 4500; await h.do(loadBudgetList(h.model, again).changes); assert.equal(limit('Luz'), 4500); assert.equal(limit('Hogar'), 14500); assert.equal(h.p.getBudgets().filter(b => b.categoryId === home).length, 1);
});
test('lista de presupuesto: repetir una revisión que ya se guardó, o pedir como nueva una que existe, no da error ni duplica', async () => {
  const h = await family(), blocks = mergeList(h.model, readBudgetList(LIST)); await h.do(loadBudgetList(h.model, blocks).changes); const before = h.p.list('Categories').length; assert.throws(() => loadBudgetList(h.model, blocks), /ya está en la app/);
  const more = blocks.map(b => b.name === 'Hogar' ? { ...b, mode: 'new', id: null, lines: [...b.lines, { name: 'Muebles', amount: null, what: 'none' }] } : b); await h.do(loadBudgetList(h.model, more).changes); assert.equal(h.p.list('Categories').length, before + 1); assert.equal(categoryTree(h.model.data.categories).label(h.cat('Muebles')), 'Hogar › Muebles');
  assert.equal(readBudgetList(`${LIST}\n\n${LIST}`).length, 5, 'pegada dos veces');
});
test('lista de presupuesto: lo que ya está en la app manda sobre la lista', async () => {
  const h = await family(), of = n => budget(h, h.cat(n))?.limit, merge = text => mergeList(h.model, readBudgetList(text)); await h.do(loadBudgetList(h.model, merge('Transporte\nGasolina 60\nPeajes 10\nRevisión anual 15')).changes);
  await h.do(saveBudget(h.model, { categoryId: h.cat('Gasolina'), amount: 9000 })); await h.do(saveBudget(h.model, { categoryId: h.cat('Transporte'), amount: 12000 })); const r = h.p.list('Reserves')[0]; await h.p.save('Reserves', { ...r, monthlyAmount: 2200 });
  const [b] = merge('Transporte\nGasolina 60\nRevisión anual 15\nTaller'); assert.deepEqual(b.lines.map(l => [l.amount, l.asked, l.what]), [[9000, 6000, 'limit'], [2200, 1500, 'reserve'], [null, undefined, 'none']]); assert.deepEqual(rootLimit(h.model, b), { before: 12000, after: 12000 });
  await h.do(loadBudgetList(h.model, [b]).changes); assert.deepEqual([of('Gasolina'), of('Transporte'), of('Taller')], [9000, 12000, undefined]); assert.ok(h.cat('Taller')); assert.equal(h.p.list('Reserves')[0].monthlyAmount, 2200);
  const [c] = merge('Transporte\nTaller 25'); assert.deepEqual(rootLimit(h.model, c), { before: 12000, after: 12500 }, 'cuenta también lo que no está en la lista'); const [d] = merge('Ropa 30'); assert.equal(d.amount, 3000); await h.do(loadBudgetList(h.model, [d]).changes); assert.deepEqual([merge('Ropa 50')[0].amount, merge('Ropa 50')[0].asked], [3000, 5000]);
});
test('lista sin importes: solo crea categorías y subcategorías, también de ingresos', async () => {
  const h = await family(), blocks = mergeList(h.model, readBudgetList('Sueldo\nTrabajo fijo\nTrabajo de tardes 300,00\n\nAyudas\nBeca\n\nEntretenimiento\nCine\nLibros\n\nJardín')), { changes, count } = loadBudgetList(h.model, blocks); assert.deepEqual(blocks.map(b => [b.mode, b.kind]), [['use', 'income'], ['use', 'income'], ['rename', 'expense'], ['new', 'expense']]);
  await h.do(changes); assert.deepEqual(count, { categories: 6, limits: 0, reserves: 0 }); assert.equal(h.p.getBudgets().length, 0); const tree = categoryTree(h.model.data.categories); assert.equal(tree.label(h.cat('Trabajo de tardes')), 'Sueldo › Trabajo de tardes'); assert.equal(h.p.get('Categories', h.cat('Beca')).kind, 'income'); assert.equal(tree.label(h.cat('Cine')), 'Entretenimiento › Cine');
});
test('lista de presupuesto: avisa de lo que no se puede cargar', async () => {
  const h = await family(), load = (text, fix = b => b) => () => loadBudgetList(h.model, fix(mergeList(h.model, readBudgetList(text))));
  assert.throws(load('Ropa\n\nOcio\nCine 10\nCine 20'), e => /dos veces en «Ocio»/.test(e.message) && e.at === 'what-1-1'); assert.throws(load('Ocio 10\n\nOcio 20', b => b.map(x => ({ ...x, mode: 'use', id: h.cat('Ocio') }))), /dos bloques/); assert.throws(load('Ocio\nCine', b => { b[0].lines[0].what = 'limit'; return b; }), /importe/);
});
