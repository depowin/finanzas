// Clasificación automática. Manda lo que ha decidido la familia: primero sus reglas, después cómo clasificó antes a quien cobra o paga.
import { categoryTree } from '../domain/categories.js';
import { plain } from './values.js';

const DROP = new Set('gmbh ag kg kgaa ug ohg gbr mbh se ev eg co und the der die das dem sagt danke visa card karte girocard kartenzahlung kartentransaktion lastschrift gutschrift ueberweisung uberweisung sepa payment zahlung sumup izettle zettle paypal europe sarl cie sca www de com net filiale fil sucursal sl sa nr'.split(' '));
/** Con un intermediario de pago, quien cobra de verdad está en el concepto. */
export const realPayee = ({ payee, text }) => /paypal|klarna|amazon payments/i.test(payee) ? /ihr einkauf bei ([^,/]{2,60})/i.exec(text ?? '')?.[1].trim() ?? payee : payee;
/** Nombre reducido a sus primeras palabras con sentido: «MERCADO 4412 GMBH//BERLIN» y «Mercado» coinciden. */
export const payeeKey = name => plain(name).split('//')[0].replace(/[^\p{L}\p{N}& ]/gu, ' ').split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w) && !DROP.has(w)).slice(0, 3).join(' ');
const words = t => new Set(payeeKey(t).split(' ').filter(w => w.length > 3));
/** ¿Hablan de lo mismo dos textos? Basta con una palabra larga en común. */
export const alike = (a, b) => { const x = words(a); return [...words(b)].some(w => x.has(w)); };

/** [texto del movimiento, códigos de comercio, nombre de la categoría] */
const HINTS = [
  [/\b(rewe|edeka|aldi|lidl|penny|netto|kaufland|norma|tegut|denns|alnatura|rossmann|dm drogerie|dm fil)\b|supermarkt|supermercado|lebensmittel|backerei|metzgerei|panaderia/, [[5411, 5411], [5422, 5499]], /super|comida|aliment/],
  [/\b(aral|shell|esso|jet|bvg|mvg|hvv|rmv|vrr|taxi|uber|bolt|flixbus)\b|tankstelle|deutsche bahn|db vertrieb|deutschlandticket|parkhaus|gasolinera/, [[4111, 4131], [4784, 4789], [5541, 5542], [7523, 7523]], /transporte|coche/],
  [/apotheke|\bpraxis\b|zahnarzt|\barzt\b|klinik|krankenhaus|farmacia|optik/, [[5912, 5912], [8011, 8099]], /salud|medic|farmacia/],
  [/versicherung|haftpflicht|\bseguros?\b/, [[6300, 6399]], /seguro/],
  [/stadtwerke|\bstrom\b|\bgas\b|\benergie|telekom|vodafone|telefonica|\bo2\b|1&1|rundfunk|electricidad/, [[4812, 4816], [4899, 4900]], /suministro|luz|internet/],
  [/\bmiete\b|kaltmiete|warmmiete|hausverwaltung|hausgeld|\balquiler\b|hipoteca/, [[6513, 6513]], /vivienda|alquiler|hipoteca|casa/],
  [/\b(h&m|zara|c&a|deichmann|zalando|primark)\b|bekleidung|schuhe/, [[5611, 5699]], /ropa/],
  [/\b(kita|hort|schule|smyths)\b|kindergarten|spielwaren|colegio|escuela/, [[5641, 5641], [5945, 5945], [8211, 8211], [8351, 8351]], /\bhij|escuela|colegio/],
  [/restaurant|\bcafe\b|pizz|\bkino\b|netflix|spotify|disney|gasthaus|imbiss|mcdonald|burger/, [[5811, 5818], [7832, 7999]], /ocio|restaurante|entretenimiento/],
  [/darlehen|\bkredit\b|tilgung|prestamo/, [], /prestamo|credito/]
], INCOME = [[/gehalt|\blohn\b|bezuge|nomina|sueldo|salary/, /sueldo|nomina|salario/], [/kindergeld|elterngeld|wohngeld|familienkasse|\bayuda\b/, /ayuda|subsidio/], [/zins|interes|dividend|ausschuttung|interest/, /interes|dividend|rendimiento/]];

/** [texto del movimiento, subcategoría]. Solo se propone si hay una sola subcategoría que encaje. */
const FINER = [
  [/\b(rewe|edeka|aldi|lidl|penny|netto|kaufland|norma|tegut|denns|alnatura)\b|supermarkt|supermercado|lebensmittel/, /supermercado|comestibles/],
  [/apotheke|farmacia/, /farmacia|medicinas?\b|medicamento/], [/zahnarzt/, /dentista/], [/\barzt\b|\bpraxis\b|klinik|krankenhaus/, /medicos?\b/], [/optik/, /optica|gafas/], [/rossmann|dm drogerie|dm fil/, /drogueria|higiene|limpieza/], [/backerei|panaderia/, /panaderia/],
  [/\b(aral|shell|esso|jet)\b|tankstelle|gasolinera/, /combustible|gasolina|diesel/], [/parkhaus/, /aparcamiento|parking/], [/\b(bvg|mvg|hvv|rmv|vrr|flixbus)\b|deutsche bahn|db vertrieb|deutschlandticket/, /publico|\b(tren|bus|autobus|billetes)\b/],
  [/\bstrom\b|electricidad/, /\bluz\b|electric/], [/\bgas\b/, /\bgas\b|calefaccion/], [/telekom|vodafone|telefonica|\bo2\b|1&1/, /internet|telefono|movil/], [/rundfunk/, /\b(radio|tv|television)\b/], [/\bmiete\b|kaltmiete|warmmiete|\balquiler\b|hipoteca/, /alquiler|hipoteca/],
  [/deichmann|schuhe/, /calzado|zapatos/], [/\b(kita|hort|schule)\b|kindergarten|colegio|escuela/, /escuela|colegio|guarderia|\b(kita|hort)\b/], [/spielwaren|smyths/, /juguetes/],
  [/netflix|spotify|disney/, /suscripcion|netflix|spotify|disney/], [/\bkino\b/, /\bcine\b/], [/restaurant|\bcafe\b|pizz|gasthaus|imbiss|mcdonald|burger/, /restaurante|comer fuera|comida fuera/],
  [/kindergeld/, /kindergeld|por hijos/], [/wohngeld/, /wohngeld|vivienda/], [/dividend|ausschuttung/, /dividend/]
];

/** Prepara lo aprendido de los movimientos ya guardados. */
export function buildBook({ transactions, categories, categoryRules = [] }) {
  const kinds = new Map(categories.map(c => [c.id, c.kind])), keys = new Map(), firsts = new Map(), byRule = new Map();
  for (const t of [...transactions].sort((a, b) => a.budgetDate.localeCompare(b.budgetDate))) {
    const key = payeeKey(t.merchant || t.description), rule = t.incomeRuleId || t.recurringExpenseId; if (!key) continue;
    if (rule && t.status === 'posted') byRule.set(rule, (byRule.get(rule) ?? new Set()).add(key)); if (!t.categoryId || !kinds.has(t.categoryId)) continue;
    const side = t.amount < 0 ? '-' : '+', first = key.split(' ')[0]; keys.set(side + key, t.categoryId); if (first.length > 3) firsts.set(side + first, (firsts.get(side + first) ?? new Set()).add(t.categoryId));
  }
  const rules = categoryRules.filter(r => kinds.has(r.categoryId)).map(r => ({ ...r, find: plain(r.pattern) })).sort((a, b) => (b.priority || 0) - (a.priority || 0) || b.find.length - a.find.length);
  return { categories, tree: categoryTree(categories), kinds, keys, firsts, rules, byRule };
}
/** Categoría propuesta para una fila del banco, o null si no hay motivos para proponer ninguna. */
export function suggest(row, { categories, tree, kinds, keys, firsts, rules }) {
  const who = realPayee(row), all = plain(`${who} ${row.payee} ${row.text} ${row.kind}`), side = row.amount < 0 ? '-' : '+', key = payeeKey(who), kind = row.amount < 0 ? 'expense' : 'income';
  const rule = rules.find(r => all.includes(r.find) && (row.amount > 0 || kinds.get(r.categoryId) === 'expense')); if (rule) return rule.categoryId;
  if (key && keys.has(side + key)) return keys.get(side + key);
  const first = firsts.get(side + key.split(' ')[0]); if (first?.size === 1) return [...first][0];
  const mine = categories.filter(c => c.kind === kind), mcc = Number(row.mcc), hit = kind === 'income' ? INCOME.find(([t]) => t.test(all)) : HINTS.find(([, codes]) => mcc && codes.some(([a, b]) => mcc >= a && mcc <= b)) ?? HINTS.find(([t]) => t.test(all));
  const main = hit ? mine.find(c => tree.isRoot(c) && hit.at(-1).test(plain(c.name)))?.id ?? null : null, finer = FINER.find(([t]) => t.test(all)), subs = finer ? mine.filter(c => !tree.isRoot(c) && finer[1].test(plain(c.name))) : [], inside = subs.filter(c => tree.parent(c.id) === main);
  // Con varias posibles en una misma categoría, al menos se acierta la categoría.
  if (inside.length) return inside.length === 1 ? inside[0].id : main; const above = new Set(subs.map(c => tree.parent(c.id))); return subs.length === 1 ? subs[0].id : above.size === 1 ? [...above][0] : main;
}
