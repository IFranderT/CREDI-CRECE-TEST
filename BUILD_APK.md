# APK Credi Crece (sin Play Store)

## Cuenta EAS

Ya vinculado: **delveraz** (`delveraz14@gmail.com`).

Si en otra PC:

```bash
npx eas-cli login
```

## Generar APK en la nube

Desde `app-financiera`:

```bash
npm run build:apk
```

(o `npx eas-cli build --platform android --profile apk`)

El perfil `apk` en `eas.json` usa `buildType: "apk"` (archivo `.apk`, no AAB de Play Store).

## Descargar el APK

Cuando el build termine (**FINISHED**):

1. Abra: https://expo.dev/accounts/delveraz/projects/app-financiera/builds  
2. Entre al build → **Download** (Application Archive).

O en terminal:

```bash
npx eas-cli build:list --platform android --limit 1
npx eas-cli build:download --latest --platform android
```

## Instalar en celulares

1. Copie el `.apk` (USB, WhatsApp, Drive, etc.).
2. En Android: permitir **Instalar apps desconocidas** para el navegador o gestor de archivos.
3. Abra el APK e instale.

La app apunta a `https://api-credi-crece.vercel.app/api` (ver `app.config.js`).

## Siguientes versiones

Antes de un nuevo APK, suba `version` y `android.versionCode` en `app.config.js`, luego `npm run build:apk`.

## Build local (opcional, requiere Android SDK)

```bash
npm run build:apk:local
```
