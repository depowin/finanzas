// Cargar de una vez un presupuesto escrito como lista: categorías, lo que hay en cada una y su importe al mes.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { parseMoney } from '../domain/money.js';
import { plain } from '../import/values.js';
import { saveCategory } from './categories.js';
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
  return out.map(x => ({ ...x, name: x.name.slice(0, 80), listed: total(x.lines), lines: x.lines.map(l => ({ ...l, name: l.name.slice(0, 80) })) }));
}

const ALIKE = [/vivienda|casa|hogar/, /super|aliment|comida/, /transporte|coche/, /suministro|internet|telefon|\btel\b/, /\bhij|nino|escuela|colegio/, /otros|varios/, /ocio|tiempo libre/, /salud/, /ropa/, /prestamo|credito/, /seguro/];
/** A qué categoría corresponde cada bloque: { mode: 'use' | 'rename' | 'new' | 'skip', id }. Una categoría solo se propone una vez. Los ingresos no son presupuestos. */
export function matchList(model, list) {
  const tree = categoryTree(model.data.categories), roots = model.data.categories.filter(c => c.kind === 'expense' && tree.isRoot(c)), taken = new Set(), out = list.map(b => { const c = roots.find(r => plain(r.name) === plain(b.name) && !taken.has(r.id)); if (c) taken.add(c.id); return c ? { mode: 'use', id: c.id } : null; });
  return list.map((b, i) => {
    if (out[i]) return out[i]; if (/\bingresos?\b|\bsueldos?\b/.test(plain(b.name))) return { mode: 'skip', id: null }; const like = ALIKE.find(x => x.test(plain(b.name))), c = like && roots.find(r => !taken.has(r.id) && like.test(plain(r.name))); if (c) taken.add(c.id);
    return c ? { mode: 'rename', id: c.id } : { mode: 'new', id: null };
  });
}

/** blocks: [{ name, amount, mode, id, lines: [{ name, amount, what }] }], ya revisados por la persona. */
export function loadBudgetList(model, blocks) {
  const { categories, reserves } = model.data, tree = categoryTree(categories), changes = [], count = { categories: 0, limits: 0, reserves: 0 }, used = new Set(), names = new Set(), limit = (categoryId, amount) => { const c = saveBudget(model, { categoryId, amount }).filter(x => !x.record.version || model.data.budgets.find(b => b.id === x.record.id).amount !== amount); count.limits += 1; changes.push(...c); };
  for (const b of blocks.filter(x => x.mode !== 'skip')) {
    const old = b.mode === 'new' ? null : categories.find(c => c.id === b.id), root = old ? (b.mode === 'rename' ? { ...old, name: b.name } : old) : { id: newId(), name: b.name, kind: 'expense', parentId: null };
    if (b.mode !== 'new' && !old) throw new AppError('Una de las categorías ya no existe. Vuelve a revisar la lista.');
    if (used.has(root.id) || (b.mode !== 'use' && names.has(plain(root.name)))) throw new AppError(`Hay dos bloques para «${root.name}». Júntalos en uno.`); used.add(root.id); names.add(plain(root.name));
    if (!old || old.name !== root.name) { changes.push(...saveCategory(model, root)); if (!old) count.categories += 1; }
    const seen = new Set();
    for (const l of b.lines) {
      if (l.what === 'skip') continue; const key = plain(l.name); if (seen.has(key)) throw new AppError(`«${l.name}» está dos veces en «${root.name}».`); seen.add(key);
      const has = tree.subs(root.id).find(c => plain(c.name) === key), id = has?.id ?? newId(); if (!has) { changes.push(...saveCategory(model, { id, name: l.name, kind: 'expense', parentId: root.id }, root)); count.categories += 1; }
      if (['limit', 'reserve'].includes(l.what) && !(l.amount > 0)) throw new AppError(`Escribe el importe de «${l.name}» o elige «Solo la categoría».`);
      if (l.what === 'limit') limit(id, l.amount);
      if (l.what === 'reserve') { const r = reserves.find(x => x.status === 'active' && plain(x.name) === key); count.reserves += 1; if (r?.monthlyAmount !== l.amount) changes.push(...saveReserve(model, r ? { ...r, monthlyAmount: l.amount } : { id: newId(), name: l.name, targetAmount: null, targetDate: null, monthlyAmount: l.amount, status: 'active' }, 0)); }
    }
    const whole = blockLimit(b); if (whole > 0) limit(root.id, whole);
  }
  if (!changes.length) throw new AppError('Todo esto ya estaba así.');
  return { changes, count };
}
/** Límite de la categoría: lo que suman sus límites y, si el total de la lista era mayor, la diferencia. */
export const blockLimit = b => total(b.lines.filter(l => l.what === 'limit')) + Math.max(0, (b.amount ?? 0) - (b.listed ?? total(b.lines)));
