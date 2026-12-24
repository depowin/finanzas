// Proveedor sobre Google Sheets. Solo añade filas; nunca sobrescribe ni borra.
import { DataProvider } from './provider.js';
import { decode } from './records.js';
import { SCHEMA_VERSION, TABLES, columns } from './schema.js';
import { AccessError, AppError, NetworkError } from './errors.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets', DRIVE = 'https://www.googleapis.com/drive/v3';
export const DOCUMENT_NAME = 'Finanzas familiares (no editar a mano)';
// Los textos viajan como stringValue, así que Google nunca los interpreta como fórmula.
const cell = v => v === null || v === undefined ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) } };

export const whoAmI = async call => { const { user } = await call(`${DRIVE}/about?fields=user(displayName,emailAddress)`); return { name: user.displayName || user.emailAddress, email: user.emailAddress }; };

export class SheetsProvider extends DataProvider {
  constructor({ call, documentId, ...rest }) { super(rest); this.call = call; this.documentId = documentId; }
  url(path = '') { return `${SHEETS}/${encodeURIComponent(this.documentId)}${path}`; }

  /** Crea en el Drive de quien entra un documento privado con todas las hojas. */
  static async create({ call, user, ...rest }) {
    const doc = await call(SHEETS, { method: 'POST', body: { properties: { title: DOCUMENT_NAME, locale: 'es_ES', timeZone: 'Europe/Berlin' }, sheets: Object.keys(TABLES).map((title, i) => {
      const cols = columns(title);
      return { properties: { sheetId: i + 1, title, gridProperties: { rowCount: 200, columnCount: cols.length, frozenRowCount: 1 } }, data: [{ rowData: [{ values: cols.map(cell) }] }], protectedRanges: [{ range: { sheetId: i + 1 }, warningOnly: true, description: 'La app gestiona estas filas' }] };
    }) } });
    const p = new SheetsProvider({ call, documentId: doc.spreadsheetId, author: user.email, ...rest });
    await p.open(user); return p;
  }

  /** Comprueba el acceso, lee todo y, si el documento está recién creado, escribe los valores iniciales. */
  async open(user) {
    this.capabilities = await this.getCapabilities();
    const { sheets } = await this.call(this.url('?fields=sheets.properties(sheetId,title)'));
    this.sheetIds = Object.fromEntries(sheets.map(s => [s.properties.title, s.properties.sheetId]));
    if (!('Config' in this.sheetIds) || !('Transactions' in this.sheetIds)) throw new AppError('Ese archivo no es un documento de esta app.');
    const missing = Object.keys(TABLES).filter(t => !(t in this.sheetIds)); if (missing.length) throw new AppError(`Al documento le faltan hojas: ${missing.join(', ')}. Recupéralas desde el historial de versiones de Google.`);
    await this.load();
    const v = Number(this.getConfig().schemaVersion || 0);
    if (v > SCHEMA_VERSION) throw new AppError('El documento lo usa una versión más nueva de la app. Recarga la página para actualizarla.');
    if (this.capabilities.canEdit) {
      if (!v) { if (Object.values(this.rows).some(r => r.length) || this.damaged.length) throw new AppError('Al documento le falta su configuración. Recupérala desde el historial de versiones de Google.'); await this.seed(user); } else if (user && !this.list('Users').some(u => u.email === user.email)) await this.save('Users', user);
    }
    return this;
  }
  async getCapabilities() {
    const f = await this.call(`${DRIVE}/files/${encodeURIComponent(this.documentId)}?fields=ownedByMe,trashed,capabilities(canEdit)&supportsAllDrives=true`);
    if (f.trashed) throw new AccessError('El documento está en la papelera de Google Drive.');
    return { canEdit: Boolean(f.capabilities?.canEdit), owner: Boolean(f.ownedByMe) };
  }
  async load(tables = Object.keys(TABLES)) {
    const query = tables.map(t => `ranges=${encodeURIComponent(t)}`).join('&');
    const { valueRanges } = await this.call(this.url(`/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS`));
    this.damaged = this.damaged.filter(d => !tables.includes(d.table)); this.headers ??= {};
    tables.forEach((table, i) => {
      const [header = [], ...body] = valueRanges[i].values || [];
      const absent = columns(table).filter(c => !header.includes(c)); if (absent.length) throw new AppError(`A la hoja ${table} le faltan columnas: ${absent.join(', ')}.`);
      this.headers[table] = header; this.rows[table] = [];
      body.forEach((cells, n) => { if (!cells.some(c => c !== '')) return; try { this.rows[table].push(decode(table, header, cells)); } catch { this.damaged.push({ table, row: n + 2 }); } });
    });
    this.refold(tables); return this;
  }
  /** Una sola petición: Google la aplica completa o no la aplica. Después se relee para confirmarlo y ver cambios ajenos. */
  async write(rows, commitId) {
    const tables = [...new Set(rows.map(r => r.table))];
    const requests = tables.map(t => ({ appendCells: { sheetId: this.sheetIds[t], fields: 'userEnteredValue', rows: rows.filter(r => r.table === t).map(({ row }) => ({ values: this.headers[t].map(h => cell(row[h])) })) } }));
    let failure = null;
    try { await this.call(this.url(':batchUpdate'), { method: 'POST', body: { requests } }); } catch (e) { if (!(e instanceof NetworkError)) throw e; failure = e; }
    await this.load(tables);
    const saved = new Set(tables.flatMap(t => this.rows[t].filter(r => r.commitId === commitId).map(r => r.id)));
    if (rows.every(({ row }) => saved.has(row.id))) return;
    throw failure ?? new NetworkError('No se pudo confirmar que Google guardara el cambio. Vuelve a intentarlo.');
  }
}
