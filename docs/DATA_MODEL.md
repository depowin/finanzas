# Modelo de datos

Un documento de Google Sheets con una hoja por tabla. La definición que usa la app está en `src/data/schema.js`.

## Reglas

- **Identificador:** 15 caracteres aleatorios `[a-z0-9]`, independiente de la fila y válido en PocketBase.
- **Importes:** enteros en céntimos. **Fechas:** texto `AAAA-MM-DD`.
- **Nada se sobrescribe.** Cada cambio añade una fila con el mismo `id` y la `version` siguiente. Vale la versión más alta; borrar añade una con `deleted`.
- **Todo o nada.** Los cambios relacionados viajan en una sola petición con el mismo `commitId`, y la app relee para confirmarlo.
- **Conflictos.** Dos filas con igual `id` y `version` y distinto `commitId` son dos ediciones a la vez. La app conserva ambas y pide elegir.
- El orden de las filas no importa. Las columnas se buscan por su nombre.
- No se puede borrar un registro que otro usa.

Columnas de control en todas las hojas: `id`, `version`, `deleted`, `updatedAt`, `updatedBy`, `commitId`.

## Tablas

\* obligatorio. → relación con otra tabla.

### Config

- `key`\*: texto
- `value`: texto

Claves: `schemaVersion`, `currency`, `timeZone`, `locale`, `periodType`, `cycleStartDay`; `sueldos` (`{"days":12,"categories":[…]}`, 0 días para no usar la regla); `intereses:<cuenta>` (`1` si sus intereses se invierten solos, `0` si son un ingreso; solo si no coincide con lo que la app supone); `orden-cuentas` (identificadores de las cuentas separados por comas, en el orden en que se ven); `carpeta:extractos` y `carpeta:extractos:<año>` (identificador de la carpeta de Drive); `extracto:<huella>` por cada PDF guardado (`{"account","month","file","name","to","saved"}` y, si se saben, `from`, `closing` en céntimos e `iban` con los últimos caracteres; la huella son los primeros 32 dígitos de su SHA-256); `partes:<movimiento>` si un gasto está dividido (`[[categoría, céntimos], …]`, sin la del propio movimiento, que se queda con lo demás); `internet:<movimiento>` (`1` o `0`, solo si se corrigió la etiqueta a mano); `viaje:<id>` (`{"name","from","to"}`) y `de-viaje:<movimiento>` (el `<id>` del viaje, o `no` y los de aquellos para los que se ha dicho que no es); `cuota:<id>` por cada persona que paga una parte de su sueldo (`{"name","rate","incomes":[…],"category","from"}`; `rate` en centésimas de punto, 750 es el 7,5 %), `cuota-pago:<movimiento>` (`no`, o el `<id>` de la persona y, si se eligió, el primer día del mes) y `cuota-fuera:<id>:<primer día del mes>` (céntimos pagados sin movimiento y día en que se marcó); `buzon` (`{"key","url"}`, la clave y la dirección del [buzón](MAILBOX.md); quien puede leer el documento puede usarlo); `por-repasar:<movimiento>` (`1`) si se registró solo desde «Anotar» o Telegram y nadie lo ha repasado; y marcas de lo que la persona ha descartado: `separados:<id>:<id>`, `en-su-mes:<id>` y `sin-sueldo:<fecha>`.

### Users

- `name`\*: texto
- `email`\*: texto

### Accounts

- `name`\*: texto
- `type`\*: `bank`, `savings`, `cash`, `investment`, `other`
- `openingBalance`\*: céntimos
- `openingDate`\*: fecha
- `currency`\*: `EUR`
- `liquid`\*: sí/no
- `status`\*: `active`, `closed`. `closed` es una cuenta desactivada: se consulta, pero no cuenta ni se usa.

### Categories

- `name`\*: texto. Si empieza por un emoticono («🍕 Restaurantes»), ese es su icono: la app los separa al leer y los junta al guardar (`src/domain/icons.js`). Al comparar nombres, los emoticonos no cuentan.
- `kind`\*: `income`, `expense`
- `group`: texto
- `parentId`: → Categories

### FinancialPeriods

- `name`\*: texto
- `startDate`\*: fecha
- `endDate`\*: fecha
- `status`\*: `open`, `closed`

### Goals

- `name`\*: texto
- `amount`\*: céntimos
- `dueDate`: fecha

### Reserves

- `name`\*: texto
- `targetAmount`: céntimos
- `targetDate`: fecha
- `monthlyAmount`: céntimos
- `goalId`: → Goals
- `status`\*: `active`, `closed`

### IncomeRules

- `name`\*: texto
- `userId`: → Users
- `amount`\*: céntimos
- `frequency`\*: `weekly`, `monthly`, `bimonthly`, `quarterly`, `halfyearly`, `yearly`
- `day`: entero
- `accountId`\*: → Accounts
- `categoryId`: → Categories
- `startDate`\*: fecha
- `endDate`: fecha

### RecurringExpenses

- `name`\*: texto
- `amount`\*: céntimos
- `frequency`\*: `weekly`, `monthly`, `bimonthly`, `quarterly`, `halfyearly`, `yearly`
- `nextDate`\*: fecha
- `accountId`\*: → Accounts
- `categoryId`: → Categories
- `reserveId`: → Reserves
- `startDate`\*: fecha
- `endDate`: fecha

### ImportProfiles

- `name`\*: texto
- `accountId`: → Accounts
- `format`\*: `csv`, `pdf`, `xlsx`
- `settings`: JSON

Sin cuenta y con `sign: "reunido"`, guarda la correspondencia de los archivos con varias cuentas: `accounts` (su cuenta → la de la app, o `no`) y `pairs` (su categoría → `c:<categoría>`, `t:<cuenta>` o vacío).

### ImportBatches

- `profileId`: → ImportProfiles
- `fileName`: texto
- `importedAt`\*: fecha
- `accepted`\*: entero
- `rejected`\*: entero

### Transactions

- `accountId`\*: → Accounts
- `bankDate`: fecha
- `budgetDate`\*: fecha
- `expectedDate`: fecha
- `description`\*: texto
- `amount`\*: céntimos
- `type`\*: `income`, `expense`, `transfer`, `adjustment`
- `status`\*: `planned`, `pending`, `posted`
- `categoryId`: → Categories
- `merchant`: texto
- `notes`: texto
- `transferId`: texto
- `incomeRuleId`: → IncomeRules
- `recurringExpenseId`: → RecurringExpenses
- `importBatchId`: → ImportBatches

### Budgets

- `categoryId`\*: → Categories
- `periodId`: → FinancialPeriods
- `amount`\*: céntimos

### PeriodClosures

- `periodId`\*: → FinancialPeriods
- `openingBalance`\*: céntimos
- `income`\*: céntimos
- `expenses`\*: céntimos
- `adjustments`\*: céntimos
- `saving`\*: céntimos
- `shift`\*: céntimos
- `closingBalance`\*: céntimos
- `reserves`\*: céntimos
- `available`\*: céntimos
- `detail`: JSON
- `fingerprint`\*: texto
- `reason`: texto

### Forecasts

- `periodId`: → FinancialPeriods
- `categoryId`: → Categories
- `amount`\*: céntimos
- `note`: texto

### ReserveMovements

- `reserveId`: → Reserves
- `date`\*: fecha
- `amount`\*: céntimos
- `kind`\*: `contribution`, `release`, `use`, `savingsTransfer`
- `source`\*: `period`, `savings`
- `transactionId`: → Transactions
- `note`: texto

### BalanceChecks

- `accountId`\*: → Accounts
- `date`\*: fecha
- `balance`\*: céntimos

### CategoryRules

- `pattern`\*: texto
- `categoryId`\*: → Categories
- `priority`: entero

## Migración a PocketBase

«Descargar copia» genera un JSON con todas las filas y su historial. Cada tabla pasa a ser una colección, con la última versión de cada registro y su `id` original. Solo hay que escribir otro proveedor con `load`, `write` y `getCapabilities`.
