import { html } from './html.js';
const PATHS = {
  inicio: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', cuentas: 'M3 7h18v12H3zM3 11h18M7 15h4', configuracion: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', plus: 'M12 5v14M5 12h14', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5', moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  bank: 'M3 9l9-5 9 5zM5 10v7M10 10v7M14 10v7M19 10v7M3 20h18', savings: 'M12 3v14M6 11l6 6 6-6M4 21h16', cash: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5', investment: 'M4 18l5-6 4 3 7-9M15 6h5v5', other: 'M6 12h.01M12 12h.01M18 12h.01',
  seguros: 'M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9zM12 12v6a2 2 0 0 0 4 0', vacaciones: 'M12 21V10M12 10c-3-4-7-3-8 0M12 10c3-4 7-3 8 0M12 10c-1-4-4-6-7-5M12 10c1-4 4-6 7-5M7 21h10', coche: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v3M17 16v3M8 14h.01M16 14h.01'
};
export const icon = k => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[k]}"/></svg>`;
export const TINT = { bank: '#7cc7ff', savings: '#ff9ad5', cash: '#8be28b', investment: '#c3a6ff', other: '#ffd84d' };
let count = 0;
/** Tarro con líquido. level va de 0 a 1. */
export function jar(w, h, level, color, symbol) {
  const id = `jar${++count}`, top = 18, bh = h - top - 3, y = top + bh * (1 - Math.max(0, Math.min(1, level)) * 0.88), r = Math.min(20, w * 0.2);
  return html`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><clipPath id="${id}"><rect x="4" y="${top}" width="${w - 8}" height="${bh}" rx="${r}"/></clipPath></defs><rect x="4" y="${top}" width="${w - 8}" height="${bh}" rx="${r}" fill="var(--gl)"/><g clip-path="url(#${id})"><g class="liq"><path d="M${-w} ${y}Q${-w / 2} ${y - 7} 0 ${y}T${w} ${y}T${2 * w} ${y}V${h * 2}H${-w}z" fill="${color}"/></g></g>${symbol && html`<g transform="translate(${w / 2 - 14} ${top + bh / 2 - 13}) scale(1.17)"><path d="${PATHS[symbol]}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`}<rect x="4" y="${top}" width="${w - 8}" height="${bh}" rx="${r}" fill="none" stroke="var(--ink)" stroke-width="3"/><path d="M${w * 0.2} ${top + 13}v${bh * 0.34}" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/><rect x="${w * 0.13}" y="3" width="${w * 0.74}" height="14" rx="5" fill="#ff5a3c" stroke="var(--ink)" stroke-width="3"/></svg>`;
}
export const shelfOfJars = () => html`<div class="shelf s3" style="--h:122px" aria-hidden="true"><span class="pic">${jar(92, 118, 0.75, '#7fa2ff', 'seguros')}</span><span class="pic">${jar(92, 118, 0.4, '#19c3b2', 'vacaciones')}</span><span class="pic">${jar(92, 118, 0.6, '#ff8ac6', 'coche')}</span></div>`;
