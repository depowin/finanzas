// Clasificación automática. Manda lo que ha decidido la familia: primero sus reglas, después cómo clasificó antes a quien cobra o paga.
import { categoryTree } from '../domain/categories.js';
import { EXPENSES, INCOMES } from './known.js';
import { sellsAll } from './shops.js';
import { plain } from './values.js';

const DROP = new Set('gmbh ag kg kgaa ug ohg gbr mbh se ev eg co und the der die das dem sagt danke visa card karte girocard kartenzahlung kartentransaktion lastschrift gutschrift ueberweisung uberweisung sepa payment zahlung sumup izettle zettle paypal europe sarl cie sca www de com net filiale fil sucursal sl sa nr gasto ingreso movimiento'.split(' '));
/** Con un intermediario de pago, quien cobra de verdad está en el concepto. */
export const realPayee = ({ payee, text }) => /paypal|klarna|amazon payments/i.test(payee) ? /ihr einkauf bei ([^,/]{2,60})/i.exec(text ?? '')?.[1].trim() ?? payee : payee;
/** Nombre reducido a sus primeras palabras con sentido: «MERCADO 4412 GMBH//BERLIN» y «Mercado» coinciden. */
export const payeeKey = name => plain(name).split('//')[0].replace(/[^\p{L}\p{N}& ]/gu, ' ').split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w) && !DROP.has(w)).slice(0, 3).join(' ');
const words = t => new Set(payeeKey(t).split(' ').filter(w => w.length > 3));
/** ¿Hablan de lo mismo dos textos? Basta con una palabra larga en común. */
export const alike = (a, b) => { const x = words(a); return [...words(b)].some(w => x.has(w)); };

/** Prepara lo aprendido de los movimientos ya guardados. */
export function buildBook({ transactions, categories, categoryRules = [] }) {
  const kinds = new Map(categories.map(c => [c.id, c.kind])), keys = new Map(), firsts = new Map(), byRule = new Map();
  for (const t of [...transactions].sort((a, b) => a.budgetDate.localeCompare(b.budgetDate))) {
    const key = payeeKey(t.merchant || t.description), rule = t.incomeRuleId || t.recurringExpenseId; if (!key) continue;
    if (rule && t.status === 'posted') byRule.set(rule, (byRule.get(rule) ?? new Set()).add(key)); if (!t.categoryId || !kinds.has(t.categoryId)) continue;
    const side = t.amount < 0 ? '-' : '+', first = key.split(' ')[0]; keys.set(side + key, t.categoryId); if (first.length > 3) firsts.set(side + first, (firsts.get(side + first) ?? new Set()).add(t.categoryId));
  }
  const rules = categoryRules.filter(r => kinds.has(r.categoryId)).map(r => ({ ...r, find: plain(r.pattern) })).sort((a, b) => (b.priority || 0) - (a.priority || 0) || b.find.length - a.find.length);
  return { categories, tree: categoryTree(categories), kinds, keys, firsts, rules, byRule, names: new Map(categories.map(c => [c.id, named(c.name)])) };
}
/** Palabras de un nombre de categoría que dicen algo por sí solas. */
const EMPTY = new Set('otros otras varios gasto gastos ingreso ingresos pago pagos anual mensual cuenta banco dinero ayuda ayudas casa para fuera'.split(' '));
const named = name => plain(name).replace(/\(.*?\)/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3 && !EMPTY.has(w));
const single = list => list.length === 1 ? list[0] : null;
/** Las categorías cuyo nombre aparece en el texto, entero o al menos con dos palabras. Gana la que tiene más. */
function byName(all, list, tree, names) {
  const words = new Set(all.split(/[^\p{L}\p{N}]+/u)), hits = list.map(c => { const w = names.get(c.id), n = w.filter(x => words.has(x)).length; return { c, n, full: n > 0 && n === w.length }; }).filter(x => x.n), full = hits.filter(x => x.full), pool = full.length ? full : hits.filter(x => x.n > 1), top = Math.max(0, ...pool.map(x => x.n)), best = pool.filter(x => x.n === top).map(x => x.c);
  return { full: full.length > 0, best: best.length > 1 ? best.filter(c => !tree.isRoot(c)).length ? best.filter(c => !tree.isRoot(c)) : best : best };
}
/** Entre las categorías de la familia, las que encajan con un concepto conocido. */
export function fitting({ sub = [], label, main, near }, list, tree) {
  const roots = list.filter(c => tree.isRoot(c)), subs = list.filter(c => !tree.isRoot(c)), name = c => plain(c.name), wanted = [main ?? []].flat(), above = c => plain(list.find(x => x.id === tree.parent(c.id))?.name ?? ''), root = wanted.map(m => roots.find(c => m.test(name(c)))).find(Boolean) ?? null;
  if (label) { const found = subs.concat(roots).filter(c => label.test(plain(tree.label(c.id).replace('›', ' ')))); if (found.length) return found; }
  for (const re of sub) { const found = subs.filter(c => re.test(name(c))); for (const m of wanted) { const inside = found.filter(c => m.test(above(c))); if (inside.length) return inside; } if (found.length && !(near && root)) return found; }
  if (!root) for (const re of sub) { const own = roots.filter(c => re.test(name(c))); if (own.length) return own; }
  return root ? [root] : [];
}
/**
 * Categoría de una fila del banco o de un movimiento: { id, whole, others }. whole: se sabe la categoría, pero no cuál de sus subcategorías. others: más candidatas para elegir.
 * Primero las reglas de la familia, después lo que decidió antes con el mismo nombre y al final los conceptos conocidos.
 * En una tienda donde hay de todo no vale lo que se decidió la última vez: solo una regla o lo que diga el texto.
 * hint: categoría que propone el propio archivo, ya traducida a una de la familia. Va detrás de lo que ha decidido la familia. loose: es de las que valen para todo y solo se usa si no hay nada mejor.
 */
export function guess(row, { categories, tree, kinds, keys, firsts, rules, names }, only = null) {
  const who = realPayee(row), all = plain(`${who} ${row.payee} ${row.text ?? ''} ${row.kind ?? ''}`), side = row.amount < 0 ? '-' : '+', key = payeeKey(who), kind = only ?? (row.amount < 0 ? 'expense' : 'income'), ok = id => id && (only ? kinds.get(id) === only : row.amount > 0 || kinds.get(id) === 'expense'), root = id => tree.isRoot(categories.find(c => c.id === id));
  const hint = ok(row.hint) && kinds.has(row.hint) ? row.hint : null, rule = rules.find(r => all.includes(r.find) && ok(r.categoryId)), done = (id, others = []) => ({ id, whole: Boolean(id) && id !== hint && root(id) && tree.subs(id).length > 0, others: others.filter(x => x !== id) }); if (rule) return done(rule.categoryId);
  const seen = firsts.get(side + key.split(' ')[0]), mixed = kind === 'expense' && sellsAll(who), before = mixed ? undefined : [key && keys.get(side + key), seen?.size === 1 && [...seen][0]].find(ok), learned = !before ? hint && !row.loose ? hint : null : hint && root(before) && tree.root(hint) === before ? hint : before, mcc = Number(row.mcc), list = categories.filter(c => c.kind === kind), known = kind === 'income' ? INCOMES : EXPENSES;
  // Si antes solo se eligió la categoría, se busca la subcategoría dentro de ella.
  const within = learned && root(learned) ? list.filter(c => tree.root(c.id) === learned) : list; if (learned && (within.length < 2 || !root(learned))) return done(learned);
  const name = byName(all, within, tree, names), hit = (mcc && known.find(k => k.mcc?.some(([a, b]) => mcc >= a && mcc <= b))) || known.find(k => k.find.test(all)), fits = hit ? fitting(hit, within, tree) : [], pool = name.full ? name.best : fits.length ? fits : name.best, ids = pool.map(c => c.id), one = single(ids), above = single([...new Set(ids.map(id => tree.root(id)))]);
  // Con varias posibles en una misma categoría, al menos se acierta la categoría.
  return done(one ?? learned ?? above ?? hint, [...ids, ...(seen ?? [])].filter(ok).slice(0, 5));
}
/** Las categorías como las necesita readSpoken(). */
export const sayable = ({ categories, tree }) => categories.map(({ id, kind, name }) => ({ id, kind, name, under: categories.find(c => c.id === tree.parent(id))?.name ?? null }));
/**
 * Categoría que vale cuando se ha dicho una: said, { categoryId, category }. Si solo se dijo la principal y lo propuesto está dentro de ella, vale la subcategoría propuesta.
 * Lo mismo si el nombre dicho está en varias y lo propuesto es una de ellas. null si no se encuentra lo dicho.
 */
export function chosenBy({ categoryId, category }, proposed, { categories, tree }) {
  if (categoryId) return proposed && tree.root(proposed) === categoryId ? proposed : categoryId; const name = categories.find(c => c.id === proposed)?.name; return name && plain(name) === plain(category) ? proposed : null;
}
/** Solo la categoría propuesta, o null si no hay motivos para proponer ninguna. */
export const suggest = (row, book) => guess(row, book).id;
