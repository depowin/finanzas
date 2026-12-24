// El agua se comporta como un muelle: el desplazamiento la empuja y ella sola se calma.
const quiet = matchMedia('(prefers-reduced-motion: reduce)'), limit = (v, m) => Math.max(-m, Math.min(m, v)), left = () => document.querySelector('#pager')?.scrollLeft || 0;
let water = [], frame = 0, x = 0, y = 0, time = 0;
export function still() { cancelAnimationFrame(frame); frame = 0; water.forEach(j => { j.el.style.transform = ''; }); water = []; x = left(); y = scrollY; }
function wave(t) {
  const dt = Math.min(0.032, (t - time) / 1000 || 0.016), nx = left(), vx = limit((nx - x) / dt, 1800), vy = limit((scrollY - y) / dt, 1800); x = nx; y = scrollY; time = t;
  let alive = Math.abs(vx) + Math.abs(vy) > 1;
  for (const j of water) {
    // a: inclinación en grados; b: subida del nivel en píxeles.
    j.va += (-j.k * j.a - 2.3 * j.va + vx * 1.1 + vy * j.side * 1.7) * dt; j.a = limit(j.a + j.va * dt, 14);
    j.vb += (-j.k * 1.6 * j.b - 3.6 * j.vb + vy * 1.3) * dt; j.b = limit(j.b + j.vb * dt, 6);
    if (Math.abs(j.a) + Math.abs(j.b) > 0.08 || Math.abs(j.va) + Math.abs(j.vb) > 0.8) alive = true;
    j.el.style.transform = `translateY(${j.b.toFixed(2)}px) rotate(${j.a.toFixed(2)}deg)`;
  }
  if (alive) frame = requestAnimationFrame(wave); else still();
}
addEventListener('scroll', () => {
  if (quiet.matches) return;
  const has = new Set(water.map(j => j.el));
  document.querySelectorAll('#main .liq').forEach((el, i) => { if (has.has(el)) return; const q = el.ownerSVGElement.getBoundingClientRect(); if (q.bottom > -60 && q.top < innerHeight + 60 && q.right > -60 && q.left < innerWidth + 60) water.push({ el, a: 0, b: 0, va: 0, vb: 0, k: 75 + i * 37 % 50, side: i % 2 ? -1 : 1 }); });
  if (!frame && water.length) { time = 0; frame = requestAnimationFrame(wave); }
}, { passive: true, capture: true });
/** Al anotar algo, el tarro principal pasa del nivel anterior al nuevo. */
export function pour(from, to) {
  const el = document.querySelector('.page:not([inert]) .free .lv'), k = v => Math.max(0, Math.min(1, v)); if (!el || quiet.matches) return;
  el.animate([{ transform: `translateY(${(k(to) - k(from)) * 94}px)` }, { transform: 'none' }], { duration: 1100, easing: 'cubic-bezier(.3,1.5,.5,1)' });
}
