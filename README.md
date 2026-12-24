# Remanso, finanzas familiares

App web privada para saber cuánto podéis gastar sin tocar el ahorro. HTML, CSS y JavaScript modular, sin framework ni compilación, en GitHub Pages. Los datos viven en una hoja privada de Google Drive.

**Este repositorio es público y no contiene datos reales.** Los ejemplos y las pruebas son inventados.

| Carpeta | Contenido |
| --- | --- |
| `src/auth` | Sesión de Google con el token en memoria, y selector de archivos |
| `src/data` | Contrato `DataProvider`, modelo, historial y proveedores (Google Sheets y memoria) |
| `src/domain` | Reglas sin pantalla ni red: dinero y fechas |
| `src/ui` | Pantallas y dibujos |
| `tests` | Pruebas con datos ficticios |
| `prueba` | Página de la prueba técnica de acceso; se retirará |

## Desarrollo

- Pruebas: `npm test` (Node 22 o posterior, sin dependencias).
- En local: cualquier servidor estático en esta carpeta. Para entrar con Google, su origen debe estar autorizado en el cliente OAuth.
- Al añadir un archivo en `src`, inclúyelo en la lista de `sw.js`.

## Documentación

[Modelo de datos](docs/DATA_MODEL.md) · [Seguridad](docs/SECURITY.md) · [Configurar Google](docs/GOOGLE_SETUP.md)

## Estado

Hecho: acceso, documento familiar, guardado con historial, cuentas y copia de seguridad. Siguiente: movimientos, periodos, reservas, disponible y cierres.

Tipografía Fredoka, con licencia SIL OFL 1.1 (`assets/fredoka-LICENSE.txt`).
