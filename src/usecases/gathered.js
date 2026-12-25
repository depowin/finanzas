// Archivos con las cuentas de varios bancos: a qué cuenta y a qué categoría de la familia corresponde cada una de las suyas. Se decide una vez y se recuerda en ImportProfiles.
import { newId } from '../data/schema.js';
import { alike } from '../import/classify.js';
import { isIncomePair, isLoosePair, translate } from '../import/translate.js';
import { fold } from '../import/gathered.js';
import { addDays } from '../domain/dates.js';
import { offAccounts } from '../domain/aside.js';
import { canSpend } from './misplaced.js';
import { modelAfter } from './starting.js';

/** Formato con el que se guarda esa correspondencia, sin cuenta propia. */
export const GATHERED = 'reunido', SKIP = 'no';
const ENOUGH = 2, SHARE = 0.6, SAVINGS = /tagesgeld|festgeld|spar|ahorro/;
const stored = ({ data }) => { for (const p of data.importProfiles) try { const x = JSON.parse(p.settings || '{}'); if (x.sign === GATHERED && !p.accountId) return { row: p, accounts: x.accounts ?? {}, pairs: x.pairs ?? {} }; } catch { /* alguien la cambió a mano en la hoja: se vuelve a preguntar */ } return { row: null, accounts: {}, pairs: {} }; };
/** Movimientos ya guardados, por cuenta, día e importe. */
const index = model => { const m = new Map(); for (const t of model.data.transactions) if (t.status === 'posted') { const key = `${t.accountId} ${t.bankDate} ${t.amount}`; m.set(key, [...(m.get(key) ?? []), t]); } return m; };

/** Cuenta propuesta para cada una del archivo: la que se eligió antes, la del mismo IBAN, la que ya tiene esos movimientos o la que se llama igual. Vacío si no se sabe. all: buscar también la de las que se eligió no traer. */
export function proposeAccounts(model, accounts, { all = false } = {}) {
  const list = model.data.accounts.filter(canSpend), off = offAccounts(model.data), ids = new Set(list.map(a => a.id)), saved = stored(model).accounts, byIban = new Map(), have = index(model), out = new Map(), taken = new Set(), set = (key, id) => { out.set(key, id); if (id !== SKIP) taken.add(id); };
  for (const p of model.data.importProfiles) try { const { iban } = JSON.parse(p.settings || '{}'); if (iban && ids.has(p.accountId)) byIban.set(iban, p.accountId); } catch { /* no dice nada */ }
  for (const a of accounts) { const old = saved[a.key], id = (old === SKIP && !all) || ids.has(old) ? old : byIban.get(a.tail); if (id && !taken.has(id)) set(a.key, id); }
  const hits = accounts.filter(a => !out.has(a.key)).flatMap(a => list.map(x => ({ key: a.key, id: x.id, n: new Set(a.statement.rows.filter(r => have.has(`${x.id} ${r.date} ${r.amount}`)).map(r => `${r.date} ${r.amount}`)).size }))).filter(h => h.n >= ENOUGH).sort((a, b) => b.n - a.n);
  for (const h of hits) if (!out.has(h.key) && !taken.has(h.id)) set(h.key, h.id);
  for (const a of accounts) if (!out.has(a.key)) { const like = list.filter(x => !taken.has(x.id) && alike(a.name, x.name)), now = like.filter(x => !off.has(x.id)), same = now.length ? now : like; if (same.length === 1) set(a.key, same[0].id); else out.set(a.key, ''); }
  return out;
}
/** Cuáles del archivo son cuentas desactivadas: clave → cuenta. Aunque no se traigan, lo que pasó a una de ellas desde otra se reconoce como dinero entre cuentas. */
export function offPlaces(model, accounts) { const off = offAccounts(model.data); return new Map([...proposeAccounts(model, accounts, { all: true })].filter(([, id]) => off.has(id))); }

/** Cómo sería cada cuenta del archivo si se guardara aparte: una nueva, ya desactivada. No se crea hasta que se guarda algo en ella. clave → cuenta. */
export function newAside(model, accounts) {
  const names = new Map(); for (const n of [...model.data.accounts, ...accounts].map(a => fold(a.name))) names.set(n, (names.get(n) ?? 0) + 1);
  return new Map(accounts.map(({ key, tail, name, statement }) => [key, { id: newId(), name: (names.get(fold(name)) > 1 && tail ? `${name.slice(0, 70)} ${tail.slice(-4)}` : name).slice(0, 80), type: SAVINGS.test(fold(name)) ? 'savings' : 'bank', openingBalance: 0, openingDate: statement.from, currency: 'EUR', liquid: true, status: 'closed' }]));
}
/** Fecha del último movimiento de una cuenta del archivo. */
export const lastDay = ({ rows }) => rows.reduce((d, r) => r.date > d ? r.date : d, '');
/** ¿Parece que ya no se usa? Hace más de un año de su último movimiento y el archivo no dice que quede dinero. */
export const looksOver = ({ statement }, today) => !statement.closing && lastDay(statement) < addDays(today, -365);
/** El modelo con las cuentas nuevas que ha elegido la persona, aunque aún no estén guardadas. */
export function withNew(model, fresh, who) {
  const have = new Set(model.data.accounts.map(a => a.id)), used = new Set(who.values()), more = [...fresh.values()].filter(a => used.has(a.id) && !have.has(a.id));
  return more.length ? modelAfter(model, more.map(record => ({ table: 'Accounts', op: 'create', record }))) : model;
}

/**
 * Qué es cada categoría del archivo: 'c:<categoría>', 't:<cuenta>' (dinero entre cuentas propias) o vacío, para decidirlo movimiento a movimiento.
 * Manda lo elegido antes; después, lo que la familia ya hizo con esos mismos movimientos; al final, el nombre.
 */
export function proposePairs(model, { accounts, pairs }, who) {
  const { data } = model, saved = stored(model).pairs, have = index(model), votes = new Map(), kinds = new Map(data.categories.map(c => [c.id, c.kind])), open = new Set(data.accounts.filter(a => a.status === 'active').map(a => a.id)), other = t => data.transactions.find(x => x.transferId === t.transferId && x.id !== t.id)?.accountId;
  const valid = what => typeof what === 'string' && (what === '' || (what[0] === 'c' ? kinds.has(what.slice(2)) : open.has(what.slice(2))));
  for (const a of accounts) { const id = who.get(a.key); if (!id || id === SKIP) continue; for (const r of a.statement.rows) {
    const t = !r.own && !r.skip && (have.get(`${id} ${r.date} ${r.amount}`) ?? []).find(x => x.categoryId || x.transferId); if (!t) continue; const to = t.transferId && other(t), what = t.categoryId ? kinds.get(t.categoryId) === (isIncomePair(r.pair) ? 'income' : 'expense') && `c:${t.categoryId}` : open.has(to) && `t:${to}`;
    if (what) { const m = votes.get(r.pair) ?? new Map(); m.set(what, (m.get(what) ?? 0) + 1); votes.set(r.pair, m); }
  } }
  const chosen = key => { const all = [...(votes.get(key) ?? [])].sort((a, b) => b[1] - a[1]), total = all.reduce((n, [, x]) => n + x, 0); return all[0]?.[1] >= ENOUGH && all[0][1] / total >= SHARE ? all[0][0] : null; };
  return new Map(pairs.map(({ key }) => { const id = translate(key, data.categories); return [key, valid(saved[key]) ? saved[key] : chosen(key) ?? (id ? `c:${id}` : '')]; }));
}
/** ¿Ya se revisaron todas en otro archivo? */
export const reviewed = (model, { accounts, pairs }) => { const old = stored(model), ids = new Set(model.data.accounts.map(a => a.id)); return { accounts: accounts.every(a => old.accounts[a.key] === SKIP || ids.has(old.accounts[a.key])), pairs: pairs.every(p => p.key in old.pairs) }; };

/** Extracto de una cuenta del archivo con todo traducido: cada fila sabe qué categoría propone (hint) o a qué cuenta fue (to). */
export function statementFor({ accounts }, key, who, what, off = new Map()) {
  const { statement } = accounts.find(a => a.key === key), mine = who.get(key), place = k => { const id = k && (who.get(k) === SKIP && off.get(k) || who.get(k)); return id && id !== SKIP && id !== mine ? id : null; };
  return { ...statement, rows: statement.rows.map(r => { const [mode, id] = [(what.get(r.pair) ?? '')[0], (what.get(r.pair) ?? '').slice(2)]; return { ...r, to: place(r.partner) ?? (!r.own && mode === 't' && id !== mine ? id : null), hint: mode === 'c' ? id : null, loose: isLoosePair(r.pair) }; }) };
}
/** Lo guarda para el próximo archivo. Conserva lo que se sabía de cuentas y categorías que este no trae. */
export function rememberGathered(model, who, what, format) {
  const { row, accounts, pairs } = stored(model), settings = JSON.stringify({ sign: GATHERED, accounts: { ...accounts, ...Object.fromEntries([...who].filter(([, id]) => id)) }, pairs: { ...pairs, ...Object.fromEntries(what) } }); if (row?.settings === settings) return [];
  return [{ table: 'ImportProfiles', op: row ? 'update' : 'create', record: { ...(row ?? { id: newId() }), name: 'Archivo con varias cuentas', accountId: null, format, settings } }];
}
