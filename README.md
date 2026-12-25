# Remanso, finanzas familiares

App web privada para saber cuánto podéis gastar sin tocar el ahorro. HTML, CSS y JavaScript modular, sin framework ni compilación, en GitHub Pages. Los datos viven en una hoja privada de Google Drive, con una copia en cada dispositivo para abrir sin esperar.

**Este repositorio es público y no contiene datos reales.** Los ejemplos y las pruebas son inventados.

| Carpeta | Contenido |
| --- | --- |
| `src/auth` | Sesión de Google con el token en memoria, y selector de archivos |
| `src/data` | Contrato `DataProvider`, modelo, historial, proveedores (Google Sheets y memoria) y copia del dispositivo |
| `src/domain` | Reglas sin pantalla ni red: dinero, periodos, disponible, reservas, cierres y previsión |
| `src/usecases` | Operaciones: comprueban las reglas y preparan los cambios que se guardan |
| `src/import` | Lectura de extractos y recibos, detección de repetidos y clasificación |
| `src/note` | Lo que se anota sin entrar: caja del dispositivo y trato con el buzón |
| `src/ui` | Pantallas y dibujos |
| `buzon` | Código del buzón y del bot, para pegar en Google Apps Script |
| `vendor` | Lectores de PDF y de fotos, copiados con versión fija |
| `tests` | Pruebas con datos ficticios |
| `prueba` | Página de la prueba técnica de acceso; se retirará |

## Desarrollo

- Pruebas: `npm test` (Node 22 o posterior, sin dependencias).
- En local: cualquier servidor estático en esta carpeta. Para entrar con Google, su origen debe estar autorizado en el cliente OAuth.
- Al añadir un archivo en `src`, inclúyelo en la lista de `sw.js`. Tras cualquier cambio, `npm test` dice qué `VERSION` poner ahí: la app se abre con la versión guardada en el dispositivo y solo descarga otra si cambia ese nombre.

## Documentación

[Reglas financieras](docs/FINANCIAL_RULES.md) · [Importar y escanear](docs/IMPORT.md) · [Anotar sin entrar](docs/MAILBOX.md) · [Modelo de datos](docs/DATA_MODEL.md) · [Seguridad](docs/SECURITY.md) · [Configurar Google](docs/GOOGLE_SETUP.md)

## Estado

Hecho: acceso, documento familiar, historial, cuentas, movimientos, ingresos y gastos fijos, periodos, presupuestos, reservas, disponible, previsión, cierres, importación de extractos (CSV, Excel y PDF), archivo de los PDF en Drive, lectura de recibos, recibos llegados con «Compartir», gastos dictados, gastos anotados sin entrar y control de lo que se paga como parte del sueldo. Pendiente: mover la app a su propia dirección, publicarla en Google y probarla con dos cuentas.

Tipografía Fredoka, con licencia SIL OFL 1.1 (`assets/fredoka-LICENSE.txt`).
