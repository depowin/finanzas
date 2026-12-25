// Repasar lo que se anotó sin entrar: qué se entendió en cada caso, para darlo por bueno o corregirlo.
import { html } from './html.js';
import { icon } from './drawings.js';
import { button, movementRow, top } from './common.js';

export function notedView(s) {
  const list = s.noted, n = list.length, account = t => s.accounts.find(a => a.id === t.accountId)?.name;
  const about = ({ t, twin }) => html`<p class="dim">${account(t)}${t.notes ? `. ${t.notes}` : ''}</p>${twin && html`<p><b>Hay otro igual ese día. Comprueba que no esté dos veces.</b></p>`}`;
  return html`<a class="back" href="#inicio">${icon('left')}Inicio</a>${top('Repasar lo anotado', n ? 'Ya está sumado a las cuentas. Toca el que quieras corregir.' : '')}<div class="sheet">${s.notices}
    ${n ? html`<ul class="rows">${list.map(x => movementRow(s, x.t, { about: about(x) }))}</ul>` : html`<p class="empty">Todo repasado. Lo próximo que anotes sin entrar aparecerá aquí.</p>`}
    ${n > 0 && s.canEdit && html`<div class="savebar"><div class="acts">${button(n === 1 ? 'Está bien' : `Están bien los ${n}`, 'noted-ok', {}, 'btn main')}</div></div>`}</div>`;
}
