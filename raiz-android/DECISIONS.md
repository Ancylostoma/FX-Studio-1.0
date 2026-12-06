# Decisiones

Decisiones que no estaban en `SPEC.md`, con el motivo. La regla fue elegir la opción más simple.

## Cambio de alcance (después de la fase 1, pedido por el dueño)

La app es de **crecimiento**: frases para crecer como persona, esposo, padre y hombre, y el plan de crianza. No es una app de crisis.
Esto manda sobre las secciones de `SPEC.md` que dicen lo contrario.

| Se quitó | Detalle |
| --- | --- |
| Momento difícil | Botón y pantallas, 911, 988, líneas de ayuda, "Hablar con alguien", y los pasos de "llanto" y "explotar" previstos para la fase 3. `ayuda.json` se borró. |
| Contactos de confianza | Del onboarding y de Ajustes. Ya no se usa `ACTION_PICK`, `ACTION_DIAL` ni `ACTION_SENDTO`. |
| Chequeo del domingo | Del onboarding, de Ajustes y de la base de datos (tabla `weekly_check`). |
| "Ella también", parte de síntomas | No se hará en la fase 3. |
| Frases de `seguridad` | Las 4 (f42, f45, f51, f100) hablan de depresión o de perder el control. No se muestran en ningún sitio. |

Se mantiene, para la fase 3, solo lo de esposo: "Pregúntale hoy: ¿cómo estás de verdad?" con "Escucha sin arreglar…" y
"Esta semana, de esto me encargo yo" (tabla `weekly_chore`).

- **`frases.json` no se toca.** El filtro de `seguridad` está en el código (`PhrasePicker` y la pestaña Frases), así el archivo sigue igual al entregado.
- **Datos de quien ya instaló la primera versión:** al abrir la app se borran las claves `trusted_contacts` y `sunday_check_enabled` de DataStore,
  y la migración de Room 1 → 2 borra la tabla `weekly_check`. No queda nada de eso guardado sin que se vea.
- **Onboarding:** pasa de 3 a 2 pasos (fecha y quién usa la app; aviso médico, privacidad y notificaciones).
- **Aviso médico:** "Esta app no reemplaza a tu pediatra. Ante cualquier duda sobre la salud de tu hija o hijo, consulta al pediatra."

## Proyecto y versiones (fase 1)

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Ubicación | Carpeta `raiz-android/` dentro de este repositorio, como proyecto Gradle propio con su wrapper | Así están las otras apps del repositorio (`quemepongo-android`, `tutor-android`…). |
| Paquete | `com.ancylostoma.raiz` | Mismo prefijo que las otras apps. |
| Gradle / AGP / Kotlin | Gradle 9.9.3, AGP 9.5.3, Kotlin 2.5.0 (Kotlin integrado de AGP 9), KSP 2.3.15 | Últimas estables al 6 de diciembre de 2026. |
| `compileSdk` | 37.2 (`release(37) { minorApiLevel = 2 }`) | Compose UI 1.13 exige compilar contra 37.1 o superior; 37.2 es la última estable. |
| `targetSdk` | 37 | Última versión mayor estable. |
| Java | Destino 17 | Mínimo de AGP 9; el JDK de compilación es el 21. |

## Dependencias añadidas fuera de la tabla de la sección 2

- `androidx.compose.material:material-icons-core` (viene en el BOM de Compose): iconos de la barra inferior y de favoritos.
- **Tipografías (no son librerías):** Lora (serif, para frases y títulos) y Nunito Sans (para el resto), archivos TTF estáticos en `res/font/`
  (unos 840 KB). Licencia SIL Open Font License 1.1; el texto de la licencia va en `assets/licenses/` y se ve en Ajustes → "Licencias de las tipografías".
  Se incluyen en la APK en vez de usar fuentes descargables de Google, porque eso necesitaría internet y Google Play Services.
- Solo para pruebas: `org.robolectric:robolectric` y `androidx.compose.ui:ui-test-junit4`; `ui-test-manifest` solo en debug.
  Motivo: en la nube y en GitHub Actions no hay emulador (no hay KVM). Con Robolectric, `AppFlowTest` abre la Activity real, completa el onboarding,
  comprueba Hoy para 15 meses y guarda capturas en `app/build/screenshots/`. No entra en la APK de release.

## Firma

- Las compilaciones debug se firman con `pruebas.keystore` (contraseña `android`), que se sube al repositorio.
  Motivo: si cada compilación de GitHub Actions usara una llave debug distinta, para instalar la nueva habría que desinstalar la anterior
  y se perderían los datos del teléfono. No sirve para la Play Store.
- La release se firma solo si existe `keystore.properties` (no se sube; está en `.gitignore`). Sin él, `assembleRelease` genera una APK sin firmar.

## Datos

- **Modelos JSON:** nombres de propiedades en inglés con `@SerialName` para las claves exactas. El parser es estricto: una clave desconocida
  hace fallar la prueba de conteos. `confianza` y `momento` son enums.
- **Room:** las tablas de la sección 3.2 se crearon en la versión 1, aunque algunas se usan en fases 2 y 3. La versión 2 borra `weekly_check`
  con una migración automática (`@DeleteTable`); el resto de los datos se conserva. `RaizDatabaseMigrationTest` arma una base versión 1 a partir de
  `schemas/.../1.json` y comprueba la migración. Las fechas se guardan como texto ISO (`2026-12-06`).
- **DataStore:** se crea en `AppContainer` (uno por proceso) en vez de con el delegado `preferencesDataStore`.
  En producción da igual; en las pruebas, cada instancia de la app tiene su propio almacén.
- **Copias de seguridad:** además de `allowBackup="false"`, `data_extraction_rules.xml` excluye también la copia entre dispositivos
  (Android 12 y posteriores). La única copia es la exportación manual (fase 3).
- **`INTERNET`:** el manifiesto la elimina de forma explícita con `tools:node="remove"`, por si alguna librería la pidiera.

## Edad y plan

- **Meses en fechas de fin de mes:** `Period` solo cuenta el mes cuando llega el mismo día. Si ese día no existe (nacimiento el 31 o el 29 de febrero),
  el mes se cumple el día 1 del mes siguiente. `AgeCalculator.dateAtMonths` sigue la misma regla, así las fechas de cada bloque coinciden siempre con la edad.
  Ejemplo: nacida el 31 de marzo, cumple 1 mes el 1 de mayo (no el 30 de abril).
- **Antes de los 15 meses:** Hoy muestra el bloque 1 con el aviso y los 10 hábitos núcleo, que son los del primer tramo del plan.
- **Hábitos desde los 36 meses:** cada fila de `habitos_por_edad` es una casilla con id `age-<índice>`. Si el valor del rango es "—", la fila no se muestra.
- **"De antes (opcional)":** son las tareas sin marcar de los bloques que ya terminaron (`hasta_meses <= edad`). Un bloque que todavía está en curso
  por un solape no se considera anterior. Solo se muestra mientras el plan está en curso.
- **"Solo mi etapa" cuando el plan terminó:** muestra todas las etapas (el historial).
- **Formato de fechas:** el idioma sale del recurso `locale_tag` (`es`); la interfaz en inglés de la fase 4 solo tendrá que cambiar ese recurso.

## Frases

- **Frase del día en Hoy:** una por día, guardada en DataStore. "Otra" la cambia y la nueva pasa a ser la del día.
  Si cambia quién usa la app, se vuelve a elegir para respetar el filtro de `voz`.
- **Frases de `seguridad`:** no aparecen nunca (ver "Cambio de alcance"). Ni en Hoy, ni en la pestaña Frases, ni en el widget, el fondo o las notificaciones de la fase 2.
- **Sin repetir:** si excluir las últimas 20 deja la lista vacía (por ejemplo, con pocas categorías activas), se permiten repeticiones en vez de no mostrar nada.
- **Pestaña Frases en la fase 1:** explorar por categoría y marcar favoritas. Las frases propias, "Usar como fondo", "Fijar en el widget" y los ajustes de rotación
  llegan en la fase 2.

## Interfaz

- **Colores fijos, sin color dinámico:** fondo cálido tipo papel (`#F6F2EA`), verde profundo (`#2F5D4E`) y ocre (`#8A6A3F`), con su versión oscura.
  No hay rojo en ningún sitio. Un cambio de fondo del teléfono no cambia la paleta de la app.
- **Estilo:** tarjetas de esquinas de 24 dp con borde fino en vez de sombra, botones en forma de píldora, casillas redondas.
  La frase del día va en una tarjeta verde con degradado y letra Lora grande. Las pestañas no tienen barra superior: cada pantalla abre con un título grande en Lora.
  Hoy saluda según la hora ("Buenos días" de 5 a 11, "Buenas tardes" de 12 a 19, "Buenas noches" el resto) y muestra la fecha.
- **Temporizador de juego especial:** cuenta mientras la pantalla está abierta (la mantiene encendida); no es un temporizador en segundo plano.
- **Ajustes en la fase 1:** datos de la niña o el niño, quién usa la app, "Acerca de" (aviso médico, privacidad, versión), fuentes del plan y licencias de las tipografías.
  Widget, fondo, notificaciones, horas de silencio, exportar, importar y borrar llegan en las fases 2 y 3.
