// Tarjetas que se deslizan a la derecha para enseñar sus botones. El desplazamiento es el nativo del navegador.
const smooth = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', rest = x => x.firstElementChild.offsetWidth, cards = () => [...document.querySelectorAll('.swipe')];
const isOpen = x => x.scrollLeft < rest(x) / 2, close = x => x.scrollTo({ left: rest(x), behavior: smooth() });
/** Deja todas las tarjetas cerradas, con los botones escondidos a la izquierda. */
export const settle = () => cards().forEach(x => { x.scrollLeft = rest(x); });
document.addEventListener('pointerdown', e => { const mine = e.target.closest('.swipe'); cards().forEach(x => { if (x !== mine && isOpen(x)) close(x); }); });
let opened = -1e9;
// Un toque abre la cuenta. El segundo de un doble toque no debe pulsar nada en la pantalla que acaba de aparecer.
document.addEventListener('click', e => {
  if (e.timeStamp - opened < 400) { e.preventDefault(); e.stopPropagation(); return; }
  const link = e.target.closest('a.acc'), box = link?.closest('.swipe'); if (!link) return;
  if (box && isOpen(box)) { e.preventDefault(); close(box); } else opened = e.timeStamp;
}, true);
