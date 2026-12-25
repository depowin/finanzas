// Configurar la parte de los ingresos que paga cada persona y decidir de quién y de qué mes es cada pago. Devuelven cambios para DataProvider.commit().
import { AppError } from '../data/errors.js';
import { categoryTree } from '../domain/categories.js';
import { NOT_ONE, paidKey, paymentKey, readDues, dueBooks, dueKey, vague } from '../domain/dues.js';
import { payeeKey } from '../import/classify.js';
import { periodOf } from '../domain/periods.js';
import { recategorize } from './categories.js';
import { setting } from './salaries.js';

const forget = ({ data }, test) => data.configRows.filter(test).map(({ id, version }) => ({ table: 'Config', op: 'delete', record: { id, version } }));
const value = ({ name, rate, incomes, category, from }) => JSON.stringify({ name, rate, incomes, category, from });

/** «7,5 %» → 750, en centésimas de punto; null si no es un porcentaje. */
export function parseRate(text) { const m = /^(\d{1,3})(?:[.,](\d{1,2}))?\s*%?$/.exec(String(text).trim()), rate = m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : 0; return rate > 0 && rate <= 10000 ? rate : null; }
export const formatRate = rate => `${String(rate / 100).replace('.', ',')} %`;

/** record: { id, name, rate, incomes, category, from }. incomes: categorías de ingresos que cuentan, con sus subcategorías. category: la de sus pagos. */
export function saveDue(model, record) {
  const { data } = model, tree = categoryTree(data.categories), incomes = record.incomes.filter(id => !record.incomes.includes(tree.parent(id)));
  if (!record.name) throw new AppError('Escribe de quién es.', { at: 'name' }); if (!record.rate) throw new AppError('Escribe un porcentaje entre 0,01 y 100, por ejemplo 7,5.', { at: 'rate' });
  if (!incomes.length) throw new AppError('Marca al menos un ingreso.'); if (!record.category) throw new AppError('Elige la categoría de los pagos.', { at: 'categoryId' });
  for (const other of readDues(data)) if (other.id !== record.id) {
    if (other.name.toLowerCase() === record.name.toLowerCase()) throw new AppError(`Ya hay un registro de «${other.name}».`, { at: 'name' });
    const both = incomes.find(id => other.incomes.some(x => tree.within(x, id) || tree.within(id, x))); if (both) throw new AppError(`«${tree.label(both)}» ya cuenta para ${other.name}. Un ingreso solo puede contar para una persona.`);
  }
  const text = value({ ...record, incomes }); if (text.length > 1000) throw new AppError('Hay demasiados ingresos marcados. Marca la categoría principal en lugar de sus subcategorías.');
  return setting(model, dueKey(record.id), text);
}
/** Deja de llevar el registro de una persona. Sus pagos siguen siendo gastos normales. */
export const removeDue = (model, id) => forget(model, r => r.key === dueKey(id) || r.key.startsWith(paidKey(id, '')) || (r.key.startsWith(paymentKey('')) && r.value.split(' ')[0] === id));

/** Quién usa una categoría, para no borrarla sin avisar. */
export const dueUsing = ({ data }, id) => readDues(data).find(x => x.category === id || x.incomes.includes(id)) ?? null;
/** Al unir categorías, lo configurado pasa a la que queda. into: Map de la que desaparece a la que queda. */
export function followJoin(model, into) {
  const to = id => into.get(id) ?? id, all = readDues(model.data), after = all.map(x => ({ ...x, category: to(x.category), incomes: [...new Set(x.incomes.map(to))] })), twice = after.find((x, i) => after.some((y, k) => k > i && y.incomes.some(id => x.incomes.includes(id))));
  if (twice) throw new AppError(`Esas dos categorías cuentan para personas distintas (${twice.name} es una). Cámbialo antes en su registro.`);
  return after.flatMap((x, i) => value(x) === value(all[i]) ? [] : setting(model, dueKey(x.id), value(x)));
}

/** Dice de quién es un pago y, si se quiere, de qué mes. who: identificador de la persona, NOT_ONE si no cuenta, o vacío para que lo decida la app. */
export function assignPayment(model, t, who, from = '') {
  const key = paymentKey(t.id); if (!who) return forget(model, r => r.key === key);
  const book = readDues(model.data).find(b => b.id === who), tree = categoryTree(model.data.categories);
  // Si aún no tenía una categoría concreta, recibe la de los pagos, y así la app reconoce los siguientes. En un mes cerrado no se toca el movimiento.
  const sort = book && !tree.within(book.category, t.categoryId) && vague(tree, book, t.categoryId) && !periodOf(model.periods, t.budgetDate)?.closed ? recategorize(model, [t], book.category) : [];
  return [...setting(model, key, who === NOT_ONE ? NOT_ONE : [who, from].filter(Boolean).join(' ')), ...sort];
}
/** El pago que se acaba de anotar desde un mes es de ese mes, aunque el importe no coincida. */
export const pinNew = (model, { id, from }, changes) => changes.filter(c => c.table === 'Transactions' && c.record.type === 'expense').slice(0, 1).flatMap(c => setting(model, paymentKey(c.record.id), `${id} ${from}`));

/** Marca meses como pagados sin añadir ningún movimiento. */
export function markPaid(model, id, months) {
  const book = dueBooks(model).list.find(b => b.id === id), list = book?.months.filter(m => months.includes(m.period.from) && m.missing) ?? []; if (!list.length) throw new AppError('Marca al menos un mes.');
  return list.flatMap(m => setting(model, paidKey(id, m.period.from), `${m.marked + m.missing} ${model.today}`));
}
export const unmarkPaid = (model, id, from) => forget(model, r => r.key === paidKey(id, from));

/**
 * Lo que conviene revisar. payments: los que no se sabe de quién son y los gastos sin clasificar que parecen un pago; amount es lo que contaría y guess, la persona más probable.
 * incomes: sueldos que no están en la categoría de nadie porque les falta la subcategoría.
 */
export function toReview(model, { list, ask, counted }) {
  const { data, salaries } = model, tree = categoryTree(data.categories), who = t => payeeKey(t.merchant || t.description), key = t => `${t.accountId} ${who(t)}`, seen = new Map(), paid = new Set();
  for (const b of list) for (const { t } of b.payments) { paid.add(who(t)); for (const k of [key(t), t.accountId]) { const n = seen.get(k) ?? new Map(); n.set(b.id, (n.get(b.id) ?? 0) + 1); seen.set(k, n); } }
  const usual = (t, books) => { const n = seen.get(key(t)) ?? seen.get(t.accountId); return books.map(b => [b.id, n?.get(b.id) ?? 0]).filter(([, c]) => c).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
  const like = data.transactions.flatMap(t => {
    if (t.type !== 'expense' || t.status !== 'posted' || t.amount >= 0 || counted.has(t.id) || paymentKey(t.id) in data.config) return [];
    const amount = -data.sharesOf(t)[0].amount, books = list.filter(b => t.bankDate >= b.since && vague(tree, b, t.categoryId)), fits = books.filter(b => b.months.some(m => m.missing && m.since <= t.bankDate && Math.abs(m.missing - amount) < 100)); if (!fits.length && !(books.length && who(t) && paid.has(who(t)))) return [];
    return [{ t, amount, guess: fits.length === 1 ? fits[0].id : usual(t, fits.length ? fits : books) || (books.length === 1 ? books[0].id : '') }];
  });
  const chosen = new Set(list.flatMap(b => b.incomes)), above = new Set([...chosen].map(id => tree.parent(id)).filter(id => id && !chosen.has(id))), first = list.map(b => b.from).sort()[0];
  return { payments: [...ask.map(p => ({ t: p.t, amount: p.amount, guess: usual(p.t, p.books) })), ...like].sort((a, b) => b.t.bankDate.localeCompare(a.t.bankDate)), incomes: list.length ? data.transactions.filter(t => t.status === 'posted' && t.budgetDate >= first && salaries.is(t) && (!t.categoryId || above.has(t.categoryId))).sort((a, b) => b.bankDate.localeCompare(a.bankDate)) : [] };
}
/** Cómo quedaría el registro de una persona con esos datos, sin guardarlo. null si todavía les falta algo. */
export function tryDue(model, record) {
  let row; try { [row] = saveDue(model, record); } catch { return null; } const { data } = model, key = dueKey(record.id), rows = row ? [...data.configRows.filter(r => r.key !== key), row.record] : data.configRows;
  return dueBooks({ ...model, data: { ...data, configRows: rows } }).list.find(b => b.id === record.id) ?? null;
}
