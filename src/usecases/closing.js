// Cerrar y reabrir periodos.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { fingerprint, snapshot } from '../domain/closing.js';

/** Índice del siguiente periodo que se puede cerrar: siempre en orden y solo si ya ha terminado. -1 si no hay. */
export const nextToClose = model => { const i = model.periods.findIndex(p => !p.closed); return i >= 0 && model.periods[i].to < model.today ? i : -1; };
export async function closePeriod(provider, model, i) {
  if (i !== nextToClose(model)) throw new AppError('Primero hay que cerrar los meses anteriores.');
  if (provider.conflicts().length) throw new AppError('Hay cambios hechos a la vez sin resolver. Resolvedlos antes de cerrar.');
  const p = model.periods[i], result = model.live(i); if (!result.ok) throw new AppError('Las cifras no cuadran. Descarga una copia y avisa antes de cerrar.');
  const row = p.row ?? { id: newId(), name: `${p.name} ${p.label}`, startDate: p.from, endDate: p.to, status: 'open' };
  const closure = { ...snapshot(result, i ? model.live(i - 1) : null), periodId: row.id };
  return provider.closePeriod(row, { ...closure, fingerprint: await fingerprint(closure) });
}
export function reopenPeriod(model, i, reason) {
  const p = model.periods[i], c = model.closureOf(i); if (!c) throw new AppError('Ese mes no está cerrado.');
  if (model.periods[i + 1]?.closed) throw new AppError('Reabre antes los meses posteriores.');
  if (!reason?.trim()) throw new AppError('Escribe el motivo.');
  return [{ table: 'FinancialPeriods', op: 'update', record: { ...p.row, status: 'open' } }, { table: 'PeriodClosures', op: 'update', record: { ...c, reason } }];
}
/** Cierres cuya huella no coincide: alguien cambió la hoja a mano. */
export async function damagedClosures(model) { const out = []; for (const [i, p] of model.periods.entries()) { const c = model.closureOf(i); if (c && await fingerprint(c) !== c.fingerprint) out.push(p); } return out; }
