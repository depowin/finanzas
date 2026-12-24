# Remanso, finanzas familiares

App web privada para saber cuánto podéis gastar sin tocar el ahorro. HTML, CSS y JavaScript modular, sin framework ni compilación, en GitHub Pages. Los datos viven en una hoja privada de Google Drive.

**Este repositorio es público y no contiene datos reales.** Los ejemplos y las pruebas son inventados.

| Carpeta | Contenido |
| --- | --- |
| `src/auth` | Sesión de Google con el token en memoria, y selector de archivos |
| `src/data` | Contrato `DataProvider`, modelo, historial y proveedores (Google Sheets y memoria) |
| `src/domain` | Reglas sin pantalla ni red: dinero, periodos, disponible, reservas, cierres y previsión |
| `src/usecases` | Operaciones: comprueban las reglas y preparan los cambios que se guardan |
| `src/ui` | Pantallas y dibujos |
| `tests` | Pruebas con datos ficticios |
| `prueba` | Página de la prueba técnica de acceso; se retirará |

## Desarrollo

- Pruebas: `npm test` (Node 22 o posterior, sin dependencias).
- En local: cualquier servidor estático en esta carpeta. Para entrar con Google, su origen debe estar autorizado en el cliente OAuth.
- Al añadir un archivo en `src`, inclúyelo en la lista de `sw.js`.

## Documentación

[Reglas financieras](docs/FINANCIAL_RULES.md) · [Modelo de datos](docs/DATA_MODEL.md) · [Seguridad](docs/SECURITY.md) · [Configurar Google](docs/GOOGLE_SETUP.md)

## Estado

Hecho: acceso, documento familiar, historial, cuentas, movimientos, ingresos y gastos fijos, periodos, presupuestos, reservas, disponible, previsión y cierres. Siguiente: importar extractos y escanear recibos.

Tipografía Fredoka, con licencia SIL OFL 1.1 (`assets/fredoka-LICENSE.txt`).
