// Elegir categoría: buscador, sugerencias y tarjetas que se abren para enseñar sus subcategorías. Sirve igual al anotar, al importar y al ordenar lo ya guardado.
import { $, html, render } from './html.js';
import { icon } from './drawings.js';
import { guess } from '../import/classify.js';
import { plain } from '../import/values.js';

const PLAIN = { icon: 'tarro', color: 'var(--soft)' }, SHOWN = 3;
const tile = l => html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span>`;
/** Lo que se propone para un movimiento: { ids, sure }. sure: por su nombre; si no, las que más se usan. */
export function candidates(s, row, kind) {
  const fits = id => s.category(id) && (!kind || s.category(id).kind === kind), found = row ? guess(row, s.book, kind) : { id: null, others: [] }, ids = [...new Set([found.id, ...found.others])].filter(fits).slice(0, SHOWN); if (ids.length) return { ids, sure: true };
  const uses = new Map(); for (const t of s.model.data.transactions.slice(-400)) if (fits(t.categoryId)) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
  return { ids: [...uses].sort((a, b) => b[1] - a[1]).slice(0, SHOWN).map(([id]) => id), sure: false };
}

/**
 * Abre el selector y devuelve lo elegido, o undefined si se cierra sin elegir.
 * now(): datos de pantalla vigentes. kind: 'expense', 'income' o null para las dos. value: lo elegido ahora. title y note: de qué movimiento se trata. row: para sugerir.
 * wrap: cómo se escribe una categoría en el valor devuelto. extras: otras opciones, [{ title, first, items: [{ value, label, note, look }] }]; first: es lo más probable y va arriba, abierto. without: las que no se ofrecen.
 * whole: cómo se llama elegir la categoría entera. none: texto para dejarlo sin categoría. create({ name, kind, parentId }): la crea y devuelve su id.
 */
export function pickCategory(now, { kind = 'expense', value = '', title = 'Elige una categoría', note = '', row = null, wrap = id => id, extras = [], without = new Set(), whole = () => 'Sin concretar la subcategoría', none = 'Dejar sin categoría', create }) {
  const d = $('#pick'), fits = c => !without.has(c.id), opened = new Set(); let adding = '', query = '';
  const option = (v, name, look, small, cls = '') => html`<li><button type="button" class="opt ${cls}" data-pick="${v}" ${v === value ? html`aria-current="true"` : ''}>${tile(look)}<span><span>${name}</span>${small && html`<small class="dim">${small}</small>`}</span>${v === value && icon('check')}</button></li>`;
  const one = (s, id) => { const p = s.category(s.tree.parent(id)); return option(wrap(id), s.category(id).name, s.look(id), p && `en ${p.name}`); };
  const maker = (key, label) => adding === key ? html`<li class="fresh"><input maxlength="80" id="fresh" aria-label="${label}" placeholder="${label}" autocomplete="off"><button type="button" class="btn main" data-make="${key}">Crear</button><p class="neg" role="alert" id="pick-error"></p></li>` : html`<li><button type="button" class="opt new" data-fresh="${key}">${icon('plus')}<span>${label}</span></button></li>`;
  const card = (key, head, body) => html`<li><details class="card" data-card="${key}" ${opened.has(key) ? 'open' : ''}><summary>${head}${icon('right')}</summary><ul>${body}</ul></details></li>`;
  function group(s, k) {
    const roots = s.tree.list(k).filter(c => s.tree.isRoot(c)), cards = roots.map(c => {
      const subs = s.tree.subs(c.id).filter(fits); if (!subs.length && !fits(c)) return '';
      return card(c.id, html`${tile(s.look(c.id))}<span>${c.name}</span>`, html`${fits(c) && option(wrap(c.id), s.tree.subs(c.id).length ? whole(c) : c.name, s.look(c.id), '', 'self')}${subs.map(x => option(wrap(x.id), x.name, s.look(x.id)))}${create && maker(`${k}:${c.id}`, 'Nueva subcategoría')}`);
    });
    return html`<ul class="cards">${cards}${create && maker(`${k}:`, 'Nueva categoría')}</ul>`;
  }
  function list() {
    const s = now(), kinds = kind ? [kind] : ['expense', 'income'], words = plain(query).split(/\s+/).filter(Boolean), says = t => words.every(w => plain(t).includes(w));
    if (words.length) {
      const found = [...kinds.flatMap(k => s.tree.list(k)).filter(c => fits(c) && says(s.label(c.id))).sort((a, b) => says(b.name) - says(a.name)).map(c => one(s, c.id)), ...extras.flatMap(x => x.items.filter(i => says(`${x.title} ${i.label}`)).map(i => option(i.value, i.label, i.look ?? PLAIN, i.note ?? x.title)))];
      return html`${found.length ? html`<ul class="cards flat">${found}</ul>` : html`<p class="empty">Ninguna se llama así.</p>`}${create && html`<ul class="cards">${kinds.map(k => maker(`${k}:`, kinds.length > 1 ? `Nueva categoría de ${k === 'expense' ? 'gastos' : 'ingresos'}` : 'Nueva categoría'))}</ul>`}`;
    }
    const { ids, sure } = candidates(s, row, kind), offered = ids.filter(id => !without.has(id));
    const more = first => { const some = extras.filter(x => x.items.length && Boolean(x.first) === first); return some.length > 0 && html`${!first && html`<h3>Otras opciones</h3>`}<ul class="cards">${some.map(x => card(x.title, html`${tile(x.look ?? PLAIN)}<span>${x.title}</span>`, x.items.map(i => option(i.value, i.label, i.look ?? PLAIN, i.note))))}</ul>`; };
    return html`${more(true)}${offered.length > 0 && html`<h3>${sure ? 'Sugerencias' : 'Las que más usáis'}</h3><ul class="cards flat">${offered.map(id => one(s, id))}</ul>`}
      ${kinds.map(k => html`<h3>${kinds.length > 1 ? k === 'expense' ? 'Gastos' : 'Ingresos' : 'Todas las categorías'}</h3>${group(s, k)}`)}
      ${more(false)}
      ${none && html`<ul class="cards">${option('', none, PLAIN)}</ul>`}`;
  }
  const paint = () => render($('#pick-list'), list()), s = now(), at = [...s.model.data.categories].find(c => value && wrap(c.id) === value); if (at) opened.add(s.tree.root(at.id)); for (const x of extras) if (x.first || (value && x.items.some(i => i.value === value))) opened.add(x.title);
  render(d, html`<h2 id="pick-t" tabindex="-1" autofocus>${title}</h2>${note && html`<p class="dim">${note}</p>`}<div class="pickbar"><input type="search" id="pick-q" placeholder="Buscar categoría" aria-label="Buscar categoría" autocomplete="off" enterkeyhint="search"><button type="button" class="link" data-shut="1">Cancelar</button></div><div id="pick-list"></div>`); paint(); d.showModal(); d.scrollTop = 0;
  const show = key => { adding = key; paint(); const box = $('#fresh'); if (box) { if (key.endsWith(':')) box.value = query.trim(); box.focus(); box.scrollIntoView({ block: 'center' }); } };
  async function make(key) {
    const [k, parentId] = key.split(':'), name = $('#fresh').value.trim(), tell = t => { const e = $('#pick-error'); if (e) e.textContent = t; }; if (!name) return tell('Escribe un nombre.');
    const buttons = [...d.querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; }); tell('');
    try { return await create({ name, kind: k, parentId: parentId || null }); } catch (e) { buttons.forEach(b => { b.disabled = false; }); tell(e.message); }
  }
  return new Promise(done => {
    let chosen; const close = v => { chosen = v; d.close(); };
    d.oninput = e => { if (e.target.id === 'pick-q') { query = e.target.value; adding = ''; paint(); } };
    d.addEventListener('toggle', d.remember = e => { const key = e.target.dataset?.card; if (key && e.target.isConnected) opened[e.target.open ? 'add' : 'delete'](key); }, true);
    d.onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'fresh') { e.preventDefault(); $('[data-make]', d).click(); } };
    d.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return; if (b.dataset.shut) return close(); if (b.dataset.pick !== undefined) return close(b.dataset.pick); if (b.dataset.fresh) return show(b.dataset.fresh);
      if (b.dataset.make) { const id = await make(b.dataset.make); if (id && d.open) close(wrap(id)); }
    };
    d.onclose = () => { d.oninput = d.onkeydown = d.onclick = d.onclose = null; d.removeEventListener('toggle', d.remember, true); render(d, ''); done(chosen); };
  });
}

/** Botón con la categoría elegida. note: por qué está puesta, si la ha propuesto la app. */
export const chosenCategory = (s, id, note = '', empty = 'Elegir categoría') => { const c = s.category(id), p = c && s.category(s.tree.parent(id)); return html`${c ? tile(s.look(id)) : html`<span class="tile none">${icon('plus')}</span>`}<span><span>${c ? c.name : empty}</span>${(p || note) && html`<small class="dim">${[p && `en ${p.name}`, note].filter(Boolean).join('. ')}</small>`}</span>${icon('right')}`; };
/** Campo de un formulario. Lo elegido va en un campo oculto llamado categoryId. */
export const categoryField = (s, id, { label = 'Categoría', only = '', note = '' } = {}) => html`<div class="catf" ${only && html`data-for="${only}"`}><span id="cat-l">${label}</span><button type="button" class="catpick" data-do="choose-category" aria-haspopup="dialog" aria-describedby="cat-l">${chosenCategory(s, id, note)}</button><input type="hidden" name="categoryId" value="${id ?? ''}"></div>`;
export function setCategory(s, f, id, note = '') { const input = f.elements.categoryId; input.value = id ?? ''; render(input.previousElementSibling, chosenCategory(s, id, note)); }
