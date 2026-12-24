// Cargar de una vez una lista escrita: categorías, lo que hay en cada una y, si se quiere, su importe al mes.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { parseMoney } from '../domain/money.js';
import { plain } from '../import/values.js';
import { sameName, saveCategory } from './categories.js';
import { saveBudget } from './planning.js';
import { saveReserve } from './reserves.js';

const total = list => list.reduce((n, x) => n + (x.amount ?? 0), 0);
/** «Luz 121,00 €» → { name, amount }. Admite lo copiado de una hoja de cálculo. */
function readLine(line) {
  const text = line.replace(/[\u00a0\t]+/g, ' ').replace(/^\s*[-–•*]\s+/, '').trim(), m = /^(.*?)[\s:;]+(\d[\d.]*(?:,\d{1,2})?)\s*(?:€|eur)?$/i.exec(text), amount = m ? parseMoney(m[2]) : null;
  return amount === null ? { name: text.replace(/\s*:$/, ''), amount: null } : { name: m[1].replace(/\s*:$/, '').trim(), amount };
}
const YEARLY = /\banual|al ano\b|una vez al ano/, INVEST = /\b(etf|msci|s&p|nasdaq|fondos?|acciones|bolsa|inversion(es)?|cripto\w*)\b/;
/** Qué hacer con cada línea: limit (gasto con límite al mes), reserve (se paga de vez en cuando), none (solo la categoría) o skip (no se añade). */
const guess = ({ name, amount }) => INVEST.test(plain(name)) ? 'skip' : !amount ? 'none' : YEARLY.test(plain(name)) ? 'reserve' : 'limit';

/**
 * Cada bloque separado por una línea en blanco es una categoría: la primera línea es su nombre y las demás, lo que tiene dentro.
 * Un bloque sin cabecera (su primera línea no suma lo de debajo) son categorías sueltas.
 */
export function readBudgetList(text) {
  const blocks = String(text).split(/\n\s*\n/).map(b => b.split('\n').map(readLine).filter(x => x.name)).filter(b => b.length), out = [];
  for (const [first, ...rest] of blocks) {
    if (!rest.length || first.amount === null || first.amount >= total(rest)) out.push({ ...first, lines: rest.map(x => ({ ...x, what: guess(x) })) });
    else for (const x of [first, ...rest]) out.push({ ...x, lines: [] });
  }
  // Un bloque repetido, por ejemplo al pegar dos veces, se junta con el primero.
  const once = []; for (const x of out) { const first = once.find(y => plain(y.name) === plain(x.name) && (y.amount === x.amount || x.amount === null)); if (first) first.lines.push(...x.lines.filter(l => !first.lines.some(m => plain(m.name) === plain(l.name) && m.amount === l.amount))); else once.push(x); }
  return once.map(x => ({ ...x, name: x.name.slice(0, 80), listed: total(x.lines), lines: x.lines.map(l => ({ ...l, name: l.name.slice(0, 80) })) }));
}

const INCOME = /^ingresos?\b|\bsueldos?\b|\bnominas?\b|\bsalarios?\b|^ayudas?\b|^otros ingresos/;
const ALIKE = [/vivienda|casa|hogar/, /super|aliment|comida/, /transporte|coche/, /suministro/, /internet|telefon|\btel\b/, /\bhij|\bnin[oa]s?\b/, /escuela|colegio/, /otros|varios/, /ocio|tiempo libre|entretenimiento/, /salud/, /ropa/, /prestamo|credito/, /seguro/];
/** A qué categoría corresponde cada bloque: { mode: 'use' | 'rename' | 'new' | 'skip', id, kind }. Una categoría solo se propone una vez. Las de ingresos se crean, pero no llevan límite. */
export function matchList(model, list) {
  const tree = categoryTree(model.data.categories), roots = model.data.categories.filter(c => tree.isRoot(c)), taken = new Set(), take = c => { if (c) taken.add(c.id); return c; }, income = b => INCOME.test(plain(b.name));
  const out = list.map(b => { const same = roots.filter(r => plain(r.name) === plain(b.name) && !taken.has(r.id)), c = take(same.find(r => (r.kind === 'income') === income(b)) ?? same[0]); return c ? { mode: 'use', id: c.id, kind: c.kind } : null; });
  return list.map((b, i) => {
    if (out[i]) return out[i]; const kind = income(b) ? 'income' : 'expense', like = kind === 'expense' && ALIKE.find(x => x.test(plain(b.name))), c = like && take(roots.find(r => r.kind === kind && !taken.has(r.id) && like.test(plain(r.name))));
    return c ? { mode: 'rename', id: c.id, kind } : { mode: 'new', id: null, kind };
  });
}
/** Lo que ya hay en la app para una línea: { id, limit, reserve }, con null en lo que falte. */
function present({ data }, rootId, name) {
  const key = plain(name), id = rootId && categoryTree(data.categories).subs(rootId).find(c => plain(c.name) === key)?.id || null;
  return { id, limit: id && limitOf(data, id), reserve: data.reserves.find(r => r.status === 'active' && plain(r.name) === key) ?? null };
}
const limitOf = (data, id) => data.budgets.find(b => !b.periodId && b.categoryId === id)?.amount ?? null;
/** Une la lista con lo que ya hay. Un importe que ya está en la app manda sobre el de la lista, que queda en `asked` para poder elegirlo. */
export function mergeList(model, list) {
  const match = matchList(model, list), keep = (x, now, what) => now === null || now === x.amount ? { ...x, what } : { ...x, what, amount: now, asked: x.amount };
  return list.map((b, i) => {
    const m = match[i], lines = b.lines.map(l => { if (m.kind === 'income') return { ...l, amount: null, what: 'none' }; const { limit, reserve } = present(model, m.id, l.name); return limit !== null && limit > 0 && l.what !== 'skip' ? keep(l, limit, l.amount === null ? 'none' : 'limit') : reserve && l.what === 'reserve' ? keep(l, reserve.monthlyAmount || null, 'reserve') : l; }).map(l => l.what === 'none' ? { ...l, amount: null, asked: undefined } : l);
    const own = !b.lines.length && b.amount !== null && m.id && m.kind === 'expense' ? limitOf(model.data, m.id) : null; return { ...b, ...m, ...(own ? keep(b, own) : {}), ...m, lines };
  });
}
/** Límite que tendrá la categoría: { before, after }. Suma los de dentro, también los que ya había y no están en la lista. Si nada cambia, se queda el que tenía. */
export function rootLimit(model, b) {
  if (b.mode === 'skip' || b.kind === 'income') return { before: null, after: null };
  const before = b.id ? limitOf(model.data, b.id) : null, lines = b.lines.map(l => ({ ...l, now: present(model, b.id, l.name) })), set = lines.filter(l => l.what === 'limit'); if (!b.lines.length) return { before, after: b.amount || before };
  if (before !== null && set.every(l => l.amount === l.now.limit)) return { before, after: before };
  const listed = new Set(set.map(l => l.now.id)), others = b.id ? categoryTree(model.data.categories).subs(b.id).filter(c => !listed.has(c.id)) : [];
  return { before, after: total(set) + others.reduce((n, c) => n + (limitOf(model.data, c.id) ?? 0), 0) + Math.max(0, (b.amount ?? 0) - b.listed) || before };
}

/** blocks: [{ name, amount, listed, mode, id, kind, lines: [{ name, amount, what }] }], ya revisados por la persona. */
export function loadBudgetList(model, blocks) {
  const { categories } = model.data, changes = [], count = { categories: 0, limits: 0, reserves: 0 }, used = new Set(), names = new Set();
  const limit = (categoryId, amount) => { if (limitOf(model.data, categoryId) !== amount) { changes.push(...saveBudget(model, { categoryId, amount })); count.limits += 1; } };
  blocks.forEach((b, i) => {
    if (b.mode === 'skip') return; const problem = (text, at) => { throw new AppError(text, { at }); };
    // Si ya hay una con ese nombre se usa esa, aunque se pidiera crearla: puede ser de un guardado anterior que sí llegó.
    const chosen = b.mode === 'new' ? null : categories.find(c => c.id === b.id), old = (b.mode !== 'use' && sameName(model, { id: chosen?.id, name: b.name, kind: chosen?.kind ?? b.kind })) || chosen, kind = old?.kind ?? b.kind, root = old ? (b.mode === 'rename' ? { ...old, name: b.name } : old) : { id: newId(), name: b.name, kind, parentId: null };
    if (b.mode !== 'new' && !old) problem(`La categoría elegida para «${b.name}» ya no existe. Elige otra.`, `place-${i}`);
    if (used.has(root.id) || (b.mode !== 'use' && names.has(plain(root.name)))) problem(`Hay dos bloques de la lista para «${root.name}». Elige otra categoría para este o júntalos en la lista.`, `place-${i}`); used.add(root.id); names.add(plain(root.name));
    if (!old || old.name !== root.name) { changes.push(...saveCategory(model, root)); if (!old) count.categories += 1; }
    const seen = new Set();
    b.lines.forEach((l, k) => {
      if (l.what === 'skip') return; const key = plain(l.name); if (seen.has(key)) problem(`«${l.name}» está dos veces en «${root.name}». Marca una como «No añadir».`, `what-${i}-${k}`); seen.add(key);
      const now = present(model, old?.id, l.name), id = now.id ?? newId(); if (!now.id) { changes.push(...saveCategory(model, { id, name: l.name, kind, parentId: root.id }, root)); count.categories += 1; } if (kind === 'income') return;
      if (['limit', 'reserve'].includes(l.what) && !(l.amount > 0)) problem(`Escribe el importe de «${l.name}» o elige «Solo la categoría».`, `amount-${i}-${k}`);
      if (l.what === 'limit') limit(id, l.amount);
      if (l.what === 'reserve' && now.reserve?.monthlyAmount !== l.amount) { count.reserves += 1; changes.push(...saveReserve(model, now.reserve ? { ...now.reserve, monthlyAmount: l.amount } : { id: newId(), name: l.name, targetAmount: null, targetDate: null, monthlyAmount: l.amount, status: 'active' }, 0)); }
    });
    const { after } = rootLimit(model, { ...b, id: old?.id ?? null, kind }); if (after > 0) limit(root.id, after);
  });
  if (!changes.length) throw new AppError('Todo esto ya está en la app.');
  return { changes, count };
}
