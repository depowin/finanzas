# Importar extractos, escanear recibos y dictar gastos

Los archivos y las fotos se leen en el dispositivo. Solo llega a la hoja lo que la persona confirma, y los originales no se guardan, salvo los extractos en PDF que se elija [guardar en Drive](#guardar-los-extractos-en-drive). La voz es distinta: la convierte en texto el navegador, que suele enviar el audio a un servicio suyo.

## Recorrido de un extracto

1. **Leer** (`src/import/read.js`). El tipo se decide por el contenido, no por el nombre: PDF, Excel (`.xlsx`) o texto separado (CSV).
2. **Entender.** Un CSV o Excel se reconoce por los nombres de sus columnas (`table.js`); si no, la persona las indica una vez y quedan guardadas en `ImportProfiles`. Un PDF se reconoce por sus rótulos (`layouts.js`).
3. **Comprobar** (`statement.js`). Saldo inicial + movimientos = saldo final. Si no cuadra, la app dice por cuánto y dónde, y pide compararlo con el original antes de guardar. Si el archivo no trae saldo, lo dice.
4. **Comparar** con lo anotado (`match.js`) y proponer categoría (`classify.js`).
5. **Revisar.** Nada se guarda sin pulsar «Guardar». Antes de escribir se relee el documento, por si otra persona ha importado lo mismo.
6. **Guardar** en una sola operación (`src/usecases/importing.js`). «Deshacer» borra lo añadido y devuelve lo unido a como estaba. Si era una parte de un movimiento entre cuentas, la otra vuelve a contar por su lado.

## Qué pasa con cada fila

| Situación | Resultado |
| --- | --- |
| Misma cuenta, fecha e importe que un movimiento importado | Ya registrado. Se emparejan de uno en uno: dos compras iguales el mismo día son dos |
| Otro archivo la trae con hasta 3 días de diferencia, dentro de las fechas del extracto | Ya registrado |
| Anotada a mano con el mismo importe, desde 10 días antes hasta 3 después | Se unen: queda la fecha del banco y se conservan descripción, categoría y mes |
| Pendiente o prevista a 10 días o menos con el mismo importe | Se da por cumplida, con su reserva y en su mes |
| Sueldo que entró a final de mes | Cuenta para el mes siguiente; la revisión lo dice en su fila (ver FINANCIAL_RULES.md) |
| Prevista con otro importe | Solo si coincide quien cobra o, a 5 días o menos, la categoría |
| Mismo importe con signo contrario en otra cuenta propia, a 5 días o menos y desde 10 € | Transferencia entre cuentas propias |
| Con un nombre que en esa cuenta siempre fue dinero hacia la misma cuenta propia | Transferencia con esa cuenta, salvo que lo cambie una regla de la familia o que el saldo de la otra cuenta ya se haya comprobado después |
| Compra o venta de valores | Transferencia con la cuenta de inversión |
| Anterior al saldo inicial | Queda fuera, salvo que se traiga el historial |
| De una cuenta propia que empieza después de esa fecha | Se anota solo aquí y cuenta como ahorro: su saldo inicial ya incluía ese dinero. Al traer el historial de la otra cuenta, las dos mitades se unen |
| Con fecha futura, en otra moneda o sin efecto en el dinero | No se importa y se dice por qué |
| De un mes cerrado | Desmarcada. Si se marca, cuenta para el primer mes abierto |
| Cualquier otra | Nueva |

La persona puede deshacer cualquier emparejamiento con «No es el mismo» o indicar uno que la app no vio. Si dos partes ya se guardaron como gasto e ingreso, se unen después desde la app (ver FINANCIAL_RULES.md).

## Traer el historial

Cada cuenta empieza el día de su saldo inicial. Si el extracto trae movimientos anteriores, la pantalla de revisión permite empezar antes (`src/usecases/starting.js`):

- **Saldo de aquel día.** Si el extracto trae saldo y cuadra, manda el del banco. Si no, es el saldo inicial que había menos los movimientos que se añaden, así que lo que hay hoy no cambia. Un saldo inicial de 0 se toma como «sin rellenar». La persona puede escribir otro.
- **Inversión.** La cuenta de inversión empieza el mismo día. Lo que no explican las compras y ventas es lo que ha subido o bajado y se anota como cambio de valor.
- **Antes de guardar** se ve cómo quedan las dos cuentas y «Disponible hoy».
- No se puede empezar dentro de un mes cerrado. «Deshacer» devuelve también las fechas y los saldos iniciales.

## Un archivo con las cuentas de varios bancos

Hay aplicaciones que reúnen varios bancos y exportan todo en una sola tabla, con la cuenta de cada movimiento y una categoría en alemán. Se reconoce por sus columnas (`src/import/gathered.js`) y se separa en un extracto por cuenta.

1. **Qué cuenta es cada una.** Se propone por lo que se eligió antes, por el IBAN, por los movimientos que ya tiene o por el nombre. Dos cuentas del archivo pueden llamarse igual, así que se enseña el final de su número. Una cuenta se puede dejar fuera. Las que ya no se usan se pueden guardar en una desactivada, que puede ser nueva: se crea al guardar sus movimientos. Se propone sola si hace más de un año del último y no queda dinero en ella. Sin decidirlas todas no se sigue.
2. **Qué categoría es cada una.** Se propone lo que se eligió antes; si no, lo que la familia ya puso en esos mismos movimientos; si no, la que encaja por el nombre (`src/import/translate.js`). También puede ser dinero hacia otra cuenta. Las que se dejan sin decidir se deciden en cada movimiento.
3. **Revisar cuenta a cuenta,** como cualquier extracto. Se puede saltar una. El día elegido para traer el historial se propone en la siguiente.

La correspondencia se guarda en un registro de `ImportProfiles` sin cuenta, con el formato `reunido`. Si el siguiente archivo no trae nada nuevo, se pasa directamente a revisar.

- **Cuentas desactivadas.** Van al final y se traen enteras, desde su primer movimiento. No hay que revisar sus categorías ni se les buscan pagos previstos, y los meses cerrados no se tocan. Nunca añaden nada en otra cuenta: si un traspaso no tiene allí su otra parte, se anota solo en la desactivada, sin ser gasto ni ingreso. Si la tiene, se unen, y en la cuenta en uso deja de contar como gasto o ingreso; se avisa antes de guardar. Coincidir solo en importe y fecha no basta para unirlos. Deshacer la importación borra también la cuenta que se creó con ella, si no se usa para nada más.
- **Categorías.** La del archivo va detrás de las reglas de la familia y de lo que se eligió para ese nombre. Las que valen para todo («Otros gastos») solo se usan si no hay nada mejor.
- **Movimientos que ya estaban.** No se repiten. Si no tienen categoría y su mes está abierto, se propone la del archivo. Una categoría puesta no se cambia nunca. Si hay varios iguales el mismo día y el texto no aclara cuál es cuál, no se toca ninguno.
- **Dinero entre cuentas propias.** Si el archivo trae las dos mitades, se unen. Si solo dice que lo es, hay que elegir la otra cuenta: no se guarda como gasto ni como ingreso sin decirlo.
- **Repartidos.** De un movimiento repartido en varias categorías cuenta el original, que es lo que pone el banco.
- **Saldo.** El de cada fila no es el de ese momento, así que no sirve para comprobar los movimientos. Sí se usa el último, que es el que tenía la cuenta al hacer el archivo.

## Asignación automática de categoría

Sirve igual al importar, al anotar a mano y para lo que ya está guardado. La hace `src/import/classify.js`, en el dispositivo, por este orden:

1. **Reglas de la familia** (Categorías, «Asignación automática»). Mandan sobre todo lo demás.
2. **Lo que se eligió la última vez para el mismo nombre.** Si solo se eligió la categoría, busca la subcategoría dentro de ella y nunca la cambia por otra.
3. **El nombre de una categoría escrito en el movimiento.**
4. **Comercios y conceptos habituales** (`src/import/known.js`), por el código de comercio si el archivo lo trae o por el texto. La lista no contiene categorías: dice qué nombres de categoría encajan, y se buscan entre las de la familia.

**Tiendas donde hay de todo** (`src/import/shops.js`): el paso 2 no se aplica, porque cada compra puede ser de una categoría distinta. La app pregunta por cada una, tanto al importar como en «Asignar categorías», y lo elegido no se copia a las demás. Una regla de la familia sigue mandando.

**Etiqueta «Por internet».** La app la pone sola en las tiendas en línea de esa misma lista y en lo pagado en una web con un intermediario, si no es un servicio. Se puede quitar o poner en cada movimiento, y se recuerda para los siguientes de la misma tienda. No lleva etiqueta una suscripción.

Si varias subcategorías encajan por igual, propone la categoría y avisa de que falta la subcategoría. Si nada encaja, queda sin categoría.

**Al revisar una importación** van primero los que no reconoce («Asígnalos tú») y después los que no tienen subcategoría («Falta la subcategoría»). Lo elegido se aplica a los del mismo nombre.

**Lo ya guardado** se ordena en «Asignar categorías» (`#asignar`), al que se llega desde el aviso «N movimientos sin categoría» de Inicio y Movimientos:

- Los movimientos se juntan por nombre. Los reconocidos vienen marcados con su propuesta; los demás esperan a que alguien elija.
- También propone la subcategoría a los que solo tienen la categoría. No propone cambiar de categoría a ninguno.
- Nada se guarda sin pulsar «Guardar». Solo cambia la categoría: ni importes ni fechas. La excepción es un sueldo de final de mes, que al recibir su categoría pasa a contar para el mes siguiente.
- No aparecen los de meses cerrados ni los que ya se proponen como dinero entre cuentas propias.

## Maquetas de PDF

Se identifican por su forma: saldo anterior y nuevo; saldos con S y H; columnas con saldo por fila. Con cualquier otra se leen las líneas que empiezan por una fecha y terminan en un importe, y se avisa de que hay que comprobarlas. Un PDF escaneado, sin texto, no se puede importar, pero sí guardar en Drive con su saldo final escrito a mano.

Los formatos admitidos se han elegido por ser habituales. No indican qué bancos usa nadie. Los ejemplos de `tests` son inventados.

## Guardar los extractos en Drive

La pantalla «Extractos» tiene dos caminos:

- **El del mes.** Es la importación normal de un PDF. Compara el saldo final y, en el mismo «Guardar», sube el original. Primero se guardan los movimientos: si luego falla la subida, el PDF queda pendiente en «Extractos» y lo importado no se repite.
- **Los antiguos.** Se eligen varios PDF a la vez. No añaden movimientos ni cambian saldos. La app propone cuenta y mes de cada uno por su contenido o, si no se lee, por el nombre del archivo; lo que falte se completa antes de guardar.

Reglas (`src/domain/statements.js`, `src/usecases/statements.js`):

- Los archivos van a `Extractos de Remanso/<año>/<mes> <cuenta>.pdf`. La carpeta se crea con el primero y se puede cambiar de nombre o de sitio en Drive: la app la recuerda por su identificador.
- El mismo archivo no se guarda dos veces: se reconoce por su huella, no por su nombre. Si ya hay otro distinto de esa cuenta y ese mes, se avisa y queda sin marcar.
- El saldo final se compara con el de la app en esa fecha. Si coincide, la cuenta queda comprobada ese día. Si no, se dice la diferencia. No se compara si la cuenta empieza más tarde en la app.
- Un mes se da por pendiente si ya ha terminado y hay extractos anteriores de esa cuenta. Desde el día 3 se avisa en Inicio del que falte del mes pasado.
- Repetir una subida cortada no la duplica: el identificador del archivo se reserva antes de enviarlo.
- Límite: 5 MB por archivo.
- «Quitar» manda el PDF a la papelera de Drive y borra su apunte. Los movimientos se quedan.

## Recibos

- La foto se lee con Tesseract en el dispositivo. Si el tique lleva el código QR fiscal alemán y el navegador sabe leerlo, el total y la fecha salen de él.
- Antes de leerla se blanquea el papel zona por zona (`src/import/photo.js`), para aguantar sombras, poca luz y tinta gastada. Las fotos pequeñas se amplían.
- El lector busca palabras sueltas y la app las junta en renglones siguiendo la inclinación del papel en cada sitio (`src/import/rows.js`). Pedirle renglones enteros falla con un papel curvado: mezcla el nombre de un renglón con el importe de otro.
- Entiende recibos en alemán, español y francés (`src/import/receipt.js`). La fecha vale con puntos, barras, guiones, espacios o el mes en letra.
- El total solo se escribe en el formulario si está confirmado: por el QR, por la línea de pago, porque sale de sumar los artículos o la base y el impuesto, o porque dos lecturas distintas coinciden. Si no, la app lo dice y deja el campo vacío. La segunda lectura solo se hace si la primera no confirma el total o no encuentra la fecha.
- El aviso de poca luz solo sale si apenas se leen palabras. Si el texto se lee pero no aparecen el total ni la fecha, dice eso.
- Si ese día ya hay un gasto igual, avisa.

### Recibir recibos con «Compartir»

En Android, con la app instalada desde Chrome, «Compartir» en la galería o en otra app ofrece «Remanso» para fotos, PDF, CSV y Excel. No funciona en iPhone ni en el ordenador: ahí se elige el archivo desde «Añadir».

1. Android entrega el archivo a `sw.js`, que lo deja en una caja de la caché del navegador, porque al abrirse la app todavía no hay sesión.
2. La entrada avisa de lo que espera y permite descartarlo.
3. Con la sesión y el documento abiertos, la app lo saca, vacía la caja y abre el formulario ya leído. Con varios, los abre de uno en uno. Un PDF puede ser un recibo o un extracto: lo pregunta. Un CSV o un Excel va a la revisión de importación.

Nada se guarda en la hoja sin pulsar «Guardar». Lo que nadie abre se borra al abrir la app pasado un día. Se admiten 10 archivos de hasta 25 MB cada vez.

Un cambio en `share_target` del manifiesto no llega enseguida a las apps ya instaladas: Chrome lo revisa como mucho una vez al día y espera a que el móvil esté cargando y con wifi. Volver a instalarla lo adelanta.

## Dictar un gasto

«Dictar», en «Añadir», escucha una frase y rellena el formulario (`src/ui/voice.js` y `src/import/spoken.js`). Entiende:

- **Importe:** «doce con cincuenta», «12 euros», «mil doscientos», «50 céntimos», «doce y medio». Si se dicen varios importes distintos, no elige ninguno. «Doce con cinco» son 12,05 €.
- **Fecha:** hoy, ayer, anteayer, hace tres días, el lunes, el día 3, el 3 de marzo. Sin año ni mes, la más reciente. Si no se dice, se queda la que hubiera.
- **Qué y dónde:** «gasolina en Aral». Los comercios habituales y los que ya usa la familia se reconocen por cómo suenan.
- **Ingreso o devolución:** «he cobrado…», «me han pagado…», «me han devuelto…».
- **Cuenta:** «con la cuenta…», «desde la cuenta…» o «con la tarjeta de…», o «en efectivo» si solo hay una de efectivo. Basta con la parte del nombre que la distingue de las demás, y no hace falta que se oiga perfecto (`src/import/said.js`).
- **Categoría o subcategoría:** «categoría…» o «apúntalo en…». Si una subcategoría se repite, hay que decir también la categoría: «categoría reparaciones de coche».

Si no se dice la categoría, se propone igual que al escribir. Si se dice solo la principal y la app reconoce una subcategoría dentro de ella, propone la subcategoría. Lo que se dice y no se encuentra se avisa y se deja sin elegir. Una segunda frase corrige solo lo que diga. El botón no aparece si el navegador no reconoce la voz.

Las mismas reglas sirven para [anotar sin entrar](MAILBOX.md), con el icono «Anotar» o por Telegram.
