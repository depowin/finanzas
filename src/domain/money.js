// Los importes son siempre enteros en céntimos.
const format = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });

export const formatMoney = cents => format.format((cents || 0) / 100).replace('-', '\u2212');

/** Texto escrito por una persona → céntimos, o null si no es un importe claro. Acepta 1.234,56, 1234,5, 1234.56 y -20. */
export function parseMoney(text) {
  let t = String(text).trim().replace(/[\s€]/g, '').replace('\u2212', '-');
  if (t.includes(',')) {
    if (!/^[+-]?(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(t)) return null;
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const m = /^([+-]?)(\d{1,11})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0'));
  return m[1] === '-' && cents ? -cents : cents;
}

/** Céntimos → texto para un campo de formulario. */
export const moneyInput = cents => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, '0')}`;
