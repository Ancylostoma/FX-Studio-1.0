# Raíz: app Android de crianza y crecimiento personal

Acompaña a quien cría con el **Plan de crianza 15 meses a 18 años** (qué toca hoy según la edad) y con frases para crecer
como persona, pareja y padre. Sin cuentas, sin internet y sin anuncios: todo se guarda en el teléfono.

La especificación está en [`SPEC.md`](SPEC.md) y las decisiones en [`DECISIONS.md`](DECISIONS.md). Después de la fase 1 se quitó
la parte de crisis (Momento difícil, líneas de ayuda, contactos, chequeo del domingo): ver "Cambio de alcance" en `DECISIONS.md`.
El texto del plan y de las frases vive en `app/src/main/assets/` y no se copia al código.

## Estado

| Fase | Contenido | Estado |
| --- | --- | --- |
| 1 | Base: assets, onboarding, Hoy, Plan con casillas que persisten | Hecha |
| 2 | Frases en pantalla: widget, fondo, notificación diaria, mis frases, 123 frases nuevas | Hecha |
| 3 | Frases en notificación grande (3 al día), resumen semanal, "Para ella", revisión trimestral con recordatorios, exportar/importar/borrar | Hecha |
| 4 | Menos texto, íconos e ilustraciones propias, tema claro/oscuro, inglés | Hecha |
| 4b | Inglés para cualquier familia, fondo animado | Hecha |
| 4c | Español para cualquier familia, Ida y vuelta (contador de conversación) | Hecha |
| 4d | Firma con tu llave (APK y AAB), actualizar el contenido sin perder el progreso | Hecha |
| — | Preparación para la Play Store | Pendiente |

## Tema e idioma

- **Claro u oscuro:** Ajustes → Apariencia → Tema → Sistema, Claro u Oscuro. "Sistema" sigue al modo del teléfono.
- **Fondo animado:** Ajustes → Fondo de pantalla → Poner fondo animado. La frase y el color cambian con la hora del día.
- **Ida y vuelta:** en Hoy, hasta los 6 años. Escucha mientras hablas con tu peque y cuenta cuántas veces se responden. No graba.
- **Idioma:** la app sale en español si el teléfono está en español y en inglés si está en cualquier otro idioma.
  En Android 13 o más nuevo se puede elegir aparte en Ajustes → Apariencia → Idioma.

## Conseguir la APK sin compilar

GitHub → **Actions** → *Build Raíz APK* → la última ejecución → artefacto **raiz-debug-apk** (firmada con la llave de pruebas).
Cuando estén los secretos de tu llave (ver "Firmar con tu llave") también trae **raiz-release-apk** y **raiz-aab**, firmados por ti.
También trae **raiz-screenshots**, con capturas de las pantallas generadas por las pruebas.

## Instalar en el teléfono

**Copiando el archivo:** pasa `app-debug.apk` al teléfono (cable, Drive, correo), ábrelo desde el gestor de archivos
y permite "Instalar apps desconocidas" para esa app cuando lo pida.

**Con `adb`** (depuración USB activada en el teléfono):

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`-r` instala encima de la versión anterior sin borrar los datos. Todas las compilaciones debug se firman con la misma
llave de pruebas (`pruebas.keystore`), así que cada nueva versión se instala encima de la anterior.

## Compilar en tu computadora

Requisitos: JDK 17 o superior y el Android SDK (Android Studio lo instala). Desde esta carpeta:

```bash
./gradlew assembleDebug
```

```bash
./gradlew testDebugUnitTest
```

La APK queda en `app/build/outputs/apk/debug/app-debug.apk` y las capturas de las pruebas en `app/build/screenshots/`.

La prueba instrumentada de Room necesita un teléfono o emulador conectado:

```bash
./gradlew connectedDebugAndroidTest
```

## Firmar con tu llave

La APK `raiz-debug-apk` va firmada con la llave de pruebas, que es pública en este repositorio: sirve para probar, no para
publicar. Para que la app salga firmada con una llave que solo tienes tú:

1. **Crea la llave una sola vez.** En una computadora con Java, o desde el navegador del teléfono con un Codespace de GitHub
   (en el repositorio: *Code → Codespaces → Create codespace*). En la terminal, dentro de `raiz-android` (ahí `*.jks` nunca se sube):

   ```bash
   cd raiz-android
   ```

   ```bash
   keytool -genkeypair -v -keystore raiz-release.jks -alias raiz -keyalg RSA -keysize 2048 -validity 10000
   ```

   Pide una contraseña (usa una larga) y unos datos (nombre, país) que quedan dentro del certificado.

2. **Guárdala bien:** `raiz-release.jks` y la contraseña, en dos lugares seguros fuera del repositorio (un gestor de contraseñas y
   un pendrive, por ejemplo). En un Codespace, descarga el archivo con clic derecho → *Download*. Si la pierdes antes de publicar,
   haces otra; después de publicar, Google puede cambiar la llave de subida, pero es un trámite.

3. **Pásala a texto** y ábrela para copiarla:

   ```bash
   base64 -w0 raiz-release.jks > /tmp/llave.txt
   ```

   ```bash
   code /tmp/llave.txt
   ```

   (En macOS, sin Codespace: `base64 -i raiz-release.jks -o /tmp/llave.txt` y ábrelo con cualquier editor.)

4. **Secretos en GitHub:** *Settings → Secrets and variables → Actions → New repository secret*:
   - `RAIZ_KEYSTORE_BASE64`: todo el texto de `/tmp/llave.txt`.
   - `RAIZ_STORE_PASSWORD`: la contraseña.
   - Solo si usaste otro alias u otra contraseña para la llave: `RAIZ_KEY_ALIAS` y `RAIZ_KEY_PASSWORD`.

   Después borra `/tmp/llave.txt` y, si usaste un Codespace, bórralo también (*Codespaces → … → Delete*).

5. El siguiente build de Actions sube además **raiz-release-apk** (para instalar en el teléfono) y **raiz-aab** (para Google Play),
   firmados con tu llave. Si por error salieran con la llave de pruebas, el build falla.

**Pasar de la APK de pruebas a la tuya:** Android no instala una app firmada con otra llave encima de la anterior. Antes exporta
una copia (Ajustes → Tus datos → Exportar copia), desinstala, instala la nueva e importa la copia. Pasará una vez más al instalar
desde Google Play, porque Google firma lo que instala con su propia llave; la tuya queda como "llave de subida".

En tu computadora, sin Actions: crea `keystore.properties` en esta carpeta (está en `.gitignore`; **nunca se sube**) y compila.

```properties
storeFile=raiz-release.jks
storePassword=…
keyAlias=raiz
```

```bash
./gradlew assembleRelease bundleRelease
```

Quedan en `app/build/outputs/apk/release/app-release.apk` y `app/build/outputs/bundle/release/app-release.aab`. Sin llave, la
release sale sin firmar: nunca con la llave de pruebas.

## Actualizar el contenido

La app no tiene internet, así que el contenido nuevo llega con una versión nueva de la app (Play Store o APK). Las casillas
marcadas, los hábitos y las favoritas se mantienen.

1. Edita `app/src/main/assets/plan_crianza.json` y `frases.json`, y lo mismo en `app/src/main/assets/en/`. Los dos idiomas tienen
   la misma estructura, los mismos ids y el mismo orden.
2. **Ids:** lo nuevo lleva un id nuevo (`f124`, `e2-b3-t9`…) y ese id se agrega a `app/src/test/resources/shipped_ids.txt`. Un id
   nunca se cambia ni se reutiliza: el progreso guardado en los teléfonos apunta a él. Para quitar algo, su línea pasa a
   `retired …  # motivo`. Los hábitos por edad se numeran por posición: los nuevos van al final.
3. Sube `"version"` en los cuatro archivos (plan y frases, en español y en inglés).
4. Sube los cambios. Las pruebas de Actions avisan si falta un id, si los idiomas no coinciden, si una frase pasa de 140
   caracteres o si vuelven palabras con género. Si pasan, el `raiz-aab` nuevo se sube a Google Play. El número de versión
   sube solo con cada build.

Ajustes → Acerca de muestra qué versión del contenido tiene el teléfono.

## Privacidad

- No declara el permiso `INTERNET` (el manifiesto lo elimina de forma explícita).
- Sin cuentas, analítica, informes de fallos ni anuncios. Sin copia automática en la nube ni entre dispositivos: la única copia es la
  que exportas tú en Ajustes → Tus datos, un archivo JSON que guardas donde quieras. Ahí mismo está "Borrar todos mis datos".
- No hace llamadas ni lee contactos: nunca `CALL_PHONE` ni `READ_CONTACTS`.
- Las fuentes del plan se abren en el navegador del teléfono; la app en sí no se conecta a nada.
- Permisos: notificaciones (las frases y los recordatorios, Android pregunta), micrófono (solo Ida y vuelta, Android pregunta) y cambiar
  el fondo de pantalla (sin diálogo). El micrófono se usa solo con la pantalla de Ida y vuelta abierta; el sonido se cuenta y se descarta,
  nunca se guarda. Se guardan la fecha, la duración y el número de turnos. La foto del fondo se elige con el
  selector del sistema, sin permiso de almacenamiento, y se guarda solo dentro de la app.

Esta app no reemplaza a tu pediatra.

Tipografías: Lora y Nunito Sans, con licencia SIL Open Font License 1.1. Íconos: Material Symbols, con licencia Apache 2.0.
Las licencias están en `app/src/main/assets/licenses/` y en Ajustes → Acerca de.
