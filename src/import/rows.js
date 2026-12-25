// Vuelve a juntar en renglones las palabras sueltas de una foto. El papel se abomba y se inclina: arriba puede bajar hacia la derecha y abajo subir, así que la inclinación se calcula en cada altura.
const mid = (a, b) => (a + b) / 2, median = list => [...list].sort((a, b) => a - b)[list.length >> 1];
/** Por debajo de esta seguridad (de 0 a 100) el nombre del comercio suele ser un dibujo o el fondo. */
const CLEAR = 60, STEPS = 12;
const PRICE = /^[-–]? ?(eur|€)? ?[-–]?\d[\d.]* ?[.,] ?\d{2} ?(eur|€)?$/i, DECIMALS = /\d ?[.,] ?\d{2}(?!\d)/;

/** lines: grupos de palabras como los da el lector, { base: { x0, y0, x1, y1 }, words: [{ text, confidence, bbox }] }. Devuelve [{ text, clear }]; clear solo lleva lo que se lee bien. */
export function toRows(lines) {
  const real = lines.map(l => ({ base: l.base, words: l.words.filter(w => /[\p{L}\p{N}€]/u.test(w.text) && w.bbox.y1 > w.bbox.y0) })).filter(l => l.words.length); if (!real.length) return [];
  const all = real.flatMap(l => l.words), tall = median(all.map(w => w.bbox.y1 - w.bbox.y0)), left = Math.min(...all.map(w => w.bbox.x0)), right = Math.max(...all.map(w => w.bbox.x1)), center = mid(left, right), wide = (right - left) / 4, high = 4 * tall;
  // Cada grupo dice cuánto se inclina el papel donde está; cuanto más largo, más cuenta. Se sigue esa inclinación paso a paso hasta el centro, y ahí se compara la altura.
  const tilts = real.map(({ base: b }) => ({ x: mid(b.x0, b.x1), y: mid(b.y0, b.y1), long: (b.x1 - b.x0) / tall, k: (b.y1 - b.y0) / (b.x1 - b.x0) })).filter(t => t.long > 2 && Math.abs(t.k) < 0.35);
  const tiltAt = (x, y) => { let sum = 0, weight = 0; for (const t of tilts) { const w = t.long ** 2 / (1 + ((t.y - y) / high) ** 2 + ((t.x - x) / wide) ** 2) ** 2; sum += w * t.k; weight += w; } return weight ? sum / weight : 0; };
  const follow = (x, y) => { const step = (center - x) / STEPS; for (let i = 0; i < STEPS; i++) { y += tiltAt(x, y) * step; x += step; } return y; };
  const placed = real.flatMap(({ base: b, words }) => words.map(w => { const x = mid(w.bbox.x0, w.bbox.x1); return { ...w, at: follow(x, b.x1 > b.x0 ? b.y0 + (b.y1 - b.y0) * (x - b.x0) / (b.x1 - b.x0) : w.bbox.y1) }; })).sort((a, b) => a.at - b.at), rows = [];
  for (const w of placed) {
    const row = rows.at(-1), clash = row?.words.some(o => Math.min(o.bbox.x1, w.bbox.x1) - Math.max(o.bbox.x0, w.bbox.x0) > 0.5 * Math.min(o.bbox.x1 - o.bbox.x0, w.bbox.x1 - w.bbox.x0));
    if (row && !clash && w.at - row.at < 0.6 * tall) { row.words.push(w); row.at = row.words.reduce((a, o) => a + o.at, 0) / row.words.length; } else rows.push({ at: w.at, words: [w] });
  }
  const say = words => words.sort((a, b) => a.bbox.x0 - b.bbox.x0).map(w => w.text).join(' '), only = rows.map(r => { const t = say(r.words); return PRICE.test(t) ? 'price' : !DECIMALS.test(t) && /\p{L}{3}/u.test(t) ? 'name' : ''; });
  // Donde el papel se curva mucho, un importe suelto y su nombre pueden quedar a distinta altura. Se juntan si cada uno es lo más cercano al otro.
  const partner = i => [i - 1, i + 1].filter(k => only[i] && only[k] && only[k] !== only[i] && Math.abs(rows[k].at - rows[i].at) < 0.95 * tall).sort((a, b) => Math.abs(rows[a].at - rows[i].at) - Math.abs(rows[b].at - rows[i].at))[0];
  const pairs = rows.map((_, i) => only[i] === 'price' && partner(partner(i)) === i ? partner(i) : null); pairs.forEach((k, i) => { if (k !== null) { rows[k].words.push(...rows[i].words); rows[i].words = []; } });
  return rows.filter(r => r.words.length).map(({ words }) => ({ text: say(words), clear: say(words.filter(w => w.confidence >= CLEAR)) }));
}
