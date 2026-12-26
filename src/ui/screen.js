// Reúne lo que necesitan las pantallas: datos del modelo, nombres y lo que la persona tiene abierto.
import { unreviewed } from '../usecases/noted.js';
import { overdue, savedStatements } from '../domain/statements.js';
import { inOrder } from '../domain/accounts.js';
import { offAccounts } from '../domain/aside.js';
import { categoryTree } from '../domain/categories.js';
import { withIcon } from '../domain/icons.js';
import { formatDate } from '../domain/dates.js';
import { forecast } from '../domain/forecast.js';
import { periodOf } from '../domain/periods.js';
import { chart } from './chart.js';
import { PERIOD } from './common.js';
import { look } from './drawings.js';
import { notices } from './views.js';
import { buildBook } from '../import/classify.js';
import { toRefine, toSort, unsorted } from '../usecases/sorting.js';
import { firstSalary } from '../usecases/first-salary.js';
import { strays } from '../usecases/salaries.js';
import { isReinvested } from '../domain/reinvested.js';
import { drifts } from '../usecases/origin.js';
import { misplaced } from '../usecases/misplaced.js';
import { dueBooks } from '../domain/dues.js';
import { toReview } from '../usecases/dues.js';
import { dueNotes } from './dues.js';
import { onlineRule } from '../usecases/online.js';
import { tripBook } from '../domain/trips.js';
import { proposeTrips } from '../usecases/trips.js';
import { canSplit, lastSettled, likelyPairs, turnInto } from '../usecases/transfers.js';

const PAST = 6, FUTURE = 8;
export function screen({ provider, user, model, memory }) {
  const { data } = model, byName = (a, b) => a.name.localeCompare(b.name, 'es'), categories = new Map(data.categories.map(c => [c.id, c])), tree = categoryTree(data.categories), same = new Map(), names = new Map(data.accounts.map(a => [a.id, a.name])), users = provider.list('Users').sort(byName), current = model.result(model.current), now = model.periods[model.current];
  // Una transferencia son dos filas; en pantalla es una sola.
  const pairs = new Map(); for (const t of data.transactions) if (t.transferId) pairs.set(t.transferId, [...(pairs.get(t.transferId) || []), t]);
  const visible = data.transactions.filter(t => !t.transferId || t === (pairs.get(t.transferId).find(x => x.amount < 0) ?? pairs.get(t.transferId)[0]));
  // Lo que solo está en cuentas desactivadas se ve al abrir esas cuentas, no en las listas de cada mes.
  const off = offAccounts(data), sides = t => pairs.get(t.transferId) ?? [t], counts = t => sides(t).some(x => !off.has(x.accountId));
  for (const c of data.categories) same.set(c.name, (same.get(c.name) ?? 0) + 1);
  const investments = new Set(data.accounts.filter(a => a.type === 'investment').map(a => a.id)); let swollen = null, base = null, tried = null, pairsFound = null, book = null, sorting = null, paysFound = null, firstPay, astray = null, noted = null, net = null, trips = null, ideas = null, books = null, review = null; const between = () => new Set(s.likely.pairs.filter(p => p.sure).flatMap(p => [p.out.id, p.into.id]).concat(s.likely.groups.filter(g => g.to).flatMap(g => g.list.map(t => t.id)))); const run = extra => forecast(model.counted, current, now, { months: 11, extra }), usual = () => base ??= run(null), shown = () => memory.extra ? tried ??= run(memory.extra) : usual();
  const s = {
    ...memory, provider, user, model, users, chart: chart(), canEdit: provider.capabilities.canEdit, accounts: inOrder(model.accounts, data.config), conflicts: provider.conflicts(), damaged: provider.damaged, checks: provider.list('BalanceChecks'), config: data.config, configRows: provider.list('Config'), unbalanced: !current.ok,
    driveUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(provider.documentId)}/edit`,
    uses: new Map(data.reserveMovements.filter(m => m.kind === 'use').map(m => [m.transactionId, m.reserveId])),
    tree, category: id => categories.get(id),
    /** «Ocio › Restaurantes», y el nombre corto: solo «Restaurantes», salvo que haya otra igual. */
    label: id => tree.label(id), brief: id => { const c = categories.get(id); return c && same.get(c.name) > 1 ? tree.label(id) : c?.name ?? null; },
    /** Con su icono delante, para las listas que no llevan dibujo. */
    named: id => { const c = categories.get(id); return c ? withIcon(c.icon, c.name) : null; },
    /** El icono que se le ha puesto o, si no, su dibujo. Una subcategoría lleva el color de su categoría y, si no tiene nada propio, también su icono. */
    look: id => { const c = categories.get(id), own = look(c?.name), p = tree.parent(id), up = p && s.look(p); return { icon: c?.icon || (up && own.icon === 'tarro' ? up.icon : own.icon), color: (up || own).color }; },
    person: email => users.find(u => u.email === email)?.name ?? email,
    transferText: t => { const p = pairs.get(t.transferId) ?? [t], out = p.find(x => x.amount < 0), into = p.find(x => x.amount > 0); return `de ${names.get(out?.accountId) ?? 'otra cuenta'} a ${names.get(into?.accountId) ?? 'otra cuenta'}`; },
    /** Compras, ventas y cambios de valor: van en Inversiones, no con los movimientos del banco. */
    invested: t => investments.has(t.accountId) || Boolean(t.transferId && pairs.get(t.transferId)?.some(x => investments.has(x.accountId))),
    movements: i => { const p = model.periods[i]; return visible.filter(t => t.budgetDate >= p.from && t.budgetDate <= p.to && counts(t)); },
    /** La cuenta desactivada por la que un movimiento no se puede cambiar, o undefined. */
    offOf: t => names.get(sides(t).find(x => off.has(x.accountId))?.accountId),
    /** ¿Alguna de las dos partes de un traspaso es de esa cuenta? */
    sidesOf: t => sides(t), touches: (t, id) => sides(t).some(x => x.accountId === id),
    /** Lo que cuenta para otros meses, con los cobros previstos de este mes que son del siguiente. */
    later: () => [...visible.filter(t => t.budgetDate > now.to && counts(t)), ...current.ahead.filter(t => t.virtual)].sort((a, b) => a.budgetDate.localeCompare(b.budgetDate)),
    transfers: () => visible.filter(t => t.transferId && counts(t)).sort((a, b) => b.budgetDate.localeCompare(a.budgetDate)),
    find: id => visible.find(t => t.id === id) ?? [...current.due, ...current.ahead].find(t => t.id === id),
    shown: t => (visible.includes(t) ? t : visible.find(x => x.transferId === t.transferId) ?? t).id,
    points: () => [...model.periods.slice(Math.max(0, model.current - PAST), model.current).map((p, k) => ({ name: p.name, end: model.result(Math.max(0, model.current - PAST) + k).total, past: true })), ...shown().slice(0, FUTURE + 1)],
    /** Gastos e ingresos que parecen el mismo dinero en dos cuentas, y si un movimiento unido se puede separar. */
    get likely() { return pairsFound ??= likelyPairs(model, users.map(u => u.name)); }, get settled() { return lastSettled(provider)?.count ?? 0; }, canSplit: t => canSplit(provider, model, t), turn: (t, type) => turnInto(provider, model, t, type),
    /** Sueldos de final de mes que todavía cuentan para su mes, y el que falta si las cuentas empezaron con este mes. */
    get strays() { return paysFound ??= strays(model).list; }, get firstPay() { return firstPay === undefined ? firstPay = firstSalary(model) : firstPay; },
    /** Extractos del mes pasado que faltan en las cuentas de las que se suelen guardar. */
    get overdue() { return overdue(model.accounts, savedStatements(data.config), model.today); },
    /** Inversiones con un saldo inicial que ya incluía compras sumadas después. */
    get drifts() { return swollen ??= drifts(provider, model); },
    /** Gastos guardados en una cuenta de inversión. */
    get misplaced() { return astray ??= misplaced(model); },
    /** Qué se compró por internet, y a qué categorías va cada gasto si está dividido. */
    get net() { return net ??= onlineRule(data); }, online: t => s.net.is(t), shares: t => data.sharesOf(t),
    /** La bonificación de la tarjeta, que se invierte sola: no cuenta como ingreso. */
    reinvested: isReinvested,
    /** Los viajes, el de cada gasto y los gastos que parecen de alguno. */
    get trips() { return trips ??= tripBook(data.config); }, trip: t => s.trips.of(t), get tripIdeas() { return ideas ??= proposeTrips(model); },
    /** La parte del sueldo de cada persona, lo que hay que asignar y lo que conviene recordar. */
    get dues() { return books ??= dueBooks(model); }, get toAssign() { return review ??= toReview(model, s.dues); }, get dueNotes() { return dueNotes(s); },
    /** Lo que se registró solo y nadie ha repasado. */
    get noted() { return noted ??= unreviewed(model); },
    /** Mes para el que cuenta una fecha: «enero 2027». */
    monthOf: date => { const p = periodOf(model.calendar, date); return p ? PERIOD(p) : formatDate(date); },
    /** Lo aprendido para proponer categorías, y los movimientos guardados a los que les falta. Los que parecen dinero entre cuentas se revisan aparte. */
    get book() { return book ??= buildBook(data); }, get loose() { return unsorted(model, between()).length; },
    get sorting() { return sorting ??= { missing: toSort(model, s.book, between()), refine: toRefine(model, s.book), closed: model.counted.transactions.filter(t => !t.categoryId && ['income', 'expense'].includes(t.type)).length - unsorted(model).length }; },
    get futures() { return usual(); },
    get effect() { return memory.extra ? shown().find(p => p.key === memory.extra.month) : null; }
  };
  // memory cambia sin recalcular el modelo (abrir un tarro, filtrar, buscar).
  for (const k of Object.keys(memory)) Object.defineProperty(s, k, { get: () => memory[k] });
  s.notices = notices(s); return s;
}
