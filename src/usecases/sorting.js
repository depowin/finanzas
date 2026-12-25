// Movimientos ya guardados a los que les falta la categoría o la subcategoría, juntos por quien cobra o paga. Nada se guarda sin que la persona lo confirme.
import { categoryTree } from '../domain/categories.js';
import { periodOf } from '../domain/periods.js';
import { guess, payeeKey } from '../import/classify.js';
import { sellsAll } from '../import/shops.js';
import { plain } from '../import/values.js';
import { recategorize } from './categories.js';

const own = t => t.type === 'income' || t.type === 'expense', when = t => t.bankDate || t.expectedDate || t.budgetDate;
/** El movimiento, escrito como una fila del banco para poder compararlo. */
export const asRow = t => ({ payee: t.merchant || t.description, text: [t.merchant ? t.description : '', t.notes].filter(Boolean).join(' '), kind: '', amount: t.amount });
const open = ({ periods }, list) => list.filter(t => !periodOf(periods, t.budgetDate)?.closed);
/** Una compra en una tienda donde hay de todo: se pregunta por cada una. */
const apart = t => t.type === 'expense' && sellsAll(t.merchant || t.description);
/** Mismo tipo, mismo sentido y mismo nombre, aunque el banco lo escriba con otros números o lugares. */
const groupKey = t => { const name = t.merchant || t.description; return `${t.type}:${t.amount < 0 ? '-' : '+'}${payeeKey(name) || plain(name)}${apart(t) ? `:${t.id}` : ''}`; };
export const samePayee = (a, b) => groupKey(a) === groupKey(b);
function grouped(list) {
  const groups = new Map(); for (const t of [...list].sort((a, b) => when(b).localeCompare(when(a)))) { const key = groupKey(t), g = groups.get(key) ?? { key, each: apart(t), kind: t.type, name: t.merchant || t.description, list: [], total: 0 }; g.list.push(t); g.total += t.amount; groups.set(key, g); }
  return [...groups.values()].sort((a, b) => b.list.length - a.list.length || when(b.list[0]).localeCompare(when(a.list[0])));
}
/** Los que no tienen categoría, en meses abiertos. except: los que ya se proponen como dinero entre cuentas. */
export const unsorted = (model, except = new Set()) => open(model, model.counted.transactions.filter(t => own(t) && !t.categoryId && !except.has(t.id)));
/** Grupos sin categoría, cada uno con lo que propone la app: { ..., proposal, whole, others }. each: es una sola compra de una tienda donde hay de todo. */
export const toSort = (model, book, except) => grouped(unsorted(model, except)).map(g => { const { id, whole, others } = guess(asRow(g.list[0]), book, g.kind); return { ...g, proposal: id, whole, others }; });
/** Grupos que solo tienen la categoría principal y a los que la app les reconoce una subcategoría de esa misma categoría. */
export function toRefine(model, book) {
  const tree = categoryTree(model.data.categories), list = open(model, model.counted.transactions.filter(t => own(t) && t.categoryId && !tree.parent(t.categoryId) && tree.subs(t.categoryId).length)), byRoot = new Map(); for (const t of list) byRoot.set(t.categoryId, [...(byRoot.get(t.categoryId) ?? []), t]);
  return [...byRoot].flatMap(([root, items]) => grouped(items).map(g => ({ ...g, key: `${root}:${g.key}`, root, proposal: guess(asRow(g.list[0]), book, g.kind).id }))).filter(g => tree.parent(g.proposal) === g.root);
}
/** picked: [[grupo, categoría]] */
export const assign = (model, picked) => picked.flatMap(([g, categoryId]) => recategorize(model, g.list, categoryId));
