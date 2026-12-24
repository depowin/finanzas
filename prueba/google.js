// Acceso a Google: el token vive solo en esta variable y se pierde al cerrar la página.
import { CLIENT_ID } from './config.js';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let token = null, expires = 0, client = null, pending = null, pickerReady = null;

const loadScript = src => new Promise((ok, ko) => {
  const s = document.createElement('script'); s.src = src; s.async = true;
  s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el código de Google. Revisa la conexión o el bloqueador de anuncios.'));
  document.head.append(s);
});

export async function prepare() {
  if (!CLIENT_ID) throw new Error('Falta el identificador de cliente en config.js.');
  await loadScript('https://accounts.google.com/gsi/client');
  client = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => {
      const p = pending; pending = null; if (!p) return;
      if (r.error) return p.ko(new Error(`Google respondió: ${r.error}`));
      if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return p.ko(new Error('No se concedió el permiso para los archivos elegidos. Marca la casilla al entrar.'));
      token = r.access_token; expires = Date.now() + Number(r.expires_in) * 1000; p.ok(Number(r.expires_in));
    },
    error_callback: e => { const p = pending; pending = null; p?.ko(new Error(({ popup_failed_to_open: 'El navegador bloqueó la ventana de Google.', popup_closed: 'Se cerró la ventana de Google antes de terminar.' })[e.type] || `Error al entrar: ${e.type}`)); }
  });
  pickerReady = loadScript('https://apis.google.com/js/api.js').then(() => new Promise((ok, ko) => gapi.load('picker', { callback: ok, onerror: () => ko(new Error('No se pudo cargar el selector de archivos.')) })));
  pickerReady.catch(() => {});
}

// Debe llamarse desde un toque: si no, el navegador bloquea la ventana.
export const signIn = (prompt = '') => new Promise((ok, ko) => { pending = { ok, ko }; client.requestAccessToken({ prompt }); });
export const signedIn = () => Boolean(token) && Date.now() < expires;
export const forget = () => { token = null; expires = 0; };
export const revoke = () => new Promise(ok => { const t = token; forget(); t ? google.accounts.oauth2.revoke(t, ok) : ok(); });

async function api(url, method = 'GET', body) {
  if (!signedIn()) throw new Error('La sesión ha caducado. Vuelve a entrar.');
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google respondió ${r.status}: ${j.error?.message || 'sin detalle'}`);
  return j;
}
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const whoAmI = async () => (await api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user.emailAddress;
export const createSheet = async () => (await api(SHEETS, 'POST', { properties: { title: 'Prueba de acceso (datos ficticios)', locale: 'es_ES', timeZone: 'Europe/Berlin' }, sheets: [{ properties: { title: 'prueba' } }] })).spreadsheetId;
export const append = (id, rows) => api(`${SHEETS}/${encodeURIComponent(id)}/values/prueba!A:C:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, 'POST', { values: rows });
export const readRows = async id => (await api(`${SHEETS}/${encodeURIComponent(id)}/values/prueba!A:C?valueRenderOption=UNFORMATTED_VALUE`)).values || [];

export async function pick() {
  await pickerReady;
  return new Promise((ok, ko) => {
    const P = google.picker, view = m => new P.DocsView(P.ViewId.SPREADSHEETS).setMode(P.DocsViewMode.LIST).setOwnedByMe(m);
    // El número de proyecto es el principio del identificador de cliente. Sin él, drive.file no da acceso al archivo elegido.
    new P.PickerBuilder().setAppId(CLIENT_ID.split('-')[0]).setOAuthToken(token).setOrigin(location.origin).setLocale('es')
      .addView(view(false)).addView(view(true)).setMaxItems(1).setSize(Math.min(innerWidth - 16, 700), Math.min(innerHeight - 16, 600))
      .setCallback(d => { if (d.action === P.Action.PICKED) ok(d.docs[0].id); else if (d.action === P.Action.CANCEL) ko(new Error('Se cerró el selector sin elegir la hoja.')); else if (d.action === 'error') ko(new Error('El selector de Google dio un error.')); })
      .build().setVisible(true);
  });
}
