// Ordenar una lista: arrastrando por el asa o con los botones de subir y bajar. El orden es el de los elementos en la página.
const middle = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
/** Sube o baja un elemento de la lista. Mueve al vecino, para que el botón pulsado no pierda el foco. */
export function shift(li, up) { const other = up ? li.previousElementSibling : li.nextElementSibling; if (!other) return false; if (up) li.after(other); else li.before(other); return true; }

document.addEventListener('pointerdown', e => {
  const grip = e.target.closest('.grip'), li = grip?.closest('li'); if (!li || e.button) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); li.classList.add('held');
  let from = e.clientY; const place = y => { li.style.translate = `0 ${y - from}px`; };
  const move = ({ clientY: y }) => {
    place(y); for (const up of [true, false]) for (let other = up ? li.previousElementSibling : li.nextElementSibling; other && (up ? middle(li) < middle(other) : middle(li) > middle(other)); other = up ? li.previousElementSibling : li.nextElementSibling) { const was = li.offsetTop; shift(li, up); from += li.offsetTop - was; place(y); }
  };
  const end = () => { li.classList.remove('held'); li.style.translate = ''; for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) grip.removeEventListener(k, f); };
  for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) grip.addEventListener(k, f);
});
