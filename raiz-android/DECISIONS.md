# Decisiones

Decisiones que no estaban en `SPEC.md`, con el motivo. La regla fue elegir la opción más simple.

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
- **Room:** las 8 tablas de la sección 3.2 se crean ya en la versión 1, aunque algunas se usan en fases 2 y 3. Así no hace falta una migración
  solo para añadir tablas. Las fechas se guardan como texto ISO (`2026-12-06`).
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
- **Frases de `seguridad`:** tampoco aparecen en la tarjeta de Hoy ni en las notificaciones, porque la sección 7.4 las limita al widget de madrugada
  y a Momento difícil.
- **Sin repetir:** si excluir las últimas 20 deja la lista vacía (por ejemplo, con pocas categorías activas), se permiten repeticiones en vez de no mostrar nada.
- **Pestaña Frases en la fase 1:** explorar por categoría y marcar favoritas. Las frases propias, "Usar como fondo", "Fijar en el widget" y los ajustes de rotación
  llegan en la fase 2.

## Interfaz

- **Colores fijos, sin color dinámico:** así el rojo no aparece nunca salvo en el 911, el contraste está controlado y un cambio de fondo no cambia la paleta de la app.
- **Momento difícil en la fase 1 (parcial):** 911, un botón directo a la primera línea de crisis de `ayuda.json` (988), "Hablar con alguien" y "Líneas de ayuda".
  El botón directo existe para cumplir el criterio de la fase 3: el marcador del 988 queda a 2 toques desde cualquier pantalla.
  "Estoy a punto de explotar", "El llanto me supera" y "Respirar 1 minuto" llegan en la fase 3, en el orden de la sección 6.7.
- **Temporizador de juego especial:** cuenta mientras la pantalla está abierta (la mantiene encendida); no es un temporizador en segundo plano.
- **Ajustes en la fase 1:** datos de la niña o el niño, quién usa la app, contactos de confianza, chequeo del domingo y "Acerca de" con el aviso médico y las fuentes.
  Widget, fondo, notificaciones, horas de silencio, exportar, importar y borrar llegan en las fases 2 y 3.
- **Selector de contactos:** con `ACTION_PICK` de teléfonos la app lee solo el nombre y el número elegidos, con permiso temporal; no pide `READ_CONTACTS`.
