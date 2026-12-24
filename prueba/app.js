import * as G from './google.js';
const $ = s => document.querySelector(s), KEY = 'prueba-hoja', log = {};
let sheet = null; try { sheet = localStorage.getItem(KEY); } catch {}
const keep = id => { sheet = id; try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch {} };
const uid = () => [...crypto.getRandomValues(new Uint8Array(15))].map(b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const NAMES = { entrar: 'Entrar', cuenta: 'Reconocer la cuenta', crear: 'Crear la hoja', elegir: 'Elegir la hoja compartida', filas: 'Escribir y leer', rafaga: 'Escribir a la vez', renovar: 'Renovar la sesión' };

function show(k, ok, text) { log[k] = ok; const o = $(`[data-out=${k}]`); if (o) { o.className = ok ? 'ok' : 'ko'; o.textContent = `${ok ? 'Funciona.' : 'Falla.'} ${text}`; } refresh(); }
function refresh() {
  const inn = G.signedIn(); document.querySelectorAll('[data-needs=in]').forEach(b => { b.disabled = !inn; });
  document.querySelectorAll('[data-needs=sheet]').forEach(b => { b.disabled = !inn || !sheet; });
  $('#hoja').textContent = sheet ? 'Este dispositivo recuerda qué hoja usar.' : 'Todavía no hay ninguna hoja elegida.';
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const report = () => [`Abierta como ${standalone() ? 'app instalada' : 'página del navegador'}`, navigator.userAgent, ...Object.entries(NAMES).map(([k, t]) => `${t}: ${log[k] === undefined ? 'sin probar' : log[k] ? 'funciona' : 'falla'}`), ...[...document.querySelectorAll('.ko')].map(e => e.textContent.replace(/\S+@\S+/g, '[correo]').replace(/[\w-]{30,}/g, '[id]'))].join('\n');

const ACT = {
  async entrar() { const s = await G.signIn('select_account'); show('entrar', true, `Sesión de ${Math.round(s / 60)} minutos, solo en memoria.`); try { const m = await G.whoAmI(); show('cuenta', true, `Has entrado como ${m}.`); } catch (e) { show('cuenta', false, e.message); } },
  async crear() { const id = await G.createSheet(); await G.append(id, [['id', 'dispositivo', 'momento']]); keep(id); show('crear', true, 'Búscala en Google Drive como «Prueba de acceso (datos ficticios)» y compártela como editor con la otra persona.'); },
  async elegir() { const id = await G.pick(); await G.readRows(id); keep(id); show('elegir', true, 'La hoja elegida se puede leer.'); },
  async filas() { const id = uid(); await G.append(sheet, [[id, 'una', new Date().toISOString()]]); const r = await G.readRows(sheet); if (!r.some(x => x[0] === id)) throw new Error('La fila se escribió, pero no aparece al leer.'); show('filas', true, `La hoja tiene ${r.length - 1} filas de prueba.`); },
  async rafaga() { const ids = Array.from({ length: 10 }, uid); await Promise.all(ids.map(i => G.append(sheet, [[i, 'ráfaga', new Date().toISOString()]]))); const r = await G.readRows(sheet), have = new Set(r.map(x => x[0])), lost = ids.filter(i => !have.has(i)).length; if (lost) throw new Error(`Se perdieron ${lost} de 10 filas.`); show('rafaga', true, `Las 10 filas están en la hoja, que ya tiene ${r.length - 1}.`); },
  async renovar() { G.forget(); await G.signIn(''); await G.readRows(sheet); show('renovar', true, 'La sesión se renovó y la hoja sigue accesible.'); },
  async copiar() { const t = report(); $('#texto').hidden = false; $('#texto').value = t; try { await navigator.clipboard.writeText(t); $('#copiado').textContent = 'Copiado. Pégalo en el chat.'; } catch { $('#texto').select(); $('#copiado').textContent = 'Copia el texto de abajo y pégalo en el chat.'; } },
  async salir() { await G.revoke(); keep(null); $('#copiado').textContent = 'Permiso retirado. La hoja sigue en Google Drive hasta que la borréis.'; }
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return; const k = b.dataset.act; b.disabled = true; b.setAttribute('aria-busy', 'true');
  try { await ACT[k](); } catch (err) { if (NAMES[k]) show(k, false, err.message); else $('#copiado').textContent = err.message; }
  b.disabled = false; b.removeAttribute('aria-busy'); refresh();
});
$('#modo').textContent = standalone() ? 'Estás en la app instalada.' : 'Estás en el navegador. Repite después la prueba desde el icono instalado.';
refresh();
G.prepare().then(() => { $('#entrar').disabled = false; }).catch(e => show('entrar', false, e.message));
