// Imitación mínima de las API de Drive y Sheets que usa la app. Solo para pruebas.
export class FakeGoogle {
  constructor() { this.docs = new Map(); this.next = 1; this.fail = null; }
  /** fetch para una cuenta concreta. */
  as(email) {
    return async (url, { method = 'GET', headers = {}, body } = {}) => {
      const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
      if (headers.Authorization !== `Bearer ${email}`) return reply(401, {});
      const u = new URL(url), data = body && JSON.parse(body), mode = method === 'POST' ? this.fail : null;
      if (mode) this.fail = null;
      if (mode === 'before') throw new TypeError('sin red');
      const r = this.route(email, u, method, data);
      if (mode === 'after') throw new TypeError('se perdió la respuesta');
      return reply(...r);
    };
  }
  route(email, u, method, data) {
    if (u.pathname === '/drive/v3/about') return [200, { user: { emailAddress: email, displayName: email.split('@')[0] } }];
    if (u.pathname === '/v4/spreadsheets' && method === 'POST') {
      const id = `doc${this.next++}`;
      this.docs.set(id, { roles: { [email]: 'owner' }, granted: new Set([email]), sheets: data.sheets.map(s => ({ id: s.properties.sheetId, title: s.properties.title, rows: s.data[0].rowData.map(r => r.values.map(value)) })) });
      return [200, { spreadsheetId: id }];
    }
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
const value = c => { const v = c.userEnteredValue; if (!v) return ''; if ('formulaValue' in v) throw new Error('La app no debe escribir fórmulas'); return v.numberValue ?? v.boolValue ?? v.stringValue; };
