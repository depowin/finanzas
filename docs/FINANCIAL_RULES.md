# Reglas financieras

El código está en `src/domain` y no conoce ni las pantallas ni Google. Todo son céntimos enteros. `tests/finance.test.js` comprueba estas reglas, incluida la igualdad principal en miles de casos aleatorios.

## La igualdad principal

**Dinero total = Ahorro acumulado + Reservas + Comprometido + Disponible hoy + Desfase**

| Parte | Cómo se calcula |
| --- | --- |
| Dinero total | Saldos iniciales más todos los movimientos contabilizados hasta hoy, en todas las cuentas |
| Ahorro acumulado | Lo generado en periodos anteriores, más los cambios de valor del periodo, menos lo que había en reservas al empezar, lo aportado a reservas desde el ahorro y lo traído al mes |
| Reservas | Aportaciones, menos lo sacado y lo gastado con ellas |
| Comprometido | Gastos pendientes hasta el fin del periodo, atrasos incluidos, menos la parte que pagará su reserva |
| Disponible hoy | Ingresos cobrados − gastos pagados + ajustes (sin los cambios de valor) − aportado a reservas con dinero del mes + pagado con reservas + ahorro traído al mes − comprometido |
| Desfase | Lo ya cobrado o pagado que pertenece a un periodo posterior, menos lo de este periodo que el banco registró después |

El disponible puede ser negativo. La app lo muestra; nunca lo cubre sola con ahorro.

**Previsto a fin de mes** = disponible hoy + ingresos del periodo sin cobrar.

## Movimientos

- **Ingreso y gasto** cuentan en el periodo de su fecha presupuestaria. La fecha del banco solo decide el saldo de la cuenta.
- **Varios sueldos** son ingresos independientes, cada uno con su fecha e importe.
- **Transferencia entre cuentas propias:** dos filas con el mismo `transferId`. Nunca es ingreso ni gasto. Si solo ha llegado una parte, el resto aparece «en camino».
- **Devolución:** gasto con signo positivo. Reduce el gasto de su categoría.
- **Ajuste:** diferencia entre el saldo real y el calculado. Cambia el dinero disponible, pero no los ingresos, los gastos ni el ahorro generado.
- **Cambio de valor:** el ajuste de una cuenta de inversión, o el dinero que llega de una cuenta propia que la app aún no llevaba. Va al ahorro acumulado y nunca a «Disponible hoy».
- **Inversiones y otras posiciones** suman al total y se indican aparte como no disponibles al momento. Las compras, ventas y cambios de valor se ven en Inversiones, no entre los movimientos del banco. Dentro de una cuenta del banco se resumen en una línea por mes, para que el saldo final se pueda comprobar.
- **Saldo al final de cada mes de una cuenta:** saldo inicial más lo contabilizado hasta ese día, por la fecha del banco. Una compra asignada a otro mes cuenta aquí en el día en que se cargó.

## Lo que se repite

Cada fecha prevista se calcula a partir de su regla, sin guardar filas por adelantado. Desaparece de lo pendiente al anotar un movimiento con su misma fecha prevista, aunque cambien el importe o el día real. «Esta vez no» guarda una fila `planned` ya borrada, que hace el mismo efecto.

Los importes cambiados en una regla solo afectan a lo que aún no se ha anotado.

## Reservas

Apartar dinero no es gastar: solo cambia para qué es. Un gasto pagado con su reserva cuenta como gasto del mes, pero no baja el disponible ni consume su presupuesto. Si la reserva no alcanza, el resto sale del mes.

## Periodos

Mes natural, ciclo que empieza otro día (1 a 28) o fechas a mano. Los periodos no tienen huecos ni solapes; al cambiar de tipo, los cerrados se quedan como estaban.

## Presupuestos

Límite mensual por categoría, con excepciones para un periodo concreto. Queda = límite − gastado − pendiente de esa categoría.

## Cierres

- Se cierran en orden y solo cuando el periodo ha terminado.
- El cierre guarda una copia de los importes, no fórmulas. Cambiar después un presupuesto o una previsión no lo altera.
- **Saldo final = saldo inicial + ahorro generado + ajustes + variación del desfase.**
- Un periodo cerrado no admite altas, cambios ni borrados. Un movimiento que llega tarde se asigna al periodo abierto, o se reabre el cerrado con un motivo. El cierre anterior queda en el historial.
- Una huella SHA-256 detecta cambios accidentales en la hoja. No impide uno deliberado: quien puede editar la hoja puede editarla entera.

## Previsión

Parte del dinero total de hoy y suma ingresos fijos, gastos fijos, movimientos previstos y presupuestos. En cada categoría usa el mayor entre su presupuesto y sus gastos conocidos, para no contarlos dos veces. Es una estimación y no se guarda.
