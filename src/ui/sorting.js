// Asignar categorías a lo ya guardado: lo que la app no reconoce, para elegirlo, y lo que propone, para confirmarlo.
import { html } from './html.js';
import { icon } from './drawings.js';
import { button, money, top } from './common.js';
import { chosenCategory } from './picker.js';
import { formatDate, shortDate } from '../domain/dates.js';
import { formatMoney } from '../domain/money.js';
import { asRow } from '../usecases/sorting.js';

const PAGE = 40, moves = n => n === 1 ? '1 movimiento' : `${n} movimientos`, day = t => t.bankDate || t.expectedDate || t.budgetDate;
export const freshSorting = () => ({ picks: new Map(), off: new Set(), show: {} });
/** Categoría que se guardará para un grupo, o null si sigue como está. */
const wanted = (s, g) => { const id = s.sort.picks.get(g.key) ?? g.proposal; return id && id !== g.root && !s.sort.off.has(g.key) ? id : null; };
const groups = s => [...s.sorting.missing, ...s.sorting.refine];
export const findGroup = (s, key) => groups(s).find(g => g.key === key);
/** Lo elegido y lo propuesto que sigue marcado: [[grupo, categoría]]. */
export const pickedGroups = s => groups(s).map(g => [g, wanted(s, g)]).filter(([, id]) => id);
/** Cómo se abre el selector para un grupo. */
export const groupOptions = (s, g) => ({ kind: g.kind, value: s.sort.picks.get(g.key) ?? g.proposal ?? g.root ?? '', title: g.name, note: `${moves(g.list.length)}, ${formatMoney(g.total)}`, row: asRow(g.list[0]), none: g.root ? 'Dejar como está' : 'Dejar sin categoría' });

function item(s, g) {
  const id = s.sort.picks.get(g.key) ?? g.proposal, by = !s.sort.picks.has(g.key) && g.proposal ? g.whole ? 'Falta la subcategoría' : 'Propuesta' : '', last = g.list[0];
  const what = html`<span class="what"><span>${g.name}</span><small class="dim">${g.list.length === 1 ? formatDate(day(last)) : `${moves(g.list.length)}, el último el ${shortDate(day(last))}`}${g.root ? `. Ahora en ${s.category(g.root).name}` : ''}</small></span>`;
  return html`<li class="imp">${g.proposal ? html`<label class="check"><input type="checkbox" data-sort="${g.key}" ${s.sort.off.has(g.key) ? '' : 'checked'}>${what}</label>` : html`<div class="check">${what}</div>`}<button type="button" class="num peek-moves" data-do="sort-moves" data-id="${g.key}" aria-haspopup="dialog" aria-label="Ver ${moves(g.list.length)} de ${g.name}">${formatMoney(g.total)}</button>
    <button type="button" class="catpick" data-do="sort-pick" data-id="${g.key}" aria-haspopup="dialog" aria-label="Categoría de ${g.name}: ${s.label(id) ?? 'sin elegir'}">${chosenCategory(s, id ?? null, by, g.root ? 'Elegir subcategoría' : 'Elegir categoría')}</button>${g.each && html`<p class="linked">${button('Dividir en varias categorías', 'split-move', { id: last.id, aria: `Dividir ${g.name}, ${formatMoney(g.total)}` }, 'link')}</p>`}</li>`;
}
export function sortingView(s) {
  const { missing, refine, closed } = s.sorting, picked = pickedGroups(s), n = picked.reduce((a, [g]) => a + g.list.length, 0), pick = (list, known) => list.filter(g => Boolean(g.proposal) === known), rest = pick(refine, false);
  const section = (key, title, note, list) => { const shown = s.sort.show[key] ?? PAGE; return list.length > 0 && html`<section class="after"><h2>${title} <span class="dim">(${list.length})</span></h2><p class="dim lead">${note}</p><ul class="rows">${list.slice(0, shown).map(g => item(s, g))}</ul>${list.length > shown && button(`Ver ${Math.min(PAGE, list.length - shown)} más`, 'sort-more', { id: key })}</section>`; };
  return html`<a class="back" href="#movimientos">${icon('left')}Movimientos</a>${top('Asignar categorías', 'Nada se guarda hasta que pulses «Guardar»')}<div class="sheet sorting">${s.notices}
    ${!missing.length && !refine.length && html`<p class="empty">Todos los movimientos tienen su categoría.</p>`}
    ${section('ask', 'Asígnalos tú', 'La app no los reconoce. Lo que elijas vale para todos los del mismo nombre y se recuerda para los siguientes.', pick(missing, false).filter(g => !g.each))}
    ${section('each', 'Tiendas donde hay de todo', 'Elige qué fue cada compra. Aquí la app pregunta siempre, en vez de repetir la última categoría.', missing.filter(g => g.each))}
    ${section('offer', 'La app los reconoce', 'Quita la marca si alguno no va ahí, o toca la categoría para cambiarla.', pick(missing, true).filter(g => !g.each))}
    ${section('refine', 'Se puede concretar la subcategoría', 'Siguen en la misma categoría. Solo se añade la subcategoría.', pick(refine, true))}
    ${rest.length > 0 && html`<details class="after" ${s.sort.show.rest ? 'open' : ''}><summary>Sin subcategoría (${rest.length})</summary>${section('rest', 'Elige si quieres concretar', 'Ya tienen categoría. Puedes dejarlos así.', rest)}</details>`}
    ${closed > 0 && html`<p class="note-line dim">${closed === 1 ? 'Hay 1 movimiento sin categoría en un mes cerrado' : `Hay ${closed} movimientos sin categoría en meses cerrados`}. Para cambiarlos, reabre el mes en Informes.</p>`}
    ${groups(s).length > 0 && s.canEdit && html`<div class="savebar"><div class="acts"><button type="button" class="btn main" data-do="sort-save" ${n ? '' : 'disabled'}>${n ? `Guardar ${moves(n)}` : 'Nada que guardar'}</button></div></div>`}</div>`;
}
