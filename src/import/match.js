// Compara un extracto con lo que ya está anotado. No guarda nada: propone qué hacer con cada fila y la persona decide.
import { isOff } from '../domain/aside.js';
import { addDays, formatDate } from '../domain/dates.js';
import { occurrences } from '../domain/recurrence.js';
import { periodOf } from '../domain/periods.js';
import { alike, buildBook, guess, payeeKey, realPayee } from './classify.js';
import { ownBook } from './own.js';
import { plain } from './values.js';
import { sellsAll } from './shops.js';

export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const when = t => t.bankDate || t.expectedDate || t.budgetDate;
const TRANSFER = /ubertrag|umbuchung|traspaso|transfer|eigen|own account|top ?up|aufladung|einzahlung|auszahlung|sparen/;
export const soundsLikeTransfer = text => TRANSFER.test(plain(text));
/** El banco suele contabilizar unos días después de lo anotado; a veces se anota con retraso. */
const LATE = 10, EARLY = 3, PLAN = 10, NEAR = 5, FAR = 20, SAME = 3;
/** Dinero entre cuentas propias: días entre una parte y la otra, e importe desde el que se propone solo por coincidir. */
export const BETWEEN = 5, MINIMUM = 1000;

/**
 * choices: por fila, lo que ha cambiado la persona: { on, what, apart }. apart separa la fila de lo que se le había emparejado.
 * what: '' | 'c:<categoría>' | 'r:<categoría>' (devolución) | 't:<cuenta>' (dinero entre cuentas propias).
 * Un archivo con varias cuentas añade a cada fila lo que dice de ella: pair (su categoría), hint (la de la familia que le corresponde), own (es dinero entre cuentas propias) y to (en cuál está la otra mitad).
 * Si la cuenta está desactivada (aside), se guarda su historial sin más: no se le buscan pagos previstos ni le afectan los meses cerrados, y en las demás cuentas no se añade nada.
 * Cada fila sale con state: 'skip' | 'known' | 'fill' (ya está, pero le falta la categoría que trae el archivo) | 'join' | 'expected' | 'pair' | 'new'.
 */
export function planImport(model, { statement, accountId, investmentId = null, choices = new Map(), tails = new Map() }) {
  const { data, today } = model, account = data.accounts.find(a => a.id === accountId), aside = isOff(account), book = buildBook(data), used = new Set(), found = new Map(), rows = statement.rows, periods = [...model.periods, model.next];
  const closed = date => Boolean(periodOf(periods, date)?.closed), said = r => [realPayee(r), r.payee, r.text].join(' ');
  const early = r => r.date < account.openingDate, skip = r => r.skip ?? (early(r) ? `Es anterior al ${formatDate(account.openingDate)}, cuando empieza la cuenta. Ya está en su saldo inicial` : r.date > today ? 'Tiene fecha futura' : null);
  const free = rows.filter(r => !skip(r) && !choices.get(r.n)?.apart), take = (r, state, target, sure) => { found.set(r.n, { state, target, sure }); used.add(target.id); }, open = r => !found.has(r.n);
  const mine = data.transactions.filter(t => t.accountId === accountId), index = list => { const m = new Map(); for (const t of list) m.set(t.amount, [...(m.get(t.amount) || []), t]); return m; }, posted = index(mine.filter(t => t.status === 'posted')), waiting = mine.filter(t => t.status !== 'posted');
  // Lo que vino de otro archivo ya está; lo anotado a mano se une a su fila. En un mes cerrado no se toca nada.
  const already = t => t.importBatchId || closed(t.budgetDate) ? 'known' : 'join';

  const planned = aside ? [] : occurrences(data, '0000-01-01', addDays(statement.to ?? today, FAR)).filter(o => o.accountId === accountId), pending = [...waiting, ...planned].filter(t => !closed(t.budgetDate));

  // 0. Lo que la persona ha dicho que es.
  for (const r of free) { const what = choices.get(r.n)?.what, t = what?.startsWith('e:') && pending.find(x => x.id === what.slice(2) && !used.has(x.id)); if (t) take(r, t.virtual ? 'expected' : 'join', t); }
  // 1. Misma fecha e importe. Se emparejan de uno en uno: dos cafés iguales el mismo día son dos.
  for (const r of free.filter(open)) { const same = (posted.get(r.amount) || []).filter(t => !used.has(t.id) && t.bankDate === r.date), named = same.find(x => alike(said(r), x.merchant || x.description)), t = named ?? same[0]; if (t) take(r, already(t), t, Boolean(named) || (posted.get(r.amount) || []).filter(x => x.bankDate === r.date).length === 1); }
  // 2. Fechas cercanas, pendientes y previstos. Gana la pareja más próxima.
  const pairs = [], guesses = new Map(), guessed = r => { if (!guesses.has(r)) guesses.set(r, guess(r, book)); return guesses.get(r); }, category = r => guessed(r).id;
  for (const r of free.filter(open)) {
    for (const t of posted.get(r.amount) || []) { if (used.has(t.id)) continue; const d = days(t.bankDate, r.date), near = t.importBatchId ? Math.abs(d) <= SAME && t.bankDate >= statement.from && t.bankDate <= statement.to : d >= -EARLY && d <= LATE; if (near) pairs.push([Math.abs(d) + (alike(said(r), t.merchant || t.description) ? 0 : 3), r, already(t), t]); }
    for (const t of pending) {
      const d = Math.abs(days(when(t), r.date)); if (used.has(t.id) || d > PLAN || Math.sign(t.amount) !== Math.sign(r.amount)) continue;
      // Un recibo que cambia de importe se reconoce por quien lo cobra o, si llega casi en su día, por su categoría.
      const known = book.byRule.get(t.incomeRuleId || t.recurringExpenseId)?.has(payeeKey(realPayee(r))), similar = known || alike(said(r), t.merchant || t.description) || (d <= NEAR && t.categoryId && book.tree.root(t.categoryId) === book.tree.root(category(r))), ratio = r.amount / t.amount;
      if (ratio === 1) pairs.push([d + (similar ? 0 : 3), r, t.virtual ? 'expected' : 'join', t]); else if (similar && t.type !== 'transfer' && ratio > (known ? 0.5 : 0.75) && ratio < (known ? 2 : 1.34)) pairs.push([20 + d, r, t.virtual ? 'expected' : 'join', t]);
    }
  }
  // Con ese nombre, en esta cuenta, siempre ha sido dinero hacia la misma cuenta. Una regla de la familia manda más.
  const own = aside ? null : ownBook(data), ruled = r => book.rules.some(x => plain(said(r)).includes(x.find)), usual = r => { const id = own && !r.own && !r.invest && !ruled(r) && own.place(accountId, r.amount, realPayee(r)); return id && !isOff(data.accounts.find(a => a.id === id)) ? id : null; };
  // Si el saldo de esa cuenta ya se comprobó con el banco después, añadirle la otra parte lo descuadraría: se decide a mano.
  const checked = (id, date) => data.balanceChecks?.some(c => c.accountId === id && c.date >= date), adds = r => { const id = usual(r); return id && !checked(id, r.date) ? id : null; };
  // 3. Lo mismo con signo contrario en otra cuenta propia: es una transferencia, no un ingreso y un gasto.
  const paidByReserve = new Set(data.reserveMovements.filter(m => m.kind === 'use').map(m => m.transactionId)), quiet = new Set(data.accounts.filter(isOff).map(a => a.id)), others = index(data.transactions.filter(t => t.accountId !== accountId && t.status === 'posted' && !t.transferId && (['income', 'expense'].includes(t.type) || (t.type === 'adjustment' && t.importBatchId)) && !closed(t.budgetDate) && !paidByReserve.has(t.id)));
  for (const r of free.filter(open)) if (!r.invest) for (const t of others.get(-r.amount) || []) { const d = Math.abs(days(t.bankDate, r.date)), told = (r.to ?? tails.get(r.iban) ?? usual(r)) === t.accountId, sounds = soundsLikeTransfer(said(r)) || soundsLikeTransfer(t.description);
    // En el historial de una cuenta que no se revisa fila a fila, coincidir en importe no basta.
    if (d <= BETWEEN && (told || (Math.abs(r.amount) >= MINIMUM && (r.own || sounds || !(aside || quiet.has(t.accountId)))))) pairs.push([30 + d - (told ? 20 : 0) - (sounds ? 5 : 0), r, 'pair', t]);
  }
  for (const [, r, state, t] of pairs.sort((a, b) => a[0] - b[0])) if (open(r) && !used.has(t.id)) take(r, state, t, alike(said(r), t.merchant || t.description));

  const out = rows.map(row => {
    const reason = skip(row), hit = found.get(row.n), choice = choices.get(row.n) ?? {}, base = { row, n: row.n, aside, state: hit?.state ?? 'new', target: hit?.target ?? null, each: row.amount < 0 && sellsAll(realPayee(row)), on: false, what: '', reason: null, problem: null, key: `${row.amount < 0 ? '-' : '+'}${payeeKey(realPayee(row))}` }; if (base.each) base.key += ` ${row.n}`;
    if (reason) return { ...base, state: 'skip', reason, early: !row.skip && early(row) };
    if (base.state === 'known') { const { type, categoryId, budgetDate } = hit.target, id = row.pair !== undefined && hit.sure && !row.own && !row.to && !categoryId && ['income', 'expense'].includes(type) && !closed(budgetDate) && guess(row, book, type).id, what = choice.what ?? `c:${id}`; return id ? { ...base, state: 'fill', what, on: choice.on ?? what !== '' } : base; }
    const has = hit?.target.categoryId, proposed = has ?? (!row.own && ['income', 'expense', undefined].includes(hit?.target.type) ? category(row) : null), own = !hit && (row.invest ? investmentId : (tails.get(row.iban) !== accountId && tails.get(row.iban)) || row.to || adds(row));
    base.what = (choice.what?.startsWith('e:') ? null : choice.what) ?? (own ? `t:${own}` : proposed ? `${row.amount > 0 && book.kinds.get(proposed) === 'expense' ? 'r' : 'c'}:${proposed}` : '');
    // Se sabe la categoría pero no la subcategoría: se señala para que la elija la persona.
    base.vague = !aside && base.state === 'new' && choice.what === undefined && !own && base.what !== '' && guessed(row).whole;
    base.settled = Boolean(has) || base.state === 'pair' || hit?.target.type === 'transfer';
    if (base.state === 'new') {
      const to = base.what.startsWith('t:') && data.accounts.find(a => a.id === base.what.slice(2)); if (aside && (row.own || row.invest) && !base.what) base.alone = true; else if (row.invest && !base.what) base.problem = 'Elige a qué cuenta de inversión va';
      if (!aside && row.own && !base.what && choice.what === undefined) base.problem = 'Según el archivo, es dinero entre vuestras cuentas. Elige la otra cuenta o, si no lo es, una categoría';
      // La otra cuenta empieza después, y su saldo inicial ya cuenta con este dinero, o está desactivada, o lo está esta. Se anota solo aquí, sin ser ingreso ni gasto.
      if (to && (to.openingDate > row.date || isOff(to) || aside)) base.before = to;
      if (!aside && closed(row.date)) { const p = periodOf(periods, row.date); base.moved = periods.find(x => !x.closed && x.from > row.date); base.reason = `${p.name} está cerrado. Si lo marcas, contará para ${base.moved.name.toLowerCase()}`; }
    }
    base.on = !base.problem && (choice.on ?? !(base.moved || row.doubt)); return base;
  });
  const inside = t => statement.from && t.bankDate >= statement.from && t.bankDate <= statement.to;
  /** Pendientes y previstos que podrían ser una fila, por si la persona reconoce uno que la app no ha visto. */
  const candidates = r => pending.filter(t => !used.has(t.id) && t.type !== 'transfer' && Math.sign(t.amount) === Math.sign(r.amount) && Math.abs(days(when(t), r.date)) <= FAR).sort((a, b) => Math.abs(days(when(a), r.date)) - Math.abs(days(when(b), r.date))).slice(0, 6);
  return { account, rows: out, statement, candidates, missing: mine.filter(t => t.status === 'posted' && inside(t) && !used.has(t.id)).sort((a, b) => a.bankDate.localeCompare(b.bankDate)) };
}
