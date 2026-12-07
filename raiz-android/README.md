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
| — | Preparación para la Play Store | Pendiente |

## Tema e idioma

- **Claro u oscuro:** Ajustes → Apariencia → Tema → Sistema, Claro u Oscuro. "Sistema" sigue al modo del teléfono.
- **Fondo animado:** Ajustes → Fondo de pantalla → Poner fondo animado. La frase y el color cambian con la hora del día.
- **Ida y vuelta:** en Hoy, hasta los 6 años. Escucha mientras hablas con tu peque y cuenta cuántas veces se responden. No graba.
- **Idioma:** la app sale en español si el teléfono está en español y en inglés si está en cualquier otro idioma.
  En Android 13 o más nuevo se puede elegir aparte en Ajustes → Apariencia → Idioma.

## Conseguir la APK sin compilar

GitHub → **Actions** → *Build Raíz APK* → la última ejecución → artefacto **raiz-debug-apk**.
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

## Release firmada

1. Crea la llave una sola vez y guárdala bien (si la pierdes, no podrás actualizar la app en la Play Store):

   ```bash
   keytool -genkeypair -v -keystore raiz-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias raiz
   ```

2. Crea `keystore.properties` en esta carpeta. Está en `.gitignore`; **nunca se sube al repositorio**.

   ```properties
   storeFile=raiz-release.jks
   storePassword=…
   keyAlias=raiz
   keyPassword=…
   ```

3. Compila:

   ```bash
   ./gradlew assembleRelease
   ```

   La APK firmada queda en `app/build/outputs/apk/release/app-release.apk`.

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
