// Gastos dichos con la voz, tal como los escribe el reconocimiento de voz. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSpoken } from '../src/import/spoken.js'; import { joinHeard } from '../src/ui/voice.js';

const today = '2027-03-17', accounts = [{ id: 'c', name: 'Común', type: 'bank' }, { id: 'b', name: 'Banco Ejemplo', type: 'bank' }, { id: 'e', name: 'Cartera', type: 'cash' }], say = (t, more) => readSpoken(t, { today, accounts, ...more }), parts = t => { const r = say(t); return [r.amount, r.description, r.merchant]; };

test('importe, tal como lo diga la persona o lo escriba el reconocimiento', () => {
  for (const [t, cents] of [['doce con cincuenta en la panadería', 1250], ['12 con 50 en la panadería', 1250], ['12,50 € en la panadería', 1250], ['12:50 en la panadería', 1250], ['€12.50 en la panadería', 1250], ['12 € con 50 en la panadería', 1250], ['doce euros cincuenta en la panadería', 1250], ['doce cincuenta en la panadería', 1250], ['doce euros con cincuenta céntimos en la panadería', 1250], ['doce y medio en la panadería', 1250], ['doce euros y medio en la panadería', 1250], ['doce coma cinco en la panadería', 1250], ['doce con cinco en la panadería', 1205], ['50 céntimos en la panadería', 50], ['un euro en la panadería', 100], ['un euro veinte en la panadería', 120], ['mil doscientos treinta y cuatro euros en la panadería', 123400], ['1.234,56 € en la panadería', 123456], ['1.250 euros en la panadería', 125000], ['ciento cinco en la panadería', 10500], ['dos mil en la panadería', 200000], ['treinta y uno en la panadería', 3100], ['treinta y un euros en la panadería', 3100], ['noventa y nueve con noventa y nueve en la panadería', 9999], ['unos veinte euros en la panadería', 2000], ['en la panadería 3 euros con 5 céntimos', 305], ['en la panadería a las 12:30 cuatro euros', 400]]) assert.deepEqual(parts(t), [cents, 'Panadería', ''], t);
});
test('si no hay importe, o se oyen varios, no se inventa', () => {
  assert.deepEqual([say('en la panadería').amount, say('en la panadería').many], [null, false]); assert.deepEqual([say('cinco euros de pan y tres euros de leche').amount, say('cinco euros de pan y tres euros de leche').many], [null, true]); assert.equal(say('dos cafés cinco euros').amount, 500); assert.equal(say('dos cafés cinco euros').description, '2 cafés'); assert.equal(say('cero euros en pan').amount, null); assert.deepEqual([say('').amount, say('').description], [null, '']);
});
test('fecha: la más reciente que encaje, y ninguna si no se dice', () => {
  for (const [t, date] of [['hoy', '2027-03-17'], ['esta mañana', '2027-03-17'], ['ayer', '2027-03-16'], ['ayer por la mañana', '2027-03-16'], ['anoche', '2027-03-16'], ['antes de ayer', '2027-03-15'], ['anteayer', '2027-03-15'], ['mañana', '2027-03-18'], ['el lunes', '2027-03-15'], ['el miércoles', '2027-03-10'], ['el sábado pasado', '2027-03-13'], ['el próximo lunes', '2027-03-22'], ['el lunes que viene', '2027-03-22'], ['hace tres días', '2027-03-14'], ['el día 3', '2027-03-03'], ['el 3', '2027-03-03'], ['el día 28', '2027-02-28'], ['el 3 de marzo', '2027-03-03'], ['el tres de enero', '2027-01-03'], ['el 28 de diciembre', '2026-12-28'], ['el primero de abril', '2027-04-01'], ['el 3 de marzo de 2026', '2026-03-03'], ['el 3/3', '2027-03-03']]) for (const phrase of [`20 euros en el cine ${t}`, `${t} 20 euros en el cine`]) { const r = say(phrase); assert.deepEqual([r.date, r.amount, r.description], [date, 2000, 'Cine'], phrase); }
  assert.equal(say('20 euros en el cine').date, null); assert.equal(say('el 31 de febrero 20 euros').date, null);
});
test('qué y dónde, sin las palabras de relleno', () => {
  for (const [t, ...want] of [['he gastado 30 euros en Rewe', 3000, 'Rewe', ''], ['45 euros de gasolina en Aral', 4500, 'Gasolina', 'Aral'], ['pan y leche en el Lidl 8,30 ayer', 830, 'Pan y leche', 'Lidl'], ['peluquería 25', 2500, 'Peluquería', ''], ['25 euros para el regalo de Ana', 2500, 'Regalo de Ana', ''], ['en el cine 22 euros con los niños', 2200, 'Cine con los niños', 'Cine'], ['apunta 9 euros en la farmacia', 900, 'Farmacia', ''], ['me ha costado 15 euros el taxi', 1500, 'Taxi', ''], ['compra semanal en Edeka ciento veinte euros', 12000, 'Compra semanal', 'Edeka'], ['he comprado en internet unos zapatos por 30 euros', 3000, 'Zapatos', 'Internet'], ['ayer noche 8 euros en un bar', 800, 'Bar', '']]) assert.deepEqual(parts(t), want, t);
});
test('los comercios se reconocen por cómo suenan, primero los que ya usa la familia', () => {
  for (const [t, name] of [['reve', 'Rewe'], ['edeca', 'Edeka'], ['de eme', 'dm'], ['rosman', 'Rossmann'], ['neto', 'Netto'], ['iquea', 'Ikea'], ['Burguer King', 'Burger King']]) assert.equal(say(`10 euros en ${t}`).description, name, t);
  assert.equal(say('10 euros en la tienda de coque', { names: ['Tienda de Koke'] }).description, 'Tienda de Koke'); assert.equal(say('10 euros en la frutería nueva').description, 'Frutería nueva');
});
test('ingresos, devoluciones y cuenta', () => {
  const type = t => { const r = say(t); return [r.kind, r.refund, r.amount, r.description]; };
  assert.deepEqual(type('he cobrado 1500 euros de la nómina'), ['income', false, 150000, 'Nómina']); assert.deepEqual(type('nómina 1500 euros'), ['income', false, 150000, 'Nómina']); assert.deepEqual(type('me ha pagado Ana 20 euros'), ['income', false, 2000, 'Ana']); assert.deepEqual(type('ingreso de 50 euros de la abuela'), ['income', false, 5000, 'Abuela']);
  assert.deepEqual(type('me han devuelto 20 euros en Zara'), ['expense', true, 2000, 'Zara']); assert.deepEqual(type('he pagado 20 euros en Zara'), ['expense', false, 2000, 'Zara']);
  assert.deepEqual([say('12 euros de pan en efectivo').accountId, say('12 euros de pan en efectivo').description], ['e', 'Pan']); assert.deepEqual([say('12 euros de pan con la tarjeta del Banco Ejemplo').accountId, say('12 euros de pan con la tarjeta del Banco Ejemplo').description], ['b', 'Pan']); assert.equal(say('12 euros en la casa común').accountId, null);
});
test('la voz en Android llega repetida y creciendo: no se suma dos veces', () => {
  assert.equal(joinHeard(['12', '12 con', '12 con 50 en la panadería']), '12 con 50 en la panadería'); assert.equal(joinHeard(['12 con 50', '12 con 50']), '12 con 50'); assert.equal(joinHeard(['12 con 50', ' en la panadería']), '12 con 50 en la panadería'); assert.equal(joinHeard(['', ' ']), '');
});
test('«Compartir»: el manifiesto, el trabajador y la app hablan de la misma dirección, campo y caja', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), { share_target: share } = JSON.parse(read('manifest.webmanifest')), worker = read('sw.js'), box = t => /BOX = '([\w-]+)'/.exec(t)[1];
  assert.deepEqual([share.method, share.enctype], ['POST', 'multipart/form-data']); assert.ok(worker.includes(`new URL('${share.action.replace('./', '')}', self.registration.scope)`)); assert.ok(worker.includes(`getAll('${share.params.files[0].name}')`)); assert.equal(box(worker), box(read('src/ui/inbox.js'))); assert.doesNotMatch(box(worker), /^finanzas-(app|lib)-/);
});
