// Categorías y subcategorías: verlas, ordenarlas y crear las habituales.
import { html } from './html.js';
import { icon } from './drawings.js';
import { button, head, top } from './common.js';
import { usualSubs } from '../usecases/categories.js';
import { proposeIcons } from '../usecases/icons.js';

/** Una tarjeta por categoría. Al tocarla se abre con sus subcategorías y lo que se puede hacer con ella. */
function group(s, kind) {
  const tile = c => { const l = s.look(c.id); return html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span>`; }, act = (label, sign, name, id, aria) => html`<li><button type="button" class="opt new" data-do="${name}" data-id="${id}" aria-label="${aria}">${icon(sign)}<span>${label}</span></button></li>`;
  return html`<ul class="cards">${s.tree.list(kind).filter(c => s.tree.isRoot(c)).map(c => {
    const subs = s.tree.subs(c.id), head = html`${tile(c)}<span><span>${c.name}</span>${subs.length > 0 && html`<small class="dim">${subs.length === 1 ? '1 subcategoría' : `${subs.length} subcategorías`}</small>`}</span>`; if (!s.canEdit && !subs.length) return html`<li><div class="card opt">${head}</div></li>`;
    return html`<li><details class="card" data-fold="${c.id}" ${s.folds.has(c.id) ? 'open' : ''}><summary>${head}${icon('right')}</summary><ul>${subs.map(x => html`<li>${s.canEdit ? html`<button type="button" class="opt" data-do="category" data-id="${x.id}" aria-label="Editar ${x.name}, de ${c.name}">${tile(x)}<span>${x.name}</span></button>` : html`<div class="opt">${tile(x)}<span>${x.name}</span></div>`}</li>`)}${s.canEdit && html`${act('Nueva subcategoría', 'plus', 'new-sub', c.id, `Añadir subcategoría de ${c.name}`)}${act('Cambiar nombre o icono, mover o borrar', 'editar', 'category', c.id, `Editar ${c.name}`)}`}</ul></details></li>`;
  })}</ul>`;
}
export function categoriesView(s) {
  const some = s.model.data.categories.some(c => !s.tree.isRoot(c)), { categoryRules } = s.model.data, usual = s.canEdit && usualSubs(s.model).length > 0, plain = s.canEdit ? proposeIcons(s.model).length : 0, bare = plain > 0 && !s.model.data.categories.some(c => c.icon);
  return html`${top('Categorías', 'Toca una para ver sus subcategorías', s.canEdit && html`${button('Añadir categoría', 'category', {}, 'btn main')}${button('Cargar una lista', 'budget-list')}`)}<div class="sheet">${s.notices}
    ${usual && !some && html`<section class="eq block"><h2>Empieza con las habituales</h2><p class="lead">Restaurantes dentro de Ocio, Farmacia dentro de Salud… Marca las que os sirvan. Luego puedes cambiarlas o borrarlas.</p>${button('Elegir subcategorías', 'usual-subs', {}, 'btn main')}</section>`}
    ${bare && html`<section class="eq block"><h2>Ponles un icono</h2><p class="lead">La app propone un emoticono para cada una según su nombre. Los revisas y se ponen todos de una vez.</p>${button('Elegir iconos', 'icons', {}, some ? 'btn main' : 'btn')}</section>`}
    <div class="grid"><section><h2>Gastos</h2>${group(s, 'expense')}</section><section><h2>Ingresos</h2>${group(s, 'income')}
      <div class="after">${head('Asignación automática', s.canEdit && button('Añadir', 'category-rule', { aria: 'Añadir regla de clasificación' }, 'link'))}<p class="dim">Cada movimiento toma la categoría que le disteis la última vez al mismo nombre. Si es nuevo, la app lo busca entre los comercios y pagos que conoce. Una regla manda sobre todo eso.</p>${s.canEdit && html`<p><a class="go-sort" href="#asignar">Asignar categorías a lo ya guardado</a></p>`}${categoryRules.length > 0 && html`<ul class="rows">${categoryRules.slice().sort((a, b) => a.pattern.localeCompare(b.pattern, 'es')).map(r => html`<li class="two"><p>Si pone «${r.pattern}»: ${s.label(r.categoryId)}</p>${s.canEdit && button('Editar', 'category-rule', { id: r.id, aria: `Editar la regla de ${r.pattern}` }, 'link')}</li>`)}</ul>`}</div></section></div>
    ${((usual && some) || (plain > 0 && !bare)) && html`<p class="acts lead">${usual && some && button('Añadir más subcategorías habituales', 'usual-subs')}${plain > 0 && !bare && button('Poner icono a las que faltan', 'icons')}</p>`}</div>`;
}
/** Gasto por categoría principal, con lo que suma cada subcategoría. */
export function spendingTree(s, spending) {
  const roots = new Map(); for (const x of spending) { const id = s.tree.root(x.categoryId), r = roots.get(id) ?? { id, amount: 0, subs: [] }; r.amount += x.amount; r.subs.push(x); roots.set(id, r); }
  return [...roots.values()].map(r => ({ ...r, subs: r.subs.some(x => x.categoryId !== r.id) ? r.subs : [] })).sort((a, b) => b.amount - a.amount);
}
