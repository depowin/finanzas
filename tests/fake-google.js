// Imitación mínima de las API de Drive y Sheets que usa la app. Solo para pruebas.
export class FakeGoogle {
  constructor() { this.docs = new Map(); this.files = new Map(); this.next = 1; this.fail = null; }
  /** fetch para una cuenta concreta. */
  as(email) {
    return async (url, { method = 'GET', headers = {}, body } = {}) => {
      const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
      if (headers.Authorization !== `Bearer ${email}`) return reply(401, {});
      const u = new URL(url), data = body && (u.pathname.startsWith('/upload/') ? await parts(body, headers['Content-Type'] ?? headers['content-type']) : JSON.parse(body)), mode = method === 'POST' ? this.fail : null;
      if (mode) this.fail = null;
      if (mode === 'before') throw new TypeError('sin red');
      const r = this.route(email, u, method, data);
      if (mode === 'after') throw new TypeError('se perdió la respuesta');
      return reply(...r);
    };
  }
  /** Carpetas y archivos sueltos. Cada uno hereda los permisos de su carpeta, pero drive.file solo deja ver lo creado o elegido con la app. */
  create(email, { id = `f${this.next++}`, name, mimeType = 'application/pdf', parents: [parent = null] = [], content = null }) {
    if (this.files.has(id)) return [409, {}]; const up = parent && this.files.get(parent); if (parent && (!up?.granted.has(email) || up.trashed)) return [404, {}]; const roles = up ? this.roles(up) : {}; if (up && !['owner', 'writer'].includes(roles[email])) return [403, {}];
    this.files.set(id, { id, name, mimeType, parent, content, trashed: false, own: up ? {} : { [email]: 'owner' }, by: email, granted: new Set([email]) }); return [200, { id }];
  }
  roles(f) { return { ...(f.parent ? this.roles(this.files.get(f.parent)) : {}), ...f.own }; }
  item(email, f, method, data) {
    const roles = this.roles(f); if (!roles[email] || !f.granted.has(email)) return [404, {}]; if (method === 'PATCH') { if (roles[email] === 'reader') return [403, {}]; Object.assign(f, data); return [200, { id: f.id }]; }
    return [200, { id: f.id, trashed: f.trashed, ownedByMe: roles[email] === 'owner', capabilities: { canAddChildren: roles[email] !== 'reader' }, ...(roles[email] === 'reader' ? {} : { permissions: Object.entries(roles).map(([emailAddress, role]) => ({ type: 'user', role, emailAddress, displayName: emailAddress.split('@')[0] })) }) }];
  }
  route(email, u, method, data) {
    if (u.pathname === '/drive/v3/about') return [200, { user: { emailAddress: email, displayName: email.split('@')[0] } }];
    if (u.pathname === '/v4/spreadsheets' && method === 'POST') {
      const id = `doc${this.next++}`;
      this.docs.set(id, { roles: { [email]: 'owner' }, granted: new Set([email]), sheets: data.sheets.map(s => ({ id: s.properties.sheetId, title: s.properties.title, rows: s.data[0].rowData.map(r => r.values.map(value)) })) });
      return [200, { spreadsheetId: id }];
    }
    if (u.pathname === '/drive/v3/files/generateIds') return [200, { ids: Array.from({ length: Number(u.searchParams.get('count')) }, () => `f${this.next++}`) }];
    if (method === 'POST' && ['/drive/v3/files', '/upload/drive/v3/files'].includes(u.pathname)) return this.create(email, data);
    const mine = this.files.get(/^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)?.[1]); if (mine) return this.item(email, mine, method, data);
    const file = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname), sheet = /^\/v4\/spreadsheets\/([^/:]+)(.*)$/.exec(u.pathname), doc = this.docs.get((file || sheet)?.[1]);
    // drive.file: hace falta permiso en Drive y, además, haber elegido el archivo con la app.
    if (!doc || !doc.roles[email] || !doc.granted.has(email)) return [404, {}];
    const canEdit = doc.roles[email] !== 'reader';
    if (file) return [200, { ownedByMe: doc.roles[email] === 'owner', trashed: Boolean(doc.trashed), capabilities: { canEdit } }];
    if (sheet[2] === '') return [200, { sheets: doc.sheets.map(s => ({ properties: { sheetId: s.id, title: s.title } })) }];
    if (sheet[2] === '/values:batchGet') return [200, { valueRanges: u.searchParams.getAll('ranges').map(t => ({ values: structuredClone(doc.sheets.find(s => s.title === t).rows) })) }];
    if (sheet[2] === ':batchUpdate') {
      if (!canEdit) return [403, {}];
      const todo = data.requests.map(q => [doc.sheets.find(s => s.id === q.appendCells.sheetId), q.appendCells.rows]);
      if (todo.some(([s]) => !s)) return [400, {}];
      for (const [s, rows] of todo) s.rows.push(...rows.map(r => r.values.map(value)));
      return [200, {}];
    }
    return [400, {}];
  }
}
/** Las dos partes de una subida: los datos y el archivo. */
async function parts(body, type) {
  const edge = /boundary=(.+)$/.exec(type)[1], text = typeof body === 'string' ? body : Buffer.from(body.arrayBuffer ? await body.arrayBuffer() : body).toString('latin1'), [, a, b] = text.split(`--${edge}`), cut = t => t.slice(t.indexOf('\r\n\r\n') + 4, -2); return { ...JSON.parse(Buffer.from(cut(a), 'latin1').toString('utf8')), content: cut(b) };
}
const value = c => { const v = c.userEnteredValue; if (!v) return ''; if ('formulaValue' in v) throw new Error('La app no debe escribir fórmulas'); return v.numberValue ?? v.boolValue ?? v.stringValue; };
