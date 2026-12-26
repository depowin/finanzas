// Decir si los intereses de una cuenta se invierten solos. Devuelve cambios para DataProvider.commit().
import { newId } from '../data/schema.js';
import { REINVEST, reinvestRule } from '../domain/reinvested.js';

/** Si coincide con lo que la app ya supone, no hace falta guardar nada. */
export function setReinvest({ data }, accountId, on) {
  const key = REINVEST + accountId, old = data.configRows.find(r => r.key === key), value = on ? '1' : '0';
  if (reinvestRule(data).usual(accountId) === on) return old ? [{ table: 'Config', op: 'delete', record: { id: old.id, version: old.version } }] : [];
  return old?.value === value ? [] : [{ table: 'Config', op: old ? 'update' : 'create', record: { ...(old ?? { id: newId(), key }), value } }];
}
