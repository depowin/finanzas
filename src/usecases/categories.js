// Crear y ordenar categorías, y cambiar de una vez la de todos los movimientos con el mismo nombre.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { periodOf } from '../domain/periods.js';
import { payeeKey } from '../import/classify.js';
import { plain } from '../import/values.js';

const change = (table, record) => ({ table, op: record.version ? 'update' : 'create', record });

/** record: { id, version?, name, kind, parentId }. fresh: categoría principal que se crea en la misma operación. */
export function saveCategory(model, record, fresh = null) {
  const { categories } = model.data, tree = categoryTree(categories), parentId = record.parentId || null, parent = parentId && (fresh?.id === parentId ? fresh : categories.find(c => c.id === parentId)), same = c => c.id !== record.id && c.kind === record.kind && tree.parent(c.id) === parentId && plain(c.name) === plain(record.name);
  if (!record.name) throw new AppError(parentId ? 'Escribe el nombre de la subcategoría.' : 'Escribe el nombre de la categoría.');
  if (parentId && (!parent || parentId === record.id || parent.kind !== record.kind || tree.parent(parentId))) throw new AppError('Elige una categoría principal.');
  if (parentId && tree.subs(record.id).length) throw new AppError('Esta categoría tiene subcategorías, así que no puede ir dentro de otra.');
  if (categories.some(same)) throw new AppError(parentId ? `«${parent.name}» ya tiene una subcategoría con ese nombre.` : 'Ya existe una categoría con ese nombre.');
  return [change('Categories', { ...record, parentId })];
}

/** Quién usa una categoría. Las reglas de clasificación también cuentan: apuntan a ella. */
function usesOf({ data }, id) { return ['transactions', 'incomeRules', 'recurringExpenses', 'categoryRules'].map(k => data[k].filter(x => x.categoryId === id)); }
/** Lo que pasaría al borrarla: cuántos movimientos cambian y a qué categoría van. */
export const removal = (model, id) => ({ count: usesOf(model, id)[0].length, parent: model.data.categories.find(c => c.id === categoryTree(model.data.categories).parent(id)) ?? null });
/** Borra una categoría. Lo que usaba una subcategoría pasa a su categoría; una principal en uso no se puede borrar. */
export function deleteCategory(model, id) {
  const { categories, budgets } = model.data, tree = categoryTree(categories), record = categories.find(c => c.id === id), parentId = tree.parent(id); if (!record) throw new AppError('Esa categoría ya no existe.');
  const [moves, ...rest] = usesOf(model, id), gone = (table, { id: x, version }) => ({ table, op: 'delete', record: { id: x, version } });
  if (tree.subs(id).length) throw new AppError(`«${record.name}» tiene subcategorías. Bórralas o cámbialas de sitio antes.`);
  if (!parentId && [moves, ...rest].some(x => x.length)) throw new AppError(`«${record.name}» se está usando${moves.length ? ` en ${moves.length === 1 ? '1 movimiento' : `${moves.length} movimientos`}` : ' en un ingreso o gasto fijo o en una regla'}. Cámbiale el nombre o ponla dentro de otra categoría.`);
  if (moves.some(t => periodOf(model.periods, t.budgetDate)?.closed)) throw new AppError(`«${record.name}» se usa en meses ya cerrados, así que no se puede borrar. Puedes cambiarle el nombre.`);
  const [incomes, fixed, rules] = rest, to = table => x => change(table, { ...x, categoryId: parentId });
  return [...moves.map(to('Transactions')), ...incomes.map(to('IncomeRules')), ...fixed.map(to('RecurringExpenses')), ...rules.map(to('CategoryRules')), ...budgets.filter(b => b.categoryId === id).map(b => gone('Budgets', b)), gone('Categories', record)];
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

/** Los demás movimientos con el mismo nombre y la misma categoría que este, en meses sin cerrar. */
export function twins(model, t) {
  const key = x => `${x.amount < 0 ? '-' : '+'}${payeeKey(x.merchant || x.description)}`, mine = key(t); if (mine.length < 2 || !['income', 'expense'].includes(t.type)) return [];
  return model.data.transactions.filter(x => x.id !== t.id && x.type === t.type && x.categoryId === t.categoryId && key(x) === mine && !periodOf(model.periods, x.budgetDate)?.closed);
}
export const recategorize = (list, categoryId) => list.map(t => change('Transactions', { ...t, categoryId }));
