// Datos de un gasto o un ingreso dicho con la voz: «doce con cincuenta en la panadería ayer». Lo que no queda claro se deja vacío: nunca se inventa.
import { addDays } from '../domain/dates.js';
import { isoDate, monthNumber, plain, tidy } from './values.js';

const UNITS = 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve'.split(' '), TENS = 'treinta cuarenta cincuenta sesenta setenta ochenta noventa'.split(' '), HUNDREDS = 'ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'.split(' ');
const VALUE = new Map([...UNITS.map((w, i) => [w, i]), ...TENS.map((w, i) => [w, 30 + i * 10]), ...HUNDREDS.map((w, i) => [w, 100 + i * 100]), ['cien', 100], ['veintiun', 21], ['mil', 1000]]);
/** Escribe con cifras los números dichos con palabras. «un» y «una» solo son un número delante de «euro». */
function digits(words) {
  const out = []; for (let i = 0; i < words.length;) {
    let total = 0, now = 0, last = Infinity, j = i; const at = k => { const w = plain(words[k]); return /^(un|una|uno)$/.test(w) ? /^euros?$/.test(plain(words[k + 1])) || (k > i && plain(words[k - 1]) === 'y') ? 1 : undefined : VALUE.get(w); };
    for (; j < words.length; j++) {
      const joined = j > i && plain(words[j]) === 'y' && last >= 20 && last < 100 && last % 10 === 0 && at(j + 1) > 0 && at(j + 1) < 10, v = at(joined ? j + 1 : j); if (v === undefined) break;
      if (v === 1000) { if (total) break; total = (now || 1) * 1000; now = 0; last = 1000; continue; }
      // Dentro de un número, cada parte es menor que la anterior: «doce cincuenta» son dos números.
      if (v >= last || (last < 100 && !joined)) break; now += v; last = v; if (joined) j++;
    }
    if (j > i) { out.push(String(total + now)); i = j; } else out.push(words[i++]);
  }
  return out;
}

const NUM = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,:]\\d{1,2})?', DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'], MONTHS = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre', PART = '(?: (?:por|a|de) la (?:manana|tarde|noche)| al? mediodia| noche)?';
const whole = t => /^\d{1,3}(\.\d{3})+/.test(t) ? t.replace(/\./g, '') : t.replace(/[.:]/, ','), cents = t => { const [a, b = ''] = whole(t).split(','); return Number(a) * 100 + Number(b.padEnd(2, '0')); };

function spokenDate(take, today) {
  const near = (d, m) => { const y = Number(today.slice(0, 4)); return [y - 1, y, y + 1].map(x => isoDate(x, m, d)).filter(Boolean).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0] ?? null; }, year = y => !y ? null : y.length === 2 ? 2000 + Number(y) : Number(y);
  const past = d => { for (let i = 0; i < 62; i++) { const x = addDays(today, -i); if (Number(x.slice(8)) === Number(d)) return x; } return null; }, weekday = new Date(`${today}T00:00:00Z`).getUTCDay(), on = (d, m, y) => y ? isoDate(year(y), m, d) : near(d, m); let m;
  if ((m = take(`(?:el )?(?:dia )?(\\d{1,2}|primero) de (${MONTHS})(?: (?:de|del) (\\d{4}))?`))) return on(m[1] === 'primero' ? 1 : m[1], monthNumber(m[2]), m[3]);
  if ((m = take('(?:el )?(?:dia )?(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{4}|\\d{2}))?'))) return on(m[1], m[2], m[3]);
  if (take(`(?:antes de ayer|anteayer|antier)${PART}`)) return addDays(today, -2); if (take(`(?:ayer${PART}|anoche)`)) return addDays(today, -1);
  if (take(`(?:hoy${PART}|esta (?:manana|tarde|noche)|este mediodia)`)) return today; if (take('pasado manana')) return addDays(today, 2);
  if ((m = take('hace (\\d{1,2}|un) dias?'))) return addDays(today, m[1] === 'un' ? -1 : -Number(m[1])); if (take('hace una semana')) return addDays(today, -7);
  if ((m = take(`(?:el proximo (${DAYS.join('|')})|(?:el|este) (${DAYS.join('|')}) (?:que viene|proximo))${PART}`))) return addDays(today, (DAYS.indexOf(m[1] ?? m[2]) - weekday + 7) % 7 || 7);
  if ((m = take(`(?:(?:el|este) )?(?:pasado )?(${DAYS.join('|')})(?: pasado)?${PART}`))) return addDays(today, -((weekday - DAYS.indexOf(m[1]) + 7) % 7 || 7));
  if ((m = take('(?:el )?dia (\\d{1,2})') ?? take('el (\\d{1,2})(?! (?:euros?|con|coma|centimos?|y)(?!\\S))'))) return past(m[1]);
  return take('manana(?! (?:por|a))') || take('manana por la (?:manana|tarde|noche)') ? addDays(today, 1) : null;
}
/** Si se oyen varios importes distintos no se elige ninguno: { amount: null, many: true }. */
function spokenAmount(take, all) {
  const before = '(?:(?:unos|unas|casi|como|por|son|fueron|total(?: de)?) )?', forms = [
    [[`${before}(${NUM}) euros?(?: (?:con|coma) (?<a>\\d{1,2})(?: centimos?)?| (?:y )?(?<b>\\d{1,2}) centimos?| (?:y )?(?<c>\\d{2})(?! (?:euros?|de)(?!\\S))| (?<half>y medio))?`, m => cents(m[1]) + (m.groups.half ? 50 : Number(m.groups.a ?? m.groups.b ?? m.groups.c ?? 0))], ['(medio) euro', () => 50], [`${before}(\\d{1,2}) centimos?`, m => Number(m[1])]],
    [[`${before}(\\d+) (?:con|coma) (\\d{2})(?: centimos?)?`, m => Number(m[1]) * 100 + Number(m[2])], [`${before}(\\d+) con (\\d)(?=$| (?:en|de|del|por|para|a|al)(?!\\S))`, m => Number(m[1]) * 100 + Number(m[2])], [`${before}(\\d+) coma (\\d)`, m => Number(m[1]) * 100 + Number(m[2]) * 10], [`${before}(\\d+) y medio`, m => Number(m[1]) * 100 + 50], [`${before}(\\d+[.,:]\\d{1,2})`, m => cents(m[1])]],
    [[`${before}(\\d+) (\\d{2})`, m => Number(m[1]) * 100 + Number(m[2])]], [[`${before}(${NUM})`, m => cents(m[1])]]];
  for (const group of forms) {
    const found = []; for (const [re, value] of group) for (let m; (m = take(re));) found.push(value(m)); if (!found.length) continue;
    if (new Set(found).size > 1) { all(); return { amount: null, many: true }; } return { amount: found[0] > 0 && found[0] < 1e10 ? found[0] : null, many: false };
  }
  return { amount: null, many: false };
}

/** Comercios que se dicen a menudo y el reconocimiento escribe de muchas formas. Se comparan por cómo suenan. */
const SHOPS = [['Rewe', 'rehue', 'reue'], ['Edeka'], ['Aldi'], ['Lidl', 'lidel', 'lidol', 'lider', 'lido'], ['Penny'], ['Netto'], ['Kaufland', 'kauflan', 'coufland'], ['Norma'], ['dm', 'de eme', 'deme', 'de m'], ['Rossmann'], ['Müller', 'miuler', 'miler'], ['Action'], ['Ikea'], ['Obi'], ['Bauhaus', 'bau house'], ['Hornbach', 'hornbaj'], ['MediaMarkt', 'media mark', 'media mar'], ['Saturn'], ['H&M', 'hache y eme', 'h y m', 'hm'], ['C&A', 'ce y a', 'c y a'], ['Zara'], ['Primark'], ['Deichmann', 'daichman'], ['Decathlon'], ["McDonald's", 'macdonald', 'mac donalds', 'macdonals'], ['Burger King', 'burguer king'], ['Aral'], ['Shell'], ['Esso'], ['Amazon'], ['Zalando'], ['Netflix'], ['Spotify']];
const sound = t => plain(t).replace(/&/g, 'y').replace(/[^\p{L}\p{N}]/gu, '').replace(/qu(?=[ei])|ck|c(?![eih])/g, 'k').replace(/gu(?=[ei])/g, 'g').replace(/c(?=[ei])|z/g, 's').replace(/[wv]/g, 'b').replace(/y/g, 'i').replace(/h/g, '').replace(/(.)\1+/g, '$1');
const named = (name, own) => { const x = sound(name); return x ? own.find(n => sound(n) === x) ?? SHOPS.find(list => list.some(n => sound(n) === x))?.[0] ?? name : name; };

const EDGE = /^(en|de|del|por|para|a|al|y|e|con|el|la|los|las|un|una|unos|unas|que|eso|euros?|total)$/, big = t => SHOPS.some(([n]) => n === t) ? t : t && t[0].toUpperCase() + t.slice(1), GET = '(?:pagado|ingresado|dado|enviado|mandado|transferido)';
const INCOME = [`(?:he|hemos|ha|han) (?:cobrado|recibido)`, `(?:me|nos) (?:ha|han) ${GET}`, '(?:me|nos) (?:pago|pagaron|ingreso|ingresaron|dio|dieron)', 'cobre|cobramos|cobro|recibi|recibimos', '(?:un )?ingreso(?: de)?'], REFUND = ['(?:me|nos) (?:ha|han) devuelto', '(?:me|nos) (?:devolvieron|devolvio)', '(?:una )?devolucion(?: de)?', '(?:un )?reembolso(?: de)?'];
const FILL = ['(?:me |nos )?(?:he|hemos|ha|han) (?:gastado|pagado|comprado|costado)', '(?:me |nos )?(?:gaste|gastamos|pague|pagamos|compre|compramos|costo|cuesta|costaron)', '(?:un )?gasto(?: de)?', '(?:apunta|anota|anade|registra|pon)(?:me)?'];

/**
 * accounts: [{ id, name, type }] entre las que se puede elegir; names: comercios ya anotados por la familia.
 * Devuelve { kind, refund, amount, many, date, description, merchant, accountId }, con null o vacío en lo que no se haya dicho.
 */
export function readSpoken(text, { today, accounts = [], names = [] }) {
  let words = digits(tidy(String(text ?? '').replace(/(?<!\d\s?)€\s?(\d[\d.,]*)/g, '$1 euros ').replace(/€/g, ' euros ')).split(' ').map(w => w.replace(/^[¿¡("«]+|[.,;:!?)"»]+$/g, '')).filter(Boolean));
  const line = () => words.map(w => plain(w)).join(' '), take = re => { const said = line(), m = new RegExp(`(?<!\\S)(?:${re})(?!\\S)`).exec(said); if (!m || !m[0]) return null; const from = said.slice(0, m.index).split(' ').length - 1, n = m[0].split(' ').length; words.splice(from, n); return m; };
  take('a las? \\d{1,2}(?::\\d{2})?(?: y (?:media|cuarto))?(?: horas?)?');
  let date = spokenDate(take, today); const before = [...words], { amount, many } = spokenAmount(take, () => { words = before; });
  let kind = 'expense', refund = false; for (const re of REFUND) if (take(re)) refund = true; if (!refund) for (const re of INCOME) if (take(re)) kind = 'income'; for (const re of FILL) take(re); if (!refund && /^(la |el |mi )?(nomina|sueldo|paga)\b/.test(line())) kind = 'income';
  let accountId = null; const safe = t => plain(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cash = accounts.filter(a => a.type === 'cash');
  for (const a of [...accounts].sort((x, y) => y.name.length - x.name.length)) if (!accountId && take(`(?:(?:con|desde) (?:(?:la|el|mi|nuestra) )?(?:(?:cuenta|tarjeta) )?|(?:en|de|a|por) (?:la|mi|nuestra) (?:cuenta|tarjeta) )(?:(?:de|del) )?(?:(?:la|el) )?${safe(a.name)}`)) accountId = a.id;
  if (!accountId && cash.length === 1 && take('en efectivo|en metalico|al contado')) accountId = cash[0].id;
  const trim = list => { const w = [...list]; while (w.length && EDGE.test(plain(w[0]))) w.shift(); while (w.length && EDGE.test(plain(w.at(-1)))) w.pop(); return w; }, lastIn = words.map(w => plain(w)).lastIndexOf('en');
  // «gasolina en Aral»: lo primero es qué y lo segundo dónde. «en el cine con los niños»: el comercio acaba antes de «con». «en internet unos zapatos»: también antes de lo comprado.
  const thing = trim(lastIn < 0 ? words : words.slice(0, lastIn)), after = lastIn < 0 ? [] : words.slice(lastIn + 1), place = trim(after), cut = place.findIndex((w, i) => i > 0 && /^(con|para|por|un|una|unos|unas)$/.test(plain(w))), shop = trim(cut < 0 ? place : place.slice(0, cut)), rest = cut < 0 ? [] : place.slice(cut);
  const own = [...new Set(names)], bare = after.join(' '), known = named(bare, own), at = known !== bare ? known : named(shop.join(' '), own), what = /^un/.test(plain(rest[0])) || !rest.length ? thing.concat(rest) : [...(thing.length ? thing : [at]), ...rest], said = trim(what).join(' ');
  return { kind, refund, amount, many, date, description: big(said ? named(said, own) : at) ?? '', merchant: said && at ? big(at) : '', accountId };
}
