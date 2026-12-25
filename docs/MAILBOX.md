# Anotar sin entrar

Un gasto se puede apuntar sin iniciar sesión en Google. Lo apuntado espera fuera del documento y pasa a las cuentas la próxima vez que alguien que puede editar abre la app.

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Pantalla «Anotar» | `src/ui/note.js`, en `#anotar` | Escucha o deja escribir. Con un importe claro guarda sin preguntar, y después permite corregir o deshacer |
| Caja del dispositivo | `src/note/box.js` | Guarda las notas en el navegador hasta que llegan al buzón o se abre la app en ese dispositivo |
| Buzón, opcional | `buzon/codigo.js` | Programa de Google Apps Script en la cuenta de una persona. Recibe las notas de todos |
| Bot de Telegram, opcional | `buzon/codigo.js` | Lee los mensajes con las mismas reglas que «Dictar» y los deja en el buzón |
| Registro | `src/usecases/notes.js` | Convierte cada nota en un movimiento |

## Icono «Anotar»

El manifiesto declara un acceso directo. En Android, con la app instalada desde Chrome, se mantiene pulsado el icono de Remanso y se arrastra «Anotar» a la pantalla de inicio. Si la app se instaló antes de existir el acceso, puede hacer falta instalarla otra vez.

`src/start.js` abre esta pantalla sin cargar el resto de la app. Si el micrófono ya tiene permiso, empieza a escuchar sola. Funciona sin conexión salvo la voz, que depende del navegador. Si la app ya está abierta, solo cambia de pantalla y la sesión no se pierde.

## Buzón

Sin buzón, cada nota espera en su dispositivo hasta abrir allí la app. Con buzón, sale en cuanto hay conexión y la recoge cualquiera de la familia.

Se crea en Configuración, «Anotar sin entrar», con los pasos a la vista: copiar el código, pegarlo en un proyecto nuevo de Apps Script, publicarlo como aplicación web y pegar la dirección en la app. Es un programa independiente: no está unido al documento ni tiene permiso para leerlo. Guarda las notas en sus propias propiedades.

- La app prepara el código con una clave aleatoria, distinta en cada familia. En el repositorio solo está `__CLAVE__`.
- La copia sin Telegram no usa ningún servicio que exija permiso de Google. La copia con Telegram pide permiso para conectarse a un servicio externo.
- Al cambiar el código hay que crear una versión nueva en «Gestionar implementaciones». Así la dirección no cambia.
- Un buzón con un código anterior sigue funcionando. Configuración avisa cuando hay uno más nuevo.

## Bot de Telegram

Se crea con BotFather y su token se pega en Configuración. Cada persona vincula su Telegram con un enlace que vale una vez y durante una hora. A los demás el bot no les hace caso, salvo para decir que es privado al pulsar «Iniciar».

- Contesta lo que ha entendido, con un botón para deshacer. Editar el mensaje corrige la nota.
- Si falta el importe o hay varios, pregunta.
- No entiende notas de voz ni fotos. El micrófono del teclado sí sirve, porque manda texto.

## Cómo se registra una nota

- El identificador de la nota es el del movimiento, así que enviarla o recogerla dos veces no la duplica. Cada corrección lleva un número mayor y vale la última.
- Al recogerla se vuelve a leer la frase conociendo las cuentas y los comercios. Si saldría otro importe, o si la persona la corrigió a mano, vale lo que vio al anotar.
- La categoría y la cuenta se pueden decir al anotar. «Anotar» y el bot no conocen los nombres de la familia, así que enseñan lo que han oído y la app lo busca al registrar.
- Sin categoría en la frase, se decide sola como siempre. Si la dicha no existe, el movimiento queda sin categoría y la app avisa.
- Sin una cuenta en la frase se usa la misma que propone el formulario. «En efectivo» usa la cuenta de efectivo, si hay una sola. Si la dicha no existe, la nota queda por revisar, porque en otra cuenta descuadraría los saldos.
- Si el movimiento ya se cambió o se borró en la app, vale lo de la app.
- Si el mes está cerrado, cuenta para el siguiente abierto.
- Todo lo registrado así queda en «Anotaciones por repasar», en Inicio y en Movimientos, hasta que alguien lo da por bueno, lo corrige o lo borra. Avisa si hay otro igual ese día. Ya cuenta en los saldos: repasarlo no es obligatorio.
- Lo que no se puede guardar solo queda en «Nota por revisar» y se completa en el formulario.
- Si dos personas abren la app a la vez, el buzón entrega las notas solo a una.

Las pruebas (`tests/notes.test.js`) ejecutan el código del buzón con una imitación de Google y de Telegram.
