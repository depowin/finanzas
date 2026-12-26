# Reglas financieras

El código está en `src/domain` y no conoce ni las pantallas ni Google. Todo son céntimos enteros. `tests/finance.test.js` comprueba estas reglas, incluida la igualdad principal en miles de casos aleatorios.

## La igualdad principal

**Dinero total = Ahorro acumulado + Reservas + Comprometido + Disponible hoy + Desfase**

| Parte | Cómo se calcula |
| --- | --- |
| Dinero total | Saldos iniciales más todos los movimientos contabilizados hasta hoy, en todas las cuentas que no están desactivadas |
| Ahorro acumulado | Lo generado en periodos anteriores, más los cambios de valor y lo invertido en el periodo, menos lo que había en reservas al empezar, lo aportado a reservas desde el ahorro y lo traído al mes |
| Reservas | Aportaciones, menos lo sacado y lo gastado con ellas |
| Comprometido | Gastos pendientes hasta el fin del periodo, atrasos incluidos, menos la parte que pagará su reserva |
| Disponible hoy | Ingresos cobrados − gastos pagados + ajustes (sin los cambios de valor) − invertido − aportado a reservas con dinero del mes + pagado con reservas + ahorro traído al mes − comprometido |
| Desfase | Lo ya cobrado o pagado que pertenece a un periodo posterior, menos lo de este periodo que el banco registró después |

El disponible puede ser negativo. La app lo muestra; nunca lo cubre sola con ahorro.

**Previsto a fin de mes** = disponible hoy + ingresos del periodo sin cobrar. Un sueldo que entrará a final de mes es del periodo siguiente, así que no suma aquí.

## Movimientos

- **Ingreso y gasto** cuentan en el periodo de su fecha presupuestaria. La fecha del banco solo decide el saldo de la cuenta.
- **Varios sueldos** son ingresos independientes, cada uno con su fecha e importe.
- **Sueldo de final de mes:** cuenta para el periodo siguiente, porque es el dinero con el que se vive ese mes. Vale igual para lo previsto, lo importado, lo dictado y lo anotado a mano.
  - Es final de mes si entra en los últimos 12 días del periodo. Los días y qué categorías son sueldo se cambian en Configuración o en Planificación (`Config`, clave `sueldos`). De entrada lo son las categorías de ingresos con nombre de sueldo y sus subcategorías; sin categoría, decide el texto. Las ayudas y los demás ingresos cuentan para su mes.
  - Si llega ya en el mes nuevo, cuenta para ese mismo mes. Si estaba previsto, conserva el mes para el que se preveía aunque se adelante o se retrase.
  - Solo cambia la fecha presupuestaria. La del banco, los saldos y el dinero total previsto a fin de cada mes son los mismos.
  - Lo elegido a mano en «Cuenta para» manda. Al poner o quitar la categoría de sueldo, el mes cambia solo si nadie lo había elegido.
  - Los que se guardaron antes con otro criterio se revisan en «Sueldos de final de mes»: se pasan los marcados y los demás no se vuelven a proponer (`en-su-mes:<id>`). En un mes cerrado no se toca nada.
  - Si el mes no tiene el sueldo con el que empezó, la app lo busca primero entre los ingresos ya guardados de esos días que no figuran como sueldo y pregunta cuál es. El elegido recibe la categoría y cuenta para el mes; lo que falte por clasificar de quien lo paga recibe la misma. Si el importe ya está guardado, no deja anotarlo otra vez.
  - Solo si no está y las cuentas empiezan con el mes, ese sueldo va dentro del saldo inicial. La app propone sacarlo de ahí: la cuenta empieza el día en que entró, con ese importe menos, y se anota el ingreso. El saldo de hoy no cambia.
- **Transferencia entre cuentas propias:** dos filas con el mismo `transferId`. Nunca es ingreso ni gasto. Si solo ha llegado una parte, el resto aparece «en camino».
- **Cuentas de inversión:** un gasto, o su devolución, nunca se anota en una. No se ofrece como cuenta de un gasto, de un gasto fijo ni de un extracto, y los casos de uso lo rechazan. El dinero invertido entra y sale como transferencia y lo que sube o baja es un ajuste. Los gastos que ya estuvieran en una se avisan y se pasan a la cuenta del banco que diga la persona, sin cambiar fecha, importe ni categoría.
- **Un gasto y un ingreso que eran el mismo dinero:** se unen en una transferencia desde el propio movimiento («Entre cuentas») o al revisar las parejas que propone la app. Se conservan las dos filas con su cuenta, fecha e importe, así que ningún saldo cambia; pierden la categoría y, si lo pagaba una reserva, el dinero vuelve a ella.
  - Se proponen si tienen el mismo importe en dos cuentas y 5 días o menos de diferencia, desde 10 €. Si su texto o su nombre indican que es un traspaso, con cualquier importe y hasta 7 días. Nada se une sin marcarlo.
  - **Revisión.** Los claros, con el mismo importe y un texto que lo confirma, se unen de una vez y ningún saldo cambia. Lo demás se pregunta de uno en uno (`ui/own.js`) y se guarda al final, después de ver cómo quedan los saldos. «Decidir después» no guarda nada. Un «no» se recuerda (`Config`, clave `separados:<id>:<id>`, valor `2`); con el valor `1`, de una versión anterior, se pregunta una vez más.
  - **Deshacer.** La última revisión se deshace entera mientras nada de ella haya cambiado (`Config`, clave `traspasos-ultimos`, que se guarda en la misma operación).
  - **Si solo está en una cuenta,** se reconoce por el nombre completo de alguien de la familia, por un nombre que ya salió en otro traspaso o porque lo dice el texto (`import/own.js`). Solo lo que vino del banco. Se juntan por nombre, cuenta y sentido, y se elige la otra cuenta una vez para todos. Si allí hay uno igual a 10 días o menos, se unen; si no, se añade. Las cuentas salen de más a menos probable, con el motivo: a cuál fue ese nombre otras veces, en cuál hay importes iguales sin unir o cuál nombra el texto. Con una cuenta propia que no está en la app queda como ajuste, que va al ahorro. Lo descartado se recuerda por grupo (`no-traspaso:…`).
  - **Contado dos veces:** si la app añadió una parte y el banco trajo después ese dinero, a 10 días o menos, sin que se reconociera, la del banco ocupa su lugar y la añadida se borra.
  - Si la otra parte no está anotada, se añade en la otra cuenta. Si esa cuenta empezó después, su saldo inicial ya lo cuenta: un movimiento importado queda como ajuste, sin tocar la otra cuenta.
  - Se puede separar: cada parte recupera el tipo y la categoría que tenía, y se borra la que la app añadió. La reserva no se vuelve a usar sola.
  - Si era un gasto o un ingreso, se pasa en un solo paso eligiendo «Gasto» o «Ingreso» en el propio movimiento. Queda la parte que vino del banco, con su importe y su fecha, y se borra la que solo completaba la pareja. Un gasto pasa a una cuenta del banco, nunca a una de inversión; un abono del banco queda como devolución. Antes de guardar se dice cómo cambian los saldos y si ya había uno igual. Si las dos partes son movimientos del banco, primero hay que separarlas.
  - En un mes cerrado no se une ni se separa nada sin reabrirlo.
- **Saldo inicial y movimientos de antes** (`usecases/origin.js`). El saldo que puso la persona un día debe seguir siendo el de ese día aunque después se traiga historial. Traer el historial de una cuenta solo adelanta la de inversión si el archivo tiene compras o ventas de antes; si no, un archivo posterior las sumaría a un valor que ya las incluía. Donde ya ocurrió, se avisa y, al confirmarlo, se descuenta del saldo inicial. No se avisa si puso 0 o si ajustó el saldo después.
- **De dónde sale un saldo.** Al comparar con el banco se ve el saldo inicial y lo que suma cada clase de movimiento.
- **Comparar con el banco** (`usecases/square.js`). Se escribe el saldo que da el banco un día y la app dice cuánto sobra o falta y qué movimientos lo explican: contados dos veces, ajustes antiguos, anotados a mano o añadidos que el banco no trajo, traspasos sin su otra parte y pendientes. Busca uno o dos que sumen justo la diferencia; si no los hay, enseña los sospechosos y lo dice. No mira lo anterior al último día en que cuadraba. No cambia nada por sí sola; si cuadra, se puede guardar como comprobado.
- **Devolución:** gasto con signo positivo. Reduce el gasto de su categoría.
- **Ajuste:** diferencia entre el saldo real y el calculado. Cambia el dinero disponible, pero no los ingresos, los gastos ni el ahorro generado.
- **Cambio de valor:** el ajuste de una cuenta de inversión, o el dinero que llega de una cuenta propia que la app aún no llevaba. Va al ahorro acumulado y nunca a «Disponible hoy».
- **Invertido:** lo que pasa en el mes de una cuenta del banco a una de inversión, menos lo que vuelve. Baja «Disponible hoy» y va al ahorro acumulado; no es un gasto ni cambia el dinero total. No cuentan las compras hechas con intereses que se invierten solos: las de la misma cuenta y el mismo importe, hasta 7 días después del abono. Si vuelve más de lo que se invierte, se queda en el ahorro. Para invertir con ahorro de meses anteriores se usa «Pasar ahorro al mes».
- **Intereses que se invierten solos:** en las cuentas de inversión y en las que traen del banco compras de valores, los intereses cobrados no son ingreso ni «Disponible hoy»: van al ahorro acumulado, porque el banco compra valores con ellos. Se reconocen por su texto o por su categoría; los dividendos no entran. Se cambia por cuenta en Opciones, «Intereses» (`Config`, clave `intereses:<cuenta>`). El movimiento guardado no cambia, ni tampoco ningún saldo (`domain/reinvested.js`). Los meses cerrados conservan las cifras del cierre.
- **Inversiones y otras posiciones** suman al total y se indican aparte como no disponibles al momento. Las compras, ventas y cambios de valor se ven en Inversiones, no entre los movimientos del banco. Dentro de una cuenta del banco se resumen en una línea por mes, para que el saldo final se pueda comprobar.
- **Saldo al final de cada mes de una cuenta:** saldo inicial más lo contabilizado hasta ese día, por la fecha del banco. Una compra asignada a otro mes cuenta aquí en el día en que se cargó.

## Cuentas desactivadas

Una cuenta que ya no se usa se pone aparte: se ve lo que contiene, pero no cuenta en ninguna cifra, tampoco en las de meses pasados, y no se puede usar. No hace falta que esté a cero. El código está en `domain/aside.js`, que quita esas cuentas de los datos antes de calcular; nada de lo guardado cambia, así que al volver a activarla todo queda como estaba.

- **Traspasos con una cuenta activa.** El saldo de la activa sigue siendo el del banco. El dinero que le llegó de la desactivada, o que salió hacia ella, va al ahorro acumulado, como el de una cuenta que la app no llevaba. Nunca es ingreso, gasto ni «Disponible hoy». Un traspaso sin hacer deja de estar previsto.
- **Reservas.** Lo que una reserva pagó desde esa cuenta sigue descontado de la reserva.
- **Lo que falta por cobrar o pagar en ella** (ingresos y gastos fijos, y previstos) pasa a la cuenta que elija la persona o deja de contar mientras esté desactivada. Hay que elegirlo: si un pago desapareciera sin decirlo, «Disponible hoy» subiría sin motivo. Lo ya pagado no se repite.
- **Meses cerrados.** Conservan las cifras del cierre y no se avisa de que hayan cambiado. Los abiertos se calculan sin la cuenta.
- **Su historial** sí se puede importar, para conservar lo de cuentas antiguas (ver `IMPORT.md`). No cambia ninguna cifra, no añade meses a los resúmenes y se puede deshacer.
- **No se puede usar** para nada más: no se ofrece al anotar, dictar ni pasar dinero, y los casos de uso rechazan altas, cambios y borrados en ella. Sus movimientos no salen en las listas de cada mes ni en lo que falta por revisar.
- **Una excepción:** si un gasto de una cuenta activa era en realidad dinero que pasó a la desactivada, se pueden unir. Los saldos no cambian y deja de contar como gasto.
- **Parte del sueldo** sí sigue leyendo lo cobrado y pagado en ella. Es un control de lo que tocaba y se pagó; si faltara, se daría por no cobrado y sus pagos pasarían a otros meses.
- Antes de desactivarla, la app enseña cómo quedarán el dinero total, el ahorro y «Disponible hoy».

## Lo que se repite

Cada fecha prevista se calcula a partir de su regla, sin guardar filas por adelantado. Desaparece de lo pendiente al anotar un movimiento con su misma fecha prevista, aunque cambien el importe o el día real. «Esta vez no» guarda una fila `planned` ya borrada, que hace el mismo efecto.

Los importes cambiados en una regla solo afectan a lo que aún no se ha anotado.

## Reservas

Apartar dinero no es gastar: solo cambia para qué es. Un gasto pagado con su reserva cuenta como gasto del mes, pero no baja el disponible ni consume su presupuesto. Si la reserva no alcanza, el resto sale del mes.

## Periodos

Mes natural, ciclo que empieza otro día (1 a 28) o fechas a mano. Los periodos no tienen huecos ni solapes; al cambiar de tipo, los cerrados se quedan como estaban.

## Presupuestos

Límite mensual por categoría o subcategoría, con excepciones para un periodo concreto. Queda = límite − gastado − pendiente de esa categoría.

- Hay dos niveles: categoría y subcategoría. Un movimiento apunta a una sola, la más concreta, salvo que se divida.
- **Pago dividido.** Un gasto puede repartirse entre varias categorías y sigue siendo un solo movimiento, con el importe del banco. Se escribe el importe de cada parte y la categoría del movimiento se queda con lo demás, así que la suma siempre es la del banco.
  - Cada categoría cuenta solo su parte en presupuestos, informes y previsión. En una devolución dividida, cada una descuenta la suya.
  - Si una reserva paga solo una parte del gasto, cubre primero la categoría principal.
  - Si el importe cambia después, cambia lo demás. Si las partes ya no caben, todo cuenta en la categoría principal hasta que se corrija.
- **Compras por internet** es una etiqueta, no una categoría: dice dónde se compró, y la categoría dice qué. El gasto no se cuenta dos veces. Su total del mes está en Informes y al abrir «Gastos» en Inicio.
- **Viajes.** Un viaje tiene nombre y fechas, y es también una etiqueta: cada gasto cuenta en su mes y en su categoría, y la marca dice para qué viaje es. No cambia saldos, presupuestos ni «Disponible hoy». El código está en `domain/trips.js`.
  - En el resumen de un mes, **Gastos del mes + Para viajes = gastos**. Al marcar uno de un mes cerrado, el cierre no cambia.
  - El total de un viaje suma todos sus gastos, también lo que pagó una reserva y lo pendiente, y resta las devoluciones.
  - La app propone los que lo parecen: alojamientos, vuelos y otras reservas hasta 330 días antes, para el primer viaje que viene, y pagos en el extranjero en sus fechas y los 7 días siguientes, porque el banco tarda en cargarlos. Los gastos fijos no se proponen. En los ya guardados, nada se marca sin confirmarlo; lo descartado no se vuelve a proponer para ese viaje.
  - Al anotar un gasto con fecha dentro de un viaje, el formulario lo trae ya elegido y se puede quitar.
- El límite de una categoría incluye el gasto de sus subcategorías.
- Si una subcategoría y su categoría tienen límite, el de la subcategoría está dentro del otro: se vigila aparte, pero no se suma otra vez en los totales ni en la previsión.
- Dos categorías con el mismo nombre en el mismo sitio no se admiten: se dice cuál es la otra y se pueden unir. Al unirlas, los movimientos, reglas, gastos fijos, límites y subcategorías pasan a la que queda, que conserva su límite si lo tenía.
- Al borrar una subcategoría, sus movimientos, reglas y gastos fijos pasan a su categoría. No se puede si se usa en un mes cerrado. Una categoría principal en uso no se borra: se cambia de nombre o se pone dentro de otra.
- Cambiar nombres o mover categorías solo cambia cómo se agrupa el gasto. Los importes de un mes cerrado no cambian.

**Cargar una lista.** Se pueden pegar categorías, con o sin importes, escritas como texto o copiadas de una hoja de cálculo. Cada bloque separado por una línea en blanco es una categoría y sus líneas, subcategorías. Antes de guardar se revisa todo: a qué categoría va cada bloque, el importe de cada línea y si es un límite, una reserva (lo que se paga una vez al año), solo una categoría o nada. Las inversiones se proponen fuera porque no son un gasto. Los bloques de ingresos solo crean categorías: su importe necesita día de cobro y va en los ingresos fijos. El límite de cada categoría es la suma de los límites de dentro, también los que ya había; si el total escrito era mayor, se añade la diferencia. Repetir la misma lista no duplica nada, y un importe que ya está en la app se conserva salvo que se elija el de la lista.

## Parte del sueldo

Para un pago que es un porcentaje de lo que gana cada persona, como una cuota o un donativo. Cada persona lleva su registro: porcentaje, qué categorías de ingresos cuentan, en qué categoría están sus pagos y desde qué mes. El código está en `domain/dues.js`. Es solo un control: no cambia «Disponible hoy» ni ninguna otra cifra.

**Le toca = porcentaje × ingresos contabilizados de sus categorías en ese mes.** Vale lo que entró en la cuenta, y el mes es el de la fecha presupuestaria: un sueldo de final de mes es del siguiente. Un ingreso solo puede contar para una persona. Si un sueldo está solo en la categoría principal y no se sabe de quién es, se avisa y no cuenta.

**Los pagos se leen de los movimientos,** sin marcarlos aparte. Son los gastos de la categoría de pagos desde el primer sueldo que cuenta. Cada uno se reparte así, por este orden:

1. Lo que la persona haya dicho: de quién es, de qué mes, o que no cuenta.
2. El mes cuyo importe coincide. Menos de 1 € de diferencia es un redondeo y el mes queda pagado.
3. Los meses que faltan, del más antiguo al más reciente. Lo que sobra queda adelantado para el siguiente.

- Si varias personas usan la misma categoría de pagos, decide el importe y después el nombre de la persona en el texto. Si sigue la duda, el pago no cuenta hasta que se diga de quién es.
- Un gasto sin categoría, o solo con la principal, se propone si coincide con lo que falta de un mes o si es de quien ya ha cobrado otros pagos. Al aceptarlo recibe la categoría, salvo en un mes cerrado, que no se toca.
- «Marcar como pagado» no crea ningún movimiento. Si después aparece un pago de ese importe, ocupa el lugar de la marca y no se cuenta dos veces.
- De un pago dividido entre varias categorías cuenta solo la parte de la categoría de pagos. Si dos personas usan categorías distintas, cada una se queda con la suya.
- Una devolución del banco anula su pago.

## Cierres

- Se cierran en orden y solo cuando el periodo ha terminado.
- El cierre guarda una copia de los importes, no fórmulas. Cambiar después un presupuesto o una previsión no lo altera.
- **Saldo final = saldo inicial + ahorro generado + ajustes + variación del desfase.**
- **Cada cifra se puede abrir:** `domain/breakdown.js` devuelve los movimientos o apuntes de reservas que la suman, con la parte que cuenta de cada uno. En un mes cerrado se enseña la cifra guardada y se avisa si ya no coincide.
- Un periodo cerrado no admite altas, cambios ni borrados. Un movimiento que llega tarde se asigna al periodo abierto, o se reabre el cerrado con un motivo. El cierre anterior queda en el historial.
- Una huella SHA-256 detecta cambios accidentales en la hoja. No impide uno deliberado: quien puede editar la hoja puede editarla entera.

## Previsión

Parte del dinero total de hoy y suma ingresos fijos, gastos fijos, movimientos previstos y presupuestos. En cada categoría usa el mayor entre su presupuesto y sus gastos conocidos, subcategorías incluidas, para no contarlos dos veces. Es una estimación y no se guarda.
