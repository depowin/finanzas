// Dividir un pago entre varias categorías. Devuelve cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { MOST, readParts, SPLIT } from '../domain/shares.js';
import { formatMoney } from '../domain/money.js';

/** Guarda las partes de un movimiento, o las quita si no hay ninguna. parts: [{ categoryId, amount }] sin la categoría principal. */
export function setParts({ data }, id, parts) {
  const key = SPLIT + id, old = data.configRows.find(r => r.key === key), value = JSON.stringify(parts.map(p => [p.categoryId, p.amount]));
  if (!parts.length) return old ? [{ table: 'Config', op: 'delete', record: { id: old.id, version: old.version } }] : [];
  return old?.value === value ? [] : [{ table: 'Config', op: old ? 'update' : 'create', record: { ...(old ?? { id: newId(), key }), value } }];
}
/** Cambia unas categorías por otras en las partes. into: Map de la que desaparece a la que queda. */
export const movePartsTo = (model, into) => model.data.configRows.filter(r => r.key.startsWith(SPLIT)).flatMap(r => { const parts = readParts(r.value); return parts.some(p => into.has(p.categoryId)) ? setParts(model, r.key.slice(SPLIT.length), parts.map(p => ({ ...p, categoryId: into.get(p.categoryId) ?? p.categoryId }))) : []; });

/**
 * Comprueba las partes escritas y las deja listas: { categoryId, parts }. total: el pago, en céntimos. categoryId: la de lo demás.
 * Cada parte: { key, categoryId, amount }. key: su sitio en el formulario, para señalar el problema.
 */
export function readySplit(total, categoryId, list) {
  if (!list.length) return { categoryId, parts: [] }; if (list.length > MOST) throw new AppError(`Un pago se puede dividir como mucho en ${MOST + 1} partes.`);
  for (const p of list) { if (!p.categoryId) throw new AppError('Elige la categoría de esta parte.', { at: `part-${p.key}` }); if (!(p.amount > 0)) throw new AppError('Escribe el importe de esta parte, por ejemplo 25,00.', { at: `part-amount-${p.key}` }); }
  const taken = list.reduce((n, p) => n + p.amount, 0), rest = total - taken; if (rest < 0) throw new AppError(`Las partes suman ${formatMoney(taken)} y el pago es de ${formatMoney(total)}.`, { at: `part-amount-${list.at(-1).key}` });
  if (rest && !categoryId) throw new AppError(`Elige la categoría de los ${formatMoney(rest)} que quedan.`, { at: 'categoryId' });
  // Si no queda nada para la principal, lo es la primera de las partes.
  const main = rest ? categoryId : list[0].categoryId, sizes = new Map(); for (const p of list) if (p.categoryId !== main) sizes.set(p.categoryId, (sizes.get(p.categoryId) ?? 0) + p.amount);
  return { categoryId: main, parts: [...sizes].map(([id, amount]) => ({ categoryId: id, amount })) };
}
