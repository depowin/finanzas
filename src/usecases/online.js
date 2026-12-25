// «Compras por internet»: dice dónde se compró, aparte de la categoría, que dice qué. Se reconoce por la tienda; lo que la persona corrige manda y se recuerda para las siguientes de la misma.
import { newId } from '../data/schema.js';
import { payeeKey } from '../import/classify.js';
import { soundsOnline } from '../import/shops.js';

/** Clave de la tabla Config: `internet:<movimiento>` → '1' o '0'. Solo está cuando la persona ha corregido lo que decía la app. */
export const MARK = 'internet:';
const name = t => payeeKey(t.merchant || t.description);
export function onlineRule({ config, transactions }) {
  const taught = new Map(), memo = new Map(); for (const t of transactions.filter(x => config[MARK + x.id]).sort((a, b) => a.budgetDate.localeCompare(b.budgetDate))) if (name(t)) taught.set(name(t), [...(taught.get(name(t)) ?? []), t.id]);
  /** Lo que diría la app sin contar lo que se marcó en ese mismo movimiento. */
  const guess = t => { const id = taught.get(name(t))?.filter(x => x !== t.id).at(-1); return id ? config[MARK + id] === '1' : soundsOnline(t); };
  const is = t => { if (t.type !== 'expense') return false; if (!memo.has(t.id)) memo.set(t.id, config[MARK + t.id] ? config[MARK + t.id] === '1' : guess(t)); return memo.get(t.id); };
  return { guess, is };
}
/** t: el movimiento como va a quedar. */
export function markOnline({ data }, t, on) {
  const old = data.configRows.find(r => r.key === MARK + t.id), value = on ? '1' : '0'; if (onlineRule(data).guess(t) === on) return old ? [{ table: 'Config', op: 'delete', record: { id: old.id, version: old.version } }] : [];
  return old?.value === value ? [] : [{ table: 'Config', op: old ? 'update' : 'create', record: { ...(old ?? { id: newId(), key: MARK + t.id }), value } }];
}
