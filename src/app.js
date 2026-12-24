// Punto de entrada: une sesión, datos y pantallas.
import * as auth from './auth/google.js';
import { googleApi } from './data/google-api.js';
import { SheetsProvider, whoAmI } from './data/sheets.js';
import { AccessError, AppError, NetworkError, SessionError } from './data/errors.js';
import { formatMoney, parseMoney } from './domain/money.js';
import { today } from './domain/dates.js';
import { buildModel, readData } from './domain/model.js';
import { closePeriod, damagedClosures } from './usecases/closing.js';
import { deleteMovement, skipOccurrence } from './usecases/movements.js';
import { contributeAll, undoReserveMovement } from './usecases/reserves.js';
import { endRule, saveBudget } from './usecases/planning.js';
import { $, html, render } from './ui/html.js';
import { icon } from './ui/drawings.js';
import { isDark, setMode } from './ui/theme.js';
import { pour, still } from './ui/water.js';
import { go, mount, pagerIndex, repaint, setPagerIndex } from './ui/pager.js';
import { drawChart } from './ui/chart.js';
import { PAGES, freeLevel } from './ui/month.js';
import { FORMS, categoryChoices, periodChoices } from './ui/forms.js';
import { VIEWS, gate, link, navigation, reauth, tabs } from './ui/views.js';
import { screen } from './ui/screen.js';

// Otra web no puede incrustar la app en un marco para engañar a quien la usa.
if (self !== top) { document.body.textContent = 'Abre la app directamente en su dirección.'; throw new Error('Incrustada'); }

const DOC = 'finanzas.documento';
const remembered = { get: () => { try { return localStorage.getItem(DOC); } catch { return null; } }, set: id => { try { if (id) localStorage.setItem(DOC, id); else localStorage.removeItem(DOC); } catch { /* sin almacenamiento */ } } };
const call = googleApi({ getToken: auth.getToken, dropToken: auth.signOut });
const state = { ready: false, busy: '', error: '', user: null, data: null, invited: null, loadedAt: 0 };
const fresh = () => ({ open: '', filter: 'todos', query: '', extra: null, report: null, lastAccount: null, tampered: [] });
let toastTimer, view = 'inicio', s = null, memory = fresh(), form = null, stale = false, checked = null;

const say = t => { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 5000); };
const explain = e => e instanceof AppError ? e.message : 'Algo no ha funcionado. Recarga la página e inténtalo de nuevo.';

function readInvite() { const m = /^#doc=([\w-]{10,100})$/.exec(location.hash); if (m) { state.invited = m[1]; history.replaceState(null, '', location.pathname); } }

/** Datos de pantalla recién calculados, conservando el mes que se está mirando. */
function prepare() {
  const seen = s?.model.periods[pagerIndex()], last = !seen || pagerIndex() === s.model.current;
  s = screen({ provider: state.data, user: state.user, model: buildModel(readData(state.data), today()), memory });
  const i = last ? -1 : s.model.periods.findIndex(p => p.from <= seen.from && p.to >= seen.from); setPagerIndex(i < 0 ? s.model.current : i);
  // Las huellas de los cierres se comprueban aparte porque el cálculo es asíncrono.
  if (checked !== state.data.state.PeriodClosures) { checked = state.data.state.PeriodClosures; damagedClosures(s.model).then(list => { const was = memory.tampered.length; memory.tampered = list; if (list.length !== was && s) draw(); }); }
}
function draw(focus) {
  const main = $('#main'), inside = Boolean(state.data); view = Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
  document.body.classList.toggle('outside', !inside);
  if (!inside) { s = null; render(main, state.user ? link(state) : gate(state)); }
  else {
    prepare(); main.dataset.v = view; render(main, VIEWS[view](s)); render($('#nav'), navigation(view)); render($('#tabs'), tabs(view, s.canEdit));
    mount(i => PAGES[view](s, i)); paintChart();
  }
  still(); if (focus) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
const paintChart = () => { const c = $('svg.chart'); if (c && s) drawChart(c, s.points()); };
function paintTheme() { const b = $('#mode'), t = isDark() ? 'Modo claro' : 'Modo oscuro'; render(b, html`${icon(isDark() ? 'sun' : 'moon')}<span>${t}</span>`); b.setAttribute('aria-label', t); }

/** Pide volver a entrar sin cerrar el formulario que haya debajo. */
function renew() {
  const d = $('#auth'); render(d, reauth(state.user.email)); d.showModal();
  return new Promise((ok, ko) => {
    const done = f => { d.onclick = d.oncancel = null; d.close(); f(); }, no = () => done(() => ko(new SessionError('No se ha guardado: la sesión ha caducado.')));
    d.oncancel = e => { e.preventDefault(); no(); };
    d.onclick = async e => {
      const a = e.target.closest('[data-auth]')?.dataset.auth; if (a === 'no') no(); if (a !== 'go') return;
      try { await auth.signIn({ email: state.user.email }); if ((await whoAmI(call)).email !== state.user.email) { auth.signOut(); throw new AppError(`Elige la misma cuenta: ${state.user.email}.`); } done(ok); } catch (err) { $('#auth-error').textContent = explain(err); }
    };
  });
}
/** Ejecuta algo que habla con Google; si la sesión caducó, la renueva y lo repite una vez. */
async function withSession(fn) { if (auth.getToken()) try { return await fn(); } catch (e) { if (!(e instanceof SessionError)) throw e; } await renew(); return fn(); }

async function openDocument(id) {
  const p = new SheetsProvider({ call, documentId: id, author: state.user.email }); await p.open(state.user); enter(p);
}
function enter(p) { state.data = p; state.invited = null; state.loadedAt = Date.now(); remembered.set(p.documentId); memory = fresh(); s = null; stale = false; }
function leave() { auth.signOut(); Object.assign(state, { user: null, data: null, error: '', busy: '' }); s = null; memory = fresh(); form = null; document.querySelectorAll('dialog[open]').forEach(d => { d.close(); render(d, ''); }); history.replaceState(null, '', location.pathname); draw(true); }

async function enterWithGoogle(choose) {
  state.error = '';
  // La ventana de Google se abre dentro del toque, antes de cualquier espera.
  const opened = auth.signIn({ choose }); state.busy = 'Entrando…'; draw();
  await opened; state.user = await whoAmI(call);
  const id = state.invited || remembered.get();
  if (id) try { await openDocument(id); } catch (e) { if (!(e instanceof AccessError)) throw e; if (!state.invited) state.error = 'Esta cuenta no puede abrir el documento que recuerda este dispositivo. Si te lo han compartido, elígelo de nuevo.'; }
}

const ACTIONS = {
  in: () => step(() => enterWithGoogle(false)), other: () => step(() => enterWithGoogle(true)),
  create: () => step(async () => enter(await SheetsProvider.create({ call, user: state.user })), 'Creando el documento…'),
  pick: () => step(async () => { const id = await auth.pickDocument(state.invited); if (id) { state.busy = 'Abriendo el documento…'; draw(); await openDocument(id); } }, 'Esperando a Google…'),
  noinvite: () => { state.invited = null; draw(); },
  out: leave, revoke: async () => { if (!auth.getToken()) await renew(); await auth.revoke(); remembered.set(null); leave(); say('Permiso retirado. El documento sigue en Google Drive.'); },
  change: () => { state.data = null; remembered.set(null); history.replaceState(null, '', location.pathname); draw(true); },
  refresh: async () => { await withSession(() => state.data.load()); state.loadedAt = Date.now(); stale = false; keepScroll(); say('Datos actualizados'); },
  invite: async () => { const url = `${location.origin}${location.pathname}#doc=${state.data.documentId}`; try { await navigator.clipboard.writeText(url); say('Enlace copiado'); } catch { prompt('Copia este enlace:', url); } },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state.data.exportAll(), null, 1)], { type: 'application/json' })); a.download = `finanzas-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); },
  resolve: b => act(() => state.data.resolve(b.dataset.table, b.dataset.id, b.dataset.commit), 'Resuelto'),
  add: b => {
    if (!s.accounts.some(a => a.status === 'active')) { openForm('account', {}); return say('Añade primero una cuenta.'); }
    openForm('movement', { planned: b.dataset.kind === 'planned' }); if (b.dataset.kind === 'transfer') { $('[name=type][value=transfer]').checked = true; fit(); }
  },
  movement: b => { const t = s.find(b.dataset.id); if (t) openForm('movement', { t, virtual: Boolean(t.virtual) }); },
  skip: b => { const t = s.find(b.dataset.id); return confirm(`¿Quitar «${t.description}» de lo previsto esta vez?`) && change(() => skipOccurrence(t), 'Quitado de lo previsto'); },
  'delete-movement': b => { const t = s.find(b.dataset.id); return confirm(t.type === 'transfer' ? '¿Borrar la transferencia en las dos cuentas?' : `¿Borrar «${t.description}»?`) && change(() => deleteMovement(s.model, t.id), 'Movimiento borrado', true); },
  account: b => openForm('account', { a: state.data.get('Accounts', b.dataset.id) }),
  balance: b => openForm('balance', { a: s.model.accounts.find(a => a.id === b.dataset.id) }),
  'delete-account': b => erase('Accounts', b.dataset.id, 'Cuenta borrada'),
  rule: b => openForm('rule', { kind: b.dataset.kind, rule: state.data.get(b.dataset.kind === 'income' ? 'IncomeRules' : 'RecurringExpenses', b.dataset.id) }),
  'end-rule': b => confirm('¿Dejar de repetirlo? Lo ya anotado se conserva.') && change(() => endRule(s.model, b.dataset.kind, b.dataset.id), 'Ya no se repetirá'),
  budget: b => { const index = pagerIndex(), id = b.dataset.id; openForm('budget', { categoryId: id, index, amount: id ? s.model.result(index).budgets.find(x => x.categoryId === id).limit : null }); },
  'delete-budget': b => { const { index } = form.data, own = s.model.data.budgets.some(x => x.categoryId === b.dataset.id && x.periodId && x.periodId === s.model.periods[index].row?.id); return change(() => saveBudget(s.model, { categoryId: b.dataset.id, amount: null, onlyIndex: own ? index : null }), 'Presupuesto quitado'); },
  reserve: b => openForm('reserve', { reserve: state.data.get('Reserves', b.dataset.id) }),
  'reserve-move': b => openForm('reserve-move', { reserve: state.data.get('Reserves', b.dataset.id) }),
  'contribute-all': () => change(() => contributeAll(s.model), 'Dinero apartado'),
  'undo-reserve': b => change(() => undoReserveMovement(s.model, b.dataset.id), 'Apunte deshecho'),
  'use-savings': () => openForm('use-savings', {}),
  category: b => openForm('category', { category: state.data.get('Categories', b.dataset.id) }), 'delete-category': b => erase('Categories', b.dataset.id, 'Categoría borrada'),
  'period-type': () => openForm('period-type', {}), period: b => openForm('period', { period: state.data.get('FinancialPeriods', b.dataset.id) }), 'delete-period': b => erase('FinancialPeriods', b.dataset.id, 'Periodo borrado'),
  'close-period': () => openForm('close-period', {}), reopen: b => openForm('reopen', { index: +b.dataset.id }),
  nosim: () => { memory.extra = null; keepScroll(); },
  close: () => $('#dlg').close()
};
/** Paso de entrada: muestra espera y error en la propia pantalla. */
async function step(fn, busy) { state.error = ''; if (busy) { state.busy = busy; draw(); } try { await fn(); state.busy = ''; draw(true); } catch (e) { state.busy = ''; if (e instanceof SessionError) state.user = null; state.error = explain(e); draw(); } }
const keepScroll = () => { const y = scrollY; draw(); scrollTo(0, y); };

function openForm(name, data) { form = { name, data, draft: FORMS[name].draft(s, data), sent: null }; const d = $('#dlg'); render(d, FORMS[name].open(s, data)); if (!d.open) d.showModal(); d.scrollTop = 0; fit(); }
/** Muestra solo los campos que corresponden a lo elegido. */
function fit() { const f = $('#form'); if (!f) return; const now = new FormData(f), k = now.get('way') ?? now.get('type'); f.querySelectorAll('[data-for]').forEach(x => { x.hidden = !x.dataset.for.split(' ').includes(k); }); }
const fill = (select, list) => { const old = select.value; render(select, list.map(([k, t]) => html`<option value="${k}">${t}</option>`)); select.value = list.some(([k]) => k === old) ? old : list[0][0]; };

/** Guarda, vuelve a dibujar y avisa. Tras un fallo de red, primero relee por si el cambio sí llegó. */
async function store(fn, message, moved) {
  const before = freeLevel(s.model.result(s.model.current));
  await withSession(async () => { if (stale) { await state.data.load(); stale = false; prepare(); } try { await fn(); } catch (e) { if (e instanceof NetworkError) stale = true; throw e; } });
  $('#dlg').close(); keepScroll();
  const r = s.model.result(s.model.current), at = view === 'inicio' && pagerIndex() === s.model.current; if (moved && at) pour(before, freeLevel(r));
  say(moved ? `${message}. Disponible hoy: ${formatMoney(r.available)}` : message);
}
async function busy(fn) {
  const box = $('#dlg').open ? $('#dlg') : $('#main'), buttons = [...box.querySelectorAll('button:not(:disabled)')], error = $('#dlg').open && $('#form-error'); buttons.forEach(b => { b.disabled = true; }); if (error) error.textContent = '';
  try { await fn(); } catch (e) { if (error) error.textContent = explain(e); else say(explain(e)); if (state.data) keepScroll(); } finally { buttons.forEach(b => { b.disabled = false; }); }
}
const act = (fn, message, moved) => busy(() => store(fn, message, moved));
const change = (changes, message, moved) => act(() => state.data.commit(changes()), message, moved);
const erase = (table, id, message) => { const x = state.data.get(table, id); return confirm(`¿Borrar «${x.name}»?`) && change(() => [{ table, op: 'delete', record: x }], message); };

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mode') return setMode(isDark() ? 'light' : 'dark');
  if (b.dataset.modo !== undefined) { setMode(b.dataset.modo); return keepScroll(); }
  if (b.dataset.go) return go(+b.dataset.go);
  if (b.dataset.layer) { const k = b.dataset.layer; memory.open = memory.open === k ? '' : k; repaint(); return $(`.page:not([inert]) [data-layer="${k}"]`).focus({ preventScroll: true }); }
  if (b.dataset.filter) { memory.filter = b.dataset.filter; document.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', x === b)); return repaint(); }
  const action = Object.hasOwn(ACTIONS, b.dataset.do ?? '') && ACTIONS[b.dataset.do]; if (!action) return;
  try { await action(b); } catch (err) { say(explain(err)); if (state.data) keepScroll(); }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { memory.query = e.target.value; repaint(); } });
document.addEventListener('change', e => {
  const t = e.target, f = t.form; if (t.id === 'report') { memory.report = +t.value; return keepScroll(); } if (f?.id !== 'form') return;
  fit(); if (form.name !== 'movement') return;
  if (t.name === 'type' && t.value !== 'transfer') fill(f.elements.categoryId, categoryChoices(s, t.value));
  if (t.name === 'date' && t.value) { fill(f.elements.period, periodChoices(s, t.value)); if (t.value > s.model.today) f.elements.posted.checked = false; }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const fields = new FormData(e.target);
  if (e.target.id === 'simulate') { const amount = parseMoney(fields.get('amount')); if (!(amount > 0)) { $('[role=alert]', e.target).textContent = 'Escribe un importe mayor que cero, por ejemplo 1500.'; return; } memory.extra = { amount, month: fields.get('month') }; return keepScroll(); }
  if (e.target.id !== 'form') return;
  busy(async () => {
    // Repetir el mismo envío reutiliza los mismos identificadores, así que nunca duplica.
    const key = JSON.stringify([...fields]), out = form.sent?.key === key ? form.sent.out : FORMS[form.name].save(s, fields, form.draft); form.sent = { key, out };
    if (out.account) memory.lastAccount = out.account;
    const p = out.close !== undefined && s.model.periods[out.close].from;
    await store(() => p ? s.model.periods.find(x => x.from === p).closed || closePeriod(state.data, s.model, out.close) : state.data.commit(out.changes), out.message, out.pour);
    if (p) memory.report = null;
  });
});
addEventListener('hashchange', () => { readInvite(); if (state.invited && state.data) state.data = null; draw(true); });
addEventListener('themechange', paintTheme); new ResizeObserver(paintChart).observe($('#main'));
// Al volver a la app, trae los cambios de la otra persona si no hay nada a medias.
document.addEventListener('visibilitychange', async () => { if (document.hidden || !state.data || !auth.getToken() || $('dialog[open]') || Date.now() - state.loadedAt < 60000) return; state.loadedAt = Date.now(); try { await state.data.load(); if (!$('dialog[open]')) keepScroll(); } catch { /* se reintentará al actualizar o guardar */ } });

readInvite(); paintTheme(); draw();
const start = async () => { try { await auth.prepare(); state.ready = true; state.error = ''; } catch (e) { state.error = explain(e); } draw(); };
start(); addEventListener('online', () => { if (!state.ready) start(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
