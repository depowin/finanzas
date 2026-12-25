// En qué grupo se ve cada cuenta y en qué orden. No cambia ningún cálculo.
/** Clave de la tabla Config con los identificadores de las cuentas, en el orden que ha elegido la familia. */
export const ACCOUNT_ORDER = 'orden-cuentas';
export const GROUPS = [['bank', 'Cuentas diarias'], ['cash', 'Efectivo'], ['savings', 'Ahorro'], ['investment', 'Inversión'], ['other', 'Otras']];

/** Por grupos y, dentro de cada uno, como se han ordenado. Las que aún no tienen sitio van al final, por nombre. */
export function inOrder(accounts, config = {}) {
  const ids = String(config[ACCOUNT_ORDER] ?? '').split(','), place = a => { const i = ids.indexOf(a.id); return i < 0 ? ids.length : i; }, group = a => GROUPS.findIndex(([type]) => type === a.type);
  return accounts.slice().sort((a, b) => group(a) - group(b) || place(a) - place(b) || a.name.localeCompare(b.name, 'es'));
}
/** Los grupos que tienen alguna cuenta. */
export const grouped = accounts => GROUPS.map(([type, name]) => ({ type, name, list: accounts.filter(a => a.type === type) })).filter(g => g.list.length);
