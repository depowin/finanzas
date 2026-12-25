// El icono de una categoría es un emoticono delante de su nombre: «🍕 Restaurantes». Va dentro del propio nombre, así que se ve también en la hoja y no hace falta otra columna.
const PICTURE = '(?![©®™])\\p{Extended_Pictographic}[\\uFE0E\\uFE0F]?\\p{EMod}?[\\u{E0020}-\\u{E007F}]*', ONE = `(?:\\p{RI}{2}|[0-9#*]\\uFE0F?\\u20E3|${PICTURE}(?:\\u200D${PICTURE})*)`;
const FIRST = new RegExp(`^(${ONE})(.*)$`, 'su'), LAST = new RegExp(`^(.*?)(${ONE})$`, 'su'), ANY = new RegExp(ONE, 'gu');

/** «🍕 Restaurantes» o «Restaurantes 🍕» → { icon: '🍕', name: 'Restaurantes' }. Un nombre que es solo un emoticono se queda como está y además es su icono. */
export function splitIcon(text) {
  const t = String(text ?? '').trim(), first = FIRST.exec(t), last = !first && LAST.exec(t), icon = first?.[1] ?? last?.[2] ?? '';
  return { icon, name: (first?.[2] ?? last?.[1] ?? '').trim() || t };
}
export const withIcon = (icon, name) => !icon || icon === name ? name : `${icon} ${name}`;
/** El texto sin sus emoticonos, para comparar. Si no hay nada más, se queda como está. */
export const withoutIcons = text => { const t = text.replace(ANY, ''); return t.trim() ? t : text; };

/** Categoría guardada → como la usa la app, con el nombre y el icono por separado. */
export const readCategory = c => ({ ...c, ...splitIcon(c.name) });
/** Y al revés, para guardarla. */
export const storedCategory = ({ icon, ...c }) => ({ ...c, name: withIcon(icon, c.name) });
