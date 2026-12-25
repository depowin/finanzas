// Escucha una frase con el reconocimiento de voz del navegador. La app no graba ni guarda el audio: recibe solo el texto.
// El navegador suele enviar el audio a un servicio suyo. Reconocerlo en el propio dispositivo (processLocally) no existe en Chrome para Android, y solo preguntar si se puede cierra la página en algún navegador: no se usa.
import { AppError } from '../data/errors.js';
import { plain } from '../import/values.js';

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition, LANG = 'es-ES', LIMIT = 20000;
export const canListen = Boolean(Recognition);

const PROBLEMS = { 'not-allowed': 'La app no puede usar el micrófono. Permítelo en los ajustes de este sitio, en el navegador, y vuelve a probar.', 'service-not-allowed': 'Este navegador no deja usar la voz aquí. Escríbelo a mano o prueba con Chrome.', 'audio-capture': 'No se encuentra ningún micrófono.', network: 'No hay conexión para entender la voz. Escríbelo a mano.', 'language-not-supported': 'Este navegador no entiende español. Escríbelo a mano o prueba con Chrome.', 'no-speech': 'No se ha oído nada. Pulsa «Dictar» y habla cerca del móvil.' };
/** En Android una misma frase llega repetida y cada vez más larga: se queda la última versión, sin sumarlas. */
export function joinHeard(pieces) { return pieces.map(t => t.trim()).filter(Boolean).reduce((all, t) => plain(t).startsWith(plain(all)) ? t : plain(all).startsWith(plain(t)) || plain(all).endsWith(plain(t)) ? all : `${all} ${t}`, ''); }

/** onText(texto) avisa mientras se habla. done: las formas posibles de lo dicho, la más probable primero, o null si se cancela. */
export function listen(onText) {
  const r = new Recognition(); Object.assign(r, { lang: LANG, continuous: false, interimResults: true, maxAlternatives: 3 });
  let heard = [], problem = '', cancelled = false; const timer = setTimeout(() => r.stop(), LIMIT);
  const done = new Promise((ok, ko) => {
    r.onresult = e => { const list = [...e.results], first = joinHeard(list.map(x => x[0].transcript)); heard = list.length === 1 ? [...list[0]].map(x => x.transcript.trim()) : [first]; onText(first); };
    r.onerror = e => { if (e.error !== 'aborted') problem = PROBLEMS[e.error] ?? 'No se ha podido entender la voz. Prueba otra vez o escríbelo a mano.'; };
    r.onend = () => { clearTimeout(timer); heard = heard.filter(Boolean); if (cancelled) ok(null); else if (heard.length) ok(heard); else ko(new AppError(problem || PROBLEMS['no-speech'])); };
  });
  r.start(); return { done, stop: () => r.stop(), cancel: () => { cancelled = true; r.abort(); } };
}
