// Lo que se anota sin entrar en Google espera en esta caja del dispositivo hasta que llega al buzón o se abre la app.
// La usan la página y el trabajador (sw.js), que no comparten módulos: por eso no lleva import ni export y se queda en globalThis.NoteBox.
(() => {
  const BOX = 'finanzas-notas', NOTE = 'nota/', LOCK = 'llave', USED = 'usado', BATCH = 40;
  const at = name => `${self.location.origin}/${BOX}/${name}`, open = () => caches.open(BOX), put = async (name, data) => (await open()).put(at(name), new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }));
  const read = async name => { const r = await (await open()).match(at(name)); return r ? r.json() : null; };

  /** Habla con el buzón. Va como texto para que el navegador no haga antes una pregunta que Google no contesta. */
  async function post(url, data) {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!r.ok) throw new Error(`El buzón respondió ${r.status}`); return r.json();
  }
  async function list() {
    if (!await caches.has(BOX)) return []; const box = await open(), out = [];
    for (const key of await box.keys()) if (key.url.startsWith(at(NOTE))) { try { out.push(await (await box.match(key)).json()); } catch { /* se borró mientras tanto */ } }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }
  /** Quita las que ya están a salvo. Si mientras tanto se corrigió una, la corrección se queda. */
  async function drop(notes) { const box = await open(); for (const { id, n } of notes) { const now = await read(NOTE + id); if (now && now.n <= n) await box.delete(at(NOTE + id)); } }

  /** Envía lo que espera. 'sent' si no queda nada, 'local' si este dispositivo no tiene buzón. Sin conexión, falla y todo sigue en la caja. */
  async function send() {
    const key = await read(LOCK); if (!key) return 'local';
    for (let notes = await list(); notes.length; notes = await list()) {
      const some = notes.slice(0, BATCH), r = await post(key.url, { do: 'note', key: key.key, notes: some });
      // Desde la app se ha retirado este dispositivo: lo anotado se queda aquí hasta que alguien entre.
      if (r.why === 'key') { await (await open()).delete(at(LOCK)); return 'local'; } if (!r.ok) throw new Error('El buzón no ha guardado la nota'); await drop(some);
    }
    return 'sent';
  }
  self.NoteBox = { post, list, drop, send, add: async note => { await put(NOTE + note.id, note); await put(USED, true); },
    /** En este dispositivo ya se ha anotado algo alguna vez. */
    used: async () => Boolean(await read(USED)), key: () => read(LOCK), setKey: key => put(LOCK, key), forget: async () => { const box = await open(); await box.delete(at(LOCK)); await box.delete(at(USED)); } };
})();
