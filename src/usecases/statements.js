// Apuntar en el documento los extractos que se guardan en Drive. Devuelven cambios para DataProvider.commit().
import { AppError } from '../data/errors.js';
import { newId } from '../data/schema.js';
import { compare, FOLDER, lastDay, savedStatements, STATEMENT, statementName } from '../domain/statements.js';
import { setting } from './salaries.js';

/** x: { hash, account, from, month, file, name, to, closing, iban }. iban: los últimos caracteres, para reconocer la cuenta la próxima vez. Si el saldo coincide con el de la app, la cuenta queda comprobada ese día. */
export function recordStatement(model, { hash, account, from, month, file, name, to = null, closing = null, iban = null }) {
  if (!model.data.accounts.some(a => a.id === account)) throw new AppError('Elige la cuenta del extracto.');
  const value = JSON.stringify({ account, ...(from && from < month ? { from } : {}), month, file, name, to: to ?? lastDay(month), ...(closing === null ? {} : { closing }), ...(iban ? { iban } : {}), saved: model.today }), same = compare(model, { account, closing, to, month }), checked = same?.diff === 0 && !model.data.balanceChecks?.some(c => c.accountId === account && c.date === same.date && c.balance === closing);
  return [...setting(model, `${STATEMENT}${hash}`, value), ...(checked ? [{ table: 'BalanceChecks', op: 'create', record: { id: newId(), accountId: account, date: same.date, balance: closing } }] : [])];
}
export function forgetStatement({ data }, hash) { const old = data.configRows.find(r => r.key === `${STATEMENT}${hash}`); if (!old) throw new AppError('Ese extracto ya no está en la lista.'); return [{ table: 'Config', op: 'delete', record: { id: old.id, version: old.version } }]; }

export const FOLDER_NAME = 'Extractos de Remanso';
/**
 * Guarda un extracto en Drive, en la carpeta de su año, y lo apunta. Se puede repetir si algo falla a medias: ni el archivo ni las carpetas se duplican.
 * drive: DriveFiles. data: proveedor. model: función que da el modelo al día. x: lo mismo que en recordStatement, sin file ni name, más blob; se le añade id.
 */
export async function keepStatement({ drive, data, email, model }, x) {
  const known = key => { const r = data.list('Config').find(c => c.key === key); return r ? { id: r.value, mine: r.updatedBy === email } : null; };
  const place = async (key, name, parent) => { const { id, isNew } = await drive.folder(known(key), name, parent); if (isNew) await data.commit(setting(model(), key, id)); return id; };
  const year = x.month.slice(0, 4), parent = await place(`${FOLDER}:${year}`, year, () => place(FOLDER, FOLDER_NAME)), now = model(), account = now.data.accounts.find(a => a.id === x.account);
  if (!account) throw new AppError('Elige la cuenta del extracto.'); const name = statementName({ ...x, account: account.name }, new Set(savedStatements(now.data.config).filter(o => o.hash !== x.hash).map(o => o.name)));
  x.id ??= await drive.nextId(); await drive.upload({ id: x.id, name, parent, blob: x.blob }); await data.commit(recordStatement(model(), { ...x, file: x.id, name })); return name;
}
