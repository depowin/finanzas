// Una frase dicha o escrita → lo que hace falta para anotarla. Se usa sin conocer las cuentas ni los comercios de la familia: eso lo completa la app al registrarla (src/usecases/notes.js).
// También va dentro del buzón, para que el bot de Telegram entienda lo mismo (src/note/script.js).
import { readSpoken } from '../import/spoken.js';

const CASH = [{ id: 'cash', name: 'efectivo', type: 'cash' }];
export function understand(text, today) {
  const { accountId, categoryId, ...said } = readSpoken(text, { today, accounts: CASH }), cash = accountId === 'cash';
  return { ...said, cash, account: cash ? '' : said.account };
}
/** De varias formas de escribir lo oído, la primera con un importe claro. */
export function best(texts, today) { const all = texts.map(text => ({ text, ...understand(text, today) })); return all.find(x => x.amount) ?? all[0]; }
