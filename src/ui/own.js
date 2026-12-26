// Poner en orden el dinero entre cuentas propias: los traspasos claros, de una vez; los dudosos, de uno en uno; y cada cuenta, comparada con el saldo de su banco.
import { html } from './html.js';
import { button, money, movementRow, sums } from './common.js';
import { icon, TINT } from './drawings.js';
import { balancesAfter, cents, field, form, passes } from './forms.js';
import { formatMoney, moneyInput } from '../domain/money.js';
import { formatDate } from '../domain/dates.js';
import { AppError } from '../data/errors.js';
import { OUTSIDE, remember, settlePairs } from '../usecases/transfers.js';
import { checked, compare } from '../usecases/square.js';
import { drift, fixDrift, originOf, plainSum } from '../usecases/origin.js';

const active = s => s.accounts.filter(a => a.status === 'active'), nameOf = (s, id) => s.accounts.find(a => a.id === id)?.name, signed = c => `${c > 0 ? '+' : ''}${formatMoney(c)}`, many = n => n === 1 ? '1 traspaso' : `${n} traspasos`;
const pairKey = p => `${p.out.id}:${p.into.id}`, clear = s => s.likely.pairs.filter(p => p.sure);
/** Una respuesta que ocupa toda la fila, para tocarla con el dedo. */
const answer = (value, title, note = '', { act = 'own-answer', symbol = 'right', tint = TINT.interna } = {}) => html`<li>${button(html`<span class="tile" style="--t:${tint}">${icon(symbol)}</span><span>${title}${note && html`<small class="dim">${note}</small>`}</span>${icon('right')}`, act, { id: value }, 'opt')}</li>`;
const side = (s, t) => html`<li><span>${nameOf(s, t.accountId)}<small class="dim">${formatDate(t.bankDate)}, ${t.description}</small></span>${signed(t.amount)}</li>`;
const undo = s => { const n = s.settled; return n > 0 && html`<p class="note-line">Lo último que se corrigió: ${many(n)}. ${button('Deshacer', 'own-undo', {}, 'link')}</p>`; };

/** Lo que hay que preguntar, con una clave que no cambia mientras se responde. Primero lo que descuadra un saldo. */
export function questions(s) {
  const { doubles, groups, pairs, left } = s.likely;
  return [...doubles.map(p => ({ key: `d:${p.extra.id}:${p.real.id}`, p })), ...groups.map(g => ({ key: `g:${g.key}`, g })), ...[...pairs.filter(p => !p.sure), ...left].map(p => ({ key: `p:${pairKey(p)}`, p }))];
}
/** La primera sin responder. */
export const nextQuestion = s => questions(s).find(q => !s.own.has(q.key));
/** Por dónde se empieza. */
export const ownStart = s => clear(s).length || !questions(s).length ? 'own-pairs' : 'own-ask';

/** Los cambios que resultan de lo respondido, y cuántos traspasos son. */
function decided(s) {
  const pairs = [], chosen = new Set(), doubles = [], sent = new Map(), drop = { pairs: [], doubles: [], groups: [] }; let no = 0;
  for (const { key, p, g } of questions(s)) {
    const a = s.own.get(key); if (!a || a.what === 'later') continue; if (a.what === 'no') no++;
    if (g) { if (a.what === 'no') drop.groups.push(g.key); else for (const t of g.list) if (!a.ids || a.ids.includes(t.id)) sent.set(t.id, a.what); }
    else if (p.extra) (a.what === 'yes' ? doubles : drop.doubles).push([p.extra.id, p.real.id]);
    else if (a.what === 'yes') { pairs.push([p.out.id, p.into.id]); chosen.add(pairKey(p)); } else drop.pairs.push([p.out.id, p.into.id]);
  }
  const n = chosen.size + doubles.length + sent.size; return { n, no, changes: () => [...settlePairs(s.model, pairs, chosen, { doubles, sent, drop }), ...remember(s.model, n)] };
}
const effect = (s, changes) => { try { return `${balancesAfter(s, changes)} ${passes(s, changes)}`; } catch (e) { return e.message; } };
const REASON = { before: n => n === 1 ? 'Otro con este nombre fue a esa cuenta' : `Otros ${n} con este nombre fueron a esa cuenta`, equal: n => n === 1 ? 'Allí hay uno con el mismo importe' : `Allí hay ${n} con los mismos importes`, named: () => 'Su nombre sale en el texto del banco', elsewhere: () => 'Desde otra cuenta, este nombre fue a esa', only: () => 'Es vuestra única otra cuenta' };

const PARTS = { income: 'Ingresos', expense: 'Gastos', before: 'De cuentas que no estaban en la app', adjusted: 'Ajustes y cambios de valor' };
const partName = (s, a, p) => `${PARTS[p.key] ?? `${p.key === 'in' ? 'Recibido de' : 'Enviado a'} ${p.other ? `«${nameOf(s, p.other)}»` : 'otra cuenta'}`} (${p.count}${p.added && a.type !== 'investment' ? `, ${p.added} sin confirmar por el banco` : ''})`;
/** De qué se compone el saldo, para ver dónde está lo que no encaja. */
const origin = (s, a, date) => { const o = originOf(s.model, a.id, date); return html`<details class="below" open><summary>De dónde salen los ${formatMoney(o.balance)} de la app</summary>${sums([[`Saldo inicial, el ${formatDate(o.from)}`, o.opening], ...o.parts.map(p => [partName(s, a, p), p.amount]), ['Saldo en la app', o.balance, 1]])}</details>`; };
const driftText = (s, d) => html`<p>El ${formatDate(d.date)} pusiste que en «${d.account.name}» había ${formatMoney(d.stated)}. Al traer movimientos anteriores, la app calcula ahora que ese día había ${formatMoney(d.now)}: ${formatMoney(Math.abs(d.excess))} ${d.excess > 0 ? 'de más' : 'de menos'}.</p>`;

export const OWN_FORMS = {
  /** Cada cuenta, sumada sin ninguna regla, junto al saldo que se ve en la lista. */
  'plain-sum': {
    open: s => html`<h2 id="dlg-t">Suma simple</h2><p>Todo lo que entra menos todo lo que sale en cada cuenta, sin mirar si es ingreso, gasto o traspaso.</p>${active(s).map(a => { const p = plainSum(s.provider, a, s.model.today); return html`<section class="below"><h3>${a.name}</h3>${sums([[`Entradas (${p.plusCount})`, p.plus], [`Salidas (${p.minusCount})`, p.minus], ['Entradas menos salidas', p.moves, 1], [`Saldo inicial del ${formatDate(p.from)}`, p.opening], ['Suma con el saldo inicial', p.total, 1], ['En la lista de cuentas', p.shown]])}${p.total !== p.shown && html`<p class="neg">No coinciden por ${formatMoney(Math.abs(p.total - p.shown))}. Es un fallo de la app.</p>`}${p.waiting > 0 && html`<p class="dim">Sin sumar: ${p.waiting === 1 ? '1 movimiento pendiente' : `${p.waiting} movimientos pendientes`}.</p>`}</section>`; })}<div class="acts shut">${button('Cerrar', 'close')}</div>`,
    draft: () => ({})
  },
  /** Lo importado de antes se sumó a un saldo que ya lo incluía. Se descuenta del saldo inicial. */
  drift: {
    open(s, { id }) {
      const d = drift(s.provider, s.model, id); if (!d) return html`<h2 id="dlg-t">Saldo inicial</h2><p>Ya no hay nada que corregir aquí.</p><div class="acts below">${button('Cerrar', 'close')}</div>`;
      return form(`Corregir «${d.account.name}»`, html`${driftText(s, d)}<p>${d.account.type === 'investment' ? 'Ese valor ya incluía las compras de antes, y se han vuelto a sumar.' : 'Si el saldo que pusiste era el de tu banco, sobra o falta algo de lo que se trajo después.'} Al corregirlo se cambia el saldo inicial y no se borra ningún movimiento.</p><p class="effect">${effect(s, fixDrift(s.model, d))}</p>`, 'Corregir');
    },
    draft: (s, { id }) => ({ id }),
    save(s, f, { id }) { const d = drift(s.provider, s.model, id); if (!d) throw new AppError('Ya no hay nada que corregir aquí.'); return { changes: fixDrift(s.model, d), message: 'Saldo inicial corregido', pour: true }; }
  },
  /** Los claros: el mismo importe en las dos cuentas y un texto que lo confirma. Unirlos no cambia ningún saldo. */
  'own-pairs': {
    open(s) {
      const list = clear(s), rest = questions(s).length, { later } = s.likely, closed = later > 0 && html`<p class="note-line">${later === 1 ? 'Hay otro en un mes cerrado' : `Hay otros ${later} en meses cerrados`}. Para corregir${later === 1 ? 'lo' : 'los'}, reabre el mes en Informes.</p>`;
      if (!list.length) return html`<h2 id="dlg-t">Traspasos entre cuentas</h2><p>No queda ninguno por revisar. Si conoces uno, ábrelo en Movimientos y elige «Entre cuentas»: la app buscará los demás con ese nombre.</p>${undo(s)}${closed}<div class="acts below">${button('Comparar con el banco', 'square-list', {}, 'btn main')}${button('Cerrar', 'close')}</div>`;
      return form(list.length === 1 ? 'Hay 1 traspaso claro' : `Hay ${list.length} traspasos claros`, html`<p>El mismo dinero sale de una cuenta y entra en otra. Al unirlos dejan de contar como gasto y como ingreso. Los saldos no cambian y lo puedes deshacer.</p>
        <details><summary>Ver cuáles son</summary><ul class="rows">${list.map(p => html`<li class="imp"><label class="check"><input type="checkbox" name="pair" value="${pairKey(p)}" checked><span class="what"><span>De ${nameOf(s, p.out.accountId)} a ${nameOf(s, p.into.accountId)}</span>${[p.out, p.into].map(t => html`<small class="dim">${formatDate(t.bankDate)}, ${t.description}</small>`)}</span></label>${money(p.into.amount)}</li>`)}</ul></details>
        ${closed}${undo(s)}`, list.length === 1 ? 'Unirlo' : 'Unirlos', rest > 0 && button(rest === 1 ? 'Ver el dudoso' : `Ver los ${rest} dudosos`, 'own-ask'));
    },
    draft: s => ({ pairs: clear(s).map(p => [p.out.id, p.into.id]) }),
    save(s, f, { pairs }) {
      const chosen = new Set(f.getAll('pair')), n = chosen.size; if (!n) throw new AppError('No has dejado ninguno marcado.');
      return { changes: [...settlePairs(s.model, pairs, chosen), ...remember(s.model, n)], message: n === 1 ? '1 traspaso unido' : `${n} traspasos unidos`, pour: true, then: 'own-next' };
    }
  },
  /** Una pregunta cada vez. Nada se guarda hasta el resumen. */
  'own-ask': {
    open(s) {
      const all = questions(s), q = nextQuestion(s), at = all.findIndex(x => x.key === q.key) + 1, { p, g } = q, top = title => html`<p class="dim">${at} de ${all.length}</p><h2 id="dlg-t">${title}</h2>`, found = decided(s), done = found.n + found.no > 0;
      const foot = html`<div class="acts below">${button('Decidir después', 'own-answer', { id: 'later' })}${s.own.size > 0 && button('Volver', 'own-back')}${done && button('Terminar', 'own-sum', {}, 'btn main')}</div>${!s.own.size && undo(s)}`;
      if (g) {
        const out = g.total < 0, one = g.list.length === 1, where = g.places.map(x => ({ ...x, name: nameOf(s, x.id), type: s.accounts.find(a => a.id === x.id)?.type }));
        return html`${top(out ? '¿A dónde fue este dinero?' : '¿De dónde vino este dinero?')}<ul class="legs below">${html`<li><span>${g.name}<small class="dim">${one ? formatDate(g.list[0].bankDate) : `${g.list.length} movimientos`}, en «${nameOf(s, g.accountId)}»</small></span>${signed(g.total)}</li>`}</ul>
          ${!one && html`<details><summary>Ver los ${g.list.length}</summary>${g.list.map(t => html`<label class="check"><input type="checkbox" name="one" value="${t.id}" checked><span>${formatDate(t.bankDate)}, ${signed(t.amount)}</span></label>`)}</details><p class="dim">Tu respuesta vale para todos los marcados.</p>`}
          <ul class="cards below">${where.map((x, i) => answer(x.id, x.name, x.why ? `${!i ? 'Lo más probable. ' : ''}${REASON[x.why](x.n)}` : '', { symbol: x.type, tint: TINT[x.type] }))}${answer(OUTSIDE, 'Otra cuenta vuestra que no está en la app', '', { symbol: 'interna' })}${answer('no', out ? 'No es un traspaso, es un gasto' : 'No es un traspaso, es un ingreso', 'Se queda como está', { symbol: 'editar' })}</ul>${foot}`;
      }
      if (p.extra) return html`${top('¿Está contado dos veces?')}<p>En «${nameOf(s, p.real.accountId)}» hay dos de ${signed(p.real.amount)}. Uno lo añadió la app para completar un traspaso.</p><ul class="legs below"><li><span>Del banco<small class="dim">${formatDate(p.real.bankDate)}, ${p.real.description}</small></span>${signed(p.real.amount)}</li><li><span>Añadido por la app<small class="dim">${formatDate(p.extra.bankDate)}, ${p.extra.description}</small></span>${signed(p.extra.amount)}</li></ul>
        <ul class="cards below">${answer('yes', 'Sí, es el mismo dinero', 'Se queda solo el del banco', { symbol: 'interna' })}${answer('no', 'No, son dos distintos', 'Se quedan los dos', { symbol: 'editar' })}</ul>${foot}`;
      return html`${top('¿Es el mismo dinero?')}<ul class="legs below">${side(s, p.out)}${side(s, p.into)}</ul>
        <ul class="cards below">${answer('yes', 'Sí, pasó de una cuenta a otra', 'Deja de contar como gasto y como ingreso', { symbol: 'interna' })}${answer('no', 'No, son cosas distintas', 'No se vuelve a preguntar', { symbol: 'editar' })}</ul>${foot}`;
    },
    draft: () => ({})
  },
  'own-sum': {
    open(s) {
      const { n, no, changes } = decided(s), wait = questions(s).filter(q => !s.own.has(q.key) || s.own.get(q.key).what === 'later').length;
      if (!n && !no) return html`<h2 id="dlg-t">Sin cambios</h2><p>${wait === 1 ? 'Queda 1 para otro momento.' : `Quedan ${wait} para otro momento.`}</p><div class="acts below">${button('Volver', 'own-back')}${button('Cerrar', 'close', {}, 'btn main')}</div>`;
      return form('Así quedará', html`<p>${[n > 0 && `${many(n)} ${n === 1 ? 'corregido' : 'corregidos'}`, no > 0 && `${no} ${no === 1 ? 'se queda como está' : 'se quedan como están'}`, wait > 0 && `${wait} para otro momento`].filter(Boolean).join(', ')}.</p>${n > 0 && html`<p class="effect">${effect(s, changes())}</p><p class="dim">Si algo no te encaja con tu banco, después lo puedes deshacer.</p>`}`, 'Guardar', button('Volver', 'own-back'));
    },
    draft: () => ({}),
    save(s) { const { n, changes } = decided(s); return { changes: changes(), message: n ? `${many(n)} ${n === 1 ? 'corregido' : 'corregidos'}` : 'No se volverá a preguntar', pour: n > 0, then: 'own-done' }; }
  },
  'own-done': {
    open: s => html`<h2 id="dlg-t">Hecho</h2><p>Ahora compara cada cuenta con el saldo que ves en tu banco. Si alguna no cuadra, la app te dirá por qué puede ser.</p>${undo(s)}<div class="acts below">${button('Comparar con el banco', 'square-list', {}, 'btn main')}${button('Cerrar', 'close')}</div>`,
    draft: () => ({})
  },
  /** Qué cuenta se compara con su banco. */
  'square-list': {
    open: s => html`<h2 id="dlg-t">Comparar con el banco</h2><p>Abre la app de tu banco, mira el saldo y elige aquí la cuenta.</p><ul class="cards below">${active(s).map(a => { const last = checked(s.model, a.id); return answer(a.id, a.name, last ? `Cuadraba el ${formatDate(last)}` : 'Sin comprobar', { act: 'square', symbol: a.type, tint: TINT[a.type] }); })}</ul><div class="acts below">${button('Cerrar', 'close')}</div>`,
    draft: () => ({})
  },
  square: {
    open(s, { a }) { const old = s.square?.id === a.id ? s.square : null; return form(a.name, html`${field('Saldo que pone tu banco (€)', 'real', html`inputmode="text" autocomplete="off" placeholder="0,00" required value="${old ? moneyInput(old.real) : ''}"`)}${field('¿De qué día es ese saldo?', 'date', html`type="date" required min="${a.openingDate}" max="${s.model.today}" value="${old?.date ?? s.model.today}"`)}<p class="dim">${a.type === 'investment' ? 'Escribe lo que valen tus inversiones, sin contar el efectivo.' : s.transfers().some(t => s.touches(t, a.id) && s.invested(t)) ? 'Escribe solo el efectivo. Lo que valen tus inversiones se compara en su propia cuenta.' : 'Vale el de hoy o el saldo final de un extracto.'}</p>`, 'Comparar'); },
    draft: (s, { a }) => ({ id: a.id }),
    save(s, f, { id }) {
      const a = s.accounts.find(x => x.id === id), date = f.get('date'), real = cents(f, 'real'); if (!date || date > s.model.today || date < a.openingDate) throw new AppError(`Elige un día entre el ${formatDate(a.openingDate)} y hoy.`, { at: 'date' });
      return { next: ['square-result', { a, date, real }], square: { id, date, real } };
    }
  },
  'square-result': {
    open(s, { a, date, real }) {
      const r = compare(s.model, a.id, date, real, s.likely), day = date === s.model.today ? 'hoy' : `el ${formatDate(date)}`, off = drift(s.provider, s.model, a.id), invest = a.type === 'investment', own = r.found.some(x => ['double', 'missing'].includes(x.why));
      if (!r.diff) return form(`${a.name} cuadra`, html`<p>La app y tu banco dicen lo mismo ${day}: ${formatMoney(real)}. Guárdalo como comprobado y, si un día deja de cuadrar, la app solo mirará lo posterior.</p>`, 'Guardar', button('Otra cuenta', 'square-list'));
      const WHY = { double: 'Está dos veces: el banco también lo trajo', twin: x => `Hay otro igual del ${formatDate(x.other.bankDate)}`, adjust: 'Es un ajuste de saldo. Quizá ya no haga falta', added: 'Lo añadió la app para completar un traspaso, y el banco no lo ha traído', manual: 'Anotado a mano. El banco no lo ha traído', missing: x => `Está en «${nameOf(s, x.t.accountId)}» y aquí falta la otra parte`, pending: 'Está como pendiente. ¿Ya se ha hecho?' }, why = x => typeof WHY[x.why] === 'string' ? WHY[x.why] : WHY[x.why](x);
      return html`<h2 id="dlg-t">${a.name} no cuadra</h2><p class="effect below">En la app hay ${formatMoney(Math.abs(r.diff))} ${r.diff > 0 ? 'de más' : 'de menos'} ${day}: ${formatMoney(r.balance)}, y en tu banco, ${formatMoney(real)}.</p>
        ${r.since && html`<p class="below">Cuadraba el ${formatDate(r.since)}, así que el fallo es posterior.</p>`}
        ${off && html`<div class="eq below"><h3>${off.excess === r.diff ? 'Esto lo explica justo' : 'Puede venir de aquí'}</h3>${driftText(s, off)}<p>${button('Corregirlo', 'drift', { id: a.id })}</p></div>`}${origin(s, a, date)}${invest && html`<p class="below">La app no conoce las cotizaciones: suma lo que compras y resta lo que vendes. Lo que han subido o bajado se anota con «Ajustar saldo», y va al ahorro.</p>`}
        ${invest && !r.found.length ? '' : r.found.length > 0 ? html`<h3>${!r.exact ? 'Ninguno lo explica del todo. Mira estos' : r.exact === 1 ? r.found.length > 1 ? 'Cualquiera de estos lo explica justo' : 'Este lo explica justo' : 'Estos dos juntos lo explican justo'}</h3><ul class="rows">${r.found.map(x => movementRow(s, x.t, { id: s.shown(x.t), own: true, about: why(x) }))}</ul>` : html`<p class="below">No veo ningún movimiento sospechoso. ${r.since ? 'Puede faltar alguno del banco: importa el extracto de esos días.' : `Comprueba el saldo inicial: ${formatMoney(a.openingBalance)} el ${formatDate(a.openingDate)}.`}</p>`}
        ${!r.exact && html`<p class="dim below">Para acotarlo, prueba con el saldo final de un extracto anterior.</p>`}
        <div class="acts below">${own && button('Revisar traspasos', 'own-pairs', {}, 'btn main')}${invest && !off && button('Ajustar saldo', 'balance', { id: a.id }, 'btn main')}${button('Probar otro día', 'square', { id: a.id })}${button('Otra cuenta', 'square-list')}${button('Cerrar', 'close')}</div>`;
    },
    draft: (s, { a, date, real }) => ({ id: a.id, date, real }),
    save: (s, f, { id, date, real }) => ({ changes: [{ table: 'BalanceChecks', op: 'create', record: { accountId: id, date, balance: real } }], message: 'Cuenta comprobada', then: 'square-list' })
  }
};
