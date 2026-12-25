# Seguridad

## La barrera real

Google decide quién lee y escribe, según con quién se haya compartido el documento en Drive. La app no comprueba correos ni oculta datos: sin permiso, Google no los entrega. Conocer el identificador del documento o el enlace de invitación no da acceso.

## Permiso solicitado

Solo `drive.file`: archivos que cada persona crea o elige con la app. Sirve para crear el documento, leerlo, añadir filas, guardar los extractos en su carpeta y saber qué cuenta ha entrado. No da acceso al resto de Drive, a Gmail ni a contactos.

## Qué se guarda en el dispositivo

| Dato | Dónde |
| --- | --- |
| Token de Google | Solo en una variable; desaparece al recargar, cerrar o salir. No va en la copia. Por eso el gesto de tirar hacia abajo actualiza los datos sin recargar la página |
| Copia de las cuentas | En IndexedDB, sin cifrar, para abrir la app sin esperar a Google. Lleva todo el documento, con su historial. Se borra con «Cerrar sesión», «Desvincular», «Cambiar de documento» o «Borrar» en Configuración, y si Google responde que la cuenta ya no tiene acceso. Se puede dejar de guardar |
| Correo de la cuenta con la que se entró | `localStorage`. Se le pasa a Google para que no vuelva a preguntar la cuenta. No da acceso a nada y se borra con «Cerrar sesión» |
| Identificador del documento y modo claro u oscuro | `localStorage`; no son sensibles |
| Extractos y fotos de recibos | Solo en memoria mientras se revisan. No se envían a ningún servicio, salvo los extractos en PDF que se guarden en Drive |
| Archivos llegados con «Compartir» | En una caja de la caché del navegador, sin cifrar, hasta que se abren, se descartan o se cierra la sesión. Si nadie los abre, se borran al abrir la app pasado un día |
| Voz | La app no la graba ni la guarda. El navegador suele enviar el audio a un servicio suyo para convertirlo en texto; en Chrome, el de Google. Solo mientras se usa «Dictar» o «Anotar» |
| Lo apuntado con «Anotar» | En una caja de la caché del navegador, sin cifrar, hasta que llega al buzón o se abre la app en ese dispositivo. Se ve sin iniciar sesión solo la última nota, recién hecha |
| Clave del dispositivo para el buzón | En la misma caja. Solo permite añadir notas y se anula desde Configuración |
| Código de la app y bibliotecas | Caché del navegador, para abrir sin conexión |

## Abrir con la copia

La app se abre con la copia y no habla con Google hasta que alguien guarda o actualiza. Entonces pide el permiso, vuelve a leer el documento y comprueba el acceso antes de escribir nada. Si otra persona cambió entretanto lo que se iba a guardar, avisa y no lo pisa. Mientras se ve la copia, el botón de actualizar dice de cuándo son los datos.

Quien coja el móvil desbloqueado ve las cuentas sin más pasos. Antes le bastaba un toque, porque la sesión de Google ya está abierta en el móvil. La protección es el bloqueo de pantalla.

## Extractos en Drive

Los PDF que se guardan van al Google Drive de quien los guarda, en la carpeta «Extractos de Remanso». Llevan el IBAN completo y todos los movimientos del mes.

- La carpeta nace privada. No hereda con quién está compartido el documento familiar: para que la vea otra persona hay que compartirla en Drive, y cada una la abre una vez con el selector.
- La pantalla «Extractos» dice con quién está compartida y avisa si la puede ver cualquiera con el enlace.
- Quien pueda leer el documento ve qué meses hay guardados y su saldo final, aunque no pueda abrir los PDF.

## Buzón y bot de Telegram

Son opcionales ([cómo funcionan](MAILBOX.md)). Permiten apuntar sin iniciar sesión, así que tienen su propia protección:

- **El buzón** es una aplicación web de Apps Script abierta a cualquiera que tenga su dirección, porque el móvil no se identifica con Google. Sin una clave válida no hace nada.
- **Clave del buzón.** Permite leer, borrar y configurar. Está en el código pegado en Apps Script y en la tabla `Config` del documento. Quien pueda leer el documento, o tenga una copia de seguridad, puede usar el buzón.
- **Clave de cada dispositivo.** Solo añade notas. No puede leer ni borrar nada, ni siquiera las suyas.
- El buzón no tiene acceso al documento, a Drive ni al correo. Guarda las notas solo hasta que la app las recoge.
- **El token del bot** se guarda en el buzón, no en el documento, en el dispositivo ni en este repositorio.
- **Telegram guarda los mensajes** en sus servidores, y los chats con bots no van cifrados de extremo a extremo. No mandes datos que no quieras dejar allí.
- El bot solo atiende a los Telegram vinculados. Cualquiera puede encontrar su nombre, así que no debe llevar datos de la familia.

## Medidas en el código

- Todo texto se escapa antes de mostrarse (`src/ui/html.js`) y una política CSP limita de dónde se carga código.
- Los textos se guardan como texto; Google nunca los interpreta como fórmula.
- La app no usa analítica ni escribe datos en la consola. El único código que se carga de fuera es el de Google; los lectores de PDF y de fotos están copiados en `vendor`, con versión fija y suma de comprobación.
- Para reconocer una cuenta propia se guardan en la hoja los últimos 10 caracteres de su IBAN, no el IBAN completo.
- No funciona dentro de un marco de otra web.
- `tests/privacy.test.js` falla si aparece un correo, un token o un secreto en el repositorio.

## Riesgos que quedan

- **Quien pueda cambiar este repositorio puede cambiar la app** y leer los datos de quien entre. Activa la verificación en dos pasos en GitHub y no des acceso de escritura a nadie más.
- **Origen compartido.** Las demás páginas de `depowin.github.io` comparten origen con esta. Un fallo en una de ellas podría leer la copia guardada en el dispositivo o usar la sesión abierta. Al guardar la copia (25.12.2026) solo hay otra página publicada, de la misma persona, sin código de terceros salvo el de Google. Antes de publicar otra, o de dar a alguien permiso para cambiarla, hay que mover la app a su propia dirección.
- **Caché compartida.** Otra página de la misma dirección puede vaciar la caché del navegador. La copia no está ahí, pero sí los archivos recibidos y lo apuntado con «Anotar» que aún no ha salido.
- La copia de seguridad descargada no va cifrada.
- Otra web podría enviar un archivo a la dirección de «Compartir». Solo conseguiría que la app ofrezca un formulario por revisar: no puede leer nada ni guardar sin que alguien pulse «Guardar».
- Quien tenga el móvil desbloqueado puede anotar gastos falsos con «Anotar». No ve las cuentas, y cada movimiento dice en sus notas que se apuntó así.
- Un editor puede cambiar la hoja a mano. La app avisa de las filas que no entiende; Google conserva el historial.

## Procedimientos

- **Retirar a una persona:** quita su acceso en Drive, al documento y a la carpeta de los extractos. Conserva lo que ya hubiera descargado y la copia de su dispositivo, que se borra cuando intente actualizar. Si hay buzón, deja de usarlo en Configuración, borra su proyecto en Apps Script y crea otro: así la clave que conocía deja de valer.
- **Móvil perdido:** la copia de las cuentas sigue en él, protegida solo por el bloqueo de pantalla: bloquéalo o bórralo a distancia desde Google (Encontrar mi dispositivo). Cierra la sesión de ese dispositivo desde la cuenta de Google y quítalo en Configuración, «Anotar sin entrar». Si tenía Telegram, quita también ese Telegram.
- **Sospecha sobre la app:** «Desvincular» en Configuración, o retirar el permiso en la cuenta de Google.
- **Secreto subido por error:** anúlalo en su origen. Borrarlo del repositorio no basta, porque queda en el historial.
