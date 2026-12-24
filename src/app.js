// Punto de entrada: une sesión, datos y pantallas.
import * as auth from './auth/google.js';
import { googleApi } from './data/google-api.js';
import { SheetsProvider, whoAmI } from './data/sheets.js';
import { AccessError, AppError, SessionError } from './data/errors.js';
import { newId } from './data/schema.js';
import { parseMoney } from './domain/money.js';
import { today } from './domain/dates.js';
import { $, html, render } from './ui/html.js';
import { icon } from './ui/drawings.js';
import { isDark, setMode } from './ui/theme.js';
import { still } from './ui/water.js';
import { SECTIONS, VIEWS, accountForm, gate, link, reauth } from './ui/views.js';

// Otra web no puede incrustar la app en un marco para engañar a quien la usa.
if (self !== top) { document.body.textContent = 'Abre la app directamente en su dirección.'; throw new Error('Incrustada'); }

const DOC = 'finanzas.documento';
const remembered = { get: () => { try { return localStorage.getItem(DOC); } catch { return null; } }, set: id => { try { if (id) localStorage.setItem(DOC, id); else localStorage.removeItem(DOC); } catch { /* sin almacenamiento */ } } };
const call = googleApi({ getToken: auth.getToken, dropToken: auth.signOut });
const state = { ready: false, busy: '', error: '', user: null, data: null, invited: null, loadedAt: 0 };
let toastTimer, draft = null;

const say = t => { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 5000); };
const explain = e => e instanceof AppError ? e.message : 'Algo no ha funcionado. Recarga la página e inténtalo de nuevo.';

function readInvite() { const m = /^#doc=([\w-]{10,100})$/.exec(location.hash); if (m) { state.invited = m[1]; history.replaceState(null, '', location.pathname); } }

function draw(focus) {
  const main = $('#main'), inside = Boolean(state.data), view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'inicio';
  document.body.classList.toggle('outside', !inside);
  if (!state.user) render(main, gate(state)); else if (!inside) render(main, link(state));
  else {
    const p = state.data, sort = (a, b) => a.name.localeCompare(b.name, 'es');
    render(main, VIEWS[view]({ user: state.user, canEdit: p.capabilities.canEdit, accounts: p.getAccounts().sort(sort), users: p.list('Users').sort(sort), conflicts: p.conflicts(), damaged: p.damaged, driveUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(p.documentId)}/edit` }));
    const nav = SECTIONS.map(([k, t]) => html`<a href="#${k}" ${k === view ? 'aria-current=page' : ''}>${icon(k)}${t}</a>`); render($('#nav'), nav); render($('#tabs'), nav);
  }
  still(); if (focus) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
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
function enter(p) { state.data = p; state.invited = null; state.loadedAt = Date.now(); remembered.set(p.documentId); }
function leave() { auth.signOut(); Object.assign(state, { user: null, data: null, error: '', busy: '' }); draft = null; document.querySelectorAll('dialog[open]').forEach(d => { d.close(); render(d, ''); }); history.replaceState(null, '', location.pathname); draw(true); }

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
  refresh: async () => { await withSession(() => state.data.load()); state.loadedAt = Date.now(); draw(); say('Datos actualizados'); },
  invite: async () => { const url = `${location.origin}${location.pathname}#doc=${state.data.documentId}`; try { await navigator.clipboard.writeText(url); say('Enlace copiado'); } catch { prompt('Copia este enlace:', url); } },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state.data.exportAll(), null, 1)], { type: 'application/json' })); a.download = `finanzas-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); },
  resolve: async b => { await withSession(() => state.data.resolve(b.dataset.table, b.dataset.id, b.dataset.commit)); draw(); say('Resuelto'); },
  account: b => { const a = b.dataset.id ? state.data.get('Accounts', b.dataset.id) : null; draft = a ?? { id: newId() }; render($('#dlg'), accountForm(a)); $('#dlg').showModal(); },
  'delete-account': async () => { if (!confirm(`¿Borrar «${draft.name}»?`)) return; await inForm(() => state.data.remove('Accounts', draft), 'Cuenta borrada'); },
  close: () => $('#dlg').close()
};
/** Paso de entrada: muestra espera y error en la propia pantalla. */
async function step(fn, busy) { state.error = ''; if (busy) { state.busy = busy; draw(); } try { await fn(); state.busy = ''; draw(true); } catch (e) { state.busy = ''; if (e instanceof SessionError) state.user = null; state.error = explain(e); draw(); } }
async function inForm(fn, message) {
  const buttons = [...$('#dlg').querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; }); $('#form-error').textContent = '';
  try { await withSession(fn); $('#dlg').close(); draw(); say(message); } catch (e) { $('#form-error').textContent = explain(e); draw(); } finally { buttons.forEach(b => { b.disabled = false; }); }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mode') return setMode(isDark() ? 'light' : 'dark');
  if (b.dataset.modo !== undefined) { setMode(b.dataset.modo); return draw(); }
  const act = ACTIONS[b.dataset.do]; if (!act) return;
  try { await act(b); } catch (err) { say(explain(err)); if (state.data) draw(); }
});
document.addEventListener('submit', e => {
  e.preventDefault(); if (e.target.id !== 'account') return;
  const f = new FormData(e.target), cents = parseMoney(f.get('openingBalance'));
  if (cents === null) { $('#form-error').textContent = 'Escribe el saldo como 1234,56.'; return; }
  const record = { ...draft, name: f.get('name'), type: f.get('type'), openingBalance: cents, openingDate: f.get('openingDate'), currency: 'EUR', liquid: f.has('liquid'), status: f.has('closed') ? 'closed' : 'active' };
  inForm(() => state.data.save('Accounts', record), 'Cuenta guardada');
});
addEventListener('hashchange', () => { readInvite(); if (state.invited && state.data) state.data = null; draw(true); });
addEventListener('themechange', paintTheme);
// Al volver a la app, trae los cambios de la otra persona si no hay nada a medias.
document.addEventListener('visibilitychange', async () => { if (document.hidden || !state.data || !auth.getToken() || $('dialog[open]') || Date.now() - state.loadedAt < 60000) return; state.loadedAt = Date.now(); try { await state.data.load(); if (!$('dialog[open]')) draw(); } catch { /* se reintentará al actualizar o guardar */ } });

readInvite(); paintTheme(); draw();
const start = async () => { try { await auth.prepare(); state.ready = true; state.error = ''; } catch (e) { state.error = explain(e); } draw(); };
start(); addEventListener('online', () => { if (!state.ready) start(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
