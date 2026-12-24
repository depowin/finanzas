// Tirar de la pantalla hacia abajo trae los datos nuevos sin recargar la página. Recargarla cerraría la sesión, que solo vive en memoria.
import { $ } from './html.js';

const NEED = 64, FAR = 96;
/** ready dice si ahora se puede; run trae los datos. */
export function onPull(ready, run) {
  const tag = $('#pull'); let start = null, way = 0, busy = false;
  const show = (d, moving) => { way = d; tag.classList.toggle('moving', moving); tag.classList.toggle('on', d >= NEED); tag.style.transform = d ? `translate(-50%, ${d}px) rotate(${d * 3}deg)` : ''; };
  addEventListener('touchstart', e => { start = !busy && e.touches.length === 1 && scrollY <= 0 && ready() ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  addEventListener('touchmove', e => {
    if (!start) return; const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
    // Si el dedo va de lado o hacia arriba, es otro gesto: pasar de mes, deslizar una cuenta o leer.
    if (e.touches.length > 1 || scrollY > 0 || (!way && (dy < 0 || Math.abs(dx) > dy))) { start = null; return show(0); }
    if (way || dy > 10) show(Math.max(0, Math.min(FAR, (dy - 10) * 0.5)), true);
  }, { passive: true });
  const end = async e => {
    if (!start) return; start = null; if (way < NEED || e.type === 'touchcancel') return show(0);
    busy = true; show(NEED); tag.classList.add('busy'); try { await run(); } finally { busy = false; tag.classList.remove('busy'); show(0); }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}
