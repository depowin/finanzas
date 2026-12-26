// Cierre: una foto de los importes del periodo. No guarda fórmulas, así que no cambia con presupuestos o previsiones.
const FIELDS = ['openingBalance', 'income', 'expenses', 'adjustments', 'saving', 'shift', 'closingBalance', 'reserves', 'available'];

/** previous es el resultado del periodo anterior, o null si es el primero. */
export function snapshot(result, previous) {
  const shiftBefore = previous ? previous.shift : 0;
  const { date, total, income, expense, adjustments, saving, reserved, available, shift, saved, openingSavings, reservesOpen, resFromPeriod, resFromSavings, resUsed, savingsTransfer, kept, invested } = result;
  const shiftChange = shift - shiftBefore, openingBalance = total - saving - adjustments - shiftChange;
  return {
    openingBalance, income, expenses: expense, adjustments, saving, shift: shiftChange, closingBalance: total, reserves: reserved, available,
    detail: JSON.stringify({ date, saved, openingSavings, reservesOpen, resFromPeriod, resFromSavings, resUsed, savingsTransfer, kept, invested, shiftTotal: shift, transit: result.transit, illiquid: result.illiquid,
      accounts: result.accounts.map(({ id, name, type, liquid, balance }) => ({ id, name, type, liquid, balance })), reserves: result.reserves, budgets: result.budgets, spending: result.spending })
  };
}
/** Huella para detectar cambios accidentales en la hoja. No impide uno deliberado. */
export async function fingerprint(closure) {
  const text = JSON.stringify([closure.periodId, ...FIELDS.map(f => closure[f]), closure.detail]);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Cierre guardado → el mismo formato que computePeriod, para mostrarlo sin recalcular. */
export function fromClosure(c) {
  const d = JSON.parse(c.detail);
  return { ...d, total: c.closingBalance, income: c.income, expense: c.expenses, adjustments: c.adjustments, kept: d.kept ?? 0, invested: d.invested ?? 0, saving: c.saving, reserved: c.reserves, available: c.available, shift: d.shiftTotal, committed: 0, expected: 0, projected: c.available, due: [], ahead: [], ok: c.closingBalance === d.saved + c.reserves + c.available + d.shiftTotal };
}
