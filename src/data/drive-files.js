// Guarda archivos en el Drive de quien entra, con el mismo permiso que el documento: solo carpetas y archivos creados o elegidos con la app.
import { AccessError, AppError } from './errors.js';
import { newId } from './schema.js';

const FILES = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&supportsAllDrives=true', KIND = 'application/vnd.google-apps.folder', at = id => `${FILES}/${encodeURIComponent(id)}`;
/** Límite de Google para subir un archivo en una sola petición. */
export const LARGEST = 5e6;
export const folderUrl = id => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`, fileUrl = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
/** Hay una carpeta, pero la creó otra persona y esta aún no la ha abierto con la app. */
export class FolderError extends AppError { constructor(folder) { super('La carpeta de los extractos la creó otra persona. Si ya la ha compartido contigo en Drive como editor, elígela aquí una vez. Si no, pídele que la comparta.'); this.folder = folder; } }

export class DriveFiles {
  constructor(call) { this.call = call; this.ids = []; this.made = new Map(); }
  /** Identificador reservado de antemano: repetir una subida cuya respuesta se perdió no la duplica. */
  async nextId() { if (!this.ids.length) this.ids = (await this.call(`${FILES}/generateIds?count=10&space=drive&type=files`)).ids.slice(); return this.ids.pop(); }
  /** Repetir una creación que sí llegó da 409: ya está hecha. */
  async once(id, send) { try { await send(); } catch (e) { if (e.status !== 409) throw e; } return id; }

  /** Estado de una carpeta ya conocida: null si ya no existe para quien la creó. */
  async look(id) { const f = await this.call(`${at(id)}?fields=trashed,capabilities(canAddChildren)&supportsAllDrives=true`); return f.trashed ? null : { canAdd: Boolean(f.capabilities?.canAddChildren) }; }
  /**
   * Carpeta donde guardar. known: { id, mine } de la que ya se usaba, o null. Si no hay o se borró, crea otra dentro de la que dé parent(). Devuelve { id, isNew }.
   */
  async folder(known, name, parent = null) {
    if (known) {
      let now = null; try { now = await this.look(known.id); } catch (e) { if (!(e instanceof AccessError)) throw e; if (!known.mine) throw new FolderError(known.id); }
      if (now && !now.canAdd) throw new AppError(`Puedes ver la carpeta «${name}», pero no guardar en ella. Pide a quien la creó que te la comparta como editor.`); if (now) return { id: known.id, isNew: false };
    }
    if (known && this.made.get(name) === known.id) this.made.delete(name); const inside = parent && await parent(), id = this.made.get(name) ?? await this.nextId(); this.made.set(name, id);
    await this.once(id, () => this.call(`${FILES}?fields=id&supportsAllDrives=true`, { method: 'POST', body: { id, name, mimeType: KIND, ...(inside ? { parents: [inside] } : {}) } })); return { id, isNew: true };
  }
  /** Sube un archivo. id: el que se reservó para él. */
  async upload({ id, name, parent, blob, type = 'application/pdf' }) {
    if (blob.size > LARGEST) throw new AppError(`«${name}» pesa más de 5 MB y no se puede guardar desde aquí.`);
    const edge = `extracto${newId()}`, part = (kind, data) => [`--${edge}\r\nContent-Type: ${kind}\r\n\r\n`, data, '\r\n'];
    return this.once(id, () => this.call(UPLOAD, { method: 'POST', type: `multipart/related; boundary=${edge}`, raw: new Blob([...part('application/json; charset=UTF-8', JSON.stringify({ id, name, parents: [parent] })), ...part(type, blob), `--${edge}--`]) }));
  }
  /** Lo pasa a la papelera de Drive, de donde se puede recuperar durante 30 días. */
  async trash(id) { try { await this.call(`${at(id)}?fields=id&supportsAllDrives=true`, { method: 'PATCH', body: { trashed: true } }); } catch (e) { if (!(e instanceof AccessError)) throw e; return false; } return true; }
  /** Quién puede ver una carpeta: { people: [nombres], open } o null si Google no lo dice, porque la compartió otra persona. */
  async audience(id) {
    const f = await this.call(`${at(id)}?fields=ownedByMe,permissions(type,role,displayName,emailAddress)&supportsAllDrives=true`); if (!f.permissions) return null;
    return { mine: Boolean(f.ownedByMe), open: f.permissions.some(p => p.type === 'anyone' || p.type === 'domain'), people: f.permissions.filter(p => p.role !== 'owner' && (p.type === 'user' || p.type === 'group')).map(p => p.displayName || p.emailAddress) };
  }
}
