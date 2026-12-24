// Periodos financieros: mes natural, ciclo personalizado (por ejemplo, del 28 al 27) o fechas elegidas a mano.
import { MONTHS, addDays, addMonths, shortDate } from './dates.js';

const year = iso => iso.slice(0, 4);
function describe(from, to) {
  const month = MONTHS[from.slice(5, 7) - 1], whole = from.endsWith('-01') && to === addDays(addMonths(from, 1), -1);
  return whole ? { name: month, label: year(from) } : { name: `${shortDate(from)} a ${shortDate(to)}`, label: year(to) };
}
function naturalEnd(from, type, startDay) {
  if (type === 'manual') return addDays(addMonths(from, 1), -1);
  const day = type === 'customCycle' ? startDay : 1, start = addMonths(from, 0, day);
  return addDays(start > from ? start : addMonths(from, 1, day), -1);
}
/**
 * Lista continua de periodos que cubre [first, last], sin huecos ni solapes.
 * Los periodos cerrados no cambian aunque después se elija otro tipo de periodo. Los manuales guardados tampoco.
 */
export function buildPeriods({ type = 'calendarMonth', startDay = 1, stored = [], first, last }) {
  const fixed = stored.filter(p => p.status === 'closed' || type === 'manual').sort((a, b) => a.startDate.localeCompare(b.startDate)), out = [];
  let from = fixed[0] && fixed[0].startDate <= first ? fixed[0].startDate : type === 'manual' ? first : addMonths(first, 0, type === 'customCycle' ? startDay : 1);
  if (from > first) from = addMonths(from, -1, startDay);
  while (from <= last) {
    const hit = fixed.find(p => p.startDate <= from && p.endDate >= from), next = fixed.find(p => p.startDate > from);
    let to = hit ? hit.endDate : naturalEnd(from, type, startDay);
    if (!hit && next && next.startDate <= to) to = addDays(next.startDate, -1);
    const row = hit ?? stored.find(p => p.startDate === from && p.endDate === to) ?? null;
    out.push({ from, to, row, closed: row?.status === 'closed', ...(hit && type === 'manual' && hit.startDate === from ? { name: hit.name, label: year(to) } : describe(from, to)) });
    from = addDays(to, 1);
  }
  return out;
}
export const periodOf = (periods, date) => periods.find(p => p.from <= date && p.to >= date) ?? null;
