# Configurar Google

1. Proyecto en Google Cloud con Google Sheets API, Google Drive API y Google Picker API habilitadas.
2. Google Auth Platform: público **Externo**. «Personal» solo deja entrar a una cuenta y no se puede cambiar.
3. Acceso a los datos: solo `https://www.googleapis.com/auth/drive.file`.
4. Cliente de tipo «Aplicación web» con el origen de la app en «Orígenes autorizados de JavaScript», sin ruta. Sin URI de redirección.
5. Copiar el ID de cliente en `src/config.js`. Es público. El secreto de cliente no se usa y no debe subirse.

No hace falta clave de API: el selector funciona con el token y el número de proyecto, que es el principio del ID de cliente.

**En pruebas** solo entran los usuarios de prueba y el permiso caduca a los siete días. **Antes del uso real**, publicar la app en «Público». `drive.file` no es un permiso sensible, así que no exige la revisión de permisos de Google.
