// Iconos de las categorías: un emoticono en el nombre no estorba a nada de lo que busca por el nombre. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { newId } from '../src/data/schema.js'; import { buildModel, readData } from '../src/domain/model.js'; import { categoryTree } from '../src/domain/categories.js'; import { splitIcon, withIcon } from '../src/domain/icons.js'; import { plain } from '../src/import/values.js';
import { joinCategories, saveCategory, usualSubs } from '../src/usecases/categories.js'; import { ICONS, iconsFor, proposeIcons, setIcons } from '../src/usecases/icons.js'; import { loadBudgetList, mergeList, readBudgetList } from '../src/usecases/budget-list.js'; import { buildBook, sayable, suggest } from '../src/import/classify.js'; import { readSpoken } from '../src/import/spoken.js';

async function family() {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); const h = { p, get model() { return buildModel(readData(p), '2027-03-17'); }, do: c => p.commit(c), raw: id => p.get('Categories', id).name, cat: n => h.model.data.categories.find(c => c.name === n) };
  h.add = async (name, parent = null, kind = 'expense') => { const id = newId(); await h.do(saveCategory(h.model, { id, name, kind, parentId: parent && h.cat(parent).id })); return id; }; return h;
}

test('el icono se separa del nombre, esté delante o detrás', () => {
  for (const [text, icon, name] of [['🍕 Restaurantes', '🍕', 'Restaurantes'], ['🍕Restaurantes', '🍕', 'Restaurantes'], ['Restaurantes 🍕 ', '🍕', 'Restaurantes'], ['👨‍👩‍👧 Familia', '👨‍👩‍👧', 'Familia'], ['Familia 👨‍👩‍👧', '👨‍👩‍👧', 'Familia'], ['👍🏽 Bien', '👍🏽', 'Bien'], ['🍽️ Comer', '🍽️', 'Comer'], ['🇩🇪 Alemania', '🇩🇪', 'Alemania'], ['1️⃣ Primero', '1️⃣', 'Primero'], ['❤️', '❤️', '❤️'],
    ['Ropa', '', 'Ropa'], ['2 ruedas', '', '2 ruedas'], ['Marca®', '', 'Marca®'], ['Cine 🎬 y teatro', '', 'Cine 🎬 y teatro'], ['', '', '']]) assert.deepEqual(splitIcon(text), { icon, name }, text);
  for (const icon of ICONS) { assert.deepEqual(splitIcon(withIcon(icon, 'Ropa')), { icon, name: 'Ropa' }); assert.equal(withIcon(icon, icon), icon); }
  assert.equal(plain('🍕🍝 Pizzería Ñ'), 'pizzeria n'); assert.equal(plain('Cine 🎬 y teatro'), 'cine y teatro'); assert.notEqual(plain('🍕'), plain('🎬')); assert.equal(plain(null), '');
});
test('se guarda dentro del nombre y se lee aparte; el último escrito en el nombre manda', async () => {
  const h = await family(), id = await h.add('Restaurantes 🍕', 'Ocio'), save = more => h.do(saveCategory(h.model, { ...h.model.data.categories.find(c => c.id === id), ...more })), now = () => { const { name, icon } = h.model.data.categories.find(c => c.id === id); return [h.raw(id), name, icon]; };
  assert.deepEqual(now(), ['🍕 Restaurantes', 'Restaurantes', '🍕']); assert.equal(categoryTree(h.model.data.categories).label(id), 'Ocio › Restaurantes');
  await save({ icon: '🍽️' }); assert.equal(h.raw(id), '🍽️ Restaurantes'); await save({ name: 'Comer fuera' }); assert.equal(h.raw(id), '🍽️ Comer fuera'); await save({ name: '🍔 Comer fuera' }); assert.equal(h.raw(id), '🍔 Comer fuera'); await save({ icon: '' }); assert.deepEqual(now(), ['Comer fuera', 'Comer fuera', '']);
  assert.throws(() => saveCategory(h.model, { id: newId(), name: 'x'.repeat(79), icon: '🍕', kind: 'expense' }), e => /demasiado largo/.test(e.message) && e.at === 'name');
});
test('con iconos no se duplican categorías ni se pierde el orden', async () => {
  const h = await family(), ocio = h.cat('Ocio'); await h.do(setIcons(h.model, [{ id: ocio.id, icon: '🎉' }])); const cine = await h.add('🎬 Cine', 'Ocio');
  assert.throws(() => saveCategory(h.model, { id: newId(), name: 'Cine', kind: 'expense', parentId: ocio.id }), /Ya existe «Cine» dentro de «Ocio»/); assert.throws(() => saveCategory(h.model, { id: newId(), name: '🎭 ocio', kind: 'expense' }), /Ya existe «Ocio»/);
  const names = categoryTree(h.model.data.categories).list('expense').map(c => c.name); assert.deepEqual(names.filter(n => n !== 'Cine'), names.filter(n => n !== 'Cine').toSorted((a, b) => a.localeCompare(b, 'es'))); assert.ok(usualSubs(h.model).some(x => x.root.id === ocio.id), 'sigue siendo una de las habituales');
  await h.do(joinCategories(h.model, ocio.id, h.cat('Hijos').id)); assert.equal(h.raw(cine), '🎬 Cine', 'al unir, las de dentro conservan el suyo');
});
test('importar, dictar y cargar una lista encuentran la categoría con su icono', async () => {
  const h = await family(); await h.do(setIcons(h.model, [{ id: h.cat('Ocio').id, icon: '🎉' }, { id: h.cat('Seguros').id, icon: '🛡️' }])); const eat = await h.add('🍽️🍕 Restaurantes', 'Ocio'), ask = payee => suggest({ payee, text: '', kind: '', amount: -900 }, buildBook(h.model.data));
  assert.equal(ask('PIZZERIA EJEMPLO'), eat); assert.equal(ask('Allianz Ejemplo'), h.cat('Seguros').id);
  const said = readSpoken('12 euros de cena categoría restaurantes', { today: '2027-03-17', categories: sayable(buildBook(h.model.data)) }); assert.equal(said.categoryId, eat);
  const before = h.p.list('Categories').length, load = text => loadBudgetList(h.model, mergeList(h.model, readBudgetList(text))); await h.do(load('Ocio\nRestaurantes 60\n\n🏠 Vivienda\n💡 Luz 40').changes); assert.equal(h.p.list('Categories').length, before + 1); assert.deepEqual([h.raw(h.cat('Ocio').id), h.raw(h.cat('Luz').id)], ['🎉 Ocio', '💡 Luz']);
  assert.throws(() => load('🎉 Ocio\n🍕 Restaurantes 60'), /ya está en la app/);
});
test('se propone un icono por el nombre a las que no tienen, sin tocar las demás', async () => {
  const h = await family(); await h.add('Farmacia', 'Salud'); await h.add('Asunto raro'); await h.do(setIcons(h.model, [{ id: h.cat('Ocio').id, icon: '🦄' }])); const list = proposeIcons(h.model), of = n => list.find(x => x.category.name === n)?.icon;
  assert.deepEqual(['Farmacia', 'Vivienda', 'Seguros', 'Sueldo', 'Asunto raro', 'Ocio'].map(of), ['💊', '🏠', '🛡️', '💼', undefined, undefined]); for (const { icon, category } of list) assert.equal(splitIcon(withIcon(icon, category.name)).icon, icon);
  const rows = h.p.rows.Categories.length; await h.do(setIcons(h.model, list.map(({ category, icon }) => ({ id: category.id, icon })))); assert.equal(h.p.rows.Categories.length, rows + list.length); assert.deepEqual(proposeIcons(h.model), []); assert.equal(h.raw(h.cat('Farmacia').id), '💊 Farmacia'); assert.equal(h.cat('Farmacia').parentId, h.cat('Salud').id); assert.throws(() => setIcons(h.model, []), /Marca/);
  assert.equal(iconsFor('Restaurantes')[0], '🍽️'); assert.deepEqual(iconsFor('Asunto raro'), []);
});
