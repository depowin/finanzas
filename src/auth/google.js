// Sesión de Google. El token vive solo en la variable privada de este módulo y desaparece al cerrar o recargar.
import { CLIENT_ID, SCOPE } from '../config.js';
import { AppError, NetworkError } from '../data/errors.js';

let token = null, expires = 0, client = null, pending = null, picker = null;

const loadScript = src => new Promise((ok, ko) => {
  const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok;
  s.onerror = () => { s.remove(); ko(new NetworkError('No se pudo cargar el acceso de Google. Revisa la conexión o el bloqueador de anuncios.')); };
  document.head.append(s);
});
const settle = (kind, value) => { const p = pending; pending = null; p?.[kind](value); };

export async function prepare() {
  if (client) return;
  await loadScript('https://accounts.google.com/gsi/client');
  client = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => {
      if (r.error) return settle('ko', new AppError(r.error === 'access_denied' ? 'Google no concedió el acceso a esta cuenta.' : 'Google no pudo completar el acceso.'));
      if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return settle('ko', new AppError('Falta el permiso para los archivos de la app. Vuelve a entrar y marca la casilla.'));
      // Un minuto de margen para no empezar un guardado con el token a punto de caducar.
      token = r.access_token; expires = Date.now() + (Number(r.expires_in) - 60) * 1000; settle('ok');
    },
    error_callback: e => settle('ko', new AppError(({ popup_failed_to_open: 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes para esta página.', popup_closed: 'Se cerró la ventana de Google antes de terminar.' })[e.type] || 'Google no pudo completar el acceso.'))
  });
}
/** Debe llamarse desde un toque; si no, el navegador bloquea la ventana. */
export function signIn({ choose = false, email } = {}) {
  settle('ko', new AppError('Se inició otro acceso.'));
  return new Promise((ok, ko) => { pending = { ok, ko }; client.requestAccessToken({ prompt: choose ? 'select_account' : '', ...(email ? { login_hint: email } : {}) }); });
}
export const getToken = () => token && Date.now() < expires ? token : null;
export const signOut = () => { token = null; expires = 0; };
/** Retira en Google el permiso concedido a la app. */
export const revoke = () => new Promise(ok => { const t = token; signOut(); if (t) google.accounts.oauth2.revoke(t, ok); else ok(); });

/** Selector de Google Drive. Elegir el archivo es lo que da permiso a la app con drive.file. Devuelve null si se cancela. */
export const pickDocument = preselected => pick(P => { const view = () => new P.DocsView(P.ViewId.SPREADSHEETS).setMode(P.DocsViewMode.LIST); return preselected ? [view().setFileIds(preselected)] : [view().setOwnedByMe(false), view().setOwnedByMe(true)]; });
/** Lo mismo con una carpeta que creó otra persona de la familia. */
export const pickFolder = id => pick(P => [new P.DocsView(P.ViewId.FOLDERS).setMode(P.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(true).setFileIds(id)]);
async function pick(build) {
  picker ??= loadScript('https://apis.google.com/js/api.js').then(() => new Promise((ok, ko) => gapi.load('picker', { callback: ok, onerror: () => ko(new NetworkError('No se pudo cargar el selector de Google.')) })));
  try { await picker; } catch (e) { picker = null; throw e; }
  const P = google.picker, views = build(P);
  return new Promise((ok, ko) => {
    // Sin el número de proyecto, Google no asocia el archivo elegido a la app.
    const b = new P.PickerBuilder().setAppId(CLIENT_ID.split('-')[0]).setOAuthToken(getToken()).setOrigin(location.origin).setLocale('es').setMaxItems(1).setSize(Math.min(innerWidth - 16, 720), Math.min(innerHeight - 16, 620))
      .setCallback(d => { if (d.action === P.Action.PICKED) ok(d.docs[0].id); else if (d.action === P.Action.CANCEL) ok(null); else if (d.action === 'error') ko(new AppError('El selector de Google dio un error.')); });
    views.forEach(v => b.addView(v)); b.build().setVisible(true);
  });
}
