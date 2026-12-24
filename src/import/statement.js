// Un extracto ya leído: { iban, opening, closing, from, to, rows, unread }. Cada fila lleva fecha, quién, concepto, importe con signo y, si lo hay, saldo.
/** Ordena de antiguo a nuevo y saca el saldo inicial y final cuando cada fila trae el suyo. */
export function finish({ rows, unread = [], iban = null, opening = null, closing = null, from = null, to = null, ...rest }) {
  const real = rows.filter(r => !r.skip), withBalance = real.length > 0 && opening === null && real.every(r => r.balance !== null && r.balance !== undefined), steps = list => list.filter((r, i) => i && list[i - 1].balance + r.amount === r.balance).length;
  const backwards = [...rows].reverse(), newestFirst = rows.length > 1 && (rows[0].date > rows.at(-1).date || (rows[0].date === rows.at(-1).date && withBalance && steps(backwards.filter(r => !r.skip)) > steps(real))), list = (newestFirst ? backwards : rows).map((r, i) => ({ ...r, n: i }));
  if (withBalance) { const l = list.filter(r => !r.skip); opening = l[0].balance - l[0].amount; closing = l.at(-1).balance; }
  const dates = list.map(r => r.date).sort();
  return { ...rest, iban, opening, closing, from: from ?? dates[0] ?? null, to: to ?? dates.at(-1) ?? null, rows: list, unread };
}
/** Saldo inicial + movimientos = saldo final. broken son las filas donde el saldo da un salto que no explica su importe. */
export function checkStatement({ opening, closing, rows }) {
  const real = rows.filter(r => !r.skip), moved = real.reduce((a, r) => a + r.amount, 0); if (opening === null || closing === null) return { possible: false, ok: false, moved, diff: 0, broken: [] };
  let last = opening; const broken = []; for (const r of real) { if (r.balance === null || r.balance === undefined) { last += r.amount; continue; } if (last + r.amount !== r.balance) broken.push(r.n); last = r.balance; }
  const diff = closing - opening - moved; return { possible: true, ok: diff === 0, moved, diff, broken };
}
