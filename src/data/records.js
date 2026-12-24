// Historial de versiones. Nunca se modifica una fila: cada cambio añade otra con el mismo id y la versión siguiente.
import { CONTROL, TABLES, isId, validate } from './schema.js';

/** Fila de la hoja (según su cabecera) → registro. Lanza InvalidDataError si alguien la ha estropeado a mano. */
export function decode(table, header, cells) {
  const raw = Object.fromEntries(header.map((h, i) => [h, cells[i] === '' || cells[i] === undefined ? null : cells[i]]).filter(([h]) => CONTROL.includes(h) || h in TABLES[table]));
  if (!isId(raw.id) || !Number.isSafeInteger(raw.version) || raw.version < 1 || !raw.commitId) throw new Error('Fila sin identificador o versión válidos');
  const control = { id: raw.id, version: raw.version, deleted: raw.deleted === true, updatedAt: String(raw.updatedAt ?? ''), updatedBy: String(raw.updatedBy ?? ''), commitId: String(raw.commitId) };
  return { ...control, ...validate(table, raw) };
}

/** Versiones → estado actual. Si dos personas guardaron la misma versión, se conservan ambas y se marca el conflicto. */
export function fold(rows) {
  const byId = new Map();
  for (const r of rows) byId.set(r.id, [...(byId.get(r.id) || []), r]);
  const current = new Map(), conflicts = [];
  for (const [id, all] of byId) {
    const top = Math.max(...all.map(r => r.version)), seen = new Map();
    for (const r of all) if (r.version === top && !seen.has(r.commitId)) seen.set(r.commitId, r);
    const options = [...seen.values()].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.commitId.localeCompare(b.commitId));
    current.set(id, options[0]);
    if (options.length > 1) conflicts.push({ id, options });
  }
  return { current, conflicts };
}
