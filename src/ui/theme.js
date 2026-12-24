// Modo claro u oscuro. Es una preferencia no sensible, así que se recuerda en el dispositivo.
const KEY = 'finanzas.modo', system = matchMedia('(prefers-color-scheme: dark)');
let mode = ''; try { const m = localStorage.getItem(KEY); if (m === 'light' || m === 'dark') mode = m; } catch { /* sin almacenamiento */ }
export const getMode = () => mode;
export const isDark = () => mode ? mode === 'dark' : system.matches;
const apply = () => { if (mode) document.documentElement.dataset.modo = mode; else delete document.documentElement.dataset.modo; dispatchEvent(new Event('themechange')); };
export function setMode(m) { mode = m; try { if (m) localStorage.setItem(KEY, m); else localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ } apply(); }
system.addEventListener('change', apply); apply();
