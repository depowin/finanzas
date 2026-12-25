// Importar extractos: elegir archivo, indicar columnas si hace falta, revisar y guardar.
import { html } from './html.js';
import { button, money, sums, top } from './common.js';
import { icon, TINT } from './drawings.js';
import { chosenCategory } from './picker.js';
import { formatMoney, moneyInput } from '../domain/money.js';
import { isOff } from '../domain/aside.js';
import { formatDate, shortDate } from '../domain/dates.js';
import { planImport } from '../import/match.js';
import { checkStatement } from '../import/statement.js';
import { readDate, tidy } from '../import/values.js';
import { balanceAfter, countsOn, importChanges } from '../usecases/importing.js';
import { periodOf } from '../domain/periods.js';
import { canSpend } from '../usecases/misplaced.js';
import { lastDay, SKIP } from '../usecases/gathered.js';
import { pdfPlace, pdfSection } from './statements.js';
import { accountsStep, byUse, pairsStep, placeOf, startSet, world } from './gathered.js';
import { beginAt, modelAfter, startChoices, startingAt } from '../usecases/starting.js';

const PAGE = 60, ACCEPT = '.pdf,.csv,.txt,.xlsx,application/pdf,text/csv,text/plain,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/octet-stream,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`, moves = n => count(n, 'movimiento', 'movimientos');
const settingsOf = p => { try { return { ...JSON.parse(p.settings || '{}'), id: p.id, version: p.version, accountId: p.accountId }; } catch { return { id: p.id, version: p.version, accountId: p.accountId }; } };
export const savedFormats = model => model.data.importProfiles.map(settingsOf);

/** Desde qué día se trae el historial. Vacío: solo desde que empieza la cuenta. */
export const notMoved = () => ({ date: '', other: false, cash: null, worth: null });
/** Empieza una revisión: propone la cuenta por su IBAN, por lo que ya coincide o por la última vez. */
export function startImport(s, file, read) {
  if (read.set) return startSet(s, file, read);
  const imp = { name: file.name, ...read, step: read.statement ? 'review' : 'columns', accountId: '', investmentId: '', choices: new Map(), start: notMoved(), sure: false, sent: null, show: {} }; if (read.statement) chooseAccount(s, imp); return imp;
}
export function chooseAccount(s, imp) {
  const { statement: st, sign } = imp, all = s.accounts.filter(canSpend), saved = savedFormats(s.model), valid = id => all.some(a => a.id === id) ? id : '', same = saved.filter(p => p.sign === sign && valid(p.accountId));
  const known = new Map(); for (const t of s.model.data.transactions) if (t.status === 'posted') known.set(`${t.accountId} ${t.bankDate} ${t.amount}`, true);
  const hits = all.map(a => [a.id, st.rows.filter(r => known.has(`${a.id} ${r.date} ${r.amount}`)).length]).sort((a, b) => b[1] - a[1])[0], byIban = st.iban && saved.find(p => p.iban === st.iban && valid(p.accountId)), single = [...new Set(same.map(p => p.accountId))];
  const cash = all.filter(a => !isOff(a) && a.type !== 'cash');
  imp.accountId = byIban?.accountId ?? (hits?.[1] > 1 ? hits[0] : !st.iban && single.length === 1 ? single[0] : cash.length === 1 ? cash[0].id : ''); chooseInvestment(s, imp);
}
export function chooseInvestment(s, imp) { const before = savedFormats(s.model).find(p => p.accountId === imp.accountId && p.investmentId)?.investmentId, list = s.accounts.filter(a => a.status === 'active' && a.type === 'investment'); imp.investmentId = list.some(a => a.id === before) ? before : list.length === 1 ? list[0].id : ''; }

/** Vuelve a comparar el extracto con lo anotado y calcula cómo quedaría el saldo. */
export function replan(s, imp) {
  const account = s.accounts.find(a => a.id === imp.accountId), st = imp.statement; imp.aside = isOff(account);
  const saved = savedFormats(s.model), tails = new Map([...saved.filter(p => p.iban && p.accountId).map(p => [p.iban, p.accountId]), ...(imp.set?.accounts ?? []).filter(a => a.tail && imp.who.get(a.key) !== SKIP).map(a => [a.tail, imp.who.get(a.key)])]);
  // El historial de una cuenta desactivada se trae entero: empieza con lo primero que trae el archivo.
  const { cash, worth } = imp.start, date = !imp.aside ? imp.start.date : !account.version || st.from < account.openingDate ? st.from : ''; imp.model = date ? startingAt(s.model, [imp.accountId, imp.investmentId], date) : s.model;
  imp.plan = planImport(imp.model, { statement: imp.statement, accountId: imp.accountId, investmentId: imp.investmentId || null, choices: imp.choices, tails });
  // Los que empiezan sin categoría se quedan en su grupo aunque se les ponga una: la lista no salta bajo el dedo.
  imp.unsorted ??= new Set(imp.plan.rows.filter(r => r.state === 'new' && !r.what && !r.problem).map(r => r.n)); imp.vague ??= new Set(imp.plan.rows.filter(r => r.vague).map(r => r.n)); const ready = imp.plan.rows.filter(r => r.on);
  imp.count = ready.length; imp.filled = ready.filter(r => r.state === 'fill').length; const made = ready.length ? importChanges(imp.model, imp.plan).changes : [];
  imp.begin = date ? beginAt(s.model, imp.statement, made, { date, accountId: imp.accountId, investmentId: imp.investmentId, typed: { cash, worth } }) : null;
  if (imp.begin) { imp.plan.account = { ...imp.plan.account, openingBalance: imp.begin.cash.opening }; imp.result = modelAfter(s.model, [...imp.begin.changes, ...made]); }
  if (imp.begin) imp.begin.date = date;
  imp.after = imp.statement.closing === null ? null : balanceAfter(imp.model, imp.plan.account, made, imp.statement.to); return imp;
}
/** Formato que se guarda para reconocer el próximo archivo igual. */
export function profileOf(state, imp) {
  const s = world(state, imp), saved = savedFormats(s.model), old = saved.find(p => p.sign === imp.sign && p.accountId === imp.accountId), iban = imp.statement.iban ?? old?.iban ?? null, { columns, order, decimal } = imp.settings ?? {}, account = s.accounts.find(a => a.id === imp.accountId);
  return { ...(old ? { id: old.id, version: old.version } : {}), name: `${{ csv: 'CSV', pdf: 'PDF', xlsx: 'Excel' }[imp.format]} de ${account.name}`.slice(0, 80), accountId: imp.accountId, format: imp.format, settings: { sign: imp.sign, ...(iban ? { iban } : {}), ...(columns ? { columns, order, decimal } : {}), ...(imp.investmentId ? { investmentId: imp.investmentId } : {}) } };
}

const options = (list, value) => list.map(([k, t]) => html`<option value="${k}" ${k === value ? 'selected' : ''}>${t}</option>`);
const filePicker = (label, cls) => html`<label class="btn ${cls} file">${label}<input type="file" id="import-file" accept="${ACCEPT}"></label>`;

function pick(s) {
  const done = s.model.data.importBatches.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), names = new Map(s.model.data.importProfiles.map(p => [p.id, s.accounts.find(a => a.id === p.accountId)?.name]));
  return html`${top('Importar', 'Extractos de vuestros bancos')}<div class="sheet">${s.notices}<section><p>Elige el PDF mensual, un CSV o un Excel del banco, o el archivo de una app que reúna varios bancos. Se lee en este dispositivo. Verás cada movimiento antes de guardar nada y, si es un PDF, podrás guardar también el original en tu Google Drive.</p>
    ${s.busyFile ? html`<p class="lead" role="status">${s.busyFile}</p>` : s.accounts.some(canSpend) ? html`<p class="lead">${filePicker('Elegir archivo', 'main')}</p>` : html`<p class="empty">Añade antes la cuenta a la que pertenece el extracto.</p>${button('Añadir cuenta', 'account', {}, 'btn main')}`}
    ${s.fileError && html`<p class="neg" role="alert">${s.fileError}</p>`}${s.unread && html`<p class="dim lead">Si es un extracto, puedes guardarlo en Drive igualmente y escribir su saldo final a mano. ${button('Guardarlo sin leer', 'paper-unread')}</p>`}</section>
    <section class="after"><h2>Cuál conviene</h2><p class="dim lead">Para ponerte al día, el CSV: trae las fechas que elijas. Para cerrar el mes, el PDF: trae el saldo, así se comprueba que no falta nada, y se puede <a href="#extractos">guardar en Drive</a>. Puedes importar los dos; lo repetido no se duplica.</p></section>
    ${done.length > 0 && html`<section class="after"><h2>Importaciones anteriores</h2><ul class="rows">${done.slice(0, 12).map(b => html`<li class="two"><div><p>${b.fileName || 'Archivo'}</p><p class="dim">${formatDate(b.importedAt)}${names.get(b.profileId) ? `, ${names.get(b.profileId)}` : ''}, ${moves(b.accepted)}</p></div>${s.canEdit && button('Deshacer', 'undo-import', { id: b.id, aria: `Deshacer la importación de ${b.fileName}` }, 'link')}</li>`)}</ul></section>`}</div>`;
}

const ROLES = [['date', 'Fecha', true], ['payee', 'Quién cobra o paga'], ['text', 'Concepto'], ['amount', 'Importe'], ['debit', 'Cargos'], ['credit', 'Abonos'], ['balance', 'Saldo']];
function columnsStep(s) {
  const { table, settings } = s.imp, { header, columns } = settings, width = Math.max(...table.slice(0, 60).map(r => r.length)), body = table.slice(header + 1), example = i => tidy(body.find(r => r[i] !== undefined && r[i] !== '')?.[i]).slice(0, 24), label = i => header >= 0 && tidy(table[header][i]) || `Columna ${i + 1}`, both = columns.debit !== undefined && columns.debit !== '' && (columns.amount === undefined || columns.amount === '');
  const list = [['', 'No está'], ...Array.from({ length: width }, (_, i) => [String(i), `${label(i)}${example(i) ? `: ${example(i)}` : ''}`])], field = ([k, name, need]) => html`<label data-way="${['amount'].includes(k) ? 'one' : ['debit', 'credit'].includes(k) ? 'two' : ''}">${name}<select name="${k}" ${need ? 'required' : ''}>${options(list, columns[k] === undefined ? '' : String(columns[k]))}</select></label>`;
  return html`${top('Importar', s.imp.name)}<div class="sheet"><h2>¿Qué hay en cada columna?</h2><p class="dim lead">No conocemos este formato. Indícalo una vez y quedará guardado para los próximos archivos iguales.</p>
    <div class="scroll peek" tabindex="0" role="region" aria-label="Primeras filas del archivo"><table><thead><tr>${Array.from({ length: width }, (_, i) => html`<th>${label(i)}</th>`)}</tr></thead><tbody>${body.slice(0, 4).map(r => html`<tr>${Array.from({ length: width }, (_, i) => html`<td>${tidy(r[i]).slice(0, 28)}</td>`)}</tr>`)}</tbody></table></div>
    <form id="columns" class="${both ? 'two' : 'one'}"><div class="fields">${ROLES.slice(0, 3).map(field)}</div><div class="seg two" role="group" aria-label="Importes">${[['one', 'Un importe con signo'], ['two', 'Cargos y abonos aparte']].map(([k, t]) => html`<label><input type="radio" name="way" value="${k}" ${(k === 'two') === both ? 'checked' : ''}>${t}</label>`)}</div><div class="fields">${ROLES.slice(3).map(field)}
      <label>Las fechas son<select name="order">${options([['dmy', 'día, mes, año'], ['mdy', 'mes, día, año']], settings.order)}</select></label><label>Los decimales van con<select name="decimal">${options([[',', 'coma: 1.234,56'], ['.', 'punto: 1,234.56']], settings.decimal)}</select></label></div>
      <p class="neg" role="alert" id="columns-error"></p><div class="acts"><button class="btn main">Ver movimientos</button>${button('Cancelar', 'import-cancel')}</div></form></div>`;
}
/** Columnas elegidas en el formulario. */
export function columnsFrom(f) { const two = f.get('way') === 'two', at = k => f.get(k) === '' || f.get(k) === null ? undefined : Number(f.get(k)), out = { date: at('date'), payee: at('payee'), text: at('text'), balance: at('balance'), ...(two ? { debit: at('debit'), credit: at('credit') } : { amount: at('amount') }) }; return { columns: Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)), order: f.get('order'), decimal: f.get('decimal'), ok: out.date !== undefined && (two ? out.debit !== undefined && out.credit !== undefined : out.amount !== undefined) }; }

const BETWEEN_LOOK = { icon: 'interna', color: TINT.interna }, PLAN_LOOK = { icon: 'planificacion', color: TINT.interna };
/** Qué puede ser una fila, para el selector: una categoría, un previsto, dinero entre cuentas o una devolución. */
export function rowOptions(s, n) {
  const r = s.imp.plan.rows.find(x => x.n === n), { row } = r; if (r.state === 'fill') return { kind: r.target.type, value: r.what, title: r.target.description, note: `${formatMoney(row.amount)}, ${dayOf(s, row.date)}`, row, wrap: id => `c:${id}` };
  const out = row.amount < 0, planned = r.state === 'new' ? s.imp.plan.candidates(row) : [], accounts = s.accounts.filter(a => a.status === 'active' && a.id !== s.imp.accountId);
  return { kind: out ? 'expense' : 'income', value: r.what, title: s.imp.names?.get(n) ?? row.payee, note: `${formatMoney(row.amount)}, ${dayOf(s, row.date)}`, row, wrap: id => `c:${id}`, extras: [
    { title: 'Es un pago o cobro previsto', look: PLAN_LOOK, items: planned.map(t => ({ value: `e:${t.id}`, label: t.description, note: `${formatMoney(Math.abs(t.amount))}, ${shortDate(t.expectedDate || t.budgetDate)}`, look: PLAN_LOOK })) },
    { title: 'Es dinero entre vuestras cuentas', look: BETWEEN_LOOK, first: Boolean(row.own), items: accounts.map(a => ({ value: `t:${a.id}`, label: `${out ? 'Hacia' : 'Desde'} ${a.name}`, look: BETWEEN_LOOK })) },
    { title: 'Es la devolución de un gasto', look: BETWEEN_LOOK, items: out ? [] : s.tree.list('expense').map(c => ({ value: `r:${c.id}`, label: s.label(c.id), look: s.look(c.id) })) }] };
}
/** Lo elegido para una fila, en su botón. */
function rowChoice(s, r) {
  const [mode, id] = [r.what[0], r.what.slice(2)], say = (l, name, small) => html`<span class="tile" style="--t:${l.color}">${icon(l.icon)}</span><span><span>${name}</span>${small && html`<small class="dim">${small}</small>`}</span>${icon('right')}`;
  if (mode === 't') return say(BETWEEN_LOOK, `${r.row.amount < 0 ? 'Hacia' : 'Desde'} ${s.accounts.find(a => a.id === id)?.name}`, 'Entre vuestras cuentas'); if (mode === 'r') return say(s.look(id), s.category(id)?.name, 'Devolución: reduce el gasto');
  return chosenCategory(s, id || null, r.vague ? 'Falta la subcategoría' : '', r.problem && r.row.own ? 'Elegir la otra cuenta' : undefined);
}
/** Si el extracto abarca más de un año, la fecha lleva el año. */
const dayOf = (s, iso) => { const { from, to } = s.imp.statement; return from?.slice(0, 4) === to?.slice(0, 4) ? shortDate(iso) : formatDate(iso); };
function rowItem(s, r) {
  const { row, target: t } = r, name = s.imp.names?.get(r.n) ?? row.payee, linked = r.state === 'join' ? `Ya anotado: «${t.description}», ${shortDate(t.bankDate || t.expectedDate || t.budgetDate)}` : r.state === 'expected' ? `Previsto: «${t.description}», ${shortDate(t.expectedDate)}` : r.state === 'fill' ? 'Ya está guardado, sin categoría' : r.state === 'pair' ? `Entre cuentas: con ${s.accounts.find(a => a.id === t.accountId)?.name}, ${shortDate(t.bankDate)}` : '';
  // Se dice cuando cuenta para un mes que no es el de su fecha. Si es porque ese está cerrado, ya lo explica el aviso.
  const { calendar } = s.imp.model, on = ['new', 'expected'].includes(r.state) && !r.moved && countsOn(s.imp.model, r), counts = on && periodOf(calendar, on) !== periodOf(calendar, row.date) ? on : null;
  return html`<li class="imp"><label class="check"><input type="checkbox" data-on="${r.n}" ${r.on ? 'checked' : ''} ${r.problem ? 'disabled' : ''}><span class="what"><span>${name}</span><small class="dim">${dayOf(s, row.date)}${row.text ? `, ${row.text.slice(0, 90)}` : row.kind && row.kind !== row.payee ? `, ${row.kind}` : ''}</small></span></label><span class="num ${row.amount > 0 ? 'pos' : ''}">${row.amount > 0 ? '+' : ''}${formatMoney(row.amount)}</span>
    ${linked && html`<p class="linked">${linked}${t.amount !== undefined && !['pair', 'fill'].includes(r.state) && t.amount !== row.amount ? `. ${r.state === 'expected' ? 'Se preveían' : 'Se apuntó como'} ${formatMoney(Math.abs(t.amount))}` : ''}. ${r.state !== 'fill' && button('No es el mismo', 'import-apart', { id: r.n, aria: `${name}: no es el mismo` }, 'link')}</p>`}
    ${counts && html`<p class="linked">Cuenta para ${s.monthOf(counts)}.</p>`}
    ${r.before && html`<p class="linked">${r.aside || isOff(r.before) ? `«${r.aside ? s.imp.plan.account.name : r.before.name}» está desactivada: se anota solo en esta cuenta.` : `«${r.before.name}» empieza el ${formatDate(r.before.openingDate)} y su saldo ya cuenta con esto.`} No es ingreso ni gasto.</p>`}
    ${[r.problem, r.reason, row.doubt].filter(Boolean).map(x => html`<p class="linked neg">${x}.</p>`)}
    ${!r.settled && html`<button type="button" class="catpick" data-do="pick-what" data-id="${r.n}" aria-haspopup="dialog" aria-label="Qué es ${name}, ${formatMoney(row.amount)}: ${s.label(r.what.slice(2)) ?? 'sin elegir'}">${rowChoice(s, r)}</button>`}</li>`;
}
const simpleRow = (s, r, note, action) => html`<li class="imp"><span class="what"><span>${r.row.payee}</span><small class="dim">${dayOf(s, r.row.date)}${note ? `. ${note}` : ''}</small></span><span class="num dim">${formatMoney(r.row.amount)}</span>${action}</li>`;

/** La cuenta empieza después que el extracto: se puede traer el historial y ver antes qué cambia. */
function history(s, early) {
  const { imp } = s, { start, begin, statement: st } = imp, account = s.accounts.find(a => a.id === imp.accountId), { min, max, dates } = startChoices(s.model, account, st); if (!early.length && !start.date && !start.other) return '';
  const names = { month: 'el principio del mes', year: 'el principio del año', file: 'todo el archivo' }, picked = start.other ? 'other' : start.date, now = id => s.model.accounts.find(a => a.id === id).balance, then = id => imp.result.accounts.find(a => a.id === id).balance, today = id => `${formatMoney(then(id))}${then(id) === now(id) ? ', igual que ahora' : `. Ahora pone ${formatMoney(now(id))}`}`;
  const free = m => m.result(m.current).available, others = s.accounts.filter(a => a.status === 'active' && a.openingDate > start.date && ![imp.accountId, imp.investmentId].includes(a.id)), box = (id, label, cents) => html`<label>${label}<input id="${id}" inputmode="decimal" autocomplete="off" value="${moneyInput(cents)}"></label>`, worth = begin?.worth;
  return html`<section class="eq after"><h2>«${account.name}» empieza el ${formatDate(account.openingDate)}</h2>
    <p>${start.date ? 'Se traerá también lo de antes y cambiará el saldo inicial.' : `Por eso ${early.length === 1 ? 'queda fuera 1 movimiento' : `quedan fuera ${moves(early.length)}`} de antes: ese dinero ya está en el saldo que pusiste. Si quieres tener el historial, elige desde qué día.`}</p>
    ${min > max ? html`<p class="note-line">Esos meses están cerrados. Para traerlos, reábrelos antes en Informes.</p>` : html`<div class="impto note-line"><label>Traer los movimientos<select id="import-start">${options([['', `Solo desde el ${formatDate(account.openingDate)}`], ...dates.map(([k, d]) => [d, `Desde el ${formatDate(d)}, ${names[k]}`]), ['other', 'Desde otro día']], picked)}</select></label>
      ${start.other && html`<label>Desde el día<input type="date" id="import-day" min="${min}" max="${max}" value="${start.date}"></label>`}
      ${begin && html`${box('import-cash', `Saldo de «${account.name}» al empezar ese día (€)`, begin.cash.opening)}${worth && box('import-worth', `Valor de «${worth.account.name}» ese día (€)`, worth.opening)}`}</div>
    ${begin?.cash.opening < 0 && html`<p class="note-line neg">Sale un saldo negativo para ese día. Comprueba el saldo que tiene la cuenta en la app o escribe el que tenía de verdad.</p>`}
    ${begin && html`<ul class="facts"><li><p>«${account.name}» tendrá hoy ${today(account.id)}.</p></li>
      ${worth && html`<li><p>«${worth.account.name}» tendrá hoy ${today(worth.account.id)}.${worth.gain ? ` ${worth.bought < 0 ? `Vendisteis por ${formatMoney(-worth.bought)}` : `Comprasteis por ${formatMoney(worth.bought)}`}; los otros ${formatMoney(Math.abs(worth.gain))} se anotan como cambio de valor, no como ${worth.gain > 0 ? 'ingreso' : 'gasto'}.` : ''}</p></li>`}
      ${free(imp.result) !== free(s.model) && html`<li><p>«Disponible hoy» pasará de ${formatMoney(free(s.model))} a ${formatMoney(free(imp.result))}, porque contará lo cobrado y gastado este mes en esta cuenta.</p></li>`}
      ${others.length > 0 && html`<li><p>${others.map(a => `«${a.name}»`).join(', ')} ${others.length === 1 ? 'empieza' : 'empiezan'} más tarde. Para que los meses anteriores estén completos, trae también ${others.length === 1 ? 'su historial' : 'sus historiales'} desde el mismo día.</p></li>`}</ul>`}`}</section>`;
}
/** La cuenta está desactivada: qué pasará con lo que se guarde en ella. changed: movimientos de otras cuentas que dejan de ser un gasto o un ingreso. */
function asideNote(s, changed) {
  const { imp } = s, { account, rows } = imp.plan, between = rows.filter(r => r.on && (r.before || r.alone || r.state === 'pair')).length, many = changed.length > 1;
  return html`<section class="eq after"><h2>Se guarda aparte</h2><p>${account.version ? `«${account.name}» está desactivada.` : `Se creará la cuenta «${account.name}», ya desactivada.`} Estos movimientos no contarán en ningún total. Para verlos, ábrela al final de Cuentas.</p>
    <ul class="facts">${imp.begin && html`<li><p>${account.version ? 'Empezará' : 'Empieza'} el ${formatDate(imp.begin.date)} con ${formatMoney(imp.begin.cash.opening)}.</p></li>`}${between > 0 && html`<li><p>${between === 1 ? 'Uno es dinero' : `${between} son dinero`} entre vuestras cuentas: no se ${between === 1 ? 'guarda' : 'guardan'} como ingreso ni como gasto.</p></li>`}
      ${changed.length > 0 && html`<li><p>${many ? `${changed.length} movimientos de vuestras otras cuentas son la otra parte de estos y dejan` : 'Un movimiento de otra cuenta vuestra es la otra parte de uno de estos y deja'} de contar como ingreso o gasto. ${many ? 'Están' : 'Está'} abajo, en «Se unen a lo que ya teníais».</p></li>`}</ul></section>`;
}
function review(s) {
  const { imp } = s, st = imp.statement, check = checkStatement(st), invests = st.rows.some(r => r.invest), sheet = s.accounts.filter(a => a.status === 'active' && a.type === 'investment' && a.id !== imp.accountId).map(a => [a.id, a.name]);
  const one = imp.set && s.accounts.find(a => a.id === imp.accountId)?.name, head = imp.set ? html`${top(one, `${placeOf(imp)}, de ${imp.name}`)}<div class="sheet">${s.notices}<p class="lead">${moves(st.rows.length)}, del ${formatDate(st.from)} al ${formatDate(lastDay(st))}. ${button('Cambiar cuentas o categorías', 'set-back', {}, 'link')}</p>` : html`${top('Importar', imp.name)}<div class="sheet">${s.notices}<section class="impto"><p class="lead">${moves(st.rows.length)}${st.from ? `, del ${formatDate(st.from)} al ${formatDate(st.to)}` : ''}</p><label>¿De qué cuenta es?<select id="import-account">${!imp.accountId && options([['', 'Elige la cuenta']], '')}${byUse(s.accounts.filter(canSpend), imp.accountId)}</select></label>${!imp.accountId && s.accounts.some(a => !canSpend(a)) && html`<p class="dim">Las de inversión no salen: su dinero llega como traspaso desde la del banco.</p>`}
    ${invests && imp.accountId && !isOff(s.accounts.find(a => a.id === imp.accountId)) && html`<label>Las compras de valores van a<select id="import-invest">${options([...(imp.investmentId ? [] : [['', sheet.length ? 'Elige la cuenta' : 'No hay ninguna cuenta de inversión']]), ...sheet], imp.investmentId)}</select></label>${!sheet.length && html`<p class="dim">Crea una de tipo «Inversión» en Cuentas y vuelve aquí. ${button('Añadir cuenta', 'account', {}, 'link')}</p>`}`}</section>`;
  if (!imp.accountId) return html`${head}<p class="lead">${button('Cancelar', 'import-cancel')}</p></div>`;
  const { plan } = replan(s, imp), of = (...states) => plan.rows.filter(r => states.includes(r.state)).reverse(), fresh = of('new'), doubtful = fresh.filter(r => r.problem || r.row.doubt || r.moved), rest = fresh.filter(r => !doubtful.includes(r)), unsorted = rest.filter(r => imp.unsorted.has(r.n)), vague = rest.filter(r => !imp.unsorted.has(r.n) && imp.vague.has(r.n)), sorted = rest.filter(r => !imp.unsorted.has(r.n) && !imp.vague.has(r.n)), left = fresh.filter(r => !r.on), touched = r => r.state === 'pair' && r.target.type !== 'adjustment' && !isOff(s.accounts.find(a => a.id === r.target.accountId)), linked = of('join', 'expected', 'pair').sort((a, b) => imp.aside ? touched(b) - touched(a) : 0), fills = of('fill'), known = of('known'), early = of('skip').filter(r => r.early), skipped = of('skip').filter(r => !r.early), gap = imp.after === null ? 0 : imp.after - st.closing, short = st.possible;
  const group = (key, title, note, list, item = r => rowItem(s, r)) => { const n = imp.show[key] ?? PAGE; return list.length > 0 && html`<section class="after"><h2>${title} <span class="dim">(${list.length})</span></h2>${note && html`<p class="dim lead">${note}</p>`}<ul class="rows">${list.slice(0, n).map(item)}</ul>${list.length > n && button(`Ver ${Math.min(PAGE, list.length - n)} más`, 'import-more', { id: key })}</section>`; };
  const block = check.possible && !check.ok, only = !check.possible && st.closing !== null, news = imp.count - imp.filled, place = pdfPlace(s, imp), pdf = Boolean(place?.on), saving = [news && moves(news), imp.filled && count(imp.filled, 'categoría', 'categorías'), pdf && 'el PDF'].filter(Boolean).join(' y '), ready = imp.count ? !block || imp.sure : pdf, last = !imp.set || imp.at === imp.queue.length - 1;
  return html`${head}${imp.aside ? asideNote(s, linked.filter(touched)) : history(s, early)}
    <section class="eq after"><h2>${only ? 'Saldo de la cuenta' : !check.possible ? 'Este archivo no trae saldo' : check.ok ? 'El extracto cuadra' : `El extracto no cuadra por ${formatMoney(Math.abs(check.diff))}`}</h2>${check.possible ? sums([['Saldo al empezar', st.opening], ['Entradas', st.rows.reduce((a, r) => a + (r.skip ? 0 : Math.max(0, r.amount)), 0)], ['Salidas', st.rows.reduce((a, r) => a + (r.skip ? 0 : Math.min(0, r.amount)), 0)], ['Saldo al terminar', st.closing, 1]]) : only ? html`<p>Según el archivo, ${formatMoney(st.closing)} el ${formatDate(st.to)}.</p>` : html`<p class="dim">No se puede comprobar si falta algún movimiento. Al terminar, compara el saldo de la cuenta con el del banco.</p>`}
      ${block && html`<p class="note-line">Hay algo que no se ha leído bien. Compara las filas con el original antes de guardar.</p>${check.broken.length > 0 && html`<p>El salto está en: ${check.broken.slice(0, 4).map(n => `${st.rows[n].payee} (${shortDate(st.rows[n].date)})`).join('; ')}.</p>`}`}
      ${imp.after !== null && html`<p class="note-line">${gap === 0 ? `Al guardar, la cuenta tendrá ${formatMoney(imp.after)} el ${shortDate(st.to)}, igual que en el banco.` : `Al guardar, la cuenta tendría ${formatMoney(imp.after)} el ${shortDate(st.to)}: ${formatMoney(Math.abs(gap))} ${gap > 0 ? 'más' : 'menos'} que en el banco.${left.length ? ` ${left.length === 1 ? 'Hay 1 movimiento sin marcar' : `Hay ${left.length} movimientos sin marcar`}: míralo abajo.` : plan.missing.length ? ' Mira abajo lo que está anotado y no aparece en el extracto.' : ' Puede faltar un extracto anterior o no ser correcto el saldo inicial.'}`}</p>`}
      ${st.warn && html`<p class="note-line">${st.warn}</p>`}${st.unread.length > 0 && html`<details><summary>${count(st.unread.length, 'línea sin entender', 'líneas sin entender')}</summary><ul class="unread">${st.unread.slice(0, 40).map(t => html`<li>${t}</li>`)}</ul></details>`}</section>
    ${pdfSection(place)}
    ${!fresh.length && !linked.length && !fills.length && html`<p class="empty">${early.length ? `De momento no se guardará nada: ${known.length ? 'lo demás está ya registrado' : `todo es de antes del ${formatDate(plan.account.openingDate)}`}.` : `No hay nada nuevo en este archivo: ${known.length ? 'todo está ya registrado' : 'ningún movimiento se puede guardar'}.`}</p>`}
    ${group('doubt', 'Revisa estos', '', doubtful)}
    ${!imp.aside && html`${group('unsorted', 'Asígnalos tú', `La app no los reconoce. Al elegir una categoría, se aplica a los que tienen el mismo nombre y se recordará la próxima vez.${unsorted.some(r => r.each) ? ' En tiendas donde hay de todo, se elige compra a compra.' : ''}`, unsorted)}
    ${group('vague', 'Falta la subcategoría', 'La app sabe la categoría, pero no cuál de sus subcategorías. Puedes dejarlos así.', vague)}`}
    ${group('linked', 'Se unen a lo que ya teníais', 'No se duplican: cada uno queda confirmado con la fecha y el importe del banco.', linked)}
    ${group('fill', 'Ya estaban, pero sin categoría', 'No se añaden otra vez: solo reciben la categoría.', fills)}
    ${imp.aside ? group('kept', 'Se guardan', '', rest, r => simpleRow(s, r, r.before || r.alone ? 'Entre vuestras cuentas' : s.label(r.what.slice(2)) ?? '')) : group('sorted', 'Con categoría propuesta', '', sorted)}
    ${plan.missing.length > 0 && html`<section class="after"><h2>Anotado que no está en el extracto <span class="dim">(${plan.missing.length})</span></h2><p class="dim lead">Puede que el banco aún no lo haya cargado, que sea de otra cuenta o que sobre. Si es un ajuste de saldo y el extracto ya trae lo que faltaba, bórralo.</p><ul class="rows">${plan.missing.slice(0, 40).map(t => html`<li class="mov"><button type="button" data-do="movement" data-id="${s.shown(t)}" aria-haspopup="dialog"><span></span><span class="what"><span>${t.description}</span><small class="dim">${shortDate(t.bankDate)}</small></span>${money(t.amount)}</button></li>`)}</ul></section>`}
    ${known.length > 0 && html`<details class="after"><summary>Ya registrados (${known.length})</summary><ul class="rows">${known.slice(0, 200).map(r => simpleRow(s, r, '', button('Añadir igualmente', 'import-apart', { id: r.n, aria: `Añadir igualmente ${r.row.payee}` }, 'link')))}</ul></details>`}
    ${early.length > 0 && html`<details class="after"><summary>De antes del ${formatDate(plan.account.openingDate)} (${early.length})</summary><ul class="rows">${early.slice(0, 200).map(r => simpleRow(s, r, ''))}</ul></details>`}
    ${skipped.length > 0 && html`<details class="after"><summary>No se importan (${skipped.length})</summary><ul class="rows">${skipped.slice(0, 200).map(r => simpleRow(s, r, r.reason))}</ul></details>`}
    <div class="savebar">${block && imp.count > 0 && html`<label class="check"><input type="checkbox" id="import-sure" ${imp.sure ? 'checked' : ''}> Lo he comparado con el original y quiero guardarlo así</label>`}<div class="acts"><button type="button" class="btn main" data-do="import-save" ${ready ? '' : 'disabled'}>${saving ? `Guardar ${saving}` : 'Nada que guardar'}</button>${imp.set && button(last ? 'Terminar sin guardar esta' : imp.count ? 'Saltar esta cuenta' : 'Siguiente cuenta', 'set-next', {}, imp.count ? 'btn' : 'btn main')}${!imp.set && button('Cancelar', 'import-cancel')}</div></div></div>`;
}
export const importView = s => !s.imp || !s.canEdit ? s.canEdit ? pick(s) : html`${top('Importar')}<div class="sheet">${s.notices}</div>` : s.imp.step === 'columns' ? columnsStep(s) : s.imp.step === 'accounts' ? accountsStep(s) : s.imp.step === 'pairs' ? pairsStep(world(s)) : review(world(s));

/** Una categoría elegida se aplica a las demás filas con el mismo nombre que la persona no haya tocado. Devuelve cuántas. */
export function choose(imp, n, what) {
  const me = imp.plan.rows.find(r => r.n === n), set = (r, extra) => imp.choices.set(r.n, { ...imp.choices.get(r.n), what, ...extra }); set(me, { on: true, ...(what.startsWith('e:') ? { apart: false } : {}) }); if (!what || what.startsWith('e:') || !me.key.slice(1)) return 0;
  const same = imp.plan.rows.filter(r => r.n !== n && r.key === me.key && r.state === me.state && !r.settled && (!r.problem || r.row.own) && imp.choices.get(r.n)?.what === undefined); same.forEach(r => set(r)); return same.length;
}
