// Pasa a movimientos lo anotado sin abrir la app: desde el icono «Anotar» o por Telegram. Devuelve cambios para DataProvider.commit().
import { deleteMovement, saveMovement } from './movements.js';
import { askReview } from './noted.js';
import { canSpend } from './misplaced.js';
import { AppError } from '../data/errors.js';
import { chosenBy, guess, sayable } from '../import/classify.js';
import { findName } from '../import/said.js';
import { readSpoken } from '../import/spoken.js';

/** De cada nota, solo su corrección más nueva. */
export function newest(notes) { const out = new Map(); for (const x of notes) if (!(out.get(x.id)?.n >= x.n)) out.set(x.id, x); return [...out.values()].sort((a, b) => a.at.localeCompare(b.at)); }

/**
 * Lo dicho se vuelve a leer conociendo las cuentas, las categorías y los comercios de la familia. Si la persona lo corrigió a mano, o si saldría otro importe, manda lo que vio en pantalla.
 * Los nombres de la cuenta y de la categoría que vio se buscan entre los de verdad.
 */
function reread(note, accounts, names, categories) {
  const said = note.text ? readSpoken(note.text, { today: note.day, accounts, names, categories }) : null, date = note.date ?? note.day, cash = accounts.filter(a => a.type === 'cash');
  if (said && !note.edited && !said.many && said.amount === note.amount) return { ...said, date: said.date ?? date };
  // Un buzón con el código anterior no guarda estos dos nombres: entonces valen los de la frase.
  const account = note.account ?? (note.cash ? '' : said?.account ?? ''), category = note.category ?? said?.category ?? '', find = (name, list) => name ? findName(name.split(' '), list)?.option : null;
  return { ...note, date, account, accountId: account ? find(account, accounts)?.id ?? null : note.cash && cash.length === 1 ? cash[0].id : null, category, categoryId: find(category, categories.filter(c => c.kind === note.kind))?.id ?? null };
}
/** Campos del movimiento, como los daría el formulario. Además, unknown: { account, category }, lo que se ha dicho y no se encuentra. */
export function draftOf(model, note, { accounts, account, names, book, me }) {
  const said = reread(note, accounts, names, sayable(book)), { kind, refund, amount, date, description, merchant, accountId } = said, name = description || merchant || said.category || { expense: 'Gasto', income: 'Ingreso' }[kind], proposed = description ? guess({ payee: description, text: merchant ?? '', kind: '', amount: kind === 'income' ? 1 : -1 }, book, kind).id : null, categoryId = said.category ? chosenBy(said, proposed, book) : proposed;
  const own = model.salaries.dateFor({ type: kind, categoryId, description: name }, date), counts = model.salaries.periodOf(own)?.closed ? model.calendar.find(p => !p.closed && p.from > date)?.from ?? own : own, by = note.by && note.by !== me ? `Anotado por ${note.by}` : 'Anotado';
  return { id: note.id, type: kind, refund: refund && kind === 'expense', amount, date, budgetDate: counts, posted: date <= model.today, description: name.slice(0, 120), merchant: kind === 'expense' ? merchant || null : null, categoryId, accountId: accountId ?? account, notes: note.text ? `${by}: «${note.text}»` : by === 'Anotado' ? null : by, unknown: { account: accountId ? '' : said.account, category: categoryId ? '' : said.category } };
}
const same = (t, d) => Math.abs(t.amount) === d.amount && t.type === d.type && (t.amount > 0) === (d.type === 'income' || d.refund) && (t.bankDate ?? t.expectedDate) === d.date && t.description === d.description && t.accountId === d.accountId && (t.categoryId ?? null) === d.categoryId;

/**
 * rowOf(id): el movimiento guardado con ese identificador, aunque esté borrado. El de una nota es el de la propia nota, así que repetirla nunca la duplica.
 * added: lo que se ha anotado. done: las que ya no hay que guardar. stuck: { note, why, draft }, las que necesitan que alguien las mire, con lo que se ha entendido.
 */
export function registerNotes(model, notes, { rowOf, ...rest }) {
  const accounts = model.data.accounts.filter(a => a.status === 'active' && canSpend(a)), names = model.data.transactions.slice(-1500).map(t => t.merchant || t.description).filter(t => !/\d/.test(t) && t.split(' ').length < 4), out = { changes: [], added: [], done: [], stuck: [] };
  for (const note of newest(notes)) {
    const row = rowOf(note.id), mine = row && !row.deleted && row.version === 1; let draft = null;
    try {
      // Si alguien ya lo cambió o lo borró en la app, vale lo de la app.
      if (note.void) { if (mine) out.changes.push(...deleteMovement(model, note.id)); } else if (!row || (mine && note.n > 1)) {
        if (!accounts.length) throw new AppError('Añade primero una cuenta del banco.'); draft = draftOf(model, note, { accounts, names, ...rest }); if (!(note.amount > 0)) throw new AppError('Falta el importe.');
        // En otra cuenta descuadraría los saldos, así que no se elige por la persona.
        if (draft.unknown.account) throw new AppError(`No hay ninguna cuenta que se llame «${draft.unknown.account}».`); if (!row || !same(row, draft)) { out.changes.push(...saveMovement(model, draft), ...askReview(model, draft.id)); out.added.push(draft); }
      }
      out.done.push(note);
    } catch (e) { if (!(e instanceof AppError)) throw e; out.stuck.push({ note, why: e.message, draft }); }
  }
  return out;
}
