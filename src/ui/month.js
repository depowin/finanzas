// Pantallas que se recorren mes a mes: Inicio, Movimientos y Presupuestos.
import { html } from './html.js';
import { bills, icon, jar, look, newJar, pig, shelfOfJars } from './drawings.js';
import { button, head, money, movementRow, pending, short, sums, top, euros } from './common.js';
import { monthBar, pager } from './pager.js';
import { formatMoney } from '../domain/money.js';
import { investmentsPage, sides } from './accounts.js';
import { nextToClose } from '../usecases/closing.js';
import { breakdown } from '../domain/breakdown.js';

export const freeLevel = r => { const base = r.income + r.expected + r.savingsTransfer; return base > 0 ? r.available / base : 0; };
const chunk = (list, n) => list.length ? [list.slice(0, n), ...chunk(list.slice(n), n)] : [];
/** Filas [nombre, valor, aunque sea cero, última, cifra]. cifra: qué se abre al tocarla, [clave] o [clave, id]. */
const some = rows => rows.filter(([, v, always]) => v || always).map(([a, b, , last, figure]) => [a, b, last, figure && { act: 'month-moves', kind: figure[0], id: figure[1] }]);

const SHOWN = 6;
export function shelves(s, i) {
  const { model } = s, r = model.result(i), now = i === model.current, p = model.periods[i], next = (model.periods[i + 1] ?? model.next).name.toLowerCase(), free = now ? 'Disponible hoy' : 'Quedó disponible';
  const sub = now ? `${formatMoney(r.projected)} a fin de mes` : r.available < 0 ? 'Se cubrió con el ahorro' : `Pasó al ahorro en ${next}`;
  const why = {
    free: [r.available < 0 && now ? 'Lo gastado y lo pendiente superan lo cobrado este mes' : '', some([['Ingresos cobrados', r.income, 1, 0, ['income']], ['Gastos pagados', -r.expense, 1, 0, ['expense']], ['Ajustes de saldo', r.adjustments - r.kept, 0, 0, ['adjusted']], ['Aportado a reservas', -r.resFromPeriod, 0, 0, ['apart']], ['Pagado con reservas', r.resUsed, 0, 0, ['used']], ['Traído del ahorro', r.savingsTransfer, 0, 0, ['savings']], ['Comprometido', -r.committed, 0, 0, ['due']], [free, r.available, 1, 1], ...(now && r.expected ? [['Falta por cobrar', r.expected, 0, 0, ['expected']], ['Previsto a fin de mes', r.projected, 1]] : [])])],
    due: [r.committed ? 'Pagos pendientes hasta fin de mes' : 'No queda ningún pago pendiente', r.due.filter(t => t.type === 'expense').map(t => [t.covered ? `${t.description}, sin lo que paga su reserva` : t.description, -t.amount - t.covered, 0, s.canEdit && { act: 'movement', id: t.id }])],
    save: ['De meses anteriores, sin contar las reservas', some([['Acumulado al empezar el mes', r.openingSavings, 1], ['Ya apartado en reservas', -r.reservesOpen], ['Movido entre ahorro y reservas', -r.resFromSavings, 0, 0, ['apart-savings']], ['Usado este mes', -r.savingsTransfer, 0, 0, ['savings']], ['Cambios de valor y cuentas sin contar', r.kept, 0, 0, ['kept']], ['Ahorro acumulado', r.saved, 1, 1]])],
    total: [r.shift > 0 ? 'Lo adelantado ya está cobrado, pero es de otro mes' : r.shift < 0 ? 'Hay movimientos de este mes que el banco registró en otro' : 'Suma de todo lo que hay en la estantería', some([[free, r.available, 1], ['Comprometido', r.committed, 0, 0, ['due']], ['Reservas', r.reserved, 1], ['Ahorro acumulado', r.saved, 1], [r.shift > 0 ? 'Adelantado' : 'De otro mes', r.shift, 0, 0, ['shift']], ['Dinero total', r.total, 1, 1], ['De ello, no disponible al momento', r.illiquid], ['En camino entre cuentas', r.transit]])]
  };
  const jars = r.reserves.filter(x => x.now || x.open || (now && x.status === 'active'));
  jars.forEach(x => { why[`r-${x.id}`] = [x.targetAmount ? `Objetivo de ${euros(x.targetAmount)}` : 'Sin objetivo', some([['Al empezar el mes', x.open, 1], ['Aportado este mes', x.added, 1, 0, x.added && ['jar-in', x.id]], ['Gastado', -x.used, 0, 0, ['jar-out', x.id]], ['Hay en el tarro', x.now, 1, 1]]), now && s.canEdit && x.status === 'active' && button('Mover dinero', 'reserve-move', { id: x.id, aria: `Mover dinero de ${x.name}` })]; });
  // Los presupuestos van bajo el total: son límites de gasto, no dinero apartado. Si hay muchos, salen los más apurados.
  // Un límite que ya está dentro del de su categoría se ve en Presupuestos.
  const name = x => s.brief(x.categoryId) ?? 'Categoría borrada', used = x => x.limit ? x.left / x.limit : 0, limits = r.budgets.filter(x => !x.inside), tight = limits.length > SHOWN ? limits.slice().sort((a, c) => used(a) - used(c)).slice(0, SHOWN) : limits;
  tight.forEach(x => { why[`b-${x.categoryId}`] = ['', some([['Límite del mes', x.limit, 1], ['Gastado', -x.spent, 1, 0, x.spent && ['spent', x.categoryId]], ['Pendiente de pagar', -x.wait, 0, 0, ['wait', x.categoryId]], [x.left < 0 ? 'De más' : now ? 'Queda' : 'Sobró', Math.abs(x.left), 1, 1]]), s.canEdit && !p.closed && button('Cambiar límite', 'budget', { id: x.categoryId, aria: `Cambiar el límite de ${name(x)}` })]; });
  const b = (k, pic, label, cls = '') => html`<button type="button" class="${cls}" data-layer="${k}" aria-expanded="${s.open === k}"><span class="pic">${pic}</span><span class="lb">${label}</span></button>`;
  const detail = keys => { const k = keys.find(x => x === s.open); return k && html`<div class="why">${why[k][0] && html`<p class="dim">${why[k][0]}</p>`}${sums(why[k][1])}${why[k][2]}</div>`; };
  const symbol = x => look(x.name), create = now && s.canEdit && html`<button type="button" data-do="new-jar" aria-haspopup="dialog"><span class="pic">${newJar(82, 92)}</span><span class="lb">Nuevo tarro</span></button>`;
  // El tarro por estrenar ocupa el primer hueco libre; con las baldas llenas queda como botón debajo.
  const room = jars.length % 3 || !jars.length ? 'reserves' : tight.length % 3 ? 'budgets' : 'below', racks = chunk(jars, 3); if (!racks.length && create) racks.push([]);
  return html`<div class="shelf s1" style="--h:136px">${b('free', jar(112, 128, freeLevel(r), '#ff7a45'), html`${free}${money(r.available)}<small>${sub}</small>`, 'free')}</div>${detail(['free'])}
    ${racks.map((row, k) => html`<div class="shelf s3" style="--h:96px">${row.map(x => b(`r-${x.id}`, jar(82, 92, x.targetAmount ? x.now / x.targetAmount : x.now > 0 ? 0.6 : 0, symbol(x).color, symbol(x).icon), html`${x.name}${short(x.now)}`))}${room === 'reserves' && k === racks.length - 1 && create}</div>${detail(row.map(x => `r-${x.id}`))}`)}
    <div class="shelf s2" style="--h:96px">${b('due', bills(), html`Comprometido${money(r.committed)}`)}${b('save', pig(), html`Ahorro acumulado${money(r.saved)}`)}</div>${detail(['due', 'save'])}
    <button type="button" class="sumline" data-layer="total" aria-expanded="${s.open === 'total'}"><span>${p.closed ? 'Dinero total al cierre' : now ? 'Dinero total' : 'Dinero total a fin de mes'}${r.shift ? html`<small>${r.shift > 0 ? `Incluye ${euros(r.shift)} adelantados de otro mes` : `Descuenta ${euros(-r.shift)} de otro mes`}</small>` : ''}</span>${money(r.total)}</button>${detail(['total'])}
    ${tight.length > 0 && html`<div class="limits">${head('Presupuestos', html`<a href="#presupuestos">${tight.length < limits.length ? `Ver los ${limits.length}` : 'Ver todos'}</a>`)}<p class="dim">Límites para gastar este mes, no dinero aparte.</p>${chunk(tight, 3).map((row, k, all) => html`<div class="shelf s3" style="--h:96px">${row.map(x => { const l = s.look(x.categoryId); return b(`b-${x.categoryId}`, jar(82, 92, Math.max(0, x.left) / x.limit, l.color, l.icon, x.left < 0 ? 0 : x.wait / x.limit), html`${name(x)}${x.left < 0 ? html`<span class="num neg">${euros(-x.left)} de más</span>` : html`<small>${now ? 'Quedan' : 'Sobraron'}</small>${short(x.left)}`}`); })}${room === 'budgets' && k === all.length - 1 && create}</div>${detail(row.map(x => `b-${x.categoryId}`))}`)}</div>`}
    ${room === 'below' && create && html`<p class="below">${button('Nuevo tarro', 'new-jar')}</p>`}`;
}

/** Lo que es para un viaje sale aparte, para que un mes con reservas no parezca descuadrado. */
const flow = (s, i) => { const r = s.model.result(i), away = s.trips.list.length ? breakdown(s.model, i, 'trips') : null, m = Math.max(r.income, r.expense, 1), line = (name, type, v, color) => html`<button type="button" data-do="month-moves" data-kind="${type}" aria-haspopup="dialog"><span class="l"><span>${name}</span><span class="go">${money(v)}${icon('right')}</span></span><span class="bar"><i style="width:${Math.max(0, v) / m * 100}%;background:var(${color})"></i></span></button>`; return html`<div class="flow">${line('Ingresos', 'income', r.income, '--jade')}${away?.rows.length ? html`${line('Gastos del mes', 'daily', r.expense - away.total, '--red')}${line('Para viajes', 'trips', away.total, '--bar')}` : line('Gastos', 'expense', r.expense, '--red')}<p class="result"><span>Ahorro generado</span>${money(r.saving, r.saving < 0 ? 'neg' : 'pos')}</p></div>`; };
const empty = text => html`<p class="empty">${text}</p>`;

function homePage(s, i) {
  const { model } = s, r = model.result(i), p = model.periods[i], now = i === model.current, spent = s.movements(i).filter(t => t.type === 'expense' && t.status === 'posted').sort((a, b) => a.amount - b.amount).slice(0, 4), due = r.due.filter(t => t.type === 'expense').slice(0, 5), income = r.due.filter(t => t.type === 'income'), next = (model.periods[i + 1] ?? model.next).name.toLowerCase();
  return html`<div class="home"><section class="rack" aria-label="Situación">${shelves(s, i)}</section><div class="side"><section><h2>${now ? 'Este mes' : 'Resultado del mes'}</h2>${flow(s, i)}${model.drifted(i) && html`<p class="note-line">Los movimientos de este mes han cambiado después del cierre. Se muestra lo que se guardó al cerrarlo. <a href="#informes">Ver el cierre</a></p>`}${i === nextToClose(model) && s.canEdit && html`<p class="note-line">${p.name} ha terminado y todavía está abierto. ${button('Revisar y cerrar', 'close-period', {}, 'link')}</p>`}</section>
    ${now ? html`<section>${head('Próximos pagos', html`<a href="#planificacion">Ver planificación</a>`)}${due.length ? html`<ul class="rows">${due.map(t => movementRow(s, t))}</ul>` : empty('No queda ningún pago pendiente este mes.')}</section>${income.length > 0 && html`<section>${head('Por cobrar')}<ul class="rows">${income.map(t => movementRow(s, t))}</ul></section>`}${r.ahead.length > 0 && html`<section>${head(`Por cobrar para ${next}`, s.canEdit && button('Cambiar', 'salaries', { aria: 'Cambiar cómo cuentan los sueldos de final de mes' }, 'link'))}<p class="dim lead">Entra antes de fin de mes, pero es para ${next}: no suma en lo previsto de ${p.name.toLowerCase()}.</p><ul class="rows">${r.ahead.map(t => movementRow(s, t))}</ul></section>`}`
      : html`<section>${head('Gastos más altos')}${spent.length ? html`<ul class="rows">${spent.map(t => movementRow(s, t))}</ul>` : empty('Este mes no tiene gastos.')}</section>`}</div></div>`;
}

const FILTERS = [['todos', 'Todos'], ['income', 'Ingresos'], ['expense', 'Gastos'], ['internet', 'Por internet'], ['viajes', 'De viaje'], ['transfer', 'Entre cuentas'], ['pending', 'Pendientes']];
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function movementsPage(s, i) {
  const q = plain(s.query), now = i === s.model.current, date = t => t.bankDate || t.expectedDate || t.budgetDate;
  const show = t => !s.invested(t) && (s.filter === 'todos' || (s.filter === 'pending' ? t.status !== 'posted' : s.filter === 'internet' ? s.online(t) : s.filter === 'viajes' ? s.trip(t) : t.type === s.filter)) && (!q || plain([t.description, t.merchant, t.notes, s.trip(t)?.name, ...s.shares(t).map(x => s.label(x.categoryId)), t.type === 'transfer' ? s.transferText(t) : '', formatMoney(Math.abs(t.amount))].filter(Boolean).join(' ')).includes(q));
  const all = s.movements(i), posted = all.filter(t => t.status === 'posted' && show(t)).sort((a, b) => date(b).localeCompare(date(a)) || b.updatedAt.localeCompare(a.updatedAt));
  const waiting = now ? [...s.model.result(i).due, ...all.filter(t => t.type === 'transfer' && t.status !== 'posted')].filter(show).sort((a, b) => date(a).localeCompare(date(b))) : [], later = now ? s.later().filter(show) : [];
  const group = (title, list) => list.length > 0 && html`<h2 class="group">${title}</h2><ul class="rows">${list.map(t => movementRow(s, t))}</ul>`;
  if (!posted.length && !waiting.length && !later.length) return q || s.filter !== 'todos' ? empty('Ningún movimiento de este mes coincide. Prueba con otro texto o elige «Todos».') : empty(now ? 'Todavía no hay movimientos este mes. Pulsa «Añadir» para anotar el primero.' : 'Este mes no tiene movimientos.');
  return html`${group('Previstos', waiting)}${group('Contabilizados', posted)}${group('Para otros meses', later)}`;
}

function budgetsPage(s, i) {
  const { model } = s, { budgets } = model.result(i), now = i === model.current, main = budgets.filter(b => !b.inside), limit = main.reduce((a, b) => a + b.limit, 0), left = main.reduce((a, b) => a + b.left, 0), open = s.canEdit && !model.periods[i].closed;
  const add = open && html`<p class="acts lead">${button('Añadir presupuesto', 'budget', {}, budgets.length ? 'btn' : 'btn main')}${button('Cargar una lista', 'budget-list')}</p>`, name = b => s.brief(b.categoryId) ?? 'Categoría borrada', wrap = (b, body) => open ? html`<button type="button" data-do="budget" data-id="${b.categoryId}" aria-haspopup="dialog">${body}</button>` : html`<div>${body}</div>`;
  if (!budgets.length) return html`${empty(now ? 'Poned un límite mensual a las categorías que queráis vigilar. Cada una será un tarro que se vacía al gastar.' : 'Este mes no tiene presupuestos.')}${add}`;
  const jarOf = b => { const l = s.look(b.categoryId); return html`<span class="pic">${jar(82, 92, Math.max(0, b.left) / b.limit, l.color, l.icon, b.left < 0 ? 0 : b.wait / b.limit)}</span><span class="bn">${name(b)}</span><span>${b.left < 0 ? html`<b class="neg">${formatMoney(-b.left)} de más</b>` : b.left ? html`${now ? 'Quedan' : 'Sobraron'} ${money(b.left)}` : b.wait ? 'Falta pagarlo' : 'Completo'}</span><span class="dim">${euros(b.spent)} gastados de ${euros(b.limit)}</span>`; };
  const line = b => html`<span class="l"><span>${s.named(b.categoryId) ?? 'Categoría borrada'}</span>${b.left < 0 ? html`<b class="neg">${formatMoney(-b.left)} de más</b>` : html`<span class="dim">${euros(b.spent + b.wait)} de ${euros(b.limit)}</span>`}</span><span class="bar"><i style="width:${Math.min(1, Math.max(0, b.spent) / b.limit) * 100}%;background:${b.left < 0 ? 'var(--red)' : s.look(b.categoryId).color}"></i>${b.wait > 0 && b.left >= 0 && html`<i style="width:${b.wait / b.limit * 100}%;background:var(--coral)"></i>`}</span>`;
  const within = main.map(b => [b, s.tree.list('expense').filter(c => s.tree.parent(c.id) === b.categoryId).map(c => budgets.find(x => x.inside && x.categoryId === c.id)).filter(Boolean)]).filter(([, list]) => list.length);
  return html`<p class="total"><span>${left < 0 ? 'Gastado por encima de' : now ? 'Queda por gastar de' : 'Sobró de'} ${formatMoney(limit)}</span>${money(Math.abs(left), left < 0 ? 'neg' : '')}</p><p class="dim lead">${now ? html`Cada tarro empieza el mes lleno y se vacía al gastar. Lo más claro está <span class="tag wait">Pendiente</span> de pagar. Lo pagado con una reserva no cuenta aquí.` : 'Cada tarro muestra lo que sobró.'}</p>
    <ul class="buds">${main.map(b => html`<li>${wrap(b, jarOf(b))}</li>`)}</ul>${within.map(([b, list]) => html`<section class="after"><h2>${name(b)}</h2><ul class="flow sublimits">${list.map(x => html`<li>${wrap(x, line(x))}</li>`)}</ul></section>`)}${add}`;
}

const start = s => { const { data } = s.model, step = (done, yes, no, action) => html`<li class="${done ? 'done' : ''}">${done ? yes : no} ${!done && action}</li>`, has = s.accounts.length;
  return html`<h2>Para empezar</h2><ul class="steps">${step(has, 'Cuentas añadidas', 'Añade vuestras cuentas y sus saldos', button('Añadir cuenta', 'account', {}, 'btn main'))}${step(data.incomeRules.length, 'Ingresos fijos añadidos', 'Añade los sueldos y otros ingresos fijos', has > 0 && button('Añadir ingreso', 'rule', { kind: 'income' }))}${step(data.recurringExpenses.length, 'Gastos fijos añadidos', 'Añade el alquiler y otros gastos fijos', has > 0 && button('Añadir gasto', 'rule', { kind: 'expense' }))}${step(data.reserves.length, 'Reservas creadas', 'Crea un tarro para lo que se paga una vez al año', has > 0 && button('Crear reserva', 'reserve'))}</ul>`; };
const add = s => s.canEdit && html`<button type="button" class="btn main desk" data-do="add">Añadir movimiento</button>`;

export const PAGES = { inicio: homePage, movimientos: movementsPage, presupuestos: budgetsPage, inversiones: investmentsPage };
export const MONTH_VIEWS = {
  inicio: s => {
    if (!s.accounts.length) return html`${top('Inicio', 'Vuestro documento familiar está conectado')}${s.notices}${shelfOfJars()}<p class="empty first">Los tarros se llenarán con vuestro dinero. Empieza añadiendo la primera cuenta.</p><div class="sheet">${s.canEdit && start(s)}</div>`;
    const { data } = s.model, begun = data.incomeRules.length && data.recurringExpenses.length && data.reserves.length;
    return html`<div class="top desk"><h1>Inicio</h1><div class="acts">${add(s)}</div></div>${s.notices}${pending(s)}${monthBar(s.model.periods)}${pager(s.model.periods)}<section class="sheet">${!begun && s.canEdit && html`<div class="block">${start(s)}</div>`}${head('Evolución prevista del dinero total')}${s.chart}</section>`;
  },
  movimientos: s => html`${top('Movimientos', '', s.canEdit && html`<a class="btn" href="#importar">Importar</a>${add(s)}`)}${sides(s, 'movimientos')}${s.notices}${pending(s)}${monthBar(s.model.periods)}<div class="sheet"><div class="find"><input id="q" type="search" placeholder="Buscar por texto, categoría o importe" aria-label="Buscar movimientos" value="${s.query}"><div class="chips">${FILTERS.filter(([k]) => k !== 'viajes' || s.trips.list.length).map(([k, t]) => html`<button type="button" data-filter="${k}" aria-pressed="${s.filter === k}">${t}</button>`)}</div></div>${pager(s.model.periods)}</div>`,
  presupuestos: s => html`${top('Presupuestos')}${s.notices}${monthBar(s.model.periods)}<div class="sheet">${pager(s.model.periods)}</div>`
};
