// Lo que se registró solo, desde «Anotar» o Telegram, queda marcado hasta que alguien lo repasa en la app.
import { newId } from '../data/schema.js';

/** Clave de la tabla Config: `por-repasar:<movimiento>` → '1'. Se borra al darlo por bueno, al guardarlo desde el formulario o al borrar el movimiento. */
const TO_REVIEW = 'por-repasar:';
const day = t => t.bankDate || t.expectedDate || t.budgetDate;
export const askReview = ({ data }, id) => TO_REVIEW + id in data.config ? [] : [{ table: 'Config', op: 'create', record: { id: newId(), key: TO_REVIEW + id, value: '1' } }];
/** ids: movimientos ya repasados. */
export const notedDone = ({ data }, ids) => { const keys = new Set(ids.map(id => TO_REVIEW + id)); return data.configRows.filter(r => keys.has(r.key)).map(({ id, version }) => ({ table: 'Config', op: 'delete', record: { id, version } })); };
/** Movimientos por repasar, del más nuevo al más antiguo. twin: hay otro igual ese día, así que puede estar dos veces. */
export function unreviewed({ counted: data }) {
  return data.transactions.filter(t => TO_REVIEW + t.id in data.config).sort((a, b) => day(b).localeCompare(day(a)) || b.updatedAt.localeCompare(a.updatedAt))
    .map(t => ({ t, twin: data.transactions.some(x => x.id !== t.id && x.amount === t.amount && x.type === t.type && day(x) === day(t)) }));
}
