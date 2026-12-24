// Categorías y subcategorías: verlas, ordenarlas y crear las habituales.
import { html } from './html.js';
import { icon } from './drawings.js';
import { button, head, top } from './common.js';
import { usualSubs } from '../usecases/categories.js';

function group(s, kind) {
  return html`<ul class="rows cat">${s.tree.list(kind).filter(c => s.tree.isRoot(c)).map(c => {
    const l = s.look(c.id), subs = s.tree.subs(c.id), name = html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span><span>${c.name}</span>`;
    return html`<li>${s.canEdit ? html`${button(name, 'category', { id: c.id, aria: `Editar ${c.name}` }, 'cname')}${button(html`${icon('plus')}Subcategoría`, 'new-sub', { id: c.id, aria: `Añadir subcategoría de ${c.name}` }, 'link add-sub')}` : html`<div class="cname">${name}</div>`}
      ${subs.length > 0 && html`<div class="cats">${subs.map(x => s.canEdit ? button(x.name, 'category', { id: x.id, aria: `Editar ${x.name}, de ${c.name}` }) : html`<span class="tag">${x.name}</span>`)}</div>`}</li>`;
  })}</ul>`;
}
export function categoriesView(s) {
  const some = s.model.data.categories.some(c => !s.tree.isRoot(c)), { categoryRules } = s.model.data, usual = s.canEdit && usualSubs(s.model).length > 0;
  return html`${top('Categorías', s.canEdit ? 'Toca una para cambiarle el nombre, moverla o borrarla' : 'En qué entra y en qué se va el dinero', s.canEdit && html`${button('Añadir categoría', 'category', {}, 'btn main')}${button('Cargar una lista', 'budget-list')}`)}<div class="sheet">${s.notices}
    ${usual && !some && html`<section class="eq block"><h2>Empieza con las habituales</h2><p class="lead">Restaurantes dentro de Ocio, Farmacia dentro de Salud… Marca las que os sirvan. Luego puedes cambiarlas o borrarlas.</p>${button('Elegir subcategorías', 'usual-subs', {}, 'btn main')}</section>`}
    <div class="grid"><section><h2>Gastos</h2>${group(s, 'expense')}</section><section><h2>Ingresos</h2>${group(s, 'income')}
      <div class="after">${head('Clasificación automática', s.canEdit && button('Añadir', 'category-rule', { aria: 'Añadir regla de clasificación' }, 'link'))}<p class="dim">Al importar, cada movimiento toma la categoría que le disteis la última vez al mismo nombre. Una regla manda sobre eso.</p>${categoryRules.length > 0 && html`<ul class="rows">${categoryRules.slice().sort((a, b) => a.pattern.localeCompare(b.pattern, 'es')).map(r => html`<li class="two"><p>Si pone «${r.pattern}»: ${s.label(r.categoryId)}</p>${s.canEdit && button('Editar', 'category-rule', { id: r.id, aria: `Editar la regla de ${r.pattern}` }, 'link')}</li>`)}</ul>`}</div></section></div>
    ${usual && some && html`<p class="lead">${button('Añadir más subcategorías habituales', 'usual-subs')}</p>`}</div>`;
}
/** Gasto por categoría principal, con lo que suma cada subcategoría. */
export function spendingTree(s, spending) {
  const roots = new Map(); for (const x of spending) { const id = s.tree.root(x.categoryId), r = roots.get(id) ?? { id, amount: 0, subs: [] }; r.amount += x.amount; r.subs.push(x); roots.set(id, r); }
  return [...roots.values()].map(r => ({ ...r, subs: r.subs.some(x => x.categoryId !== r.id) ? r.subs : [] })).sort((a, b) => b.amount - a.amount);
}
