// Entrada, configuración, menús y avisos. Las demás pantallas están en month.js, plan.js y accounts.js.
import { html } from './html.js';
import { icon, shelfOfJars, TINT } from './drawings.js';
import { button, edit, salaryText, top } from './common.js';
import { formatMoney } from '../domain/money.js';
import { asOf, formatDate } from '../domain/dates.js';
import { keeps } from '../data/device.js';
import { readParts, SPLIT } from '../domain/shares.js';
import { ACCOUNT_TYPES } from './forms.js';
import { ACCOUNT_VIEWS } from './accounts.js';
import { categoriesView } from './categories.js';
import { MONTH_VIEWS } from './month.js';
import { PLAN_VIEWS } from './plan.js';
import { importView } from './import.js';
import { notedView } from './noted.js';
import { sortingView } from './sorting.js';
import { statementsView } from './statements.js';
import { duesView, dueText, dueTitle } from './dues.js';
import { REINVEST } from '../domain/reinvested.js';
import { tripsView, tripText } from './trips.js';
import { getMode } from './theme.js';
import { countOf } from './inbox.js';
import { mailboxSection } from './mailbox.js';

/** El menú, por grupos: el mismo orden en el lateral de las pantallas grandes y en «Más». daily: ya está abajo en el móvil. */
const MENU = [
  ['', [['inicio', 'Inicio', 'daily'], ['movimientos', 'Movimientos', 'daily'], ['planificacion', 'Planificación', 'daily']]],
  ['Vuestro dinero', [['cuentas', 'Cuentas'], ['inversiones', 'Inversiones'], ['extractos', 'Extractos'], ['importar', 'Importar del banco']]],
  ['En qué se va', [['presupuestos', 'Presupuestos'], ['viajes', 'Viajes'], ['cuotas', 'Parte del sueldo'], ['informes', 'Informes']]],
  ['Ajustes', [['categorias', 'Categorías'], ['configuracion', 'Configuración']]]
];
const COLORS = { cuentas: '#7cc7ff', inversiones: '#c3a6ff', extractos: '#ffd84d', importar: '#6fe0a0', presupuestos: '#8be28b', viajes: '#19c3b2', cuotas: '#ff9ad5', informes: '#ffbe5c' };
const PERIOD_TYPES = { calendarMonth: 'Mes natural', customCycle: 'Ciclo propio', manual: 'Fechas a mano' };

/** shared: lo que ha llegado con «Compartir» y espera a que alguien entre. */
export const gate = ({ ready, busy, error, shared, account, keeps }) => html`<div class="gate">${shelfOfJars()}${shared.length ? html`<h1>Tienes ${countOf(shared)} por anotar</h1><p>Entra con Google y se abrirá para que lo revises. Hasta entonces espera en este dispositivo; al abrirlo se borra.</p>` : html`<h1>Sabed qué podéis gastar sin tocar el ahorro</h1>${account ? html`<p>Entrarás con ${account}.</p>` : html`<p>Entra con la cuenta de Google que tiene acceso al documento familiar. La app solo ve los archivos que crees o elijas con ella.</p>`}`}${keeps && html`<p class="dim">Este dispositivo guardará una copia de las cuentas para abrir sin esperar a Google. Si no es tuyo, bórrala al terminar con «Cerrar sesión».</p>`}${error && html`<p class="neg" role="alert">${error}</p>`}<button class="btn main" data-do="in" ${ready && !busy ? '' : 'disabled'}>${busy ? 'Abriendo…' : 'Continuar con Google'}</button><button class="btn" data-do="other" ${ready && !busy ? '' : 'disabled'}>Usar otra cuenta</button>${!shared.length && html`<a class="btn" href="#anotar">${icon('voz')}Anotar un gasto sin entrar</a>`}${shared.length > 0 && html`<button class="link" data-do="drop-shared">${shared.length === 1 ? 'Descartarlo' : 'Descartarlos'}</button>`}<a class="dim" href="privacidad.html">Privacidad y condiciones</a></div>`;

export const link = ({ user, invited, error, busy }) => html`<div class="gate">${shelfOfJars()}<h1>${invited ? 'Abre el documento que te han compartido' : 'Elige vuestro documento familiar'}</h1><p>Has entrado como ${user.email}.</p>${error && html`<p class="neg" role="alert">${error}</p>`}
  ${invited ? html`<p>Selecciónalo en la ventana de Google. Solo hace falta la primera vez.</p><button class="btn main" data-do="pick" ${busy ? 'disabled' : ''}>Abrir documento compartido</button><button class="btn" data-do="noinvite" ${busy ? 'disabled' : ''}>Usar otro documento</button>`
    : html`<p>Si eres la primera persona de la familia, crea el documento. Se guardará en tu Google Drive y nadie más lo verá hasta que lo compartas.</p><button class="btn main" data-do="create" ${busy ? 'disabled' : ''}>Crear documento familiar</button><button class="btn" data-do="pick" ${busy ? 'disabled' : ''}>Elegir uno que ya existe</button>`}
  <button class="link" data-do="out">Salir</button>${busy && html`<p role="status">${busy}</p>`}</div>`;

const version = (s, table, o) => o.deleted ? 'Borrarlo' : o.key?.startsWith(SPLIT) ? `Pago dividido: ${readParts(o.value).map(p => `${s.label(p.categoryId) ?? 'categoría borrada'} ${formatMoney(p.amount)}`).join(', ')}` : o.key?.startsWith(REINVEST) ? `Intereses de «${s.accounts.find(a => a.id === o.key.slice(REINVEST.length))?.name ?? 'cuenta borrada'}»: ${o.value === '1' ? 'se invierten' : 'cuentan como ingreso'}` : tripText(s, o) || dueText(s, o) || [o.name ?? o.description, o.type && table === 'Accounts' ? ACCOUNT_TYPES[o.type] : '', Number.isInteger(o.amount ?? o.openingBalance) ? formatMoney(o.amount ?? o.openingBalance) : '', table === 'Transactions' ? formatDate(o.bankDate || o.expectedDate || o.budgetDate) : '', s.label(o.categoryId), o.value].filter(Boolean).join(', ') || 'Versión';
export const notices = s => html`${!s.canEdit && html`<p class="why">Puedes consultar los datos, pero no cambiarlos. Pide a quien creó el documento que te comparta la edición en Google Drive.</p>`}
  ${s.conflicts.map(c => html`<section class="why"><h2>Dos cambios a la vez en «${c.options[0].name ?? c.options[0].description ?? 'un dato'}»</h2><p>No se ha perdido ninguno. Elegid con cuál os quedáis.</p>${c.options.map(o => html`<div class="pick"><p>${version(s, c.table, o)} <span class="dim">Guardado por ${s.person(o.updatedBy)}</span></p>${s.canEdit && html`<button type="button" class="btn" data-do="resolve" data-table="${c.table}" data-id="${c.id}" data-commit="${o.commitId}">Quedarme con este</button>`}</div>`)}</section>`)}
  ${s.damaged.length > 0 && html`<p class="why">Hay filas que la app no entiende y no está usando: ${s.damaged.slice(0, 5).map(d => `${d.table}, fila ${d.row}`).join('; ')}${s.damaged.length > 5 ? ` y ${s.damaged.length - 5} más` : ''}. Alguien las cambió a mano. Puedes recuperarlas desde el historial de versiones de Google.</p>`}
  ${s.unbalanced && html`<p class="why">Las cifras de este mes no cuadran entre sí. Descarga una copia en Configuración antes de seguir.</p>`}`;

function settingsView(s) {
  const type = s.config.periodType;
  return html`${top('Configuración', 'Familia, meses, documento y seguridad')}<div class="sheet">${s.notices}<div class="grid">
    <section class="wide"><h2>Apariencia</h2><div class="seg" role="group" aria-label="Apariencia">${[['', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([k, t]) => html`<button type="button" data-modo="${k}" aria-pressed="${getMode() === k}">${t}</button>`)}</div></section>
    <section><h2>Meses</h2><ul class="set"><li><div><h3>${PERIOD_TYPES[type]}${type === 'customCycle' ? `, desde el día ${s.config.cycleStartDay}` : ''}</h3><p class="dim">Así se reparten ingresos, gastos y presupuestos</p></div>${s.canEdit && button('Cambiar', 'period-type')}</li><li><div><h3>Sueldos de final de mes</h3><p class="dim">${salaryText(s)}</p></div>${s.canEdit && button('Cambiar', 'salaries', { aria: 'Cambiar cómo cuentan los sueldos' })}</li></ul>${type === 'manual' && html`<ul class="rows">${s.model.data.stored.slice().sort((a, b) => b.startDate.localeCompare(a.startDate)).slice(0, 12).map(p => html`<li class="two"><div><p>${p.name}</p><p class="dim">Del ${formatDate(p.startDate)} al ${formatDate(p.endDate)}</p></div>${p.status === 'closed' ? html`<span class="dim">Cerrado</span>` : s.canEdit && edit('period', p.id, p.name)}</li>`)}</ul>${s.canEdit && button('Añadir periodo', 'period')}`}</section>
    <section><h2>Familia</h2><ul class="set">${s.users.map(u => html`<li><h3>${u.name}</h3><p class="dim full">${u.email}</p></li>`)}</ul><h3>Invitar a alguien</h3><ol class="how"><li><a href="${s.driveUrl}" target="_blank" rel="noopener noreferrer">Abre el documento en Google</a> y pulsa «Compartir». Añade su cuenta como editor y deja el acceso general en «Restringido».</li><li>Envíale el enlace de invitación. Sin el paso anterior, el enlace no da acceso a nada.</li></ol>${button('Copiar enlace de invitación', 'invite')}</section>
    ${mailboxSection(s)}
    <section><h2>Documento</h2><ul class="set"><li><div><h3>Copia de seguridad</h3><p class="dim">Descarga todo, con su historial. El archivo no va cifrado: guárdalo en un lugar privado.</p></div>${button('Descargar', 'export')}</li><li><div><h3>Cambiar de documento</h3><p class="dim">El actual sigue en Google Drive</p></div>${button('Cambiar', 'change')}</li></ul></section>
    <section><h2>Este dispositivo</h2><ul class="set"><li><div><h3>Copia de las cuentas</h3><p class="dim">${keeps() ? `Con los datos ${asOf(s.provider.loadedAt)}. Sirve para abrir la app sin esperar a Google. No va cifrada: la puede ver quien use este dispositivo desbloqueado.` : 'No se guarda. Cada vez que abras la app habrá que entrar con Google.'}</p></div>${keeps() ? button('Borrar', 'copy-off', { aria: 'Borrar la copia de las cuentas' }) : button('Guardar', 'copy-on', { aria: 'Guardar una copia de las cuentas' })}</li><li><div><h3>${s.user.email}</h3><p class="dim">Al cerrar la sesión se borran de aquí la copia y la cuenta. El documento sigue en Google Drive.</p></div>${button('Cerrar sesión', 'out')}</li><li><div><h3>Desvincular la app</h3><p class="dim">Retira el permiso concedido en Google</p></div>${button('Desvincular', 'revoke')}</li></ul></section></div></div>`;
}
/** La parte del sueldo se llama como la categoría de sus pagos. */
const called = (s, k, t) => k === 'cuotas' ? dueTitle(s) : t;
const moreView = s => html`${top('Más')}<div class="sheet">${MENU.map(([title, list]) => [title, list.filter(([, , daily]) => !daily)]).filter(([, list]) => list.length).map(([title, list]) => html`<section class="menu"><h2>${title}</h2><ul>${list.map(([k, t]) => html`<li><a href="#${k}"><span class="tile" style="--t:${COLORS[k] ?? TINT.interna}">${icon(k)}</span><span>${called(s, k, t)}</span></a></li>`)}</ul></section>`)}</div>`;
export const VIEWS = { ...MONTH_VIEWS, ...PLAN_VIEWS, ...ACCOUNT_VIEWS, configuracion: settingsView, mas: moreView, categorias: categoriesView, importar: importView, asignar: sortingView, anotado: notedView, extractos: statementsView, cuotas: duesView, viajes: tripsView };
/** Asignar categorías y repasar lo anotado no tienen sitio propio en el menú: forman parte de Movimientos. Abajo, en el móvil, Importar e Inversiones tampoco. */
const place = view => view === 'asignar' || view === 'anotado' ? 'movimientos' : view, below = view => view === 'inversiones' || view === 'importar' ? 'movimientos' : place(view);

export const navigation = (view, s) => MENU.map(([title, list]) => html`<div class="part">${title && html`<p>${title}</p>`}${list.map(([k, t]) => html`<a href="#${k}" ${k === place(view) ? html`aria-current="page"` : ''}>${icon(k)}${called(s, k, t)}</a>`)}</div>`);
export const tabs = (view, canEdit) => { const at = ['inicio', 'movimientos', 'planificacion'].includes(below(view)) ? below(view) : 'mas', tab = (k, t) => html`<a href="#${k}" ${k === at ? html`aria-current="page"` : ''}>${icon(k)}${t}</a>`; return html`${tab('inicio', 'Inicio')}${tab('movimientos', 'Movimientos')}${canEdit && html`<button type="button" class="add" data-do="add"><span>${icon('plus')}</span>Añadir</button>`}${tab('planificacion', 'Planes')}${tab('mas', 'Más')}`; };
export const reauth = (email, problem = '') => html`<h2 id="auth-t">Falta el permiso de Google</h2><p>Hace falta para guardar y para traer lo nuevo, y dura más o menos una hora. Continúa con ${email} y seguirás donde estabas, sin perder lo escrito.</p><p class="neg" role="alert" id="auth-error">${problem}</p><div class="acts"><button class="btn main" data-auth="go">Continuar con Google</button><button class="btn" data-auth="no">Ahora no</button></div>`;
