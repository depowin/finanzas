# Seguridad

## La barrera real

Google decide quién lee y escribe, según con quién se haya compartido el documento en Drive. La app no comprueba correos ni oculta datos: sin permiso, Google no los entrega. Conocer el identificador del documento o el enlace de invitación no da acceso.

## Permiso solicitado

Solo `drive.file`: archivos que cada persona crea o elige con la app. Sirve para crear el documento, leerlo, añadir filas, guardar los extractos en su carpeta y saber qué cuenta ha entrado. No da acceso al resto de Drive, a Gmail ni a contactos.

## Qué se guarda en el dispositivo

| Dato | Dónde |
| --- | --- |
| Token de Google | Solo en una variable; desaparece al recargar, cerrar o salir. Por eso el gesto de tirar hacia abajo actualiza los datos sin recargar la página |
| Datos financieros | Solo en memoria |
| Identificador del documento y modo claro u oscuro | `localStorage`; no son sensibles |
| Extractos y fotos de recibos | Solo en memoria mientras se revisan. No se envían a ningún servicio, salvo los extractos en PDF que se guarden en Drive |
| Archivos llegados con «Compartir» | En una caja de la caché del navegador, sin cifrar, hasta que se abren, se descartan o se cierra la sesión. Si nadie los abre, se borran al abrir la app pasado un día |
| Voz | La app no la graba ni la guarda. El navegador suele enviar el audio a un servicio suyo para convertirlo en texto; en Chrome, el de Google. Solo mientras se usa «Dictar» |
| Código de la app y bibliotecas | Caché del navegador, para abrir sin conexión |

## Extractos en Drive

Los PDF que se guardan van al Google Drive de quien los guarda, en la carpeta «Extractos de Remanso». Llevan el IBAN completo y todos los movimientos del mes.

- La carpeta nace privada. No hereda con quién está compartido el documento familiar: para que la vea otra persona hay que compartirla en Drive, y cada una la abre una vez con el selector.
- La pantalla «Extractos» dice con quién está compartida y avisa si la puede ver cualquiera con el enlace.
- Quien pueda leer el documento ve qué meses hay guardados y su saldo final, aunque no pueda abrir los PDF.

## Medidas en el código

- Todo texto se escapa antes de mostrarse (`src/ui/html.js`) y una política CSP limita de dónde se carga código.
- Los textos se guardan como texto; Google nunca los interpreta como fórmula.
- La app no usa analítica ni escribe datos en la consola. El único código que se carga de fuera es el de Google; los lectores de PDF y de fotos están copiados en `vendor`, con versión fija y suma de comprobación.
- Para reconocer una cuenta propia se guardan en la hoja los últimos 10 caracteres de su IBAN, no el IBAN completo.
- No funciona dentro de un marco de otra web.
- `tests/privacy.test.js` falla si aparece un correo, un token o un secreto en el repositorio.

## Riesgos que quedan

- **Quien pueda cambiar este repositorio puede cambiar la app** y leer los datos de quien entre. Activa la verificación en dos pasos en GitHub y no des acceso de escritura a nadie más.
- **Origen compartido.** Las demás páginas de `depowin.github.io` comparten origen con esta. Un fallo en una de ellas podría afectar a la app. Antes de usar datos reales hay que decidir si se separa en su propia dirección.
- La copia de seguridad descargada no va cifrada.
- Otra web podría enviar un archivo a la dirección de «Compartir». Solo conseguiría que la app ofrezca un formulario por revisar: no puede leer nada ni guardar sin que alguien pulse «Guardar».
- Un editor puede cambiar la hoja a mano. La app avisa de las filas que no entiende; Google conserva el historial.

## Procedimientos

- **Retirar a una persona:** quita su acceso en Drive, al documento y a la carpeta de los extractos. Conserva lo que ya hubiera descargado.
- **Móvil perdido:** cierra la sesión de ese dispositivo desde la cuenta de Google.
- **Sospecha sobre la app:** «Desvincular» en Configuración, o retirar el permiso en la cuenta de Google.
- **Secreto subido por error:** anúlalo en su origen. Borrarlo del repositorio no basta, porque queda en el historial.
