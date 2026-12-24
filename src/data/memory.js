// Proveedor en memoria: pruebas y modo de demostración. No guarda nada.
import { DataProvider } from './provider.js';
export class MemoryProvider extends DataProvider {
  async load() { return this; }
  async write(rows) { for (const { table, row } of rows) this.rows[table].push(row); this.refold([...new Set(rows.map(r => r.table))]); }
  async getCapabilities() { return { canEdit: true, owner: true }; }
}
