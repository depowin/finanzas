// Contrato de acceso a datos. El resto de la app solo conoce esta clase; Google Sheets o PocketBase son detalles.
// Un proveedor concreto implementa: load(), write(rows) y getCapabilities().
import { fold } from './records.js';
import { TABLES, SCHEMA_VERSION, newId, validate } from './schema.js';
import { ConflictError, InvalidDataError } from './errors.js';

export class DataProvider {
  constructor({ author = '', now = () => new Date() } = {}) { this.author = author; this.now = now; this.reset(); }
  reset() { this.rows = Object.fromEntries(Object.keys(TABLES).map(t => [t, []])); this.damaged = []; this.state = {}; this.refold(); }
  refold(tables = Object.keys(TABLES)) { for (const t of tables) this.state[t] = fold(this.rows[t]); }

  /** Registros vigentes de una tabla. */
  list(table) { return [...this.state[table].current.values()].filter(r => !r.deleted); }
  /** Registros borrados. */
  discarded(table) { return [...this.state[table].current.values()].filter(r => r.deleted); }
  get(table, id) { const r = this.state[table].current.get(id); return r && !r.deleted ? r : null; }
  conflicts() { return Object.entries(this.state).flatMap(([table, s]) => s.conflicts.map(c => ({ table, ...c }))); }

  /**
   * Guarda varios cambios juntos, o ninguno.
   * Cada cambio: { table, op: 'create' | 'update' | 'delete' | 'discard', record }. discard anota algo que no va a ocurrir: nace borrado. Para modificar o borrar, record lleva la versión que la persona vio.
   */
  async commit(changes) {
    const commitId = newId(), stamp = { updatedAt: this.now().toISOString(), updatedBy: this.author, commitId }, rows = [], touched = new Map();
    for (const { table, op, record } of changes) {
      if (!TABLES[table]) throw new InvalidDataError(`Tabla desconocida: ${table}`);
      const id = record.id || newId(), old = this.state[table].current.get(id);
      if (touched.has(id)) throw new InvalidDataError('Un registro aparece dos veces en el mismo guardado.');
      let row;
      if (op === 'create' || op === 'discard') {
        const data = validate(table, record);
        // Reintentar un alta que sí llegó a guardarse no la duplica.
        if (old) { if (!old.deleted && Object.keys(data).every(k => old[k] === data[k])) { touched.set(id, { table, row: old }); continue; } throw new ConflictError('Ese registro ya existe.'); }
        row = { id, version: 1, deleted: op === 'discard', ...stamp, ...data };
      } else {
        // Lo mismo al repetir un cambio o un borrado que ya se guardó.
        if (old?.version === record.version + 1 && old.updatedBy === this.author && (op === 'delete' ? old.deleted : !old.deleted && Object.entries(validate(table, { ...old, ...record })).every(([k, v]) => old[k] === v))) { touched.set(id, { table, row: old }); continue; }
        if (!old || old.deleted) throw new ConflictError('Otra persona borró este registro.');
        if (record.version !== old.version) throw new ConflictError('Otra persona cambió este registro mientras lo editabas.');
        row = { ...old, ...(op === 'delete' ? {} : validate(table, { ...old, ...record })), id, version: old.version + 1, deleted: op === 'delete', ...stamp };
      }
      touched.set(id, { table, row }); rows.push({ table, row });
    }
    this.checkReferences(touched);
    if (rows.length) await this.write(rows, commitId);
    return changes.length === touched.size ? [...touched.values()].map(t => this.state[t.table].current.get(t.row.id)) : [];
  }
  checkReferences(touched) {
    const alive = (table, id) => touched.has(id) ? touched.get(id).table === table && !touched.get(id).row.deleted : Boolean(this.get(table, id));
    for (const { table, row } of touched.values()) if (!row.deleted) for (const [name, f] of Object.entries(TABLES[table])) if (f.type === 'ref' && row[name] && !alive(f.table, row[name])) throw new InvalidDataError(`${table}.${name} apunta a un registro que no existe.`);
    const gone = [...touched.values()].filter(t => t.row.deleted);
    for (const { table: target, row: { id } } of gone) for (const [table, fields] of Object.entries(TABLES)) {
      const names = Object.entries(fields).filter(([, f]) => f.type === 'ref' && f.table === target).map(([n]) => n);
      if (names.length && this.list(table).some(r => !touched.get(r.id)?.row.deleted && names.some(n => (touched.get(r.id)?.row ?? r)[n] === id))) throw new InvalidDataError('No se puede borrar: hay otros datos que dependen de este registro.');
    }
  }
  /** Resuelve un conflicto quedándose con una de las versiones: añade una versión nueva por encima de ambas. */
  async resolve(table, id, chosenCommitId) {
    const c = this.state[table].conflicts.find(x => x.id === id), pick = c?.options.find(o => o.commitId === chosenCommitId);
    if (!pick) throw new ConflictError('Ese conflicto ya está resuelto.');
    const commitId = newId();
    await this.write([{ table, row: { ...pick, version: pick.version + 1, updatedAt: this.now().toISOString(), updatedBy: this.author, commitId } }], commitId);
  }

  getAccounts() { return this.list('Accounts'); }
  getTransactions() { return this.list('Transactions'); }
  getPeriods() { return this.list('FinancialPeriods'); }
  getBudgets() { return this.list('Budgets'); }
  getConfig() { return Object.fromEntries(this.list('Config').map(c => [c.key, c.value])); }
  async save(table, record) { return (await this.commit([{ table, op: record.version ? 'update' : 'create', record }]))[0]; }
  async remove(table, { id, version }) { await this.commit([{ table, op: 'delete', record: { id, version } }]); }
  saveTransaction(t) { return this.save('Transactions', t); }
  updateTransaction(t) { return this.save('Transactions', t); }
  deleteTransaction(t) { return this.remove('Transactions', t); }
  /** Guarda a la vez la foto del cierre y el estado del periodo. Un periodo reabierto conserva su cierre anterior en el historial. */
  closePeriod(period, closure) {
    const known = period.version ? this.list('PeriodClosures').find(c => c.periodId === period.id) : null;
    return this.commit([{ table: 'FinancialPeriods', op: period.version ? 'update' : 'create', record: { ...period, status: 'closed' } }, { table: 'PeriodClosures', op: known ? 'update' : 'create', record: { reason: null, ...closure, periodId: period.id, ...(known ? { id: known.id, version: known.version } : {}) } }]);
  }

  /** Copia completa, con historial. Sirve de copia de seguridad y de archivo de migración. */
  exportAll() { return { format: 'finanzas', schemaVersion: SCHEMA_VERSION, exportedAt: this.now().toISOString(), tables: structuredClone(this.rows) }; }

  /** Valores iniciales de un documento nuevo. */
  seed(user) {
    const c = (table, record) => ({ table, op: 'create', record });
    return this.commit([
      ...Object.entries({ schemaVersion: String(SCHEMA_VERSION), currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'es', periodType: 'calendarMonth' }).map(([key, value]) => c('Config', { key, value })),
      ...(user ? [c('Users', user)] : []),
      ...['Sueldo', 'Ayudas', 'Intereses', 'Otros ingresos'].map(name => c('Categories', { name, kind: 'income' })),
      ...['Vivienda', 'Suministros', 'Supermercado', 'Transporte', 'Ocio', 'Hijos', 'Salud', 'Ropa', 'Préstamos', 'Seguros', 'Otros gastos'].map(name => c('Categories', { name, kind: 'expense' }))
    ]);
  }
}
