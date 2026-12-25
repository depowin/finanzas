# Configurar Google

1. Proyecto en Google Cloud con Google Sheets API, Google Drive API y Google Picker API habilitadas.
2. Google Auth Platform: público **Externo**. «Personal» solo deja entrar a una cuenta y no se puede cambiar.
3. Acceso a los datos: solo `https://www.googleapis.com/auth/drive.file`.
4. Cliente de tipo «Aplicación web» con el origen de la app en «Orígenes autorizados de JavaScript», sin ruta. Sin URI de redirección.
5. Copiar el ID de cliente en `src/config.js`. Es público. El secreto de cliente no se usa y no debe subirse.

No hace falta clave de API: el selector funciona con el token y el número de proyecto, que es el principio del ID de cliente.

## Pasar a producción

**En pruebas** solo entran los usuarios de prueba y el permiso caduca a los siete días: pasado ese tiempo Google vuelve a pedir que se autorice. Para evitarlo hay que publicar la app.

1. En «Información de la marca» (Branding), rellenar los enlaces, que Google exige a las apps externas en producción: página principal `https://depowin.github.io/finanzas/`, y para la política de privacidad y las condiciones `https://depowin.github.io/finanzas/privacidad.html`. Dominio autorizado: `depowin.github.io`. Sin logotipo, que obliga a una revisión.
2. En «Público» (Audience), «Publicar aplicación».

`drive.file` no es un permiso sensible, así que no exige la revisión de permisos de Google. Sin la revisión de la marca, Google muestra la dirección de la app en vez de su nombre.

## Cuántas veces pide entrar

El permiso dura una hora y vive en memoria. La app abre con la copia del dispositivo y pide el permiso al guardar o actualizar. Le pasa a Google el correo con el que se entró (`login_hint`), así que no pregunta la cuenta, y si el permiso sigue concedido la ventana se cierra sola.
