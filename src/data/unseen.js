// Lo que se ve puede venir de una copia atrasada. Antes de guardar se relee el documento, y aquí se comprueba que nadie cambió entretanto lo que se va a tocar.
import { ConflictError } from './errors.js';

/** Foto de lo que se está viendo. Es barata: al releer, el proveedor hace mapas nuevos y no toca estos. */
export const view = provider => ({ ...provider.state });
/** Devuelve los cambios, o falla si otra persona guardó algo encima de lo que se veía. */
export function ifUnseen(provider, seen, changes, message) {
  for (const { table, op, record } of changes) {
    if (op !== 'update' && op !== 'delete') continue; const old = seen[table].current.get(record.id), now = provider.state[table].current.get(record.id);
    if (old && now && now.commitId !== old.commitId && now.updatedBy !== provider.author) throw new ConflictError(message);
  }
  return changes;
}
