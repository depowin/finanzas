// Pasa a movimientos lo anotado sin abrir la app: desde el icono «Anotar» o por Telegram. Devuelve cambios para DataProvider.commit().
import { deleteMovement, saveMovement } from './movements.js';
import { canSpend } from './misplaced.js';
import { AppError } from '../data/errors.js';
import { guess } from '../import/classify.js';
import { readSpoken } from '../import/spoken.js';

/** De cada nota, solo su corrección más nueva. */
export function newest(notes) { const out = new Map(); for (const x of notes) if (!(out.get(x.id)?.n >= x.n)) out.set(x.id, x); return [...out.values()].sort((a, b) => a.at.localeCompare(b.at)); }

/** Lo dicho se vuelve a leer conociendo las cuentas y los comercios de la familia. Si la persona lo corrigió a mano, o si saldría otro importe, manda lo que vio en pantalla. */
function reread(note, accounts, names) {
  const said = note.text && !note.edited ? readSpoken(note.text, { today: note.day, accounts, names }) : null, date = note.date ?? note.day, cash = accounts.filter(a => a.type === 'cash');
  return said && !said.many && said.amount === note.amount ? { ...said, date: said.date ?? date } : { ...note, date, accountId: note.cash && cash.length === 1 ? cash[0].id : null };
}
/** Campos del movimiento, como los daría el formulario. */
export function draftOf(model, note, { accounts, account, names, book, me }) {
  const { kind, refund, amount, date, description, merchant, accountId } = reread(note, accounts, names), name = description || merchant || { expense: 'Gasto', income: 'Ingreso' }[kind], categoryId = description ? guess({ payee: description, text: merchant ?? '', kind: '', amount: kind === 'income' ? 1 : -1 }, book, kind).id : null;
  const own = model.salaries.dateFor({ type: kind, categoryId, description: name }, date), counts = model.salaries.periodOf(own)?.closed ? model.calendar.find(p => !p.closed && p.from > date)?.from ?? own : own, by = note.by && note.by !== me ? `Anotado por ${note.by}` : 'Anotado';
  return { id: note.id, type: kind, refund: refund && kind === 'expense', amount, date, budgetDate: counts, posted: date <= model.today, description: name.slice(0, 120), merchant: kind === 'expense' ? merchant || null : null, categoryId, accountId: accountId ?? account, notes: note.text ? `${by}: «${note.text}»` : by === 'Anotado' ? null : by };
}
const same = (t, d) => Math.abs(t.amount) === d.amount && t.type === d.type && (t.amount > 0) === (d.type === 'income' || d.refund) && (t.bankDate ?? t.expectedDate) === d.date && t.description === d.description;

/**
 * rowOf(id): el movimiento guardado con ese identificador, aunque esté borrado. El de una nota es el de la propia nota, así que repetirla nunca la duplica.
 * added: lo que se ha anotado. done: las que ya no hay que guardar. stuck: { note, why }, las que necesitan que alguien las mire.
 */
export function registerNotes(model, notes, { rowOf, ...rest }) {
  const accounts = model.data.accounts.filter(a => a.status === 'active' && canSpend(a)), names = model.data.transactions.slice(-1500).map(t => t.merchant || t.description).filter(t => !/\d/.test(t) && t.split(' ').length < 4), out = { changes: [], added: [], done: [], stuck: [] };
  for (const note of newest(notes)) {
    const row = rowOf(note.id), mine = row && !row.deleted && row.version === 1;
    try {
      // Si alguien ya lo cambió o lo borró en la app, vale lo de la app.
      if (note.void) { if (mine) out.changes.push(...deleteMovement(model, note.id)); } else if (!row || (mine && note.n > 1)) {
        if (!accounts.length) throw new AppError('Añade primero una cuenta del banco.'); if (!(note.amount > 0)) throw new AppError('Falta el importe.');
        const draft = draftOf(model, note, { accounts, names, ...rest }); if (!row || !same(row, draft)) { out.changes.push(...saveMovement(model, draft)); out.added.push(draft); }
      }
      out.done.push(note);
    } catch (e) { if (!(e instanceof AppError)) throw e; out.stuck.push({ note, why: e.message }); }
  }
  return out;
}
