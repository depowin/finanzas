// Aportar, liberar y traspasar. Mueven dinero entre partes; nunca crean gastos ni ingresos.
import { newId } from '../data/schema.js';
import { AppError } from '../data/errors.js';
import { formatMoney } from '../domain/money.js';
import { assertOpen, reserveBalance } from './movements.js';

const positive = a => { if (!(a > 0)) throw new AppError('Escribe un importe mayor que cero.'); };
const move = (model, record) => { assertOpen(model, model.today); return { table: 'ReserveMovements', op: 'create', record: { id: newId(), date: model.today, ...record } }; };
const enoughSavings = (model, amount) => { const { saved } = model.result(model.current); if (amount > saved) throw new AppError(`En el ahorro acumulado solo hay ${formatMoney(Math.max(0, saved))}.`); };

/** source: 'period' (del dinero de este mes) o 'savings' (del ahorro acumulado). */
export function contribute(model, { reserveId, amount, source }) { positive(amount); if (source === 'savings') enoughSavings(model, amount); return [move(model, { reserveId, amount, source, kind: 'contribution' })]; }
export function release(model, { reserveId, amount, source }) { positive(amount); const inside = reserveBalance(model, reserveId); if (amount > inside) throw new AppError(`En la reserva solo hay ${formatMoney(inside)} libres.`); return [move(model, { reserveId, amount, source, kind: 'release' })]; }
/** Usar ahorro acumulado en el mes actual, de forma explícita. */
export function useSavings(model, amount) { positive(amount); enoughSavings(model, amount); return [move(model, { reserveId: null, amount, source: 'savings', kind: 'savingsTransfer' })]; }

/** Aportaciones mensuales que faltan por hacer en el periodo actual. */
export const pendingContributions = model => model.result(model.current).reserves.filter(r => r.status === 'active' && r.monthlyAmount > r.contributed).map(r => ({ reserveId: r.id, name: r.name, amount: r.monthlyAmount - r.contributed }));
export const contributeAll = model => pendingContributions(model).flatMap(({ reserveId, amount }) => contribute(model, { reserveId, amount, source: 'period' }));

export function undoReserveMovement(model, id) {
  const m = model.data.reserveMovements.find(x => x.id === id); if (!m) throw new AppError('Ese apunte ya no existe.'); assertOpen(model, m.date);
  if (m.kind === 'use') throw new AppError('Este apunte viene de un gasto. Cambia el gasto en Movimientos.');
  if (m.kind === 'contribution' && reserveBalance(model, m.reserveId) < m.amount) throw new AppError('Parte de ese dinero ya se ha usado.');
  return [{ table: 'ReserveMovements', op: 'delete', record: m }];
}
export function saveReserve(model, record, initial = 0) {
  if (record.status === 'closed' && reserveBalance(model, record.id)) throw new AppError('Saca primero el dinero que queda en la reserva.');
  const changes = [{ table: 'Reserves', op: record.version ? 'update' : 'create', record }];
  if (!record.version && initial) changes.push(...contribute(model, { reserveId: record.id, amount: initial, source: 'savings' }));
  return changes;
}
