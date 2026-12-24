import test from 'node:test'; import assert from 'node:assert/strict';
import { formatMoney, moneyInput, parseMoney } from '../src/domain/money.js'; import { formatDate, isDate, today } from '../src/domain/dates.js';
test('lee importes escritos a mano', () => {
  for (const [t, c] of [['25', 2500], ['25,5', 2550], ['1.234,56', 123456], ['1234.56', 123456], ['1.234', 123400], ['12.345.678,90', 1234567890], ['-20,00 €', -2000], ['\u22125', -500], ['0', 0], ['0,07', 7]]) assert.equal(parseMoney(t), c, t);
  for (const t of ['', 'abc', '1,234', '1.23,45', '12,345', '1,2,3', '--5', '1e5', '12.3456']) assert.equal(parseMoney(t), null, t);
});
test('un importe sobrevive al paso por el formulario', () => { for (const c of [0, 7, 100, -2005, 123456]) assert.equal(parseMoney(moneyInput(c)), c); });
test('muestra euros en español', () => assert.equal(formatMoney(-123456).replace(/\s/g, ' '), '\u22121.234,56 €'));
test('fechas', () => {
  assert.ok(isDate('2028-02-29')); for (const d of ['2027-02-29', '2027-13-01', '27-1-1', '2027-04-31']) assert.ok(!isDate(d), d);
  assert.equal(formatDate('2027-03-09'), '09.03.2027');
  assert.equal(today(new Date('2027-03-31T22:30:00Z')), '2027-04-01'); assert.equal(today(new Date('2027-12-31T22:30:00Z')), '2027-12-31');
});
