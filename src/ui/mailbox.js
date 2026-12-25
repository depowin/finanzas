// Configurar cómo se anota sin entrar en Google: el icono, el buzón, los móviles enlazados y el bot de Telegram.
import { html } from './html.js';
import { button } from './common.js';
import { check, field, form, text } from './forms.js';
import { formatDate, today } from '../domain/dates.js';
import { AppError } from '../data/errors.js';
import { ask, LATEST, mailboxUrl, savedMailbox, saveMailbox } from '../note/mailbox.js';
import { secret } from '../note/script.js';

const day = at => formatDate(today(new Date(at)));
const item = (title, about, action) => html`<li><div><h3>${title}</h3><p class="dim">${about}</p></div>${action}</li>`;
/** mail: lo que contestó el buzón la última vez, { known, error, here, phones, chats, telegram, bot }. */
export function mailboxSection(s) {
  const saved = savedMailbox(s.config), ready = Boolean(saved?.url), m = s.mail ?? {}, ok = ready && m.known && !m.error;
  return html`<section><h2>Anotar sin entrar</h2><ul class="set">
    ${item('Icono «Anotar»', 'Mantén pulsado el icono de Remanso y arrastra «Anotar» a la pantalla de inicio. Si no sale, vuelve a instalar la app.', html`<a class="btn" href="#anotar">Probar</a>`)}
    ${item('Buzón', !ready ? 'Guarda lo anotado hasta que alguien abre Remanso. Sin él, cada nota espera en su móvil.' : m.error ? m.error : m.known ? m.waiting ? `Funciona. Hay ${m.waiting === 1 ? '1 nota' : `${m.waiting} notas`} por pasar a las cuentas.` : m.version < LATEST ? 'Funciona, pero hay un código más nuevo. Pulsa «Cambiar» para copiarlo.' : 'Funciona' : 'Comprobando…', s.canEdit && button(ready ? 'Cambiar' : 'Crear', 'mailbox', { aria: `${ready ? 'Cambiar' : 'Crear'} el buzón` }))}
    ${ok && html`${m.phones.map(p => item(`Dispositivo de ${p.name || 'alguien'}${p.id === m.here ? ' (este)' : ''}`, `Enlazado el ${day(p.at)}`, s.canEdit && button('Quitar', 'unlink', { id: p.id, kind: 'phone', aria: `Quitar el dispositivo de ${p.name}` }, 'link')))}
      ${s.canEdit && !m.phones.some(p => p.id === m.here) && item('Este dispositivo', 'Aún no envía sus notas al buzón. Se enlaza solo la primera vez que anotas.', button('Enlazar', 'link-phone'))}
      ${m.telegram ? m.bot ? html`${item('Bot de Telegram', `@${m.bot}`, s.canEdit && button('Quitar', 'bot-off', { aria: 'Quitar el bot' }, 'link'))}${m.chats.map(c => item(`Telegram de ${c.name || 'alguien'}`, `Vinculado el ${day(c.at)}`, s.canEdit && button('Quitar', 'unlink', { id: c.id, kind: 'chat', aria: `Quitar el Telegram de ${c.name}` }, 'link')))}${s.canEdit && item('Tu Telegram', 'Cada persona vincula el suyo desde aquí. A nadie más le contesta el bot.', button('Vincular', 'chat', { aria: 'Vincular mi Telegram' }))}`
        : s.canEdit && item('Bot de Telegram', 'Mándale un mensaje y se anota solo. Telegram guarda esos mensajes.', button('Añadir', 'bot', { aria: 'Añadir el bot de Telegram' })) : s.canEdit && item('Bot de Telegram', 'Este buzón se creó sin Telegram. Para añadirlo, copia otra vez el código.', button('Añadir', 'mailbox', { aria: 'Añadir Telegram al buzón' }))}`}</ul></section>`;
}

export const MAILBOX_FORMS = {
  /** data.scripts: el código ya preparado, con y sin Telegram; data.key: la clave que lleva. */
  mailbox: {
    open: (s, { url }) => form(url ? 'Cambiar el buzón' : 'Crear el buzón', html`<p>Es un programa pequeño en tu cuenta de Google que guarda lo que anotáis hasta que alguien abre Remanso. No puede ver vuestro documento, tu Drive ni tu correo. Se hace una vez y es más cómodo desde un ordenador.</p>
      <ol class="how"><li>${check('telegram', 'Con bot de Telegram', true)}${button('Copiar el código', 'mailbox-copy')}<span class="dim" role="status" id="copied"></span><textarea id="script" readonly hidden rows="5" aria-label="Código del buzón"></textarea></li>
      ${url ? html`<li>Abre <a href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">tus proyectos de Apps Script</a>, entra en el del buzón, borra lo que hay, pega el código y guarda.</li><li>Pulsa «Implementar», «Gestionar implementaciones», el lápiz, y en «Versión» elige «Nueva versión». Así la dirección no cambia.</li>`
        : html`<li>Abre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">un proyecto nuevo de Apps Script</a>, borra lo que hay, pega el código y guarda.</li><li>Pulsa «Implementar», «Nueva implementación» y, en la rueda, elige «Aplicación web».</li><li>En «Ejecutar como» déjate a ti, y en «Quién tiene acceso» elige «Cualquier usuario». Sin la clave, nadie puede usarlo.</li>`}
      <li class="tg">Google pide permiso para que el buzón se conecte con Telegram y avisa de que no ha verificado la app. Es tu propio código: entra en «Configuración avanzada» y continúa. Si lo bloquea, vuelve al paso 1 y copia el código sin Telegram.</li><li>Copia la dirección de la aplicación web y pégala aquí.</li></ol>
      ${field('Dirección del buzón', 'url', html`type="url" autocomplete="off" required placeholder="https://script.google.com/…/exec" value="${url ?? ''}"`)}<p class="dim">No enseñes el código a nadie: lleva la clave de vuestro buzón.</p>`, 'Comprobar y guardar', url && button('Dejar de usarlo', 'mailbox-off', {}, 'btn neg')),
    draft: (s, { key }) => ({ key }),
    save(s, f, { key }) { const url = mailboxUrl(text(f, 'url')); return { before: () => ask({ url, key }, 'hello'), changes: saveMailbox(s.model, { key, url }), message: 'El buzón funciona' }; }
  },
  bot: {
    open: () => form('Añadir el bot de Telegram', html`<ol class="how"><li>Abre <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">BotFather</a>, el bot oficial de Telegram para crear bots, y envíale <b>/newbot</b>.</li><li>Dale un nombre y un usuario que acabe en «bot». Que no lleve vuestro apellido: cualquiera puede encontrarlo, aunque solo os conteste a vosotros.</li><li>Copia el token que te da y pégalo aquí.</li></ol>${field('Token', 'token', html`autocomplete="off" spellcheck="false" required`)}<p class="dim">El token se guarda en el buzón, no en el documento ni en este dispositivo.</p>`),
    draft: () => ({}),
    save(s, f) { const token = text(f, 'token').match(/\d{5,}:[\w-]{30,}/)?.[0], mail = savedMailbox(s.config); if (!token) throw new AppError('El token tiene un número, dos puntos y letras. Cópialo entero.', { at: 'token' }); return { before: () => ask(mail, 'bot', { token, url: mail.url, secret: secret() }), changes: [], message: 'Bot añadido. Ahora vincula tu Telegram.' }; }
  },
  chat: {
    open: (s, { link }) => html`<h2 id="dlg-t">Vincular tu Telegram</h2><ol class="how"><li>Abre el bot en el móvil o en el ordenador donde usas Telegram.</li><li>Pulsa «Iniciar». Te contestará que ya está listo.</li></ol><p class="dim">El enlace vale una vez y durante una hora. Quien lo use podrá anotar gastos.</p><div class="acts below"><a class="btn main" href="${link}" target="_blank" rel="noopener noreferrer">Abrir en Telegram</a>${button('Hecho', 'close')}</div>`,
    draft: () => ({}), save: () => ({ changes: [], message: '' })
  }
};
