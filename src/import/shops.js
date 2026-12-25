// Tiendas en línea. Dos preguntas sobre un pago: ¿se compró por internet?, y ¿es una tienda donde hay de todo, en la que cada compra puede ser de una categoría distinta?
import { EXPENSES } from './known.js';
import { plain } from './values.js';

/** Suscripciones de esas mismas empresas: no son compras y siempre van a la misma categoría. */
const SERVICE = /prime|audible|kindle|amazon (web|music|video)|\baws\b/;
const MIXED = /amazon|\bamzn|\bebay\b|\btemu\b|aliexpress|alibaba|^otto$|\botto( gmbh| \(|\.de| payments| versand)|ottopayments|galaxus|\betsy\b|kleinanzeigen|wallapop|\bwish\.com|\bjoom\b|manomano|\bqvc\b|\bhood\.de|\btchibo\b|miravia/;
const ONLINE = /zalando|about ?you|\basos\b|\bshein\b|bonprix|vinted|best ?secret|limango|mytoys|babymarkt|zooplus|zooroyal|shop.?apotheke|docmorris|redcare|medpex|notebooksbilliger|\balternate\b|mindfactory|cyberport|thomann|home24|wayfair|westwing|momox|medimops|\brebuy\b|back ?market|refurbed|bucher\.de|booklooker|fahrrad\.de|bergfreunde|flaschenpost|\bpicnic\b|pccomponentes|online ?shop|web ?shop|\b(compras?|pedidos?) (por internet|online|en linea)\b/;
/** Pagado con un intermediario en una web. Puede ser también un taxi o una suscripción: solo cuenta si lo que se reconoce es una tienda, o no se reconoce nada. */
const THROUGH = /ihr einkauf bei|paypal ?\*/, sells = k => k.mcc?.some(([a]) => (a >= 5200 && a < 5500) || (a >= 5600 && a < 5800) || (a >= 5900 && a < 6000)) ?? false;
const names = t => [t.merchant, t.description].filter(Boolean);

export const sellsAll = text => { const t = plain(text); return MIXED.test(t) && !SERVICE.test(t); };
export function soundsOnline(t) {
  const text = plain([...names(t), t.notes].filter(Boolean).join(' ')); if (names(t).some(sellsAll)) return true; if (names(t).some(n => MIXED.test(plain(n)))) return false; if (ONLINE.test(text)) return true;
  if (!THROUGH.test(text)) return false; const known = EXPENSES.find(k => k.find.test(text)); return !known || sells(known);
}
