// Una parte de lo que gana cada persona, como una cuota o un donativo: cuánto toca cada mes, qué se ha pagado y qué falta.
// Solo lee los movimientos: no cambia ninguna cifra del mes. Las reglas están en docs/FINANCIAL_RULES.md.
import { categoryTree } from './categories.js';
import { sum } from './ledger.js';
import { periodOf } from './periods.js';

/**
 * Claves de la tabla Config.
 * cuota:<id>: lo que paga una persona, { name, rate, incomes, category, from }. rate son centésimas de punto: 750 es el 7,5 %.
 * cuota-pago:<movimiento>: lo que ha dicho la persona de ese pago: «no», o de quién es y, si lo eligió, de qué mes.
 * cuota-fuera:<id>:<mes>: ese mes se marcó como pagado sin movimiento; céntimos y día en que se marcó.
 */
const DUE = 'cuota:';
export const dueKey = id => DUE + id, paymentKey = id => `cuota-pago:${id}`, paidKey = (id, from) => `cuota-fuera:${id}:${from}`, NOT_ONE = 'no';
/** Menos de 1 € de diferencia es un redondeo: el mes está pagado. */
const ROUND = 99, NEAR = 10;
const close = (a, b) => Math.abs(a - b) <= ROUND, days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), words = text => plain(text).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2);
const said = t => words([t.description, t.merchant, t.notes].join(' '));

/** Lo que hay configurado. Una fila que alguien haya estropeado a mano en la hoja no se usa. */
export function readDues({ configRows = [] }) {
  return configRows.filter(r => r.key.startsWith(DUE)).flatMap(row => {
    let x = null; try { x = JSON.parse(row.value); } catch { return []; }
    return x && typeof x.name === 'string' && x.rate > 0 && Array.isArray(x.incomes) && x.category && x.from ? [{ id: row.key.slice(DUE.length), name: x.name, rate: x.rate, incomes: x.incomes, category: x.category, from: x.from }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
const readPayment = text => { const [who, from = null] = String(text ?? '').split(' '); return who ? { who, from } : null; };
const readPaid = text => { const [amount, on = null] = String(text ?? '').split(' '); return Number(amount) > 0 ? { amount: Number(amount), on } : { amount: 0, on: null }; };

/** Meses con sueldo de una persona. Un sueldo cuenta para el mes de su fecha presupuestaria, así que el de final de mes es del siguiente. */
function monthsOf({ data, calendar }, who, tree, posted) {
  const start = periodOf(calendar, who.from)?.from ?? who.from, byPeriod = new Map();
  for (const t of posted) if (t.type === 'income' && t.budgetDate >= start && who.incomes.some(id => tree.within(id, t.categoryId))) { const p = periodOf(calendar, t.budgetDate); if (p) byPeriod.set(p, [...(byPeriod.get(p) ?? []), t]); }
  return [...byPeriod].sort(([a], [b]) => a.from.localeCompare(b.from)).map(([period, incomes]) => {
    const base = sum(incomes, t => t.amount), marked = readPaid(data.config[paidKey(who.id, period.from)]);
    return { period, incomes, base, due: Math.max(0, Math.round(base * who.rate / 10000)), since: incomes.map(t => t.bankDate).sort()[0], marked: marked.amount, markedOn: marked.on, paid: 0, parts: [] };
  }).filter(m => m.due > 0);
}
const need = m => m.due - m.marked - m.paid;
function pour(p, m, amount) { m.parts.push({ t: p.t, amount }); m.paid += amount; p.left -= amount; p.to.push({ month: m, amount }); }
/** Cubre lo que falta de un mes. Un resto de céntimos se queda en él. */
function cover(p, m) { const lacks = need(m); if (lacks > ROUND && p.left > 0) pour(p, m, p.left - lacks > ROUND ? lacks : p.left); }

/** Sin categoría, o solo con la principal de la de los pagos. */
export const vague = (tree, book, categoryId) => !categoryId || (categoryId !== book.category && categoryId === tree.parent(book.category));
/**
 * Lo que cuenta aquí de un gasto: [{ books, amount, told }]. Si está dividido en categorías, cada parte es de quien usa esa categoría para sus pagos.
 * own: la persona a la que se ha asignado a mano. Se lleva su parte y, si ninguna es de su categoría, la que más se le parezca o el gasto entero.
 */
function piecesOf(data, tree, list, t, own) {
  const parts = data.sharesOf(t), has = b => p => tree.within(b.category, p.categoryId), mine = own ? [has(own), p => list.some(b => has(b)(p)), p => vague(tree, own, p.categoryId), () => true].map(test => parts.filter(test)).find(x => x.length) : [], groups = new Map();
  for (const p of parts) { if (mine.includes(p)) continue; const books = list.filter(b => has(b)(p) && t.bankDate >= b.since), key = books.map(b => b.id).join(); if (key) groups.set(key, { books, amount: (groups.get(key)?.amount ?? 0) + p.amount, told: false }); }
  return [...(own ? [{ books: [own], amount: sum(mine, p => p.amount), told: true }] : []), ...groups.values()];
}

/**
 * Reparte los pagos entre las personas y los meses. Devuelve { list, ask, counted }.
 * list: cada persona, con sus meses del más antiguo al más reciente (due, paid, marked, missing, done), sus pagos y lo que falta en total.
 * ask: pagos de una categoría que comparten varias personas y que no se sabe de quién son. No cuentan hasta que se diga.
 */
export function dueBooks(model) {
  const { data } = model, tree = categoryTree(data.categories), posted = data.transactions.filter(t => t.status === 'posted');
  const list = readDues(data).map(x => { const months = monthsOf(model, x, tree, posted); return { ...x, months, since: months[0]?.since < months[0]?.period.from ? months[0].since : months[0]?.period.from ?? x.from, payments: [] }; });
  const all = [], returned = [];
  for (const t of list.length ? posted : []) {
    if (t.type !== 'expense') continue; const told = readPayment(data.config[paymentKey(t.id)]); if (told?.who === NOT_ONE) continue;
    for (const x of piecesOf(data, tree, list, t, list.find(b => b.id === told?.who))) if (x.amount < 0) all.push({ ...x, t, amount: -x.amount, left: -x.amount, from: x.told ? told.from : null, to: [] }); else returned.push({ ...x, t });
  }
  const byDate = (a, b) => a.t.bankDate.localeCompare(b.t.bankDate) || b.amount - a.amount; all.sort(byDate);
  // Una devolución anula el pago del mismo importe o, si no lo hay, resta del último.
  for (const { t, books, amount } of returned) { let back = amount; const before = all.filter(p => p.t.bankDate <= t.bankDate && p.left > 0 && p.books.some(b => books.includes(b))).reverse(); for (const p of [...before.filter(x => x.left === back).slice(0, 1), ...before]) { const n = Math.min(back, p.left); p.left -= n; back -= n; } }
  const named = p => { const has = said(p.t), hit = p.books.filter(b => words(b.name).some(w => has.includes(w))); return hit.length === 1 ? hit : p.books; };

  // Lo que la persona ha dicho manda: si ese mes estaba marcado como pagado, el pago ocupa el lugar de la marca.
  for (const p of all) if (p.from) { const m = p.books[0].months.find(x => x.period.from <= p.from && p.from <= x.period.to); if (m) { m.marked -= Math.min(m.marked, Math.max(0, p.left - need(m))); cover(p, m); } }
  // Primero, los pagos cuyo importe es justo el de un mes: el que se marcó por esos días, uno sin pagar o cualquier otro marcado, que entonces deja de contar dos veces.
  const exact = [m => m.marked && m.markedOn, m => !m.marked, m => m.marked].map((test, i) => (p, m) => test(m) && !m.paid && m.since <= p.t.bankDate && (i || days(m.markedOn, p.t.bankDate) <= NEAR) && close(m.marked || m.due, p.left));
  for (const fits of exact) for (const p of all) {
    if (!p.left || p.to.length || p.from) continue; const found = books => books.flatMap(b => b.months.filter(m => fits(p, m)).map(m => ({ b, m, off: Math.abs((m.marked || m.due) - p.left) }))); let hits = found(p.books);
    if (new Set(hits.map(x => x.b)).size > 1) { const mine = found(named(p)); hits = new Set(mine.map(x => x.b)).size === 1 ? mine : []; }
    const best = hits.sort((x, y) => x.off - y.off || x.m.period.from.localeCompare(y.m.period.from))[0]; if (best) { best.m.marked = 0; p.books = [best.b]; pour(p, best.m, p.left); }
  }
  // Los demás cubren los meses por orden, del más antiguo al más reciente. Lo que sobra queda adelantado.
  for (const p of all) if (p.books.length > 1) p.books = named(p);
  for (const p of all) if (p.books.length === 1) { for (const m of p.books[0].months) cover(p, m); p.books[0].payments.push(p); }
  for (const b of list) {
    for (const m of b.months) { const lacks = need(m); m.done = lacks <= ROUND; m.missing = m.done ? 0 : lacks; }
    b.missing = sum(b.months, m => m.missing); b.ahead = sum(b.payments, p => p.left);
  }
  return { list, ask: all.filter(p => p.books.length > 1 && p.left > 0), counted: new Set(all.map(p => p.t.id)) };
}
/** Lo que toca y lo pagado de los meses de un año. */
export const inYear = (book, year) => { const list = book.months.filter(m => m.period.to.startsWith(year)); return { due: sum(list, m => m.due), paid: sum(list, m => m.paid + m.marked) }; };
