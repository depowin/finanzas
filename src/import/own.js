// Quién sale en los traspasos de la familia. Se aprende de los que ya están marcados: si «Alba Ejemplo» fue dinero a la cuenta de ahorro, los demás con ese nombre seguramente también.
import { payeeKey } from './classify.js';
import { sellsAll } from './shops.js';
import { plain } from './values.js';

/** Nombres que ponen los bancos cuando no dicen quién es: no enseñan nada. */
const VAGUE = /^(echtzeit|dauer|termin|online)?-?(uberweisung|ueberweisung|auftrag|gutschrift|lastschrift|buchung)|^transferencia propia$/;
/** Textos que solo se usan para dinero entre cuentas propias. Más estricto que soundsLikeTransfer: aquí no hay otra mitad que lo confirme. */
const OWN = /\b(eigen)?(ubertrag|uebertrag)\b|umbuchung|\btraspaso|eigenes? konto|own account|cuenta propia/;
export const saysOwn = text => OWN.test(plain(text));
const tokens = t => new Set(plain(t).split(/[^\p{L}]+/u).filter(w => w.length > 2));
/** ¿Es el nombre completo de alguien de la familia? Con una sola palabra en común no basta. */
export const isPerson = (text, people) => { const all = tokens(text); return people.some(n => [...tokens(n)].filter(w => all.has(w)).length > 1); };
/** Nombre con el que se comparan, o vacío si no dice quién es. */
export const ownName = text => { const key = payeeKey(text); return !key || VAGUE.test(key) || sellsAll(text) ? '' : key; };
export const ownKey = (accountId, amount, text) => { const name = ownName(text); return name && `${accountId}:${amount < 0 ? '-' : '+'}:${name}`; };

/** times: cuántas veces fue a cada cuenta, con ese nombre desde esa cuenta (here) o desde cualquiera (all). known: ¿sale ese nombre en algún traspaso? place: la otra cuenta, si con ese nombre, cuenta y sentido siempre fue la misma y nunca un gasto o ingreso con categoría. */
export function ownBook({ transactions, accounts }) {
  const legs = new Map(), investments = new Set(accounts.filter(a => a.type === 'investment').map(a => a.id)), names = new Set(), places = new Map(), mixed = new Set();
  for (const t of transactions) if (t.transferId) legs.set(t.transferId, [...(legs.get(t.transferId) ?? []), t]);
  for (const t of transactions) {
    const key = ownKey(t.accountId, t.amount, t.merchant || t.description); if (!key) continue;
    if (t.transferId) {
      // Las compras y ventas de valores llevan el nombre del valor, que también sale en sus dividendos.
      const other = legs.get(t.transferId).find(x => x !== t)?.accountId; if (!other || investments.has(other) || investments.has(t.accountId)) continue;
      names.add(ownName(t.merchant || t.description)); for (const k of [key, ownName(t.merchant || t.description)]) { const m = places.get(k) ?? new Map(); places.set(k, m.set(other, (m.get(other) ?? 0) + 1)); }
    } else if (t.categoryId) mixed.add(key);
  }
  return { known: text => names.has(ownName(text)), place: (accountId, amount, text) => { const key = ownKey(accountId, amount, text), to = places.get(key); return to?.size === 1 && !mixed.has(key) ? [...to.keys()][0] : null; },
    times: (accountId, amount, text) => ({ here: places.get(ownKey(accountId, amount, text)) ?? new Map(), all: places.get(ownName(text)) ?? new Map() }) };
}
