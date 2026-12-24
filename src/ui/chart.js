// Evolución del dinero total: meses pasados en liso y previsión rayada.
import { html, render } from './html.js';
import { euros } from './common.js';
import { formatMoney } from '../domain/money.js';

export function drawChart(svg, points) {
  const W = svg.clientWidth, H = 230; if (!W || !points.length) return;
  const n = points.length, max = Math.max(1, ...points.map(p => p.end)), min = Math.min(0, ...points.map(p => p.end)), step = W / n, bw = Math.min(46, step * 0.72), y = v => 34 + (max - v) / (max - min) * (H - 66), left = i => i * step + (step - bw) / 2;
  const now = points.findIndex(p => !p.past), marks = [...new Set([0, now, n - 1])].filter((i, k, all) => i >= 0 && (k === 0 || (i - all[0]) * step > 74) && (i === n - 1 || (n - 1 - i) * step > 74));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const label = i => { const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', x = i === 0 ? left(0) : i === n - 1 ? left(i) + bw : left(i) + bw / 2, a = x - (anchor === 'end' ? 66 : anchor === 'middle' ? 34 : 0), b = a + 68, tops = points.map((p, j) => left(j) < b && left(j) + bw > a ? y(Math.max(p.end, 0)) : 999); return html`<text class="k" x="${x}" y="${Math.min(...tops) - 8}" text-anchor="${anchor}">${euros(Math.round(points[i].end / 100) * 100)}</text>`; };
  render(svg, html`<defs><pattern id="future" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="var(--soft)"/><rect width="3" height="7" fill="var(--lilac)"/></pattern></defs>${points.map((p, i) => { const t = y(p.end); return html`<rect x="${left(i)}" y="${Math.min(t, y(0))}" width="${bw}" height="${Math.max(1, Math.abs(y(0) - t))}" rx="3" fill="${p.past ? 'var(--bar)' : 'url(#future)'}"><title>${p.name}: ${formatMoney(p.end)}</title></rect>${W > 560 || (n - 1 - i) % 3 === 0 ? html`<text x="${left(i) + bw / 2}" y="${H - 10}" text-anchor="middle">${p.name.slice(0, 3)}</text>` : ''}`; })}${marks.map(label)}`);
}
export const chart = () => html`<svg class="chart" role="img" aria-label="Dinero total al final de cada mes, real y previsto"></svg><p class="dim">Liso: meses pasados. Rayado: previsión con lo que se repite, los presupuestos y los pagos pendientes.</p>`;
