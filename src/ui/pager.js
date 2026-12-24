// Paso entre meses. El desplazamiento es el nativo del navegador; aquí se acompañan el nombre del mes y la altura.
import { $, html, render } from './html.js';
import { icon } from './drawings.js';

let index = 0, width = 0, frame = 0, pages = [], paint = null, drawn = new Set();
const grow = new ResizeObserver(() => sync());
const sync = () => { if (!frame) frame = requestAnimationFrame(follow); };
export const pagerIndex = () => index;
export const setPagerIndex = i => { index = i; };

export const monthBar = periods => html`<div class="months"><button type="button" data-go="-1" aria-label="Mes anterior">${icon('left')}</button><div class="names"><div id="strip">${periods.map(p => html`<span>${p.name}<small>${p.label}${p.closed ? ', cerrado' : ''}</small></span>`)}</div></div><button type="button" data-go="1" aria-label="Mes siguiente">${icon('right')}</button></div>`;
export const pager = periods => html`<div id="pager" tabindex="0" role="region" aria-label="Meses. Desliza para cambiar de mes">${periods.map(() => html`<div class="page"></div>`)}</div>`;

/** Solo se dibujan el mes visible y sus vecinos: con años de datos, la pantalla sigue siendo ligera. */
function fill(center) { for (const i of [center, center - 1, center + 1]) if (pages[i] && !drawn.has(i)) { drawn.add(i); render(pages[i], paint(i)); } }
export function repaint(only) { drawn = new Set(); if (only) { drawn.add(index); render(pages[index], paint(index)); } fill(index); sync(); }
export function mount(painter) {
  grow.disconnect(); const p = $('#pager'); pages = p ? [...p.children] : []; drawn = new Set(); if (!p) return;
  paint = painter; index = Math.min(index, pages.length - 1); fill(index); width = p.clientWidth; p.scrollLeft = index * width; follow();
  p.addEventListener('scroll', sync, { passive: true }); grow.observe(p); pages.forEach(x => grow.observe(x));
}
function follow() {
  frame = 0; const p = $('#pager'); if (!p || !p.clientWidth) return;
  if (p.clientWidth !== width) { width = p.clientWidth; p.scrollLeft = index * width; }
  const x = Math.max(0, Math.min(pages.length - 1, p.scrollLeft / width)), a = Math.floor(x), f = x - a; fill(Math.round(x));
  const h = i => pages[Math.min(i, pages.length - 1)].offsetHeight; p.style.height = `${h(a) + (h(a + 1) - h(a)) * f}px`;
  const strip = $('#strip'); strip.style.transform = `translateX(${-x * 100}%)`;
  [...strip.children].forEach((s, i) => { s.style.opacity = Math.max(0, 1 - Math.abs(i - x) * 1.1); s.setAttribute('aria-hidden', i !== Math.round(x)); });
  index = Math.round(x); pages.forEach((q, i) => { q.inert = i !== index; });
  $('[data-go="-1"]').disabled = index === 0; $('[data-go="1"]').disabled = index === pages.length - 1;
}
export function go(step) { const p = $('#pager'); if (p) p.scrollTo({ left: Math.max(0, Math.min(pages.length - 1, index + step)) * p.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
document.addEventListener('keydown', e => { if (e.target.id === 'pager' && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1); } });
