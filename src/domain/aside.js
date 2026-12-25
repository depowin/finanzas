// Cuentas desactivadas. Se conservan enteras para poder consultarlas, pero ninguna cifra las cuenta. Las reglas están en docs/FINANCIAL_RULES.md.

/** En el documento se guardan como «closed». */
export const isOff = account => account?.status === 'closed';
export const offAccounts = ({ accounts }) => new Set(accounts.filter(isOff).map(a => a.id));

/**
 * Los datos tal como los ven los cálculos: sin las cuentas desactivadas, sus movimientos ni lo que se repite en ellas. No cambia nada de lo guardado.
 * - De un traspaso con una de ellas queda la parte de la cuenta activa, para que su saldo sea el del banco. Es dinero que sale de lo que se cuenta o que llega de fuera, como el de una cuenta que la app no llevaba: va al ahorro (apart, ver ledger.js).
 * - Lo que pagó una reserva desde una de ellas sigue descontado de la reserva, sin contar el gasto.
 * - Un pago fijo que se hizo desde una de ellas sigue hecho, aunque ahora se pague desde otra.
 */
export function counted(data) {
  const off = offAccounts(data); if (!off.size) return data;
  const gone = data.transactions.filter(t => off.has(t.accountId)), byId = new Map(gone.map(t => [t.id, t])), pairs = new Set(gone.map(t => t.transferId).filter(Boolean)), active = x => !off.has(x.accountId);
  return { ...data, accounts: data.accounts.filter(a => !off.has(a.id)), incomeRules: data.incomeRules.filter(active), recurringExpenses: data.recurringExpenses.filter(active),
    transactions: data.transactions.filter(active).flatMap(t => !t.transferId || !pairs.has(t.transferId) ? [t] : t.status === 'posted' ? [{ ...t, type: 'adjustment', apart: true }] : []),
    reserveMovements: data.reserveMovements.flatMap(m => { const t = m.kind === 'use' && byId.get(m.transactionId); return !t ? [m] : t.status === 'posted' ? [{ ...m, kind: 'release', source: 'savings', date: t.budgetDate }] : []; }),
    skipped: [...data.skipped ?? [], ...gone] };
}
