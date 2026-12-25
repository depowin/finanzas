// Grupos y orden de las cuentas. Todos los datos son inventados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryProvider } from '../src/data/memory.js'; import { buildModel, readData } from '../src/domain/model.js'; import { ACCOUNT_ORDER, grouped, inOrder } from '../src/domain/accounts.js'; import { orderAccounts } from '../src/usecases/movements.js';

test('las cuentas van por grupos y, dentro, en el orden elegido; las nuevas, al final', async () => {
  const p = new MemoryProvider({ author: 'alba@example.com' }); await p.seed(); const add = (name, type) => p.save('Accounts', { name, type, openingBalance: 0, openingDate: '2027-01-01', currency: 'EUR', liquid: true, status: 'active' }), model = () => buildModel(readData(p), '2027-03-17'), names = () => inOrder(model().accounts, model().data.config).map(a => a.name), id = n => p.getAccounts().find(a => a.name === n).id;
  for (const [n, t] of [['Bolsa', 'investment'], ['Hucha', 'cash'], ['Zeta', 'bank'], ['Alfa', 'bank'], ['Meta', 'savings']]) await add(n, t);
  assert.deepEqual(names(), ['Alfa', 'Zeta', 'Hucha', 'Meta', 'Bolsa'], 'sin orden guardado, por nombre');
  await p.commit(orderAccounts(model(), [id('Zeta'), id('Alfa'), id('Bolsa')])); await add('Beta', 'bank'); assert.deepEqual(names(), ['Zeta', 'Alfa', 'Beta', 'Hucha', 'Meta', 'Bolsa']);
  assert.deepEqual(orderAccounts(model(), [id('Zeta'), id('Alfa'), id('Bolsa')]), [], 'el mismo orden no se vuelve a guardar');
  await p.commit(orderAccounts(model(), [id('Beta'), id('Zeta'), id('Alfa')])); assert.deepEqual(names().slice(0, 3), ['Beta', 'Zeta', 'Alfa']); assert.equal(p.list('Config').filter(c => c.key === ACCOUNT_ORDER).length, 1);
  assert.deepEqual(grouped(inOrder(model().accounts, model().data.config)).map(g => [g.name, g.list.length]), [['Cuentas diarias', 3], ['Efectivo', 1], ['Ahorro', 1], ['Inversión', 1]]);
  assert.throws(() => orderAccounts(model(), Array(70).fill('x'.repeat(15))), /demasiadas/);
});
