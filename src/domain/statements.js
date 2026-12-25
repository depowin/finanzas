// Extractos del banco guardados en Drive: de qué cuenta y de qué mes es cada uno, cuáles faltan y si su saldo coincide con el de la app.
import { addDays, addMonths, isDate, MONTHS } from './dates.js';

/** Claves de la tabla Config: `extracto:<huella del archivo>` con sus datos y `carpeta:extractos` o `carpeta:extractos:<año>` con la carpeta de Drive. */
export const STATEMENT = 'extracto:', FOLDER = 'carpeta:extractos';
const month = iso => iso.slice(0, 7), next = (m, n = 1) => month(addMonths(`${m}-01`, n)), isMonth = m => /^\d{4}-\d{2}$/.test(m ?? '') && isDate(`${m}-01`);
export const lastDay = m => addDays(`${next(m)}-01`, -1);
export const monthName = m => `${MONTHS[m.slice(5) - 1].toLowerCase()} de ${m.slice(0, 4)}`;

/** Meses que abarca un extracto leído. El saldo inicial suele llevar la fecha del último día del mes anterior y el final, a veces, la del primero del siguiente. */
export function monthsOf({ from, to, rows = [] }) {
  const end = to ?? rows.at(-1)?.date; if (!end) return null; const begin = from ?? rows[0]?.date ?? end;
  const last = Number(end.slice(8)) <= 3 && month(begin) < month(end) ? next(month(end), -1) : month(end), first = Number(begin.slice(8)) >= 25 && month(begin) < last ? next(month(begin)) : month(begin); return { from: first < last ? first : last, month: last };
}
const NAMES = { jan: 1, ene: 1, feb: 2, mar: 3, mae: 3, mrz: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, okt: 10, oct: 10, nov: 11, dez: 12, dic: 12, dec: 12 };
/** Mes que dice el nombre del archivo, o null. Una fecha completa de principios de mes es la del día en que el banco lo hizo: el extracto es del mes anterior. */
export function monthInName(name) {
  const t = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.pdf$/, ''), year = '(20\\d\\d)', gap = '[-_. ]*', ok = (y, m) => { const s = `${y}-${String(m).padStart(2, '0')}`; return isMonth(s) ? s : null; }; let m;
  if ((m = new RegExp(`(?<!\\d)${year}([-_.]?)(\\d\\d)\\2(\\d\\d)(?!\\d)`).exec(t)) && isDate(`${m[1]}-${m[3]}-${m[4]}`)) return Number(m[4]) <= 10 ? next(ok(m[1], m[3]), -1) : ok(m[1], m[3]);
  if ((m = new RegExp(`(?<!\\d)(\\d\\d)([-_.])(\\d\\d)\\2${year}(?!\\d)`).exec(t)) && isDate(`${m[4]}-${m[3]}-${m[1]}`)) return Number(m[1]) <= 10 ? next(ok(m[4], m[3]), -1) : ok(m[4], m[3]);
  if ((m = new RegExp(`(?<![a-z])(${Object.keys(NAMES).join('|')})[a-z]*${gap}(?:de${gap})?${year}(?!\\d)`).exec(t))) return ok(m[2], NAMES[m[1]]); if ((m = new RegExp(`(?<!\\d)${year}${gap}(${Object.keys(NAMES).join('|')})`).exec(t))) return ok(m[1], NAMES[m[2]]);
  if ((m = new RegExp(`(?<!\\d)${year}[-_. ]?(0[1-9]|1[0-2])(?!\\d)`).exec(t))) return ok(m[1], m[2]); if ((m = new RegExp(`(?<!\\d)(0?[1-9]|1[0-2])[-_. /]${year}(?!\\d)`).exec(t))) return ok(m[2], m[1]); return null;
}

/** Los que están guardados: { hash, account, from, month, file, name, to, closing, saved }. */
export function savedStatements(config) {
  const out = []; for (const [key, value] of Object.entries(config)) if (key.startsWith(STATEMENT)) try { const x = JSON.parse(value); if (isMonth(x.month) && x.file) out.push({ ...x, from: isMonth(x.from) && x.from < x.month ? x.from : x.month, closing: Number.isInteger(x.closing) ? x.closing : null, hash: key.slice(STATEMENT.length) }); } catch { /* alguien lo cambió a mano en la hoja */ }
  return out.sort((a, b) => b.month.localeCompare(a.month));
}
/** Nombre del archivo en Drive: el mes delante, para que se ordenen solos. taken: los que ya hay con ese nombre. */
export function statementName({ from, month: m, account }, taken = new Set()) {
  const base = `${from && from < m ? `${from} a ` : ''}${m} ${account.replace(/[\\/:*?"<>|\s]+/g, ' ').trim()}`; let name = `${base}.pdf`; for (let n = 2; taken.has(name); n++) name = `${base} (${n}).pdf`; return name;
}

/** Saldo que tenía la cuenta en la app al terminar un día, o null si la cuenta empieza después. */
export function balanceOn({ data }, accountId, date) {
  const a = data.accounts.find(x => x.id === accountId); if (!a || a.openingDate > date) return null;
  return data.transactions.reduce((n, t) => n + (t.accountId === accountId && t.status === 'posted' && t.bankDate <= date ? t.amount : 0), a.openingBalance);
}
/** Compara el saldo del extracto con el de la app: null si no se puede; diff > 0 si la app tiene de más. */
export function compare(model, { account, closing, to, month: m }) {
  const date = to ?? lastDay(m), has = closing === null || closing === undefined || date > model.today ? null : balanceOn(model, account, date); return has === null ? null : { date, has, diff: has - closing };
}

/**
 * Por años y cuentas, los doce meses: 'saved' con sus extractos, 'missing' si ya terminó y falta entre otros guardados o desde el primero, 'later' si no ha terminado y 'none' si es de antes.
 * Solo salen las cuentas que tienen alguno.
 */
export function coverage(accounts, saved, today) {
  const now = month(today), used = new Set(saved.map(x => x.account)), list = accounts.filter(a => used.has(a.id)), first = new Map(); for (const x of saved) if (!first.has(x.account) || x.from < first.get(x.account)) first.set(x.account, x.from);
  const start = Math.min(Number(now.slice(0, 4)), ...saved.map(x => Number(x.from.slice(0, 4)))), years = []; for (let y = Number(now.slice(0, 4)); y >= start; y--) years.push(y);
  return years.map(year => ({ year, rows: list.map(account => ({ account, months: Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`, own = saved.filter(x => x.account === account.id && x.from <= m && m <= x.month), begins = first.get(account.id); return { month: m, list: own, state: own.length ? 'saved' : m >= now ? 'later' : begins && m > begins && (account.status === 'active' || saved.some(x => x.account === account.id && x.month > m)) ? 'missing' : 'none' };
  }) })).filter(r => r.months.some(m => m.state === 'saved') || year === Number(now.slice(0, 4)) || r.months.some(m => m.state === 'missing')) })).filter(y => y.rows.length);
}
/** Cuentas de las que se suele guardar el extracto y a las que aún les falta el del mes pasado. Se avisa desde el tercer día del mes. */
export function overdue(accounts, saved, today) {
  const last = next(month(today), -1); if (Number(today.slice(8)) < 3) return { month: last, list: [] };
  return { month: last, list: accounts.filter(a => { const own = saved.filter(x => x.account === a.id); return a.status === 'active' && own.length > 0 && !own.some(x => x.month >= last) && own.some(x => x.month >= next(last, -3)); }) };
}
