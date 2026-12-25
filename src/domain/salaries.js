// Un sueldo que entra a final de mes es el dinero del mes siguiente. Aquí se decide para qué mes cuenta; la fecha del banco nunca cambia.
import { categoryTree } from './categories.js';
import { addDays } from './dates.js';
import { periodOf } from './periods.js';

/** Clave de la tabla Config: { days, categories }. Sin ella valen estos días y las categorías que por su nombre son de sueldo. days 0: cada sueldo cuenta para su propio mes. */
export const SALARIES = 'sueldos', DAYS = 12;
/** Marca de un sueldo que la persona ha dejado a propósito en su mes, para no volver a proponerlo. También va en Config. */
export const ownMonth = id => `en-su-mes:${id}`;
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const soundsLikeSalary = text => /\b(sueldos?|salarios?|nominas?|paga extra|gehalt|lohn|bezuge|salary)\b/.test(plain(text));

function settings(config) {
  let saved = null; try { saved = JSON.parse(config?.[SALARIES] || 'null'); } catch { /* alguien la cambió a mano en la hoja: valen los de siempre */ }
  return { days: Number.isInteger(saved?.days) && saved.days >= 0 && saved.days <= 27 ? saved.days : DAYS, picked: Array.isArray(saved?.categories) ? saved.categories : null };
}
/** calendar: los periodos, desde el primero hasta más allá de lo que se prevé. */
export function salaryRule({ config, categories = [] }, calendar) {
  const { days, picked } = settings(config), tree = categoryTree(categories), income = tree.list('income'), byName = new Map(categories.map(c => [c.id, c.name]));
  const ids = new Set((picked ? income.filter(c => picked.includes(c.id) || picked.includes(tree.parent(c.id))) : income.filter(c => soundsLikeSalary(c.name) || soundsLikeSalary(byName.get(tree.parent(c.id))))).map(c => c.id));
  const is = t => t.type === 'income' && (t.categoryId ? ids.has(t.categoryId) : soundsLikeSalary(t.merchant) || soundsLikeSalary(t.description)), late = (p, date) => date > addDays(p.to, -days);
  /** Periodo siguiente al de esa fecha, si ese día ya se considera final de mes y el siguiente no está cerrado. */
  const nextOf = date => { const i = days ? calendar.findIndex(p => p.from <= date && date <= p.to) : -1, next = i >= 0 && late(calendar[i], date) ? calendar[i + 1] : null; return next && !next.closed ? next : null; };
  /** Fecha presupuestaria de un ingreso según su fecha: el primer día del mes siguiente si es un sueldo de final de mes. */
  const dateFor = (t, date) => is(t) && nextOf(date)?.from || date;
  return { days, ids, picked, is, nextOf, dateFor, periodOf: date => periodOf(calendar, date), from: p => addDays(p.to, 1 - days) };
}
