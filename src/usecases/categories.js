// Crear y ordenar categorías, y cambiar de una vez la de todos los movimientos con el mismo nombre.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { splitIcon, storedCategory, withIcon } from '../domain/icons.js';
import { periodOf } from '../domain/periods.js';
import { payeeKey } from '../import/classify.js';
import { plain } from '../import/values.js';
import { follow, saveSalaryRule } from './salaries.js';
import { movePartsTo } from './split.js';
import { sellsAll } from '../import/shops.js';
import { followJoin, dueUsing } from './dues.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record: table === 'Categories' ? storedCategory(record) : record });

const count = (n, one, many) => n ? [`${n} ${n === 1 ? one : many}`] : [];
/** La que ya tiene ese nombre en ese sitio: principal del mismo tipo o subcategoría de la misma categoría. */
export function sameName({ data: { categories } }, { id, name, kind, parentId = null }) { const tree = categoryTree(categories); return categories.find(c => c.id !== id && c.kind === kind && tree.parent(c.id) === (parentId || null) && plain(c.name) === plain(name)) ?? null; }
/** Dónde está una categoría y qué tiene, para poder encontrarla. */
function whereIs(model, c) {
  const tree = categoryTree(model.data.categories), parent = model.data.categories.find(x => x.id === tree.parent(c.id)), has = [...count(tree.subs(c.id).length, 'subcategoría', 'subcategorías'), ...count(model.data.transactions.filter(t => t.categoryId === c.id).length, 'movimiento', 'movimientos')];
  return `${parent ? `dentro de «${parent.name}»` : c.kind === 'income' ? 'en Ingresos' : 'en Gastos'}${has.length ? `, con ${has.join(' y ')}` : ''}`;
}
/** record: { id, version?, name, icon?, kind, parentId }. Un emoticono escrito en el nombre pasa a ser su icono. fresh: categoría principal que se crea en la misma operación. */
export function saveCategory(model, { icon: old = '', ...given }, fresh = null) {
  const typed = splitIcon(given.name), icon = typed.icon || old, record = { ...given, name: typed.name, icon };
  const { categories } = model.data, tree = categoryTree(categories), parentId = record.parentId || null, parent = parentId && (fresh?.id === parentId ? fresh : categories.find(c => c.id === parentId)), same = sameName(model, { ...record, parentId });
  if (!record.name) throw new AppError(parentId ? 'Escribe el nombre de la subcategoría.' : 'Escribe el nombre de la categoría.', { at: 'name' });
  if (parentId && (!parent || parentId === record.id || parent.kind !== record.kind || tree.parent(parentId))) throw new AppError('Elige una categoría principal.', { at: 'place' });
  if (parentId && tree.subs(record.id).length) throw new AppError(`«${record.name}» tiene subcategorías, así que no puede ir dentro de otra.`, { at: 'place' });
  if (withIcon(icon, record.name).length > 80) throw new AppError('El nombre es demasiado largo para llevar icono. Acórtalo un poco.', { at: 'name' });
  if (same) throw new AppError(`Ya existe «${same.name}» ${whereIs(model, same)}.`, { at: 'name', clash: same.id });
  return [change('Categories', { ...record, parentId })];
}

/** Quién usa una categoría. Las reglas de clasificación también cuentan: apuntan a ella. */
function usesOf({ data }, id) { return [data.transactions.filter(t => t.categoryId === id || data.sharesOf.partsOf(t).some(p => p.categoryId === id)), ...['incomeRules', 'recurringExpenses', 'categoryRules'].map(k => data[k].filter(x => x.categoryId === id))]; }
/** Lo que pasaría al borrarla: cuántos movimientos cambian y a qué categoría van. */
export const removal = (model, id) => ({ count: usesOf(model, id)[0].length, parent: model.data.categories.find(c => c.id === categoryTree(model.data.categories).parent(id)) ?? null });
/** Borra una categoría. Lo que usaba una subcategoría pasa a su categoría; una principal en uso no se puede borrar. */
export function deleteCategory(model, id) {
  const { categories, budgets } = model.data, tree = categoryTree(categories), record = categories.find(c => c.id === id), parentId = tree.parent(id); if (!record) throw new AppError('Esa categoría ya no existe.');
  const [moves, ...rest] = usesOf(model, id), gone = (table, { id: x, version }) => ({ table, op: 'delete', record: { id: x, version } });
  if (tree.subs(id).length) throw new AppError(`«${record.name}» tiene subcategorías. Bórralas o cámbialas de sitio antes.`);
  const due = dueUsing(model, id); if (due) throw new AppError(`«${record.name}» se usa para calcular la parte del sueldo de ${due.name}. Elige otra allí antes de borrarla.`);
  if (!parentId && [moves, ...rest].some(x => x.length)) throw new AppError(`«${record.name}» se está usando${moves.length ? ` en ${moves.length === 1 ? '1 movimiento' : `${moves.length} movimientos`}` : ' en un ingreso o gasto fijo o en una regla'}. Cámbiale el nombre o ponla dentro de otra categoría.`);
  if (moves.some(t => periodOf(model.periods, t.budgetDate)?.closed)) throw new AppError(`«${record.name}» se usa en meses ya cerrados, así que no se puede borrar. Puedes cambiarle el nombre.`);
  const [incomes, fixed, rules] = rest, to = table => x => change(table, { ...x, categoryId: parentId });
  return [...moves.filter(t => t.categoryId === id).map(to('Transactions')), ...movePartsTo(model, new Map([[id, parentId]])), ...incomes.map(to('IncomeRules')), ...fixed.map(to('RecurringExpenses')), ...rules.map(to('CategoryRules')), ...budgets.filter(b => b.categoryId === id).map(b => gone('Budgets', b)), gone('Categories', record)];
}

/** Une una categoría con otra: lo que era de la primera pasa a la segunda y la primera desaparece. Si las dos tienen límite, queda el de la segunda. */
export function joinCategories(model, fromId, toId, inside = false) {
  const { categories, budgets } = model.data, tree = categoryTree(categories), from = categories.find(c => c.id === fromId), to = categories.find(c => c.id === toId), subs = tree.subs(fromId);
  if (!from || !to || from === to || from.kind !== to.kind) throw new AppError('Esas dos categorías no se pueden unir.');
  if (subs.length && tree.parent(toId)) throw new AppError(`«${from.name}» tiene subcategorías. Cámbialas de sitio antes de unirla.`);
  const [moves, incomes, fixed, rules] = usesOf(model, fromId); if (moves.some(t => periodOf(model.periods, t.budgetDate)?.closed)) throw new AppError(`«${from.name}» se usa en meses ya cerrados, así que no se puede unir. Puedes cambiarle el nombre.`);
  const twinOf = x => tree.subs(toId).find(y => plain(y.name) === plain(x.name)), into = new Map([[fromId, toId], ...subs.filter(twinOf).map(x => [x.id, twinOf(x).id])]);
  // Si alguna de las que desaparecen se había elegido como sueldo, lo pasa a ser la que queda.
  const { picked, days } = model.salaries, pay = !inside && picked?.some(id => into.has(id)) ? saveSalaryRule(model, { days, categories: [...new Set(picked.map(id => into.get(id) ?? id))] }) : [];
  const moved = table => x => change(table, { ...x, categoryId: toId }), limits = budgets.filter(b => b.categoryId === fromId), taken = new Set(budgets.filter(b => b.categoryId === toId).map(b => b.periodId ?? ''));
  return [...pay, ...(inside ? [] : followJoin(model, into)), ...recategorize(model, moves.filter(t => t.categoryId === fromId), toId), ...(inside ? [] : movePartsTo(model, into)), ...incomes.map(moved('IncomeRules')), ...fixed.map(moved('RecurringExpenses')), ...rules.map(moved('CategoryRules')),
    ...limits.map(b => taken.has(b.periodId ?? '') ? { table: 'Budgets', op: 'delete', record: { id: b.id, version: b.version } } : change('Budgets', { ...b, categoryId: toId })),
    ...subs.flatMap(x => { const twin = twinOf(x); return twin ? joinCategories(model, x.id, twin.id, true) : [change('Categories', { ...x, parentId: toId })]; }),
    { table: 'Categories', op: 'delete', record: { id: from.id, version: from.version } }];
}

const USUAL = {
  expense: { Vivienda: ['Alquiler o hipoteca', 'Comunidad', 'Reparaciones', 'Muebles y hogar'], Suministros: ['Luz', 'Gas y calefacción', 'Agua', 'Internet y móvil'], Supermercado: ['Comida', 'Panadería', 'Droguería'], Transporte: ['Combustible', 'Transporte público', 'Taller', 'Aparcamiento'], Ocio: ['Restaurantes', 'Suscripciones', 'Cine y cultura', 'Deporte', 'Viajes'], Hijos: ['Escuela y guardería', 'Actividades', 'Juguetes'], Salud: ['Farmacia', 'Médico y dentista', 'Óptica'], Ropa: ['Adultos', 'Niños', 'Calzado'], Préstamos: ['Casa', 'Coche', 'Personal'], Seguros: ['Coche', 'Hogar', 'Salud', 'Vida'], 'Otros gastos': ['Regalos', 'Comisiones', 'Impuestos'] },
  income: { Sueldo: ['Nómina', 'Paga extra'], Ayudas: ['Ayuda por hijos'], Intereses: ['Intereses', 'Dividendos'], 'Otros ingresos': ['Ventas', 'Regalos'] }
};
/** Subcategorías habituales que la familia aún no tiene: [{ root, names }]. */
export function usualSubs(model) {
  const { categories } = model.data, tree = categoryTree(categories);
  return categories.filter(c => tree.isRoot(c)).map(root => { const has = new Set(tree.subs(root.id).map(c => plain(c.name))), list = Object.entries(USUAL[root.kind]).find(([n]) => plain(n) === plain(root.name))?.[1] ?? []; return { root, names: list.filter(n => !has.has(plain(n))) }; }).filter(x => x.names.length).sort((a, b) => a.root.kind.localeCompare(b.root.kind) || a.root.name.localeCompare(b.root.name, 'es'));
}
/** picked: [{ rootId, name }] */
export function addSubs(model, picked) {
  if (!picked.length) throw new AppError('Marca al menos una subcategoría.');
  return picked.flatMap(({ rootId, name }) => saveCategory(model, { id: newId(), name, kind: model.data.categories.find(c => c.id === rootId)?.kind, parentId: rootId }));
}

/** Los demás movimientos con el mismo nombre y la misma categoría que este, en meses sin cerrar. En una tienda donde hay de todo, cada compra va por su lado. */
export function twins(model, t) {
  const key = x => `${x.amount < 0 ? '-' : '+'}${payeeKey(x.merchant || x.description)}`, mine = key(t); if (mine.length < 2 || !['income', 'expense'].includes(t.type) || (t.type === 'expense' && sellsAll(t.merchant || t.description))) return [];
  return model.counted.transactions.filter(x => x.id !== t.id && x.type === t.type && x.categoryId === t.categoryId && key(x) === mine && !periodOf(model.periods, x.budgetDate)?.closed);
}
/** Al pasar a ser un sueldo, o dejar de serlo, cuenta para el mes que le toque. */
export const recategorize = (model, list, categoryId) => list.map(t => change('Transactions', follow(model, t, { ...t, categoryId })));
