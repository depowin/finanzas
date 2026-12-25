// Llamadas a Google con el token en memoria. No registra nada en la consola.
import { AccessError, AppError, NetworkError, SessionError } from './errors.js';

/** raw y type: para enviar un archivo en vez de datos. */
export function googleApi({ getToken, dropToken = () => {}, fetch = (...a) => globalThis.fetch(...a), wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  return async function call(url, { method = 'GET', body, raw, type } = {}) {
    for (let attempt = 0; ; attempt++) {
      const token = getToken(); if (!token) throw new SessionError('La sesión ha caducado.');
      let r;
      try { r = await fetch(url, { method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Authorization: `Bearer ${token}`, ...(body || raw ? { 'Content-Type': type ?? 'application/json' } : {}) }, body: raw ?? (body && JSON.stringify(body)) }); } catch (cause) { r = null; if (method !== 'GET' || attempt >= 2) throw new NetworkError('No hay conexión con Google.', { cause }); }
      if (r?.ok) return r.json();
      if (r?.status === 401) { dropToken(); throw new SessionError('La sesión ha caducado.'); }
      const busy = !r || r.status === 429 || r.status >= 500;
      if (busy && method === 'GET' && attempt < 2) { await wait(500 * 2 ** attempt); continue; }
      if (busy) throw new NetworkError('Google no responde ahora mismo.');
      const detail = (await r.json().catch(() => ({}))).error, reason = detail?.errors?.[0]?.reason || detail?.details?.find(d => d.reason)?.reason || '';
      if (/ratelimit/i.test(reason)) throw new NetworkError('Google pide esperar un momento antes de seguir.');
      if (/storageQuota/i.test(reason)) throw new AppError('No queda espacio en tu Google Drive.');
      if (r.status === 404 || r.status === 403) throw new AccessError('Esta cuenta no tiene acceso al documento.');
      throw new AppError(`Google rechazó la operación (${r.status}).`, { status: r.status });
    }
  };
}
