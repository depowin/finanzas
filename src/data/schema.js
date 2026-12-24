// Modelo de datos. La explicación está en docs/DATA_MODEL.md; al cambiar algo aquí, cámbialo también allí.
import { isDate } from '../domain/dates.js';
import { InvalidDataError } from './errors.js';

export const SCHEMA_VERSION = 1;

const text = (max = 200) => ({ type: 'text', max });
const money = { type: 'money' }, int = { type: 'int' }, date = { type: 'date' }, bool = { type: 'bool' }, json = { type: 'json', max: 40000 };
const oneOf = (...values) => ({ type: 'enum', values }), ref = table => ({ type: 'ref', table }), req = f => ({ ...f, required: true });
const frequency = oneOf('weekly', 'monthly', 'bimonthly', 'quarterly', 'halfyearly', 'yearly');

export const TABLES = {
  Config: { key: req(text(60)), value: text(1000) },
  Users: { name: req(text(80)), email: req(text(200)) },
  Accounts: { name: req(text(80)), type: req(oneOf('bank', 'savings', 'cash', 'investment', 'other')), openingBalance: req(money), openingDate: req(date), currency: req(oneOf('EUR')), liquid: req(bool), status: req(oneOf('active', 'closed')) },
  Categories: { name: req(text(80)), kind: req(oneOf('income', 'expense')), group: text(80), parentId: ref('Categories') },
  FinancialPeriods: { name: req(text(80)), startDate: req(date), endDate: req(date), status: req(oneOf('open', 'closed')) },
  Goals: { name: req(text(80)), amount: req(money), dueDate: date },
  Reserves: { name: req(text(80)), targetAmount: money, targetDate: date, monthlyAmount: money, goalId: ref('Goals'), status: req(oneOf('active', 'closed')) },
  IncomeRules: { name: req(text(80)), userId: ref('Users'), amount: req(money), frequency: req(frequency), day: int, accountId: req(ref('Accounts')), categoryId: ref('Categories'), startDate: req(date), endDate: date },
  RecurringExpenses: { name: req(text(80)), amount: req(money), frequency: req(frequency), nextDate: req(date), accountId: req(ref('Accounts')), categoryId: ref('Categories'), reserveId: ref('Reserves'), startDate: req(date), endDate: date },
  ImportProfiles: { name: req(text(80)), accountId: ref('Accounts'), format: req(oneOf('csv', 'pdf', 'xlsx')), settings: json },
  ImportBatches: { profileId: ref('ImportProfiles'), fileName: text(200), importedAt: req(date), accepted: req(int), rejected: req(int) },
  Transactions: {
    accountId: req(ref('Accounts')), bankDate: date, budgetDate: req(date), expectedDate: date, description: req(text(300)), amount: req(money),
    type: req(oneOf('income', 'expense', 'transfer', 'adjustment')), status: req(oneOf('planned', 'pending', 'posted')), categoryId: ref('Categories'), merchant: text(120), notes: text(1000),
    transferId: text(15), reserveId: ref('Reserves'), incomeRuleId: ref('IncomeRules'), recurringExpenseId: ref('RecurringExpenses'), importBatchId: ref('ImportBatches')
  },
  Budgets: { categoryId: req(ref('Categories')), periodId: ref('FinancialPeriods'), amount: req(money) },
  PeriodClosures: { periodId: req(ref('FinancialPeriods')), openingBalance: req(money), income: req(money), expenses: req(money), adjustments: req(money), saving: req(money), shift: req(money), closingBalance: req(money), reserves: req(money), available: req(money), detail: json, fingerprint: req(text(64)), reason: text(500) },
  Forecasts: { periodId: ref('FinancialPeriods'), categoryId: ref('Categories'), amount: req(money), note: text(300) },
  ReserveMovements: { reserveId: ref('Reserves'), date: req(date), amount: req(money), kind: req(oneOf('contribution', 'release', 'use', 'savingsTransfer')), source: req(oneOf('period', 'savings')), transactionId: ref('Transactions'), note: text(300) },
  BalanceChecks: { accountId: req(ref('Accounts')), date: req(date), balance: req(money) },
  CategoryRules: { pattern: req(text(200)), categoryId: req(ref('Categories')), priority: int }
};

/** Columnas de control de todas las tablas. commitId une las filas guardadas en una misma operación. */
export const CONTROL = ['id', 'version', 'deleted', 'updatedAt', 'updatedBy', 'commitId'];
export const columns = table => [...CONTROL, ...Object.keys(TABLES[table])];

const ID = /^[a-z0-9]{15}$/;
export const isId = v => typeof v === 'string' && ID.test(v);
export function newId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789', out = [];
  // Se descartan los valores que harían unos caracteres más probables que otros.
  while (out.length < 15) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 252 && out.length < 15) out.push(abc[b % 36]);
  return out.join('');
}

const CHECK = {
  text: (v, f) => typeof v === 'string' && v.length <= f.max, json: (v, f) => { try { JSON.parse(v); return v.length <= f.max; } catch { return false; } },
  money: Number.isSafeInteger, int: Number.isSafeInteger, date: v => typeof v === 'string' && isDate(v), bool: v => typeof v === 'boolean',
  enum: (v, f) => f.values.includes(v), ref: isId
};
/** Devuelve solo los campos del modelo, o lanza InvalidDataError. Los vacíos se guardan como null. */
export function validate(table, record) {
  const fields = TABLES[table]; if (!fields) throw new InvalidDataError(`Tabla desconocida: ${table}`);
  const extra = Object.keys(record).find(k => !(k in fields) && !CONTROL.includes(k)); if (extra) throw new InvalidDataError(`Campo desconocido: ${table}.${extra}`);
  const out = {};
  for (const [name, f] of Object.entries(fields)) {
    const v = typeof record[name] === 'string' && f.type !== 'json' ? record[name].trim() : record[name];
    if (v === undefined || v === null || v === '') { if (f.required) throw new InvalidDataError(`Falta un dato obligatorio: ${table}.${name}`); out[name] = null; } else if (!CHECK[f.type](v, f)) throw new InvalidDataError(`Dato no válido: ${table}.${name}`);
    else out[name] = v;
  }
  if (table === 'FinancialPeriods' && out.endDate < out.startDate) throw new InvalidDataError('El periodo termina antes de empezar.');
  return out;
}
