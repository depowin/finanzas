// Las fechas son texto AAAA-MM-DD, sin hora ni zona. Como texto se comparan y ordenan bien.
export function isDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return Boolean(m) && make(+m[1], +m[2], +m[3]) === text;
}
const make = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const parts = iso => iso.split('-').map(Number);
export const formatDate = iso => iso.split('-').reverse().join('.');
export const today = (now = new Date(), timeZone = 'Europe/Berlin') => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
/** De cuándo son unos datos: «de hoy, 14:32», «de ayer, 09:05» o «del 23.12.2026». */
export function asOf(ms, now = new Date(), timeZone = 'Europe/Berlin') {
  const day = today(new Date(ms), timeZone), near = day === today(now, timeZone) ? 'hoy' : day === addDays(today(now, timeZone), -1) ? 'ayer' : ''; if (!near) return `del ${formatDate(day)}`;
  return `de ${near}, ${new Intl.DateTimeFormat('es-ES', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)}`;
}
export const addDays = (iso, n) => { const [y, m, d] = parts(iso); return make(y, m, d + n); };
/** Mismo día n meses después; si ese mes no lo tiene, su último día. day permite conservar el 31 de una fecha recortada. */
export function addMonths(iso, n, day = parts(iso)[2]) { const [y, m] = parts(iso), last = parts(make(y, m + n + 1, 0))[2]; return make(y, m + n, Math.min(day, last)); }
export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const shortDate = iso => { const [, m, d] = parts(iso); return `${d} ${MONTHS[m - 1].slice(0, 3).toLowerCase()}`; };
