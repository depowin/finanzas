// Dividir un pago en varias categorías, dentro del formulario de un movimiento. Las partes van arriba y la categoría de siempre se queda con lo demás.
import { $, html, render } from './html.js';
import { button } from './common.js';
import { chosenCategory } from './picker.js';
import { formatMoney, moneyInput, parseMoney } from '../domain/money.js';
import { MOST } from '../domain/shares.js';

const piece = (s, key, { categoryId = null, amount = null } = {}) => html`<li class="piece" data-piece="${key}"><div class="head"><span id="piece-${key}">Una parte</span>${button('Quitar', 'split-remove', { id: String(key), aria: 'Quitar esta parte' }, 'link')}</div>
  <button type="button" class="catpick" data-do="split-pick" data-id="${key}" aria-haspopup="dialog" aria-describedby="piece-${key}">${chosenCategory(s, categoryId)}</button><input type="hidden" name="part-${key}" value="${categoryId ?? ''}"><input name="part-amount-${key}" inputmode="text" autocomplete="off" placeholder="0,00" aria-label="Importe de esta parte (€)" value="${amount === null ? '' : moneyInput(amount)}"></li>`;
/** Las partes que ya tiene un movimiento. blank: empieza con una vacía. */
export const pieces = (s, t, blank) => { const parts = t && !t.virtual ? s.model.data.sharesOf.partsOf(t) : []; return html`<ul class="pieces" data-for="expense">${(parts.length || !blank ? parts : [{}]).map((p, i) => piece(s, i, p))}</ul>`; };
export const divide = () => html`<p data-for="expense">${button('Dividir en varias categorías', 'split-add', {}, 'link')}</p>`;

export function addPiece(s) {
  const list = $('#form .pieces'), key = Math.max(-1, ...[...list.children].map(x => +x.dataset.piece)) + 1, box = document.createElement('ul'); render(box, piece(s, key)); const row = box.firstElementChild; list.append(row);
  $('.catpick', row).focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' });
}
export function removePiece(key) { $(`#form [data-piece="${key}"]`).remove(); $('#form [data-do=split-add]').focus({ preventScroll: true }); }
export const pieceCategory = key => $('#form').elements[`part-${key}`];
export function setPiece(s, key, id) { const input = pieceCategory(key); input.value = id; render(input.previousElementSibling, chosenCategory(s, id)); }

/** Lo escrito: [{ key, categoryId, amount }]. Una parte sin categoría ni importe no cuenta. */
export const readPieces = f => [...f.keys()].map(k => /^part-(\d+)$/.exec(k)?.[1]).filter(Boolean).map(key => ({ key, categoryId: f.get(`part-${key}`) || null, amount: parseMoney(String(f.get(`part-amount-${key}`) ?? '').trim()) })).filter(p => p.categoryId || p.amount);
/** Rótulo de la categoría principal: al dividir, dice cuánto le queda. */
export function fitPieces(f, kind) {
  const n = kind === 'expense' ? f.querySelectorAll('.piece').length : 0, label = $('#cat-l', f), total = parseMoney(f.elements.amount?.value.trim() ?? ''), taken = readPieces(new FormData(f)).reduce((a, p) => a + (p.amount ?? 0), 0), rest = total === null ? null : total - taken;
  if (label) { label.textContent = !n ? 'Categoría' : rest === null ? 'Lo demás' : rest < 0 ? `Las partes suman ${formatMoney(-rest)} de más` : `Lo demás: ${formatMoney(rest)}`; label.classList.toggle('neg', n > 0 && rest < 0); }
  const more = $('[data-do=split-add]', f); if (more) { more.textContent = n ? 'Añadir otra parte' : 'Dividir en varias categorías'; more.hidden = n >= MOST; }
}
