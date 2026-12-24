# Bibliotecas copiadas

Se sirven desde esta misma web y solo se descargan al usarlas. La carpeta lleva la versión: para actualizar, crea otra carpeta, cambia la ruta en el código, sube el número de `LIBRARY` en `sw.js` y vuelve a generar `SHA256SUMS`. Una prueba falla si algún archivo cambia.

| Carpeta | Origen en npm | Para qué | Licencia |
| --- | --- | --- | --- |
| `pdfjs-6.5.438` | `pdfjs-dist@6.5.438`, `legacy/build` (los `.mjs` se han renombrado a `.js`) | Texto de los PDF | Apache 2.0 |
| `tesseract-7.0.0` | `tesseract.js@7.0.0`, `tesseract.js-core@7.0.0` y `@tesseract.js-data/deu@1.0.0` (`4.0.0_best_int`) | Texto de las fotos de recibos | Apache 2.0 |

Los archivos de Excel no necesitan biblioteca: el navegador ya sabe descomprimirlos (`src/import/xlsx.js`).
