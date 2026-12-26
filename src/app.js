// Punto de entrada: une sesión, datos y pantallas.
import * as auth from './auth/google.js';
import { googleApi } from './data/google-api.js';
import { SheetsProvider, whoAmI } from './data/sheets.js';
import { AccessError, AppError, NetworkError, SessionError } from './data/errors.js';
import { ifUnseen, view as viewOf } from './data/unseen.js';
import { eraseCopy, keeps, readCopy, setKeeps, writeCopy } from './data/device.js';
import { formatMoney, moneyInput, parseMoney } from './domain/money.js';
import { asOf, formatDate, today } from './domain/dates.js';
import { buildModel, readData } from './domain/model.js';
import { closePeriod, damagedClosures } from './usecases/closing.js';
import { deleteMovement, skipOccurrence } from './usecases/movements.js';
import { splitTransfer, undoSettled } from './usecases/transfers.js';
import { bringBack } from './usecases/aside.js';
import { contributeAll, undoReserveMovement } from './usecases/reserves.js';
import { endRule, saveBudget } from './usecases/planning.js';
import { noFirstSalary } from './usecases/first-salary.js';
import { deleteCategory, joinCategories, removal, sameName, saveCategory } from './usecases/categories.js';
import { $, html, render } from './ui/html.js';
import { splitIcon } from './domain/icons.js';
import { button } from './ui/common.js';
import { icon } from './ui/drawings.js';
import { isDark, setMode } from './ui/theme.js';
import { pour, still } from './ui/water.js';
import { go, mount, pagerIndex, repaint, setPagerIndex } from './ui/pager.js';
import { drawChart } from './ui/chart.js';
import { PAGES, freeLevel } from './ui/month.js';
import { accountMoves, TOGETHER } from './ui/accounts.js';
import { freshWithin } from './ui/find.js';
import { accountsFor, FORMS, fill, hints, iconChoices, movementText, otherHint, ownPeriod, periodChoices, periodHint, reviewTotals, usual } from './ui/forms.js';
import { pickCategory, setCategory } from './ui/picker.js';
import { addPiece, fitPieces, pieceCategory, removePiece, setPiece } from './ui/split.js';
import { findGroup, freshSorting, groupOptions, pickedGroups } from './ui/sorting.js';
import { assign } from './usecases/sorting.js';
import { newId } from './data/schema.js';
import { VIEWS, gate, link, navigation, reauth, tabs } from './ui/views.js';
import { screen } from './ui/screen.js';
import { monthIn, DUE_FORMS, dueTitle } from './ui/dues.js';
import { nextQuestion, OWN_FORMS, ownStart } from './ui/own.js';
import { fitTrip, TRIP_FORMS } from './ui/trips.js';
import { removeTrip } from './usecases/trips.js';
import { markPaid, pinNew, removeDue, unmarkPaid } from './usecases/dues.js';
import { settle } from './ui/swipe.js';
import { shift } from './ui/reorder.js';
import { onPull } from './ui/pull.js';
import { choose, chooseAccount, chooseInvestment, columnsFrom, notMoved, profileOf, rowOptions, savedFormats, startImport } from './ui/import.js';
import { known, openAccount, pairOptions, pickPair, startReview, toPairs } from './ui/gathered.js';
import { addItem, keepCopy, pdfItem, pdfPlace, readItem, setItem, startArchive, states } from './ui/statements.js';
import { DriveFiles, FolderError } from './data/drive-files.js';
import { FOLDER, savedStatements } from './domain/statements.js';
import { readFile, useColumns } from './import/read.js';
import { notedDone } from './usecases/noted.js';
import { MARK } from './usecases/online.js';
import { forgetStatement, keepStatement } from './usecases/statements.js';
import { rememberGathered } from './usecases/gathered.js';
import { importChanges, undoImport } from './usecases/importing.js';
import { chosenBy, guess, sayable } from './import/classify.js';
import { scanReceipt } from './ui/scan.js';
import { listen } from './ui/voice.js';
import { discard, take, waiting } from './ui/inbox.js';
import { readSpoken } from './import/spoken.js';
import { periodOf } from './domain/periods.js';
import { closeNote, NOTE, openNote } from './ui/note.js';
import { MAILBOX_FORMS } from './ui/mailbox.js';
import { ask, savedMailbox, saveMailbox } from './note/mailbox.js';
import { makeScript, secret } from './note/script.js';
import { newest, registerNotes } from './usecases/notes.js';

// Otra web no puede incrustar la app en un marco para engañar a quien la usa.
if (self !== top) { document.body.textContent = 'Abre la app directamente en su dirección.'; throw new Error('Incrustada'); }

/** Un dato que recuerda este dispositivo. */
const slot = key => ({ get: () => { try { return localStorage.getItem(key); } catch { return null; } }, set: x => { try { if (x) localStorage.setItem(key, x); else localStorage.removeItem(key); } catch { /* sin almacenamiento */ } } });
// account es el correo con el que se entró: Google lo usa para no volver a preguntar la cuenta. No da acceso a nada.
const remembered = slot('finanzas.documento'), account = slot('finanzas.cuenta');
Object.assign(FORMS, DUE_FORMS, MAILBOX_FORMS, OWN_FORMS, TRIP_FORMS);
const call = googleApi({ getToken: auth.getToken, dropToken: auth.signOut });
const drive = new DriveFiles(call);
const state = { ready: false, busy: '', error: '', user: null, data: null, invited: null, loadedAt: 0, shared: [] };
const fresh = () => ({ open: '', filter: 'todos', query: '', extra: null, report: null, lastAccount: null, accountId: '', months: 4, within: freshWithin(), tampered: [], imp: null, busyFile: '', fileError: '', unread: null, arch: null, folder: null, sort: freshSorting(), folds: new Set(), queue: [], arrived: 0, stuck: [], mail: null, own: new Map(), square: null });
let toastTimer, view = 'inicio', s = null, memory = fresh(), form = null, stale = false, checked = null, voice = null, gathering = false, later = false; const box = globalThis.NoteBox, who = newId();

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
/** Al pulsar «Anotar» con la app abierta no se pierde la sesión: solo se cambia de pantalla. */
function noting() {
  const on = location.hash === NOTE; if (on && $('dialog[open]')) { history.replaceState(null, '', `#${view}`); say('Termina o cierra esto y vuelve a pulsar «Anotar».'); return false; }
  document.body.classList.toggle('noting', on); if (!on) closeNote(); else { $('#toast').textContent = ''; document.body.classList.add('outside'); openNote({ leave: () => { if (location.hash === NOTE) history.replaceState(null, '', location.pathname); draw(true); collect(); } }); } return on;
}
function draw(focus) {
  if (noting()) return;
  const main = $('#main'), inside = Boolean(state.data), [name, id = ''] = location.hash.slice(1).split('/'); view = Object.hasOwn(VIEWS, name) ? name : 'inicio';
  document.body.classList.toggle('outside', !inside);
  if (!inside) { s = null; render(main, state.user ? link(state) : gate({ ...state, account: account.get(), keeps: keeps() })); }
  else {
    prepare(); if (id !== memory.accountId) Object.assign(memory, { accountId: id, months: 4, within: freshWithin() });
    // Una cuenta se abre en #cuenta/<id>. Si ya no existe, se vuelve a la lista.
    const account = s.accounts.find(a => a.id === id); const together = id === TOGETHER && s.accounts.some(a => a.status === 'active'); if (view === 'cuenta' && !account && !together) { view = 'cuentas'; history.replaceState(null, '', '#cuentas'); }
    const section = view !== 'cuenta' ? view : account?.type === 'investment' ? 'inversiones' : 'cuentas';
    main.dataset.v = view; render(main, VIEWS[view](s)); render($('#nav'), navigation(section, s)); render($('#tabs'), tabs(section, s.canEdit));
    mount(i => PAGES[view](s, i)); settle(); paintChart(); if (view === 'extractos') audience(); if (view === 'configuracion') askMailbox();
  }
  paintAge(); still(); if (focus) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
/** Mientras se ve la copia del dispositivo, el botón de actualizar dice de cuándo es. */
function paintAge() { const p = state.data, old = p && !p.opened, b = $('#refresh'), t = old ? asOf(p.loadedAt) : ''; $('span', b).textContent = t && `Datos ${t}`; b.classList.toggle('old', Boolean(old)); b.setAttribute('aria-label', old ? `Actualizar. Se ven los datos ${t}` : 'Actualizar datos'); }
const paintChart = () => { const c = $('svg.chart'); if (c && s) drawChart(c, s.points()); };
function paintTheme() { const b = $('#mode'), t = isDark() ? 'Modo claro' : 'Modo oscuro'; render(b, html`${icon(isDark() ? 'sun' : 'moon')}<span>${t}</span>`); b.setAttribute('aria-label', t); }

/** Pide permiso a Google sin cerrar el formulario que haya debajo. Si viene de un toque, su ventana se abre ya; si no, el navegador la bloquearía y hace falta otro toque. */
async function renew() {
  const { email } = state.user; let problem = '';
  const again = async () => { if (!state.ready) { await auth.prepare(); state.ready = true; } await auth.signIn({ email }); if ((await whoAmI(call)).email !== email) { auth.signOut(); throw new AppError(`Elige la misma cuenta: ${email}.`); } later = true; };
  if (navigator.userActivation?.isActive) try { return await again(); } catch (e) { problem = explain(e); }
  const d = $('#auth'); render(d, reauth(email, problem)); d.showModal();
  return new Promise((ok, ko) => {
    const done = f => { d.onclick = d.oncancel = null; d.close(); f(); }, no = () => done(() => ko(new SessionError('No se ha guardado ni actualizado: falta el permiso de Google.')));
    d.oncancel = e => { e.preventDefault(); no(); };
    d.onclick = async e => {
      const a = e.target.closest('[data-auth]')?.dataset.auth; if (a === 'no') no(); if (a !== 'go') return;
      try { await again(); done(ok); } catch (err) { $('#auth-error').textContent = explain(err); }
    };
  });
}
/** Ejecuta algo que habla con Google; si la sesión caducó, la renueva y lo repite una vez. */
async function withSession(fn) { if (auth.getToken()) try { return await fn(); } catch (e) { if (!(e instanceof SessionError)) throw e; } await renew(); return fn(); }

/** Guarda en el dispositivo lo que se acaba de leer, si es el documento que se está usando. */
const keep = p => { if (state.data === p && keeps()) writeCopy({ ...p.snapshot(), user: state.user }); };
/** Trae lo que hay ahora en el documento. Si Google ya no deja leerlo, tampoco se queda la copia. */
async function reload() { try { await state.data.refresh(state.user); stale = false; state.loadedAt = Date.now(); } catch (e) { if (e instanceof AccessError) await eraseCopy(); throw e; } }
/** Lo que hay en pantalla puede estar atrasado: antes de cambiar algo se relee. */
async function catchUp() { if (stale) { await reload(); prepare(); } }

async function openDocument(id) {
  const p = new SheetsProvider({ call, documentId: id, author: state.user.email, onLoad: keep }); await p.open(state.user); enter(p); keep(p); account.set(state.user.email);
}
function enter(p) { state.data = p; state.invited = null; state.loadedAt = p.loadedAt; remembered.set(p.documentId); memory = fresh(); s = null; stale = !p.opened; }
/** Abre lo guardado en este dispositivo, sin pasar por Google. */
async function openKept() {
  if (state.invited || !keeps() || !remembered.get()) return; const kept = await readCopy(); if (kept?.documentId !== remembered.get() || !kept.user?.email) return;
  const p = SheetsProvider.restore(kept, { call, author: kept.user.email, onLoad: keep }); if (p) { state.user = kept.user; enter(p); }
}
function leave() { auth.signOut(); eraseCopy(); account.set(null); discard(); Object.assign(state, { user: null, data: null, error: '', busy: '', shared: [] }); s = null; memory = fresh(); form = null; document.querySelectorAll('dialog[open]').forEach(d => { d.close(); render(d, ''); }); history.replaceState(null, '', location.pathname); draw(true); }

/** Sin documento y sin permiso de Google no se puede elegir otro: se empieza por entrar. */
function forgetUser() { if (!auth.getToken()) state.user = null; }
async function enterWithGoogle(choose) {
  state.error = '';
  // La ventana de Google se abre dentro del toque, antes de cualquier espera.
  const opened = auth.signIn({ choose, email: choose ? null : account.get() }); state.busy = 'Entrando…'; draw();
  await opened; state.user = await whoAmI(call);
  const id = state.invited || remembered.get();
  if (id) try { await openDocument(id); } catch (e) { if (!(e instanceof AccessError)) throw e; if (!state.invited) state.error = 'Esta cuenta no puede abrir el documento que recuerda este dispositivo. Si te lo han compartido, elígelo de nuevo.'; }
}

const ACTIONS = {
  in: () => step(() => enterWithGoogle(false)), other: () => step(() => enterWithGoogle(true)),
  create: () => step(async () => { const p = await SheetsProvider.create({ call, user: state.user, onLoad: keep }); enter(p); keep(p); account.set(state.user.email); }, 'Creando el documento…'),
  pick: () => step(async () => { const id = await auth.pickDocument(state.invited); if (id) { state.busy = 'Abriendo el documento…'; draw(); await openDocument(id); } }, 'Esperando a Google…'),
  noinvite: () => { state.invited = null; draw(); },
  out: leave, revoke: async () => { if (!auth.getToken()) await renew(); await auth.revoke(); remembered.set(null); leave(); say('Permiso retirado. El documento sigue en Google Drive.'); },
  change: () => { state.data = null; eraseCopy(); forgetUser(); remembered.set(null); history.replaceState(null, '', location.pathname); draw(true); },
  'copy-off': async () => { if (!confirm('¿Borrar la copia de este dispositivo? Cada vez que abras la app habrá que entrar con Google.')) return; setKeeps(false); await eraseCopy(); say('Copia borrada'); keepScroll(); },
  'copy-on': () => { setKeeps(true); keep(state.data); say('Este dispositivo guardará una copia'); keepScroll(); },
  refresh: async () => { await withSession(reload); keepScroll(); say('Datos actualizados'); collect(); navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}); },
  invite: async () => { const url = `${location.origin}${location.pathname}#doc=${state.data.documentId}`; try { await navigator.clipboard.writeText(url); say('Enlace copiado'); } catch { prompt('Copia este enlace:', url); } },
  export: async () => { if (stale) await withSession(catchUp); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state.data.exportAll(), null, 1)], { type: 'application/json' })); a.download = `finanzas-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); },
  resolve: b => act(() => state.data.resolve(b.dataset.table, b.dataset.id, b.dataset.commit), 'Resuelto'),
  add: b => {
    if (!s.accounts.some(a => a.status === 'active')) { openForm('account', {}); return say('Añade primero una cuenta.'); }
    openForm('movement', { planned: b.dataset.kind === 'planned' }); if (b.dataset.kind === 'transfer') { $('[name=type][value=transfer]').checked = true; fit(); }
  },
  movement: b => { const t = s.find(b.dataset.id); if (t && s.offOf(t)) openForm('movement-off', { kept: t }); else if (t) openForm('movement', { t, virtual: Boolean(t.virtual) }); },
  skip: b => { const t = s.find(b.dataset.id); return confirm(`¿Quitar «${t.description}» de lo previsto esta vez?`) && change(() => skipOccurrence(t), 'Quitado de lo previsto'); },
  // Solo lo que se estaba viendo: al releer pueden llegar anotaciones nuevas.
  'noted-ok': () => { const seen = s.noted.map(x => x.t.id); return change(() => notedDone(s.model, seen), 'Repasado'); },
  'delete-movement': b => { const t = s.find(b.dataset.id); return confirm(t.type === 'transfer' ? '¿Borrar la transferencia en las dos cuentas?' : `¿Borrar «${t.description}»?`) && change(() => deleteMovement(s.model, t.id), 'Movimiento borrado', true); },
  // Al empezar se vuelve a preguntar lo que se dejó para después.
  'own-pairs': () => { for (const [k, a] of memory.own) if (a.what === 'later') memory.own.delete(k); openForm(nextQuestion(s) || ownStart(s) === 'own-pairs' ? ownStart(s) : 'own-sum', {}); }, 'own-ask': () => askOwn(), 'own-sum': () => openForm('own-sum', {}),
  'own-answer': b => { const q = nextQuestion(s); if (!q) return askOwn(); const what = b.dataset.id, boxes = [...document.querySelectorAll('#dlg [name=one]')], ids = boxes.length && !['no', 'later'].includes(what) ? boxes.filter(x => x.checked).map(x => x.value) : null; if (ids && !ids.length) return say('Marca al menos un movimiento.'); memory.own.set(q.key, { what, ids }); askOwn(); },
  'own-back': () => { memory.own.delete([...memory.own.keys()].at(-1)); askOwn(); },
  'own-undo': () => confirm('¿Deshacer lo último? Esos movimientos volverán a estar como antes.') && change(() => undoSettled(state.data, s.model), 'Deshecho', true),
  'square-list': () => openForm('square-list', {}), square: b => openForm('square', { a: s.model.accounts.find(a => a.id === b.dataset.id) }),
  drift: b => openForm('drift', { id: b.dataset.id }),
   misplaced: () => openForm('misplaced', {}),
  'split-transfer': b => { const t = s.find(b.dataset.id); return confirm(t.type === 'transfer' ? '¿Separarlos? Cada uno volverá a contar en su cuenta, con la categoría que tenía. Si la app añadió uno para completar la pareja, se borrará.' : '¿Volver a contarlo como ingreso o gasto?') && change(() => splitTransfer(state.data, s.model, t), 'Movimientos separados', true); },
  account: b => openForm('account', { a: state.data.get('Accounts', b.dataset.id) }),
  'account-menu': b => openForm('account-menu', { a: state.data.get('Accounts', b.dataset.id) }),
  reinvest: b => openForm('reinvest', { id: b.dataset.id }),
  'set-aside': b => openForm('set-aside', { id: b.dataset.id }),
  'bring-back': b => { const { id } = b.dataset; return confirm(`¿Volver a activar «${s.accounts.find(a => a.id === id).name}»? Su saldo y sus movimientos volverán a contar, también en los meses pasados.`) && change(() => bringBack(s.model, id), 'Cuenta activada', true); },
  'order-accounts': () => openForm('order-accounts', {}),
  'move-row': b => { const li = b.closest('li'), up = b.dataset.id === 'up', name = li.querySelector('.what').textContent; if (!shift(li, up)) return; if (!(up ? li.previousElementSibling : li.nextElementSibling)) li.querySelector(`[data-id=${up ? 'down' : 'up'}]`).focus(); $('#order-said').textContent = (`${name}, en el puesto ${[...li.parentElement.children].indexOf(li) + 1}`); },
  balance: b => openForm('balance', { a: s.model.accounts.find(a => a.id === b.dataset.id) }),
  'delete-account': b => erase('Accounts', b.dataset.id, 'Cuenta borrada'),
  rule: b => openForm('rule', { kind: b.dataset.kind, rule: state.data.get(b.dataset.kind === 'income' ? 'IncomeRules' : 'RecurringExpenses', b.dataset.id) }),
  'end-rule': b => confirm('¿Dejar de repetirlo? Lo ya anotado se conserva.') && change(() => endRule(s.model, b.dataset.kind, b.dataset.id), 'Ya no se repetirá'),
  'month-moves': b => openForm('month-moves', { key: b.dataset.kind, id: b.dataset.id || null, index: pagerIndex() }),
  'spend-moves': b => openForm('month-moves', { key: b.dataset.kind || 'category', id: b.dataset.id || null, index: s.report ?? s.model.current }),
  'new-jar': () => openForm('new-jar', {}),
  budget: b => { const index = pagerIndex(), id = b.dataset.id; openForm('budget', { categoryId: id, index, amount: id ? s.model.result(index).budgets.find(x => x.categoryId === id).limit : null }); },
  'delete-budget': b => { const { index } = form.data, own = s.model.data.budgets.some(x => x.categoryId === b.dataset.id && x.periodId && x.periodId === s.model.periods[index].row?.id); return change(() => saveBudget(s.model, { categoryId: b.dataset.id, amount: null, onlyIndex: own ? index : null }), 'Presupuesto quitado'); },
  reserve: b => openForm('reserve', { reserve: state.data.get('Reserves', b.dataset.id) }),
  'reserve-move': b => openForm('reserve-move', { reserve: state.data.get('Reserves', b.dataset.id) }),
  'contribute-all': () => change(() => contributeAll(s.model), 'Dinero apartado'),
  'undo-reserve': b => change(() => undoReserveMovement(s.model, b.dataset.id), 'Apunte deshecho'),
  'use-savings': () => openForm('use-savings', {}),
  category: b => openForm('category', { category: s.category(b.dataset.id) }), icons: () => openForm('icons', {}), 'new-sub': b => openForm('category', { parentId: b.dataset.id }),
  'delete-category': b => { const { name } = s.category(b.dataset.id), { count, parent } = removal(s.model, b.dataset.id), moved = parent && count ? ` ${count === 1 ? 'Su movimiento pasará' : `Sus ${count} movimientos pasarán`} a «${parent.name}».` : ''; return confirm(`¿Borrar «${name}»?${moved}`) && change(() => deleteCategory(s.model, b.dataset.id), parent ? 'Subcategoría borrada' : 'Categoría borrada'); },
  'join-category': b => { const from = form.data.category, to = b.dataset.id; return confirm(`¿Unir «${s.label(from.id)}» con «${s.label(to)}»? Sus movimientos, límites y subcategorías pasarán a «${s.label(to)}».`) && change(() => joinCategories(s.model, from.id, to), 'Categorías unidas'); },
  'choose-category': async () => { const f = $('#form'), mine = form, id = await pickFor(FORMS[form.name].pick(s, new FormData(f), form.data), f.elements.categoryId.value); if (id === undefined || form !== mine) return; form.chosen = true; setCategory(s, f, id); settled(); fit(); },
  'pick-what': async b => { const n = +b.dataset.id, { imp } = memory, what = await pickFor(rowOptions(s, n)); if (what === undefined || memory.imp !== imp) return; const more = choose(imp, n, what); review(`[data-do=pick-what][data-id="${n}"]`); if (more) say(`Aplicado también a ${more === 1 ? 'otro movimiento igual' : `otros ${more} iguales`}`); },
  'split-add': () => { addPiece(s); fit(); }, 'split-remove': b => { removePiece(b.dataset.id); settled(); fit(); }, 'split-move': b => openForm('movement', { t: s.find(b.dataset.id), divided: true }),
  'split-pick': async b => { const mine = form, key = b.dataset.id, id = await pickFor({ kind: 'expense', title: 'Categoría de esta parte', none: '' }, pieceCategory(key).value); if (id && form === mine) { setPiece(s, key, id); settled(); fit(); } },
  'sort-pick': async b => { const key = b.dataset.id, id = await pickFor(groupOptions(s, findGroup(s, key))); if (id === undefined) return; const { picks, off } = memory.sort; if (id) { picks.set(key, id); off.delete(key); } else { picks.delete(key); off.add(key); } resort(`[data-do=sort-pick][data-id="${CSS.escape(key)}"]`); },
  'sort-moves': b => openForm('sort-moves', { group: findGroup(s, b.dataset.id) }),
  'sort-more': b => { const { show } = memory.sort; show[b.dataset.id] = (show[b.dataset.id] ?? 40) + 40; if (b.dataset.id === 'rest') show.rest = Math.max(show.rest, 40); resort(); },
  'sort-save': () => { const n = pickedGroups(s).reduce((a, [g]) => a + g.list.length, 0); return act(async () => { await state.data.commit(assign(s.model, pickedGroups(s))); memory.sort = freshSorting(); }, n === 1 ? '1 movimiento con su categoría' : `${n} movimientos con su categoría`); },
  'usual-subs': () => openForm('usual-subs', {}), 'pick-all': () => { const all = [...document.querySelectorAll('#form :is([name=sub], [name=pair], [name=salary], [name=wrong], [name=month], [name=travel], [name=icon][type=checkbox])')], on = all.some(x => !x.checked); all.forEach(x => { x.checked = on; }); fit(); },
  'use-list': b => { const f = $('#form'); f.querySelectorAll('[data-asked]').forEach(x => { x.closest('li, label').querySelector('input').value = x.dataset.asked; x.remove(); }); b.closest('.why').remove(); fit(); },
  'budget-list': () => openForm('budget-list', { list: form?.name === 'budget-review' && $('#dlg').open ? form.data.list : '' }),
  salaries: () => openForm('salaries', {}), 'salary-moves': () => openForm('salary-moves', {}), 'first-salary': () => openForm(s.firstPay?.found.length ? 'first-salary' : 'write-salary', {}), 'write-salary': () => openForm('write-salary', {}), 'no-first-salary': () => change(() => noFirstSalary(s.model), 'De acuerdo, no se volverá a proponer'),
  trip: b => openForm('trip', { id: b.dataset.id }), 'trip-moves': b => openForm('trip-moves', { id: b.dataset.id }), 'trip-review': b => openForm('trip-review', { id: b.dataset.id }),
  'trip-remove': b => confirm('¿Borrar este viaje? Sus gastos se quedan en su mes, sin la marca.') && change(() => removeTrip(s.model, b.dataset.id), 'Viaje borrado'),
  // Parte del sueldo. En los botones de un mes, id lleva la persona y el primer día del mes.
  due: b => openForm('due', { id: b.dataset.id ?? null }), 'due-month': b => { const [id, from] = b.dataset.id.split(' '); openForm('due-month', { id, from }); }, 'due-payment': b => openForm('due-payment', { tx: b.dataset.id }), 'due-review': () => openForm('due-review', {}), 'due-done': b => openForm('due-done', { id: b.dataset.id }),
  'due-pay': b => {
    if (!s.accounts.some(a => a.status === 'active')) return say('Añade primero una cuenta.'); const [id, from] = b.dataset.id.split(' '), { missing, period } = monthIn(s, id, from), { name, category, payments } = s.dues.list.find(x => x.id === id), last = payments.at(-1)?.t.accountId;
    openForm('movement', { due: { id, from } }); const f = $('#form'); f.elements.amount.value = moneyInput(missing); f.elements.description.value = `${dueTitle(s)}, ${name}, ${period.name.toLowerCase()}`; form.chosen = true; setCategory(s, f, category); fit(); if ([...f.elements.accountId.options].some(o => o.value === last)) f.elements.accountId.value = last;
  },
  'due-paid': b => { const [id, from] = b.dataset.id.split(' '); return change(() => markPaid(s.model, id, [from]), 'Marcado como pagado'); }, 'due-unpaid': b => { const [id, from] = b.dataset.id.split(' '); return change(() => unmarkPaid(s.model, id, from), 'Marca quitada'); },
  'due-remove': b => confirm('¿Quitar este registro? Sus pagos seguirán entre los gastos.') && change(() => removeDue(s.model, b.dataset.id), 'Registro quitado'),
  'period-type': () => openForm('period-type', {}), period: b => openForm('period', { period: state.data.get('FinancialPeriods', b.dataset.id) }), 'delete-period': b => erase('FinancialPeriods', b.dataset.id, 'Periodo borrado'),
  // Cerrar un mes parte de cifras al día.
  'close-period': async () => { if (stale) { await withSession(catchUp); keepScroll(); } openForm('close-period', {}); }, reopen: b => openForm('reopen', { index: +b.dataset.id }),
  'category-rule': b => openForm('category-rule', { rule: state.data.get('CategoryRules', b.dataset.id) }),
  'delete-category-rule': b => { const r = state.data.get('CategoryRules', b.dataset.id); return confirm(`¿Borrar la regla de «${r.pattern}»?`) && change(() => [{ table: 'CategoryRules', op: 'delete', record: r }], 'Regla borrada'); },
  'import-cancel': () => { memory.imp = null; draw(true); },
  'import-more': b => { const { show } = memory.imp; show[b.dataset.id] = (show[b.dataset.id] ?? 60) + 60; review(); },
  'import-apart': b => { const n = +b.dataset.id, { choices } = memory.imp; const was = choices.get(n); choices.set(n, { ...was, apart: true, on: true, ...(was?.what?.startsWith('e:') ? { what: undefined } : {}) }); memory.imp.unsorted.add(n); review(); say('Se añadirá como un movimiento nuevo'); },
  'import-save': () => busy(saveImport),
  // Archivo con varias cuentas: primero qué es cada una, después las categorías y luego la revisión, cuenta a cuenta.
  'set-accounts': () => { const { imp } = memory; if (known(s, imp) || !toPairs(s, imp)) { startReview(s, imp); openAccount(s, imp); } draw(true); }, 'set-pairs': () => { startReview(s, memory.imp); openAccount(s, memory.imp); draw(true); },
  'set-back': () => { const { imp } = memory; if (imp.step !== 'review' || !toPairs(s, imp)) imp.step = 'accounts'; draw(true); }, 'set-next': () => nextAccount(),
  'pick-pair': async b => { const key = b.dataset.id, { imp } = memory, what = await pickFor(pairOptions(s, key)); if (what === undefined || memory.imp !== imp) return; pickPair(imp, key, what); const y = scrollY; render($('#main'), VIEWS.importar(s)); scrollTo(0, y); $(`[data-do=pick-pair][data-id="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }); },
  'undo-import': b => confirm('¿Deshacer esta importación? Se borrará lo que añadió y lo que ya teníais volverá a como estaba.') && change(() => undoImport(state.data, s.model, b.dataset.id), 'Importación deshecha', true),
  'paper-save': savePapers, 'paper-cancel': () => { memory.arch = null; draw(true); }, 'paper-unread': () => { const { unread } = memory; Object.assign(memory, { unread: null, fileError: '' }); location.hash = 'extractos'; return addPapers([unread]); },
  'paper-folder': async () => { const { arch } = memory, id = await withSession(() => auth.pickFolder(arch.folder)); if (!id) return; if (id !== arch.folder) { arch.error = 'Esa es otra carpeta. Elige la que aparece en la ventana.'; return repaper(); } await savePapers(); },
  paper: b => openForm('paper', { id: b.dataset.id }),
  'paper-remove': b => { const x = savedStatements(s.config).find(o => o.hash === b.dataset.id); return x && confirm(`¿Quitar «${x.name}»? El PDF irá a la papelera de Drive y los movimientos se quedan como están.`) && act(async () => { await drive.trash(x.file); await state.data.commit(forgetStatement(s.model, x.hash)); }, 'Extracto quitado'); },
  // Cada vez trae más: una cuenta con años de historial no obliga a tocarlo muchas veces.
  'more-found': () => { memory.within.limit += 200; refind(); },
  'more-months': () => { memory.months += Math.max(6, memory.months); keepScroll(); },
  nosim: () => { memory.extra = null; keepScroll(); },
  dictate, 'drop-shared': async () => { await discard(); state.shared = []; draw(); say('Descartado'); },
  'shared-receipt': () => { const { file, batch } = form.data; openForm('movement', { batch }); return scan(file); },
  'shared-archive': () => { const pdfs = [form.data.file, ...memory.queue.filter(x => x.kind === 'pdf').map(x => x.file)]; memory.queue = memory.queue.filter(x => x.kind !== 'pdf'); $('#dlg').close(); location.hash = 'extractos'; return addPapers(pdfs); },
  'shared-statement': () => { const { file } = form.data; openStatement(file); $('#dlg').close(); },
  // Anotar sin entrar en Google
  note: b => { const x = memory.stuck.find(o => o.note.id === b.dataset.id); if (x) openNoteForm(x); },
  'drop-note': b => confirm('¿Descartar esta nota? No se añadirá a las cuentas.') && act(async () => { const x = memory.stuck.find(o => o.note.id === b.dataset.id), mail = savedMailbox(s.config); await box.drop([x.note]); if (mail?.url) await ask(mail, 'drop', { notes: [{ id: x.note.id, n: x.note.n }] }); memory.stuck = memory.stuck.filter(o => o !== x); }, 'Nota descartada'),
  mailbox: async () => { if (stale) { await withSession(catchUp); keepScroll(); } const { key = secret(), url = '' } = savedMailbox(s.config) ?? {}, read = async f => { const r = await fetch(f); if (!r.ok) throw new NetworkError('No se ha podido preparar el código. Comprueba la conexión.'); return r.text(); }; openForm('mailbox', { key, url, scripts: { on: await makeScript({ key, telegram: true, read }), off: await makeScript({ key, telegram: false, read }) } }); },
  'mailbox-copy': () => { const { key, scripts } = form.data, code = scripts[$('#form').elements.telegram.checked ? 'on' : 'off'], tell = t => { const p = $('#copied'); if (p) p.textContent = t; }; return busy(async () => {
    // La clave se guarda ya en el documento: si se cierra esto a medias, el código pegado sigue valiendo.
    try { await navigator.clipboard.writeText(code); tell('Copiado'); } catch { const box = $('#script'); box.hidden = false; box.value = code; box.select(); tell('Copia este texto entero'); }
    if (savedMailbox(s.config)?.key !== key) await withSession(() => state.data.commit(saveMailbox(s.model, { key }))); prepare();
  }); },
  'mailbox-off': () => confirm('¿Dejar de usar el buzón? Lo que haya dentro se quedará allí. Borra también el proyecto en Apps Script.') && act(async () => { await state.data.commit(saveMailbox(s.model, null)); await box.forget(); memory.mail = null; }, 'Ya no se usa el buzón'),
  'link-phone': () => mailAct(mail => linkPhone(mail), 'Dispositivo enlazado'),
  unlink: b => confirm(b.dataset.kind === 'chat' ? '¿Quitar este Telegram? El bot dejará de hacerle caso.' : '¿Quitar este dispositivo? Lo que anote esperará en él hasta abrir Remanso.') && mailAct(async mail => { await ask(mail, 'forget', { id: b.dataset.id }); if (b.dataset.id === memory.mail?.here) await box.forget(); }, 'Quitado'),
  bot: () => openForm('bot', {}), 'bot-off': () => confirm('¿Quitar el bot de Telegram?') && mailAct(mail => ask(mail, 'bot'), 'Bot quitado'),
  chat: () => mailAct(async mail => { const code = secret(24), { bot } = memory.mail; await ask(mail, 'code', { code, name: state.user.name }); openForm('chat', { link: `https://t.me/${bot}?start=${code}` }); }),
  close: () => $('#dlg').close()
};
/** Paso de entrada: muestra espera y error en la propia pantalla. */
async function step(fn, busy) { state.error = ''; if (busy) { state.busy = busy; draw(); } try { await fn(); state.busy = ''; draw(true); } catch (e) { state.busy = ''; if (e instanceof SessionError) state.user = null; state.error = explain(e); draw(); } if (state.data) { await receive(); collect(); } }
/** Busca en la cuenta abierta o, si no hay ninguna, en Movimientos. Solo se redibuja la lista, para no perder el teclado. */
function seek(change) { if (view !== 'cuenta') { Object.assign(memory, change); return repaint(); } memory.within = { ...memory.within, ...change, limit: freshWithin().limit }; refind(); }
const refind = () => render($('#moves'), accountMoves(s));
const keepScroll = () => { const y = scrollY; draw(); scrollTo(0, y); };

/** La siguiente pregunta sobre traspasos o, si no quedan, el resumen. */
const askOwn = () => openForm(nextQuestion(s) ? 'own-ask' : 'own-sum', {});
function openForm(name, data) { form = { name, data, draft: FORMS[name].draft(s, data), sent: null, seen: viewOf(state.data) }; const d = $('#dlg'); render(d, FORMS[name].open(s, data)); if (!d.open) d.showModal(); d.scrollTop = 0; form.chosen = Boolean(data.t?.categoryId); form.net = Boolean(data.t) && MARK + data.t.id in s.config; form.fixed = Boolean(data.t) && $('[name=period]', d)?.value !== ownPeriod(s, new FormData($('#form'))); fit(); if (name === 'movement' && data.t && !data.virtual) propose(); }
/** Abre el selector de categorías. Las que se crean ahí se guardan en el momento, para poder elegirlas. */
const pickFor = (options, value = options.value) => pickCategory(() => s, { ...options, value, create: async ({ name, kind, parentId }) => {
  const record = { id: newId(), name, kind, parentId }; if (stale) { await withSession(reload); keepScroll(); } const same = sameName(s.model, record); if (same) return same.id;
  try { await withSession(() => state.data.commit(saveCategory(s.model, record))); } catch (e) { if (e instanceof NetworkError) stale = true; throw e instanceof AppError ? e : new AppError(explain(e)); } keepScroll(); return record.id;
} });
/** Propone categoría mientras se escribe el movimiento, hasta que la persona elija una. */
function propose() {
  const f = $('#form'), now = new FormData(f), kind = now.get('type'); if (form.name !== 'movement' || form.chosen || !['income', 'expense'].includes(kind) || form.data.virtual) return;
  const row = movementText(now, form.data.t), { id, whole } = row.payee.trim().length > 2 ? guess(row, s.book, kind) : { id: null }; if ((f.elements.categoryId.value || null) !== id || id) setCategory(s, f, id, id ? whole ? 'Falta la subcategoría' : 'Propuesta' : ''); fit();
}
/** Redibuja la pantalla de asignar sin releer los datos ni perder el sitio. */
function resort(focus) { const y = scrollY; render($('#main'), VIEWS.asignar(s)); scrollTo(0, y); if (focus) $(focus)?.focus({ preventScroll: true }); }
/** Muestra solo los campos que corresponden a lo elegido. */
function fit() { const f = $('#form'); if (!f) return; const now = new FormData(f), k = now.get('way') ?? now.get('type'); f.querySelectorAll('[data-for]').forEach(x => { x.hidden = !x.dataset.for.split(' ').includes(k); });
  // Un gasto no sale de una cuenta de inversión: al cambiar de tipo cambian las cuentas que se pueden elegir.
  if (form.name === 'movement' && f.elements.accountId && k && form.kind !== k) { form.kind = k; const { t } = form.data, turned = t?.type === 'transfer' && s.turn(t, k), from = t?.type === 'transfer' ? turned ? turned.accountId ?? turned.keep.accountId : (t.amount < 0 ? t : s.model.data.transactions.find(x => x.transferId === t.transferId && x.amount < 0) ?? t).accountId : null, list = accountsFor(s, k, from ?? t?.accountId), box = f.elements.accountId, kept = list.some(([id]) => id === box.value); fill(box, list); if (from) box.value = list.some(([id]) => id === from) ? from : ''; else if (!kept && list[0]?.[0]) box.value = usual(s); if (box.value) now.set('accountId', box.value); else now.delete('accountId'); }
  if (form.name === 'movement') { fitPieces(f, k); const box = f.elements.net; if (box && !form.net) box.checked = s.net.guess({ id: form.data.t?.id, description: now.get('description') ?? '', merchant: now.get('merchant') || null, notes: now.get('notes') || null }); fitTrip(s, f, now, !form.trip && !form.data.t && !form.data.due); }
  const twins = $('[data-twins]', f); if (twins) twins.hidden = (now.get('categoryId') || '') === twins.dataset.twins;
  const hint = $('#other-hint', f); if (hint) hint.textContent = otherHint(s, form.data.t, now.get('other'));
  if (form.name === 'budget-review') showTotals(now, f);
  if (form.name === 'movement' && f.elements.period && now.get('date')) {
    // Un sueldo de final de mes pasa solo al mes siguiente, salvo que la persona haya elegido otro.
    const auto = ownPeriod(s, now), month = f.elements.period; if (!form.fixed && month.value !== auto) { fill(month, periodChoices(s, now.get('date'), auto)); month.value = auto; now.set('period', auto); }
    const said = periodHint(s, now), line = $('#period-hint', f); line.textContent = said; line.hidden = !said;
  }
  for (const [id, said] of Object.entries(hints(s, form.name, now, form.draft))) { const line = $(`#${id}`, f); if (line) { line.textContent = said; line.hidden = !said; } }
}
/** Resumen de cada categoría de la lista que se está revisando: qué pasará con ella y su límite. */
function showTotals(fields, f) {
  const { blocks } = form.data, list = reviewTotals(s, fields, blocks), many = n => n ? `, ${n} ${n === 1 ? 'subcategoría' : 'subcategorías'}` : '';
  f.querySelectorAll('[data-place]').forEach(x => { const i = x.dataset.place; x.textContent = `${f.elements[`place-${i}`].selectedOptions[0].textContent}${many(blocks[i].lines.filter((l, k) => fields.get(`what-${i}-${k}`) !== 'skip').length)}`; });
  f.querySelectorAll('[data-block]').forEach(x => {
    const i = x.dataset.block, { before = null, after = null } = !list ? {} : i === 'all' ? { after: list.reduce((a, b) => a + (b.after ?? 0), 0) } : list[i];
    render(x, !list ? '…' : after || i === 'all' ? html`${formatMoney(after)}${before !== null && before !== after && html`<small class="dim">ahora ${formatMoney(before)}</small>`}` : '');
  });
}

/** Guarda, vuelve a dibujar y avisa. Tras un fallo de red, primero relee por si el cambio sí llegó. */
async function store(fn, message, moved) {
  const before = freeLevel(s.model.result(s.model.current));
  await withSession(async () => { await catchUp(); try { await fn(); } catch (e) { if (e instanceof NetworkError) stale = true; throw e; } });
  $('#dlg').close(); keepScroll();
  const r = s.model.result(s.model.current), at = view === 'inicio' && pagerIndex() === s.model.current; if (moved && at) pour(before, freeLevel(r));
  say(moved ? `${message}. Disponible hoy: ${formatMoney(r.available)}` : message);
}
/** Escribe el aviso junto al campo que tiene el problema y lo pone a la vista. */
function pointOut(e) {
  const field = e.at && $('#form')?.elements[e.at]; if (!(field instanceof HTMLElement) || field.closest('[hidden]')) return false;
  const note = document.createElement('p'), clash = form.name === 'category' && form.data.category && e.clash; note.className = 'neg trouble'; note.id = 'trouble'; note.setAttribute('role', 'alert');
  render(note, html`${explain(e)}${clash && html` ${button('Unir las dos', 'join-category', { id: e.clash }, 'link')}`}`);
  const seen = field.type === 'hidden' ? field.previousElementSibling : field, fold = field.closest('details'); if (fold) fold.open = true; (field.closest('li, label') ?? field).after(note); field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-describedby', 'trouble'); seen.focus({ preventScroll: true }); seen.scrollIntoView({ block: 'center' }); return true;
}
/** Quita el aviso cuando ya se ha corregido. */
function settled() { $('.trouble')?.remove(); $('#form [aria-invalid]')?.removeAttribute('aria-invalid'); }
async function busy(fn) {
  const box = $('#dlg').open ? $('#dlg') : $('#main'), buttons = [...box.querySelectorAll('button:not(:disabled)')], error = $('#dlg').open && $('#form-error'); buttons.forEach(b => { b.disabled = true; }); if (error) error.textContent = ''; $('.trouble')?.remove(); $('[aria-invalid]')?.removeAttribute('aria-invalid');
  try { await fn(); } catch (e) { if (error) { if (!pointOut(e)) error.textContent = explain(e); } else say(explain(e)); if (state.data) keepScroll(); } finally { buttons.forEach(b => { b.disabled = false; }); if (later) collect(); }
}
const act = (fn, message, moved) => busy(() => store(fn, message, moved));
const change = (changes, message, moved) => { const seen = viewOf(state.data); return act(() => state.data.commit(ifUnseen(state.data, seen, changes(), 'Otra persona lo ha cambiado mientras tanto. Ya ves lo último: compruébalo y repite.')), message, moved); };
const erase = (table, id, message) => { const x = state.data.get(table, id); return confirm(`¿Borrar «${x.name}»?`) && change(() => [{ table, op: 'delete', record: x }], message); };

/** Lo llegado con «Compartir» espera en el dispositivo hasta que hay sesión, documento y una cuenta donde anotarlo. */
async function receive() {
  if (!state.shared.length || !s) return; if (!s.canEdit) { await discard(); state.shared = []; return say('Puedes consultar los datos, pero no añadir recibos.'); }
  if (!s.accounts.some(a => a.status === 'active')) return say('Añade primero una cuenta y se abrirá lo que has compartido.');
  state.shared = []; memory.queue = await take(); memory.arrived = memory.queue.length; nextShared();
}
function nextShared() {
  if (!s || !memory.queue.length || $('dialog[open]')) return; const { kind, file } = memory.queue.shift(), n = memory.arrived, batch = n > 1 ? `${n - memory.queue.length} de ${n}` : '';
  if (kind === 'table') return openStatement(file); if (kind === 'pdf') return openForm('shared', { file, batch, more: memory.queue.filter(x => x.kind === 'pdf').length }); openForm('movement', { batch }); scan(file);
}
/** Los extractos se revisan de uno en uno, así que los demás no se abren. */
function openStatement(file) { const { length } = memory.queue; memory.queue = []; location.hash = 'importar'; openFile(file); if (length) say('Los extractos se importan de uno en uno. Comparte los demás cuando acabes con este.'); }

/** Pasa a las cuentas lo anotado con el icono o por Telegram. No pide la sesión ni interrumpe un formulario abierto. */
async function collect() {
  if (gathering || !s?.canEdit || !auth.getToken() || location.hash === NOTE) return; if ($('dialog[open]')) { later = true; return; } gathering = true; later = false; const { data } = state, saved = savedMailbox(s.config), mail = saved?.url ? saved : null, mine = memory; let here = await box.list().catch(() => []), there = [];
  try {
    if (mail) try {
      if ((await box.key())?.url !== mail.url && await box.used()) await linkPhone(mail);
      if (here.length) { await ask(mail, 'note', { notes: here, name: state.user.name }); await box.drop(here); here = []; } there = (await ask(mail, 'take', { who })).notes;
    } catch (e) { mine.mail = failed(e); if (memory === mine && view === 'configuracion' && !$('dialog[open]')) keepScroll(); }
    const notes = newest([...here, ...there]); if (!notes.length) { if (mine.stuck.length) { mine.stuck = []; if (memory === mine && !$('dialog[open]')) keepScroll(); } return; }
    // Otra persona puede haberlas pasado ya: se mira el documento como está ahora.
    await data.refresh(state.user); if (state.data !== data) return; state.loadedAt = Date.now(); const { model, book, accounts } = screen({ provider: data, user: state.user, model: buildModel(readData(data), today()), memory });
    const r = registerNotes(model, notes, { rowOf: id => data.state.Transactions.current.get(id), account: usual({ accounts, lastAccount: null }), book, me: state.user.name }); if (r.changes.length) await data.commit(r.changes);
    await box.drop(r.done); if (there.length) await ask(mail, 'drop', { notes: r.done.map(({ id, n }) => ({ id, n })) }).catch(() => { /* la próxima vez se verá que ya están */ });
    if (memory !== mine) return; mine.stuck = r.stuck; if (there.length) mine.mail = null; if (!$('dialog[open]')) keepScroll(); const lost = r.added.length === 1 && r.added[0].unknown.category; if (r.added.length) say(`${r.added.length === 1 ? `Anotado: ${r.added[0].description}, ${formatMoney(r.added[0].amount)}${lost ? `, sin categoría: no hay ninguna «${lost}»` : ''}` : `${r.added.length} notas pasadas a las cuentas`}. Disponible hoy: ${formatMoney(s.model.result(s.model.current).available)}`);
  } catch { /* lo anotado sigue esperando; se repite al actualizar o al volver a la app */ } finally { gathering = false; }
}
async function linkPhone(mail) { const id = newId(), own = secret(); await ask(mail, 'phone', { id, secret: own, name: state.user.name }); await box.setKey({ url: mail.url, key: `${id}.${own}`, id }); }
/** Pregunta al buzón qué hay configurado. */
async function askMailbox(again = false) {
  const mail = savedMailbox(s.config), mine = memory; if (!mail?.url || (mine.mail && !again && !(mine.mail.error && Date.now() - mine.mail.at > 20000))) return; mine.mail = { known: false };
  try { mine.mail = { ...await ask(mail, 'hello'), known: true, here: (await box.key())?.id ?? null }; } catch (e) { mine.mail = failed(e); } if (memory === mine && view === 'configuracion' && location.hash !== NOTE) keepScroll();
}
const failed = e => ({ known: true, error: explain(e), at: Date.now() });
/** Cambia algo del buzón y vuelve a mirar cómo queda. */
const mailAct = (fn, message) => busy(async () => { await fn(savedMailbox(s.config)); if (message) say(message); await askMailbox(true); });
/** Una nota que no se ha podido guardar sola se abre en el formulario, con lo que se entendió. */
function openNoteForm({ note, why, draft }) {
  openForm('movement', { note, why }); const f = $('#form'); fillIn(f, { kind: note.kind, amount: note.amount, date: note.date ?? note.day, description: draft?.description ?? note.description, merchant: draft?.merchant ?? note.merchant }); if (draft?.categoryId) { form.chosen = true; setCategory(s, f, draft.categoryId); } if (draft && !draft.unknown.account && draft.accountId) f.elements.accountId.value = draft.accountId;
  if (note.refund) f.elements.refund.checked = true; if (note.text) f.elements.notes.value = `Anotado: «${note.text}»`; fit();
}

/** Escucha una frase y rellena el formulario abierto. Pulsar otra vez deja de escuchar. */
async function dictate(b) {
  if (voice) return voice.stop(); const mine = form, open = () => form === mine && $('#dlg').open, label = on => { if (!b.isConnected) return; b.setAttribute('aria-pressed', on); $('span', b).textContent = on ? 'Parar' : 'Dictar'; }, tell = t => { if (open()) render($('#scan-state'), t); };
  const now = voice = listen(t => tell(`«${t}»`)); label(true); tell(html`Te escucho. Por ejemplo: «doce con cincuenta en el cine ayer, categoría ocio, con la cuenta común». La categoría y la cuenta son opcionales.<small class="dim">El navegador envía el audio a su servicio de voz para escribirlo.</small>`);
  let heard; try { heard = await now.done; } catch (e) { return tell(explain(e)); } finally { if (voice === now) voice = null; label(false); } if (!heard || !open()) return;
  const names = s.model.data.transactions.slice(-1500).map(t => t.merchant || t.description).filter(t => !/\d/.test(t) && t.split(' ').length < 4), accounts = s.accounts.filter(a => a.status === 'active' && a.type !== 'investment'), read = heard.map(t => readSpoken(t, { today: s.model.today, accounts, names, categories: sayable(s.book) })), best = Math.max(0, read.findIndex(x => x.amount)), r = read[best], f = $('#form'), total = f.elements.amount; if (r.many) total.value = '';
  fillIn(f, { ...r, merchant: r.merchant || null }); if (r.category) sayCategory(f, r); if (r.accountId) f.elements.accountId.value = r.accountId; if (f.elements.refund.checked !== r.refund) { f.elements.refund.checked = r.refund; if (r.refund) f.elements.refund.closest('details').open = true; }
  tell([`He oído: «${heard[best]}».`, r.account && !r.accountId && `No hay ninguna cuenta «${r.account}»: elígela abajo.`, r.category && !f.elements.categoryId.value && `No hay ninguna categoría «${r.category}»: elígela abajo.`, r.many ? 'Has dicho varios importes: escribe tú el total.' : total.value ? 'Compruébalo antes de guardar.' : 'Falta el importe.', twinOf(r)].filter(Boolean).join(' ')); if (!total.value) total.focus({ preventScroll: true });
}
/** La categoría dicha manda sobre la propuesta. Si no se encuentra, se deja sin elegir. */
function sayCategory(f, said) {
  const id = chosenBy(said, f.elements.categoryId.value || null, s.book); form.chosen = true; setCategory(s, f, id); if (id && !f.elements.description.value.trim()) f.elements.description.value = said.category; fit();
}
/** Escribe en el formulario lo leído de un recibo o de lo dicho. Lo que falta se queda como estaba. */
function fillIn(f, { kind = 'expense', amount, date, description, merchant }) {
  const set = (name, value) => { f.elements[name].value = value; }, type = $(`[name=type][value=${kind}]`, f); if (!type.checked) { type.checked = true; form.chosen = false; setCategory(s, f, null); fit(); }
  if (amount) set('amount', moneyInput(amount)); if (date) { set('date', date); fill(f.elements.period, periodChoices(s, date)); f.elements.posted.checked = date <= s.model.today; } if (description) { set('description', description); set('merchant', merchant ?? ''); propose(); } fit();
}
const twinOf = ({ kind = 'expense', amount, date }) => { const t = amount && kind === 'expense' && s.model.data.transactions.find(x => x.amount === -amount && (x.bankDate || x.expectedDate) === (date ?? s.model.today)); return t ? `Ojo: ya hay un gasto igual ese día, «${t.description}».` : ''; };
/** Rellena el formulario abierto con lo leído del recibo. Lo dudoso se dice, pero no se escribe por la persona. */
async function scan(file) {
  voice?.cancel(); const mine = form, f = $('#form'), open = () => form === mine && $('#dlg').open, tell = t => { if (open()) $('#scan-state').textContent = t; };
  let r; try { r = await scanReceipt(file, s.model.today, tell); } catch (e) { return tell(explain(e)); } if (!open()) return;
  // Si no se lee ni el total ni la fecha, el nombre tampoco es de fiar.
  if (!r.sure && !r.date) r.merchant = '';
  fillIn(f, { amount: r.sure ? r.amount : null, date: r.date, description: r.merchant, merchant: r.merchant }); const seen = [r.amount && r.sure && `total de ${formatMoney(r.amount)}`, r.date && `fecha ${formatDate(r.date)}`, r.merchant].filter(Boolean);
  const likely = r.amount && !r.sure && `Parece que el total es ${formatMoney(r.amount)}, pero no se ve claro: escríbelo tú.`, blind = r.legible ? 'El texto se lee, pero no encuentro el total ni la fecha. Escríbelos a mano.' : 'No se lee bien. Prueba con más luz y el recibo estirado, o escríbelo a mano.';
  tell([seen.length ? `Leído: ${seen.join(', ')}. Compruébalo antes de guardar.` : '', likely || (seen.length ? !r.amount && 'El total no se ve claro: escríbelo tú.' : blind), r.sure ? twinOf(r) : ''].filter(Boolean).join(' '));
  if (!r.sure) f.elements.amount.focus({ preventScroll: true });
}

/** Redibuja la revisión sin releer los datos ni perder el sitio. Un cambio invalida lo que se hubiera intentado guardar. */
function review(focus) { memory.imp.sent = null; const y = scrollY; render($('#main'), VIEWS.importar(s)); scrollTo(0, y); if (focus) $(focus)?.focus({ preventScroll: true }); }
async function openFile(file) {
  const show = (busyFile, fileError = '', unread = null) => { Object.assign(memory, { busyFile, fileError, unread }); if (view === 'importar') keepScroll(); };
  show('Leyendo el archivo…');
  try { const read = await readFile(file, savedFormats(s.model), s.model.today); if (read.format === 'pdf') read.pdf = { ...await keepCopy(file), on: true }; Object.assign(memory, { busyFile: '', fileError: '', imp: startImport(s, file, read) }); if (view === 'importar') draw(true); } catch (e) { show('', explain(e), /\.pdf$/i.test(file.name) || file.type === 'application/pdf' ? file : null); }
}
/** Quién ve la carpeta de los extractos. Se mira una vez, sin pedir otra vez la sesión si ha caducado. */
async function audience() {
  const id = s.config[FOLDER]; if (!id || memory.folder?.id === id || !auth.getToken()) return; const mine = memory; mine.folder = { id, known: false };
  try { mine.folder = { id, known: true, who: await drive.audience(id) }; if (memory === mine && view === 'extractos') repaper(); } catch { /* se sabrá la próxima vez */ }
}
/** Redibuja los extractos sin perder el sitio. */
function repaper(focus) { if (view !== 'extractos') return; s = screen({ provider: state.data, user: state.user, model: s.model, memory }); const y = scrollY; render($('#main'), VIEWS.extractos(s)); scrollTo(0, y); if (focus) $(focus)?.focus({ preventScroll: true }); }
/** Lee varios PDF para guardarlos sin importar sus movimientos. */
async function addPapers(files) {
  const arch = memory.arch ??= startArchive(), list = [...files]; for (const [i, file] of list.entries()) { arch.progress = `Leyendo ${i + 1} de ${list.length}…`; repaper(); try { addItem(arch, await readItem(s, file)); } catch { arch.error = `No se ha podido abrir «${file.name}».`; } if (memory.arch !== arch) return; }
  arch.progress = ''; if (!arch.items.length) memory.arch = null; repaper();
}
const keepPaper = x => withSession(async () => { if (stale) await reload(); try { await keepStatement({ drive, data: state.data, email: state.user.email, model: () => buildModel(readData(state.data), today()) }, x); } catch (e) { if (e instanceof NetworkError) stale = true; throw e; } });
/** Guarda en Drive los marcados, de uno en uno. Si algo falla, los que ya están no se repiten. */
async function savePapers() {
  const { arch } = memory, list = states(s, arch).filter(i => i.on).map(i => i.x); let n = 0; Object.assign(arch, { error: '', folder: null });
  try { for (const x of list) { arch.progress = `Guardando ${n + 1} de ${list.length}…`; repaper(); await keepPaper(x); n++; prepare(); } } catch (e) { Object.assign(arch, { error: `${n ? `${n === 1 ? '1 guardado' : `${n} guardados`}. ` : ''}${explain(e)}`, folder: e instanceof FolderError ? e.folder : null }); }
  arch.progress = ''; memory.folder = null; if (memory.arch !== arch || !state.data) return; if (!arch.error && !states(s, arch).some(i => !i.done)) memory.arch = null; if (n && !arch.error) say(n === 1 ? '1 extracto guardado en Drive' : `${n} extractos guardados en Drive`); if (view === 'extractos') draw(!memory.arch);
}
const said = ({ count, filled }) => [count === 1 ? '1 movimiento guardado' : count > 1 && `${count} movimientos guardados`, filled === 1 ? '1 categoría puesta' : filled > 1 && `${filled} categorías puestas`].filter(Boolean).join(' y ');
/** Pasa a la siguiente cuenta del archivo o, si era la última, termina. */
function nextAccount() {
  const { imp } = memory; imp.from = imp.start.date || imp.from; if (imp.at < imp.queue.length - 1) { imp.at++; openAccount(s, imp); return draw(true); }
  memory.imp = null; if (imp.saved) location.hash = imp.aside ? 'cuentas' : 'movimientos'; else draw(true);
}
/** Guarda lo revisado. Antes relee el documento: otra persona puede haber importado lo mismo, o un intento anterior pudo llegar sin que se supiera. */
async function saveImport() {
  const { imp } = memory, shown = imp.count, place = imp.pdf && pdfPlace(s, imp), pdf = place?.on ? pdfItem(imp, place) : null; await withSession(reload); prepare(); let sent = imp.sent;
  if (!shown) return pdf && savePdf(pdf, '', imp); if (!(sent && state.data.get('ImportBatches', sent.batchId))) {
    VIEWS.importar(s); if (imp.count !== shown) throw new AppError('Mientras revisabas se ha guardado algo nuevo. Ya está comparado otra vez: revísalo y guarda.');
    sent = imp.sent = importChanges(imp.model, imp.plan, { fileName: imp.name, profile: profileOf(s, imp), begin: [...(imp.begin?.changes ?? []), ...(imp.set ? rememberGathered(s.model, imp.who, imp.pairs, imp.format) : [])] });
  }
  const at = periodOf(s.model.periods, imp.statement.to)?.from; await store(() => state.data.get('ImportBatches', sent.batchId) || state.data.commit(sent.changes), said(sent), true);
  if (imp.set) { imp.saved += sent.count + sent.filled; if (imp.at < imp.queue.length - 1) return nextAccount(); }
  if (pdf && !await savePdf(pdf, said(sent), imp)) return;
  Object.assign(memory, { imp: null, lastAccount: imp.accountId, filter: 'todos', query: '' }); const i = s.model.periods.findIndex(p => p.from === at); if (i >= 0 && !imp.aside) setPagerIndex(i); location.hash = !imp.aside ? 'movimientos' : imp.set ? 'cuentas' : `cuenta/${imp.accountId}`;
}

/** Guarda el PDF que se acaba de revisar. Si no se puede, queda en Extractos para repetirlo; lo importado ya está a salvo. */
async function savePdf(x, before, imp) {
  say(`${before ? `${before}. ` : ''}Guardando el PDF…`); const { from, month } = x;
  try { await keepPaper(x); prepare(); memory.folder = null; say(before ? `${before} y PDF guardado en Drive` : 'PDF guardado en Drive'); if (!before) { Object.assign(memory, { imp: null, lastAccount: imp.accountId }); location.hash = 'extractos'; } return true; } catch (e) {
    memory.imp = null; memory.arch = { ...startArchive(), items: [{ ...x, from, month }], error: `${before ? `${before}, pero el PDF no se ha podido guardar en Drive. ` : ''}${explain(e)}`, folder: e instanceof FolderError ? e.folder : null }; say('El PDF no se ha podido guardar.'); location.hash = 'extractos'; return false;
  }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mode') return setMode(isDark() ? 'light' : 'dark');
  if (b.dataset.modo !== undefined) { setMode(b.dataset.modo); return keepScroll(); }
  if (b.dataset.go) return go(+b.dataset.go);
  if (b.dataset.layer) { const k = b.dataset.layer; memory.open = memory.open === k ? '' : k; repaint(); return $(`.page:not([inert]) [data-layer="${k}"]`).focus({ preventScroll: true }); }
  if (b.dataset.filter) { document.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', x === b)); return seek({ filter: b.dataset.filter }); }
  const action = Object.hasOwn(ACTIONS, b.dataset.do ?? '') && ACTIONS[b.dataset.do]; if (!action) return;
  try { await action(b); } catch (err) { say(explain(err)); if (state.data) keepScroll(); }
});
document.addEventListener('input', e => { if (e.target.id === 'q') seek({ query: e.target.value }); if (form && e.target.name === 'description' && e.target.form?.id === 'form') propose(); if (form?.name === 'movement' && /^(part-)?amount/.test(e.target.name) && e.target.form?.id === 'form') { settled(); fitPieces(e.target.form, new FormData(e.target.form).get('type')); } if (['write-salary', 'salaries'].includes(form?.name) && e.target.form?.id === 'form') fit(); if (form?.name === 'category' && e.target.name === 'name') render($('#icons'), iconChoices(e.target.value, new FormData(e.target.form).get('icon'))); });
// Las tarjetas de Categorías que están abiertas siguen abiertas al volver a dibujar.
document.addEventListener('toggle', e => { const paper = memory.arch?.items[e.target.dataset?.paper]; if (paper && e.target.isConnected) paper.open = e.target.open; const id = e.target.dataset?.fold; if (id && e.target.isConnected) memory.folds[e.target.open ? 'add' : 'delete'](id); if (e.target.matches?.('.sorting details') && e.target.isConnected) memory.sort.show.rest = e.target.open ? memory.sort.show.rest ?? 40 : undefined; }, true);
document.addEventListener('change', e => {
  const t = e.target, f = t.form, { imp } = memory;
  if (t.id === 'import-file') { const file = t.files[0]; t.value = ''; return file && openFile(file); }
  if (t.id === 'paper-files') { const files = [...t.files]; t.value = ''; return files.length && addPapers(files); }
  if (t.dataset.paperOn) { memory.arch.items[+t.dataset.paperOn].on = t.checked; return repaper(`[data-paper-on="${t.dataset.paperOn}"]`); }
  if (t.dataset.paperSet) {
    const { name, dataset: { paperSet: n } } = t, typed = t.value.trim(), value = name === 'closing' ? typed ? parseMoney(typed) : null : typed; if ((name === 'closing' && typed && value === null) || (name === 'month' && typed && !/^20\d\d-(0[1-9]|1[0-2])$/.test(typed))) return say(name === 'month' ? 'Escribe el mes como 2026-11.' : 'Escribe el importe como 1234,56.');
    memory.arch.items[+n].open = true; setItem(memory.arch, +n, name, value); return repaper(`[data-paper-set="${n}"][name=${name}]`);
  }
  if (t.id === 'import-pdf') { imp.pdf.on = t.checked; return review('#import-pdf'); }
  if (t.dataset.scan) { const file = t.files[0]; t.value = ''; return file && scan(file); }
  if (t.dataset.who) { imp.who.set(t.dataset.who, t.value); imp.pairs = null; const y = scrollY; render($('#main'), VIEWS.importar(s)); scrollTo(0, y); return $(`[data-who="${CSS.escape(t.dataset.who)}"]`)?.focus({ preventScroll: true }); }
  if (t.id === 'import-account') { imp.accountId = t.value; imp.choices = new Map(); imp.unsorted = null; imp.start = notMoved(); chooseInvestment(s, imp); return review('#import-account'); }
  if (t.id === 'import-invest') { imp.investmentId = t.value; imp.unsorted = null; imp.start.worth = null; return review('#import-invest'); }
  if (t.id === 'import-start' || t.id === 'import-day') {
    const other = t.id === 'import-day' || t.value === 'other', date = t.value === 'other' ? '' : t.value; if (other && date && !t.validity.valid) return say(`Elige un día entre el ${formatDate(t.min)} y el ${formatDate(t.max)}`);
    Object.assign(imp, { start: { ...notMoved(), date, other }, unsorted: null }); return review(`#${t.id}`);
  }
  if (t.id === 'import-cash' || t.id === 'import-worth') { const cents = t.value.trim() ? parseMoney(t.value) : null; if (cents === null && t.value.trim()) return say('Escribe el importe como 1234,56'); imp.start[t.id.slice(7)] = cents; return review(`#${t.id}`); }
  if (t.id === 'import-sure') { imp.sure = t.checked; return review('#import-sure'); }
  if (t.dataset.on) { const n = +t.dataset.on; imp.choices.set(n, { ...imp.choices.get(n), on: t.checked }); return review(`[data-on="${n}"]`); }
  if (t.dataset.sort) { memory.sort.off[t.checked ? 'delete' : 'add'](t.dataset.sort); return resort(`[data-sort="${CSS.escape(t.dataset.sort)}"]`); }
  if (f?.id === 'columns') { if (t.name === 'way') f.className = t.value; return; }
  if (t.id === 'report') { memory.report = +t.value; return keepScroll(); } if (f?.id !== 'form') return;
  if (t.hasAttribute('aria-invalid')) { t.removeAttribute('aria-invalid'); $('.trouble')?.remove(); }
  // Al pasar de gasto a ingreso, la categoría elegida ya no vale.
  if (t.name === 'type' && t.value !== 'transfer' && f.elements.categoryId && s.category(f.elements.categoryId.value)?.kind !== t.value) { form.chosen = false; setCategory(s, f, null); propose(); }
  // En la revisión de una lista, escribir un importe le pone límite, y vaciarlo se lo quita.
  const what = /^amount-\d+-\d+$/.test(t.name) && f.elements[t.name.replace('amount', 'what')]; if (what) { const typed = Boolean(t.value.trim()); if (typed && what.value === 'none') what.value = 'limit'; if (!typed && ['limit', 'reserve'].includes(what.value)) what.value = 'none'; }
  if (t.name === 'net') form.net = true; if (t.name === 'trip') form.trip = true;
  // El último icono elegido manda sobre el que estuviera escrito en el nombre.
  if (form.name === 'category' && t.name === 'icon') { const box = f.elements.name; box.value = splitIcon(box.value).name; }
  if (form.name === 'movement' && t.name === 'period') form.fixed = t.value !== ownPeriod(s, new FormData(f));
  if (form.name === 'movement' && t.name === 'date' && t.value) { fill(f.elements.period, periodChoices(s, t.value)); if (t.value > s.model.today) f.elements.posted.checked = false; }
  fit();
});
document.addEventListener('submit', e => {
  e.preventDefault(); const fields = new FormData(e.target);
  if (e.target.id === 'simulate') { const amount = parseMoney(fields.get('amount')); if (!(amount > 0)) { $('[role=alert]', e.target).textContent = 'Escribe un importe mayor que cero, por ejemplo 1500.'; return; } memory.extra = { amount, month: fields.get('month') }; return keepScroll(); }
  if (e.target.id === 'columns') {
    const { imp } = memory, { ok, ...chosen } = columnsFrom(fields); if (!ok) { $('#columns-error').textContent = 'Hacen falta al menos la fecha y el importe.'; return; }
    try { Object.assign(imp.settings, chosen); Object.assign(imp, useColumns(imp), { step: 'review' }); chooseAccount(s, imp); return draw(true); } catch (err) { $('#columns-error').textContent = explain(err); return; }
  }
  if (e.target.id !== 'form') return;
  busy(async () => {
    // Repetir el mismo envío reutiliza los mismos identificadores, así que nunca duplica.
    // Si el envío anterior se quedó sin respuesta, puede que llegara: antes de preparar otro distinto se relee el documento.
    const key = JSON.stringify([...fields]); if (stale && form.sent?.key !== key) await withSession(catchUp);
    const first = form.sent?.key !== key, out = first ? FORMS[form.name].save(s, fields, form.draft) : form.sent.out; form.sent = { key, out };
    if (first && out.before) await out.before(); if (first && form.data.due) out.changes.push(...pinNew(s.model, form.data.due, out.changes)); if (out.square) memory.square = out.square; if (out.next) return openForm(...out.next);
    if (out.account) memory.lastAccount = out.account;
    const p = out.close !== undefined && s.model.periods[out.close].from;
    await store(() => p ? s.model.periods.find(x => x.from === p).closed || closePeriod(state.data, s.model, out.close) : state.data.commit(ifUnseen(state.data, form.seen, out.changes, 'Otra persona ha cambiado esto mientras tanto. Ciérralo y ábrelo otra vez para ver cómo está ahora.')), out.message, out.pour);
    if (out.then?.startsWith('own')) memory.own.clear(); if (out.then) openForm(out.then === 'own-next' ? nextQuestion(s) ? 'own-ask' : 'own-done' : out.then, {});
    if (p) memory.report = null; if (memory.stuck.length) collect(); if (['mailbox', 'bot'].includes(form.name)) await askMailbox(true);
  });
});
// Al cerrar un formulario se deja de escuchar y se abre lo siguiente que se haya compartido.
$('#dlg').addEventListener('close', () => { voice?.cancel(); if (memory.queue.length) nextShared(); else if (state.shared.length) receive(); else if (later) collect(); });
addEventListener('hashchange', () => { readInvite(); if (state.invited && state.data) { state.data = null; forgetUser(); } draw(true); });
addEventListener('themechange', paintTheme); new ResizeObserver(paintChart).observe($('#main'));
// Al volver a la app, trae los cambios de la otra persona si no hay nada a medias.
document.addEventListener('visibilitychange', async () => { if (document.hidden || !state.data || !auth.getToken() || $('dialog[open]') || Date.now() - state.loadedAt < 60000) return; state.loadedAt = Date.now(); try { await reload(); if (!$('dialog[open]')) keepScroll(); } catch { /* se reintentará al actualizar o guardar */ } collect(); });

readInvite(); paintTheme(); const sent = location.hash === '#recibido'; if (sent) history.replaceState(null, '', location.pathname);
// Una copia estropeada no puede impedir que la app se abra.
try { await openKept(); draw(); } catch { await eraseCopy(); Object.assign(state, { user: null, data: null }); draw(); }
waiting().then(list => { state.shared = list; if (list.length) if (state.data) receive(); else draw(); if (sent && !list.length) say('No ha llegado ningún recibo. Entra y elígelo desde «Añadir», en «Foto o PDF».'); });
const start = async () => { try { await auth.prepare(); state.ready = true; state.error = ''; } catch (e) { state.error = explain(e); } if (!state.data) draw(); };
start(); addEventListener('online', () => { if (!state.ready) start(); });
onPull(() => Boolean(state.data) && !$('dialog[open]'), async () => { try { await ACTIONS.refresh(); } catch (e) { say(explain(e)); } });
if ('serviceWorker' in navigator) {
  // La app se abre con la versión guardada y la nueva llega después. Si todavía nadie ha tocado nada, entra sola; si no, solo se avisa: recargar cerraría la sesión y perdería lo que esté a medias.
  const had = Boolean(navigator.serviceWorker.controller); navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (navigator.userActivation?.hasBeenActive === false && !sent && !auth.getToken() && !$('dialog[open]')) location.reload(); else say('Hay una versión nueva de la app. Ciérrala y ábrela cuando te venga bien.'); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
