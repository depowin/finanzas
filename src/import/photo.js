// Prepara la foto de un recibo para leerla: papel blanco y tinta oscura, aunque haya sombras, poca luz o el papel esté gastado.
const CELL = 32, LEVELS = 64;

/** Cambia los píxeles (RGBA) por un gris en el que el papel de cada zona queda blanco. */
export function flatten(data, width, height) {
  const cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL), size = width * height, gray = new Uint8Array(size), counts = new Uint16Array(cols * rows * LEVELS);
  for (let y = 0, i = 0; y < height; y++) { const r = (y / CELL | 0) * cols; for (let x = 0; x < width; x++, i++) { const g = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8; gray[i] = g; counts[(r + (x / CELL | 0)) * LEVELS + (g >> 2)]++; } }
  // El papel de cada casilla es su tono claro más habitual. Se mira también alrededor, por si una casilla es casi toda tinta.
  const light = new Float32Array(cols * rows); for (let c = 0; c < light.length; c++) { let all = 0, seen = 0, n = LEVELS; for (let k = 0; k < LEVELS; k++) all += counts[c * LEVELS + k]; while (n-- > 0 && (seen += counts[c * LEVELS + n]) < all * 0.2); light[c] = Math.max(4, n * 4 + 2); }
  const around = (list, pick) => list.map((_, c) => { const cx = c % cols, cy = c / cols | 0, near = []; for (let y = Math.max(0, cy - 1); y <= Math.min(rows - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(cols - 1, cx + 1); x++) near.push(list[y * cols + x]); return pick(near); });
  const paper = around(around(light, l => Math.max(...l)), l => l.reduce((a, b) => a + b, 0) / l.length), tones = new Uint32Array(256), line = new Float32Array(cols + 1);
  const place = (at, count) => { const v = Math.min(count - 1, Math.max(0, (at + 0.5) / CELL - 0.5)); return [v | 0, v - (v | 0)]; }, col = new Uint16Array(width), part = new Float32Array(width); for (let x = 0; x < width; x++) [col[x], part[x]] = place(x, cols);
  for (let y = 0, i = 0; y < height; y++) {
    const [r, f] = place(y, rows), below = Math.min(rows - 1, r + 1); for (let c = 0; c < cols; c++) line[c] = paper[r * cols + c] * (1 - f) + paper[below * cols + c] * f; line[cols] = line[cols - 1];
    for (let x = 0; x < width; x++, i++) { const c = col[x], g = Math.min(255, gray[i] * 255 / (line[c] + (line[c + 1] - line[c]) * part[x])); gray[i] = g; tones[gray[i]]++; }
  }
  // La tinta gastada se oscurece hasta donde llega la más oscura de la foto.
  let seen = 0, dark = 0; while (dark < 200 && (seen += tones[dark]) < size * 0.015) dark++; const k = 255 / (240 - dark), shade = tones.map((_, g) => Math.max(0, Math.min(255, (g - dark) * k)));
  for (let i = 0; i < size; i++) { const g = shade[gray[i]]; data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g; data[i * 4 + 3] = 255; }
}
