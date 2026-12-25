// Importar un archivo con las cuentas de varios bancos: decir qué cuenta y qué categoría es cada una, y después revisarlas de una en una.
import { html } from './html.js';
import { button, top } from './common.js';
import { icon, TINT } from './drawings.js';
import { chosenCategory } from './picker.js';
import { formatMoney } from '../domain/money.js';
import { formatDate } from '../domain/dates.js';
import { pairKey } from '../import/gathered.js';
import { isIncomePair, pairName } from '../import/translate.js';
import { canSpend } from '../usecases/misplaced.js';
import { startChoices } from '../usecases/starting.js';
import { offPlaces, proposeAccounts, proposePairs, reviewed, SKIP, statementFor } from '../usecases/gathered.js';

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`, moves = n => count(n, 'movimiento', 'movimientos'), OWN = { icon: 'interna', color: TINT.interna };
/** Estado de la importación. who: cuenta del archivo → cuenta de la app. pairs: categoría del archivo → la de la familia. picked: las que ha cambiado la persona, que se conservan aunque cambie las cuentas. queue: las que se van a revisar. */
export const startSet = (s, file, read) => ({ name: file.name, ...read, step: 'accounts', who: proposeAccounts(s.model, read.set.accounts), off: offPlaces(s.model, read.set.accounts), pairs: null, picked: new Map(), queue: [], at: 0, saved: 0, from: '' });
/** Por qué no se puede seguir con lo elegido, o vacío. */
export function accountsTrouble(s, { set, who }) {
  const ids = [...who.values()], used = ids.filter(id => id && id !== SKIP), twice = used.find((id, i) => used.indexOf(id) !== i); if (ids.some(id => !id)) return 'Elige qué es cada cuenta, o «No traerla».';
  return twice ? `«${s.accounts.find(a => a.id === twice)?.name}» está elegida para dos cuentas del archivo.` : used.length ? '' : 'Elige al menos una cuenta para traer.';
}
const brought = ({ set, who }) => set.accounts.filter(a => who.get(a.key) !== SKIP);
/** Categorías del archivo que salen en las cuentas que se traen, las más usadas primero. */
const wanted = imp => { const keys = new Set(brought(imp).flatMap(a => a.statement.rows.filter(r => !r.own && !r.skip).map(r => r.pair))); return imp.set.pairs.filter(p => keys.has(p.key)); };

const propose = (s, imp) => { imp.pairs ??= new Map([...proposePairs(s.model, imp.set, imp.who), ...imp.picked]); };
export function pickPair(imp, key, what) { imp.picked.set(key, what); imp.pairs.set(key, what); }
export function toPairs(s, imp) { propose(s, imp); imp.missing = new Set(wanted(imp).filter(p => !imp.pairs.get(p.key)).map(p => p.key)); imp.step = 'pairs'; }
/** Con lo del último archivo ya decidido, se puede ir directamente a revisar. */
export const known = (s, imp) => { const old = reviewed(s.model, { accounts: imp.set.accounts, pairs: wanted(imp) }); return old.accounts && old.pairs; };
export function startReview(s, imp) { propose(s, imp); imp.queue = brought(imp).map(a => a.key); imp.at = 0; }
/** Prepara la cuenta que toca. Si en la anterior se eligió desde qué día traer el historial, propone el mismo. */
export function openAccount(s, imp) {
  const key = imp.queue[imp.at], statement = statementFor(imp.set, key, imp.who, imp.pairs, imp.off), accountId = imp.who.get(key), account = s.model.data.accounts.find(a => a.id === accountId), { min, max, dates } = startChoices(s.model, account, statement), day = imp.from && (imp.from < min ? min : imp.from), date = day && day <= max ? day : '';
  const invest = new Set(s.accounts.filter(a => a.status === 'active' && !canSpend(a)).map(a => a.id)), used = statement.rows.find(r => invest.has(r.to))?.to;
  Object.assign(imp, { step: 'review', accountId, statement, investmentId: used ?? '', choices: new Map(), start: { date, other: Boolean(date) && !dates.some(([, d]) => d === date), cash: null, worth: null }, unsorted: null, vague: null, sure: false, sent: null, show: {} });
}
export const placeOf = imp => imp.set ? `Cuenta ${imp.at + 1} de ${imp.queue.length}` : '';

const options = (list, value) => list.map(([k, t]) => html`<option value="${k}" ${k === value ? 'selected' : ''}>${t}</option>`), cancel = button('Cancelar', 'import-cancel');
export function accountsStep(s) {
  const { imp } = s, { set, who } = imp, list = s.accounts.filter(a => a.status === 'active' && canSpend(a)).map(a => [a.id, a.name]), trouble = accountsTrouble(s, imp), chosen = [...who.values()].every(Boolean);
  return html`${top('Importar', imp.name)}<div class="sheet">${s.notices}<h2>¿Qué cuenta vuestra es cada una?</h2><p class="lead">El archivo trae ${count(set.accounts.length, 'cuenta', 'cuentas')}. Indícalo una vez y se recordará. Todavía no se guarda nada.</p>
    <ul class="rows">${set.accounts.map(a => { const { from, to, closing, rows } = a.statement; return html`<li class="match"><div><p>${a.name}${a.tail && html` <small class="dim">termina en ${a.tail.slice(-4)}</small>`}</p><p class="dim">${moves(rows.length)}, desde el ${formatDate(from)}.${closing !== null && ` Tenía ${formatMoney(closing)} el ${formatDate(to)}.`}</p></div><select data-who="${a.key}" aria-label="Qué cuenta es ${a.name}">${options([...(who.get(a.key) ? [] : [['', 'Elige la cuenta']]), ...list, [SKIP, 'No traerla']], who.get(a.key))}</select></li>`; })}</ul>
    <p class="dim lead">¿Falta alguna cuenta en la app? ${button('Añadir cuenta', 'account', {}, 'link')}</p>${set.unread.length > 0 && html`<details><summary>${count(set.unread.length, 'línea sin entender', 'líneas sin entender')}</summary><ul class="unread">${set.unread.slice(0, 40).map(t => html`<li>${t}</li>`)}</ul></details>`}
    <div class="savebar">${chosen && trouble && html`<p class="neg" role="alert">${trouble}</p>`}<div class="acts"><button type="button" class="btn main" data-do="set-accounts" ${trouble ? 'disabled' : ''}>Continuar</button>${cancel}</div></div></div>`;
}

/** Lo elegido para una categoría del archivo, en su botón. */
function pairChoice(s, what) {
  if (what[0] !== 't') return chosenCategory(s, what.slice(2) || null, '', 'Decidir uno a uno');
  return html`<span class="tile" style="--t:${OWN.color}">${icon(OWN.icon)}</span><span><span>${s.accounts.find(a => a.id === what.slice(2))?.name}</span><small class="dim">Entre vuestras cuentas</small></span>${icon('right')}`;
}
const spanish = p => pairName(p.key) ?? p.sub ?? p.main, german = p => p.sub && p.sub !== p.main ? `${p.sub} (${p.main})` : p.main;
export function pairsStep(s) {
  const { imp } = s, list = wanted(imp), left = list.filter(p => imp.missing.has(p.key)), rest = list.filter(p => !imp.missing.has(p.key));
  const item = p => html`<li class="match"><div><p>${spanish(p)}</p><p class="dim">${german(p)}. ${moves(p.count)}, por ejemplo «${p.example.slice(0, 40)}»</p></div><button type="button" class="catpick" data-do="pick-pair" data-id="${p.key}" aria-haspopup="dialog" aria-label="Categoría para ${spanish(p)}: ${s.label(imp.pairs.get(p.key).slice(2)) ?? 'decidir uno a uno'}">${pairChoice(s, imp.pairs.get(p.key))}</button></li>`;
  return html`${top('Importar', imp.name)}<div class="sheet">${s.notices}<h2>¿Qué categoría vuestra es cada una?</h2><p class="lead">El archivo trae las suyas, en alemán. Revisa a cuál de las vuestras corresponden: se hace una vez y se recuerda. Se usarán en los movimientos nuevos y en los que tenéis sin categoría. Las que ya pusisteis no cambian.</p>
    ${left.length > 0 && html`<section><h3>Estas no se saben <span class="dim">(${left.length})</span></h3><p class="dim lead">Elige una o déjalas así y lo decidirás en cada movimiento.</p><ul class="rows">${left.map(item)}</ul></section>`}
    ${rest.length > 0 && html`<section class="after"><h3>Propuestas <span class="dim">(${rest.length})</span></h3><ul class="rows">${rest.map(item)}</ul></section>`}
    <div class="savebar"><div class="acts"><button type="button" class="btn main" data-do="set-pairs">Ver los movimientos</button>${button('Volver', 'set-back')}</div></div></div>`;
}
/** Qué puede ser una categoría del archivo, para el selector. */
export function pairOptions(s, key) {
  const p = s.imp.set.pairs.find(x => x.key === key);
  return { kind: isIncomePair(key) ? 'income' : 'expense', value: s.imp.pairs.get(key), title: spanish(p), note: `${german(p)}, ${moves(p.count)}`, row: null, wrap: id => `c:${id}`, none: 'Decidir uno a uno', extras: [{ title: 'Es dinero entre vuestras cuentas', look: OWN, first: key.startsWith(pairKey('Sparen', '')), items: s.accounts.filter(a => a.status === 'active').map(a => ({ value: `t:${a.id}`, label: a.name, look: OWN })) }] };
}
