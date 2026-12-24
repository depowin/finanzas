// Plantillas seguras: todo lo que se interpola se escapa, salvo otro fragmento creado con html o svg de la propia app.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const put = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v === null || v === undefined || v === false ? '' : esc(v);
export const html = (parts, ...values) => new Safe(parts.reduce((a, p, i) => a + put(values[i - 1]) + p));
export const render = (el, content) => { el.innerHTML = put(content); };
export const $ = (s, root = document) => root.querySelector(s);
