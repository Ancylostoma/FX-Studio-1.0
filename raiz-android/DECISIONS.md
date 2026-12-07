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

- **`frases.json`:** en la fase 2 el dueño pidió frases nuevas, así que se reescribió (versión 2, ver "Fase 2"), aunque la sección 15 de `SPEC.md`
  dice que no se toque. El filtro de `seguridad` sigue en el código (`PhrasePicker` y la pestaña Frases) por si alguna vez vuelve una.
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
- Fase 2: `androidx.work:work-runtime-ktx` 2.12.0 (fondo, widget y frase del día en segundo plano) y `androidx.glance:glance-appwidget` 1.2.0 (widget).
  Ambas están en la sección 2 de `SPEC.md`. Para pruebas: `work-testing` y `glance-appwidget-testing`.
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
- **Pestaña Frases:** explorar por categoría, favoritas y "Mis frases" (fase 2). Cada frase tiene un menú con "Usar como fondo ahora",
  "Fijar en el widget" y, si es tuya, "Borrar".

## Interfaz

- **Colores fijos, sin color dinámico:** fondo cálido tipo papel (`#F6F2EA`), verde profundo (`#2F5D4E`) y ocre (`#8A6A3F`), con su versión oscura.
  No hay rojo en ningún sitio. Un cambio de fondo del teléfono no cambia la paleta de la app.
- **Estilo:** tarjetas de esquinas de 24 dp con borde fino en vez de sombra, botones en forma de píldora, casillas redondas.
  La frase del día va en una tarjeta verde con degradado y letra Lora grande. Las pestañas no tienen barra superior: cada pantalla abre con un título grande en Lora.
  Hoy saluda según la hora ("Buenos días" de 5 a 11, "Buenas tardes" de 12 a 19, "Buenas noches" el resto) y muestra la fecha.
- **Temporizador de juego especial:** cuenta mientras la pantalla está abierta (la mantiene encendida); no es un temporizador en segundo plano.
- **Ajustes:** datos de la niña o el niño, quién usa la app, frase del día (hora y horas de silencio), widget, fondo de pantalla, qué frases salen,
  "Tus datos" (exportar, importar y borrar, fase 3), "Acerca de", fuentes del plan y licencias de las tipografías.
  Desde la fase 4 cada sección va plegada y se añadió "Apariencia" (tema e idioma); ver "Fase 4".

## Fase 2: frases en la pantalla del teléfono

### Frases, versión 2

- **Pedido del dueño:** frases motivadoras para crecer como persona, esposo, padre y hombre. La hija es niña, así que el texto del plan que dice "ella" queda como está.
- **Contenido:** 123 frases en 11 categorías (Crecer como persona, Ser hombre, Padre presente, Esposo y compañero, Qué es ser fuerte,
  Disciplina y constancia, Calma y paciencia, Trabajo y propósito, Gratitud, Pequeñas victorias, Perspectiva). 70 vienen de la versión 1
  con el **mismo id y el mismo texto**, así las favoritas guardadas siguen funcionando; 53 son nuevas (f111 a f163). 44 tienen `voz: masculina`.
  Ninguna es de `seguridad`, ninguna pasa de 97 caracteres y ninguna se atribuye a una persona real.
- **Es un borrador:** el dueño debe leerlas y cambiar las que no le suenen. Basta con editar `frases.json`; `AssetCountsTest` dice si algo quedó mal.

### Qué frases salen (widget, fondo y frase del día)

- **Categorías activas:** por defecto todas. Si el usuario apaga alguna, se guarda la lista; si vuelve a encenderlas todas, se guarda "todas",
  así una categoría nueva entra sola. Siempre queda al menos una encendida.
- **Mis frases:** máximo 140 caracteres; se recortan los espacios de más. Entran en la rotación si "Incluir mis frases" está encendido (por defecto sí).
  Siempre las ve quien las escribió, sin importar el filtro de `voz`.
- **Modo discreto (por defecto encendido):** en el fondo de pantalla no salen "Esposo y compañero" ni "Calma y paciencia", porque cualquiera ve la
  pantalla de bloqueo. Desde la fase 3 tampoco en las notificaciones: ahora son grandes y se leen completas en la pantalla de bloqueo
  (antes este punto decía que la notificación no cambiaba). El widget no cambia, porque solo se ve con el teléfono desbloqueado.
- **Si no queda ninguna frase** (por ejemplo, solo "Mis frases" y ninguna escrita), se usan todas las categorías antes que dejar la pantalla vacía.

### Widget

- 4x2 con la frase y "Otra"; 4x1 solo la frase. Tocar la frase abre la app. Fondo verde con degradado; en modo oscuro, más oscuro (`drawable-night`).
- Cambia solo cada 6 horas (WorkManager, nombre único `widget-refresh`). El trabajo se crea al poner el primer widget y se borra al quitar el último.
- **"Fijar en el widget":** la frase se queda en el widget en los cambios de cada 6 horas. "Otra" la suelta y pone una nueva.
- **Añadir desde Ajustes:** si el lanzador lo permite, el botón pide ponerlo en la pantalla de inicio; si no, se explica cómo hacerlo a mano.

### Fondo de pantalla

- Android no deja escribir encima del fondo actual, así que la app genera la imagen entera: uno de 8 degradados oscuros o una foto del usuario
  con un velo negro al 56 %. Una prueba comprueba que el texto blanco tiene contraste 4,5:1 o más en todos los degradados y sobre una foto blanca.
- Texto en Lora, centrado entre el 35 % y el 75 % de la altura (lejos del reloj y del dock), márgenes de 10 %, de 34 sp a 22 sp, máximo 5 líneas.
  Todas las frases de `frases.json` caben sin cortar en un teléfono de 1080 x 2340; una frase propia de 140 caracteres puede terminar en "…" en una pantalla pequeña.
- **Vista previa:** se dibuja más pequeña pero con la letra a escala, así corta las líneas igual que el fondo real.
- **Foto:** se elige con el selector de fotos del sistema (sin permiso de almacenamiento) y se copia, reducida a 2400 px, dentro de la app.
- **"Aplicar ahora"** pone la frase de la vista previa y activa la rotación (cada 6 h, 12 h o cada día; por defecto cada día; solo con batería no baja).
  Inicio y bloqueo se cambian por separado; si el teléfono no deja cambiar el bloqueo, se avisa.
- **"Desactivar"** detiene la rotación y dice "Para volver a tu fondo anterior, elígelo en los ajustes del teléfono." Android no permite volver al fondo anterior desde una app.
- **"Usar como fondo ahora"** (desde una frase) la pone una vez; si la rotación está activa, el siguiente cambio elige otra como siempre.

### Frase del día (notificación)

> En la fase 3 pasó a tres al día con letra grande; ver "Fase 3". Lo de abajo es cómo quedó en la fase 2.

- Por defecto encendida a las 20:30, con horas de silencio de 22:00 a 07:00. Máximo una al día. Si WorkManager la ejecuta dentro de las horas
  de silencio (Android puede retrasarla), no se envía nada ese día.
- Se programa como un trabajo único con la espera hasta la próxima hora elegida; al ejecutarse, programa el siguiente. WorkManager sobrevive
  a los reinicios, así que no hace falta escuchar el arranque del teléfono.
- Canal propio ("Frase del día"), para que se pueda apagar en los ajustes del teléfono sin tocar otros avisos futuros.
- En Android 13 o posterior, si no hay permiso, Ajustes lo explica y ofrece "Permitir notificaciones".
- **WorkManager se inicia cuando se necesita** (`Configuration.Provider` en `RaizApplication`; el inicializador automático se quita en el manifiesto).
  Así no gasta nada al abrir la app y funciona igual en las pruebas con Robolectric.
- **Permisos que agrega WorkManager:** `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE` y `ACCESS_NETWORK_STATE`. Son permisos normales
  (sin diálogo) y ninguno da acceso a internet: `INTERNET` sigue quitado. Se dejan porque quitarlos puede romper WorkManager en algunos teléfonos.

## Fase 3: crecer en casa

Del alcance original de la fase 3 queda lo que no es de crisis (ver "Cambio de alcance"): resumen semanal de hábitos, la parte de esposo,
revisión trimestral con recordatorios y exportar, importar y borrar.

### Frases en notificación: tres al día y con letra grande

- **Pedido del dueño:** "más que un fondo, notificaciones que ocupen la mitad de la pantalla, grandes para leerlas bien", tres al día.
  Esto manda sobre la sección 7.5 ("como máximo 1 frase al día").
- **Por qué no media pantalla fija:** Android no deja que una app dibuje una notificación de ese tamaño. Lo que se ve encima de todo es la
  notificación emergente, unos segundos. Las otras vías son una ventana sobre otras apps (permiso especial que el usuario activa a mano
  y que Google Play revisa con lupa) o la "pantalla completa" de llamadas y alarmas (Play solo la permite para eso). Ninguna vale para una frase.
- **Lo que se hizo:** notificación con diseño propio. Plegada: la frase en Lora 17 sp, 2 líneas. Desplegada: Lora 24 sp, hasta 6 líneas,
  y debajo "Toca para leerla en grande". Al tocarla se abre una pantalla de lectura a pantalla completa (letra de 26 a 40 sp según el largo,
  con favorita y "Otra frase"). Tocar la frase de Hoy abre la misma pantalla.
- **Horas:** mañana 08:00, mediodía 13:30 y noche 20:30, cada una con su hora y su interruptor. La de la noche usa la clave de la fase 2,
  así que quien ya había cambiado la hora la conserva.
- **Una por momento, nunca de más:** se guarda el último momento enviado. Si el teléfono estuvo apagado y WorkManager corre tarde, se envía
  solo el último momento pendiente, no todos los atrasados. Dentro de las horas de silencio no se envía nada.
- **Canal "Frases" con prioridad alta**, para que salga como emergente. Reemplaza al canal "Frase del día", que se borra: Android no deja subir
  la importancia de un canal ya creado. Se usa siempre el mismo id de notificación, así una frase nueva reemplaza a la anterior.
- **Visible en la pantalla de bloqueo** (la idea es leerla sin desbloquear). Por eso el modo discreto ahora también cubre las notificaciones.
- **No se envía nada antes de terminar la bienvenida.**

### Resumen semanal (6.4)

- Una línea dentro de la tarjeta de hábitos: "Esta semana: X de Y días con la mayoría de hábitos."
- Un día cuenta si se marcó al menos el 60 % (redondeando hacia arriba) de los hábitos que tocan hoy.
- La ventana es de 7 días contando hoy, pero no empieza antes del primer hábito marcado: el primer día dice "0 de 1", no "0 de 7".
- **"Semana dura"** solo con la ventana completa (7 días de uso) y menos de 3 días buenos, para no decirlo en la primera semana.
- Sin rachas ni gráficos.

### Para ella (6.9, solo lo de esposo)

- Los miércoles aparece en Hoy una sección plegada: "Para ella" si usa la app papá, "Para tu pareja" si no. (Después pasó a llamarse
  siempre "Para tu pareja": ver "Plan en español para cualquier familia".)
- Dentro: "Pregúntale hoy: ¿cómo estás de verdad?" con "Escucha sin arreglar. No hace falta tener la respuesta." y "Esta semana, de esto me
  encargo yo": sugerencias (las de la SPEC) u "Otra cosa" con texto libre de hasta 80 caracteres.
- El encargo es de la semana (de lunes a domingo). Se muestra en Hoy todos los días hasta marcarlo como hecho, aunque pase la semana.
  Elegir uno nuevo reemplaza al pendiente. Sin recordatorios.
- No están las señales a vigilar ni la línea de ayuda (ver "Cambio de alcance").

### Revisión de cada 3 meses (6.5)

- Desde Plan ("Hacer la revisión") y desde su recordatorio. Las 8 áreas de `revision_trimestral`, cada una con "Sí / A medias / No" y nota
  opcional (hasta 280 caracteres). Con "No" aparece "Qué hacer:" con la `accion` del área. Se guarda solo cuando las 8 tienen respuesta.
- Se guarda con la fecha; las respuestas van en JSON con el nombre del área, así una revisión vieja se sigue leyendo aunque cambie el plan.
  El historial está plegado al final de la misma pantalla.
- **Próxima revisión:** 90 días después de guardar. La primera vez, 90 días después de abrir la app con esta versión.

### Recordatorios (7.5)

- Una revisión al día, hacia las 10:00 (WorkManager puede atrasarla). Canal propio, "Recordatorios", aparte del de frases.
- **Revisión:** cuando llega la fecha, un aviso que abre la revisión. Una vez por fecha: si no se hace, no insiste.
- **Consulta con el pediatra:** si el bloque actual tiene una tarea sin marcar que empieza por "Consulta", un aviso con su texto que abre Hoy.
  Una vez por tarea, y solo con el plan en curso (de 15 meses en adelante, antes de terminar).
- Nada en horas de silencio ni antes de terminar la bienvenida.

### Tus datos: exportar, importar y borrar (6.10)

- **Exportar:** el selector de archivos del sistema (Storage Access Framework) crea `raiz-copia-AAAA-MM-DD.json` donde la persona elija
  (Descargas, Drive, etc.). La app sigue sin internet: si la copia termina en la nube, es porque la persona la guardó ahí.
- **Formato** (`formato: 1`): JSON legible, campos en español (`tareas`, `habitos`, `revisiones`, `encargos`, `favoritas`, `mis_frases`),
  fechas ISO. Los ajustes van en `ajustes` con su nombre interno. Las frases propias conservan su id, porque una favorita o el widget
  pueden apuntar a ellas. Sin cifrar: una contraseña olvidada dejaría la copia inútil, y así se puede leer.
- **No va en la copia:** la foto del fondo, si la rotación del fondo está encendida (encenderla cambia el fondo del teléfono, así que se hace
  a mano), cuándo salió la última frase y el historial de frases mostradas. Al importar, esos ajustes del teléfono se quedan como estaban.
- **Importar:** desde Ajustes y desde la primera pantalla ("¿Ya usabas Raíz? Importar una copia"), para una instalación limpia.
  Primero se lee y se revisa toda la copia (tipos, fechas, rangos, largos, sin fecha de nacimiento no vale). Si algo está mal no se cambia
  nada y se explica: no es una copia de Raíz, es de una versión más nueva, está dañada o es demasiado grande (más de 5 MB). Si está bien,
  se muestra de cuándo es y qué trae, y se importa solo al confirmar. Importar reemplaza los datos; las tablas cambian en una sola transacción.
  Un ajuste desconocido (de una versión posterior con el mismo formato) se ignora.
- **Borrar todos mis datos:** con confirmación. Borra las tablas, todos los ajustes y la foto del fondo, quita las notificaciones y detiene
  la rotación del fondo. La app vuelve a la bienvenida, vacía. El fondo que esté puesto en el teléfono se queda (Android no deja quitarlo).
- **Bienvenida vacía después de borrar:** el borrador de la bienvenida vive mientras la app está abierta; ahora se vacía al terminarla.
  Antes de este arreglo, después de borrar se volvía a ver el nombre y la fecha anteriores.


## Fase 4: más simple, más visual y en inglés

Pedido del dueño: "primero la simplificación", "más atractiva comercialmente, quizás con imágenes de bebés o libros o íconos",
"ponla también en inglés" y "cómo cambio el modo oscuro o claro". Después: inglés "para familias que hablan inglés" y "fondo animado,
después Play Store". La preparación para la Play Store queda para la siguiente entrega.

### Menos texto

- **Ajustes plegados:** cada sección es una tarjeta cerrada con ícono, título y una línea de estado ("3 frases al día", "Tema: Sistema",
  "Desactivado"). Se abre solo la que se toca. Se quitaron los párrafos que explicaban cada interruptor.
- **Tareas con título corto:** `ShortTexts.split` corta cada tarea del plan en un título y un detalle. El corte va en el primer ": ", "; " o ". "
  (si el título queda de 8 caracteres o más) o antes de un paréntesis final. El detalle se abre con el botón (i) junto al título.
  No se pierde nada: título y detalle dicen lo mismo que la línea original. Esto evita reescribir a mano las tareas del plan.
- **Hábitos:** solo el nombre corto con su ícono; el "cómo" queda detrás del botón (i). Sin las líneas de ayuda sobre las listas.
- Los textos de la interfaz se acortaron donde decían lo mismo dos veces.

### Ilustraciones propias en vez de fotos de bebés

- **No se usan fotos de bebés.** Una foto de stock con licencia comercial cuesta, se ve genérica (la usan cientos de apps) y una foto de un
  menor real trae permisos de imagen que hay que poder demostrar si Google Play o alguien lo pregunta. Una foto de la familia del dueño
  dentro de una app pública expone a su hija.
- **Lo que se hizo:** dibujos vectoriales hechos en código (`Illustrations.kt`), con la paleta de la app y que cambian con el tema oscuro:
  un bebé leyendo (bienvenida), una carita (Hoy y Ajustes), sol o luna según la hora (Hoy), libros (listas vacías) y bloques (juego especial).
  No pesan nada, escalan a cualquier tamaño y no tienen licencia de terceros.
- **Íconos:** 39 íconos de Material Symbols (Apache 2.0, licencia en `assets/licenses/`) como VectorDrawable, uno por hábito, por tema de
  frases y por sección. Se copiaron solo los que se usan; no se añadió la librería de íconos extendidos (pesa varios MB).

### Tema claro u oscuro

- **Ajustes → Apariencia → Tema:** Sistema (por defecto, sigue al teléfono), Claro u Oscuro. Se guarda en DataStore y va en la copia.
- La app cambia sus colores en el acto. En Android 12+ también se avisa al sistema (`UiModeManager.setApplicationNightMode`), para que la
  pantalla de inicio de la app y los diálogos del sistema sigan el mismo tema.
- **Ese aviso se manda solo después de leer el ajuste guardado:** mandarlo con el valor por defecto recrea la Activity, que vuelve a leer el
  ajuste y lo vuelve a mandar, en bucle.

### Inglés

- **El inglés es el idioma por defecto** (`values/`) y el español va en `values-es/`. Así un teléfono en español de cualquier país ve la app en
  español y uno en cualquier otro idioma (portugués, francés...) la ve en inglés, que se entiende en más sitios que el español.
- **Contenido:** el plan y las frases en inglés están en `assets/en/`, con la misma estructura que los originales en español (mismos ids,
  mismos bloques). `TranslatedAssetsTest` lo comprueba, igual que el límite de 140 caracteres por frase. El idioma del contenido sale del
  recurso `locale_tag`, así que siempre coincide con el de la interfaz.
- **Idioma de la app (Android 13+):** Ajustes → Apariencia → Idioma: Sistema, Español o English, con el selector por app del propio Android
  (`LocaleManager`, `locales_config.xml`). Antes de Android 13 la app sigue el idioma del teléfono y Ajustes lo dice: elegir idioma ahí exige
  la librería AppCompat, que la app no usa.
- **Al cambiar de idioma** Android recrea la pantalla. Los ViewModels todavía tienen el plan en el idioma anterior, así que se descartan y se
  vuelven a crear, y el widget se redibuja.
- **Lo que no se traduce:** lo que escribió la persona (sus frases, notas, encargos) y el historial de revisiones, que se guarda con el nombre
  del área en el idioma en que se hizo.
- **Adaptado, no traducido:** ver "Inglés para familias de habla inglesa", más abajo.

### Inglés para familias de habla inglesa

- **El plan en español era el de esta familia** (una hija, español en casa); después también se hizo neutral (ver "Plan en español para
  cualquier familia"). El inglés tiene la misma estructura (mismos
  ids, bloques y niveles de confianza), pero el texto está escrito para cualquier familia:
  - **La niña o el niño:** "your child" y "they", nunca "she" ni "girl". La única excepción es la pubertad, donde se nombran niñas y niños
    porque empieza a edades distintas (desde los 8 y los 9).
  - **Sin "español en casa":** las tareas de idioma se cambiaron por otras que sirven a cualquier familia (carné de biblioteca, cuentos en la
    biblioteca, diario de 3 líneas, escribir de verdad 3 veces por semana, segundo idioma serio en la adolescencia). En los pilares queda una
    línea: si en casa se habla otro idioma, usarlo cada día. La revisión de lenguaje pregunta si habla más que hace 3 meses, sin idioma.
  - **Metas sin género:** "un adulto valiente, disciplinado y cálido" en vez de "una mujer"; "una mentora" pasa a "una persona mentora";
    "biografías de mujeres" pasa a "biografías de personas que construyeron algo".
  - **Pareja:** en inglés las frases para papá dicen "your partner" en vez de "her", y la sección de los miércoles se llama siempre
    "For your partner". La categoría "Esposo y pareja" se llama "Partner". Las frases de "ser hombre" se quedan: solo las ve quien elige "Papá".
- `TranslatedAssetsTest.englishIsForAnyFamily` revisa todo el plan y las frases en inglés: falla si aparece she, her, daughter, girl, boy,
  son, wife, husband o Spanish fuera de la pubertad.
- **Sigue sin revisión de una persona nativa [Seguro].** Antes de publicar en inglés conviene que alguien nativo lo lea.

## Fondo animado (7.3)

- **Qué hace:** un fondo de pantalla animado de Android (`PhraseWallpaperService`) que dibuja la frase sobre un degradado. Cada parte del
  día (0–5, 6–11, 12–17, 18–23, las mismas franjas con que se eligen las frases) trae una frase nueva y su propio color: azul noche,
  verde azulado, tierra y ciruela, cuatro de los ocho degradados del fondo fijo, ya probados con contraste de 4.5:1 para la letra blanca.
  Al cambiar, una frase se funde con la siguiente en 1,6 s.
- **Cada cuánto:** cuatro veces al día. "Cada pocas horas" (SPEC) con una razón: la frase va con la hora. No hay ajuste de frecuencia.
- **Batería:** nada corre con el fondo oculto. Si cambia la franja con la pantalla apagada, el cambio espera a que se vea el fondo y
  entonces se funde. Cada cambio dibuja una imagen; fuera del fundido, el fondo es una imagen quieta.
- **Cómo se pone:** Ajustes → Fondo de pantalla → "Poner fondo animado" abre la vista previa del sistema con su botón para ponerlo. Android
  no deja que una app ponga un fondo animado sin esa pantalla. Si el teléfono no tiene la vista previa directa se abre la lista de fondos
  animados, y si no admite fondos animados (`android.software.live_wallpaper`, declarado como opcional) se dice así.
- **Activo:** la tarjeta y Ajustes ("Animado") lo detectan con `WallpaperManager.wallpaperInfo`. Para quitarlo se elige otro fondo en el
  teléfono; la app no puede volver al anterior (igual que con el fondo fijo).
- **Con el fondo fijo:** al ponerse el animado se apaga la rotación del fijo, que si no lo reemplazaría en su siguiente turno. Si después
  se pulsa "Aplicar ahora" en el fijo, el fijo reemplaza al animado.
- **La frase:** la misma regla que el fondo fijo (modo discreto, quién usa la app, sin repetir la anterior) y la misma frase guardada. La
  franja de la frase se guarda, así que si Android reinicia el fondo se ve la misma frase y no una nueva. La vista previa del sistema nunca
  cambia la frase. Esa franja no va en la copia.
- **Colores del sistema fijos:** el fondo le dice a Android que sus colores son los de la app (verde y tierra), siempre los mismos. Si
  dijera los de cada degradado, en Android 12+ el tema del teléfono cambiaría cuatro veces al día y las apps abiertas se reiniciarían (SPEC 14).
- **Sin foto:** el animado usa solo degradados (SPEC 7.3). La foto sigue en el fondo fijo.
- **No probado en un teléfono real [Seguro]:** las pruebas dibujan los cuadros, el fundido, la elección de frase por franja y que Android
  encuentre el servicio y lea su descripción. El servicio corriendo sobre un teléfono no se puede probar aquí.

## Plan en español para cualquier familia

- **Cambio pedido por el dueño:** el plan y las frases en español también se escriben para cualquier familia, como el inglés. Es una
  excepción a SPEC 15 ("no reescribir el texto del plan"), hecha a pedido. Ids, bloques, niveles de confianza y fuentes no cambian.
  - **Tu peque:** "tu peque", "tu hijo o hija" o frases sin sujeto, en vez de "ella" o "tu hija". La pubertad sigue nombrando a niñas y
    niños, porque empieza a edades distintas.
  - **Sin "español en casa":** las mismas tareas que el inglés (biblioteca, cuentos, diario, escribir de verdad, segundo idioma). En los
    pilares queda "si en casa hay dos idiomas, los dos cada día".
  - **Pareja:** las frases para papá dicen "tu pareja"; la categoría "Esposo y pareja" se llama "Pareja" y la sección de los miércoles se
    llama siempre "Para tu pareja", también si usa la app papá (antes decía "Para ella"). Las frases de "ser hombre" se quedan: solo las ve
    quien elige "Papá".
- `TranslatedAssetsTest.spanishIsForAnyFamily` revisa todo el texto en español: falla si aparece ella, niña, hija, esposa, sola, español
  o inglés fuera de la pubertad y de "hijo o hija". "A solas" es neutral y se permite.
- **Las copias de antes siguen sirviendo:** los ids no cambiaron, así que las casillas marcadas y las favoritas se mantienen.

## Ida y vuelta: contador de conversación

- **Qué es:** una pantalla que escucha mientras hablas con tu peque y cuenta las idas y vueltas (tú dices algo, responde, tú contestas).
  Está en Hoy, debajo del juego especial, hasta los 6 años y solo si el teléfono tiene micrófono. Muestra el número en grande, el tiempo,
  quién habla y, al terminar, el total de la sesión y los últimos 7 días.
- **Por qué esto [Probable]:** es lo que la investigación sobre lenguaje temprano mide y lo que más se relaciona con el resultado. Gilkerson
  et al. (Pediatrics, 2018) encontraron que los turnos de conversación a los 18–24 meses se relacionan con el lenguaje y el CI verbal 10 años
  después; Romeo et al. (Psychological Science, 2018) los relacionaron con la actividad del área de Broca y el lenguaje a los 4–6 años, más
  que la cantidad de palabras. Ambos son estudios de correlación, no de causa. Hasta ahora contar turnos pedía un grabador aparte (LENA)
  que se usa en investigación y en programas, no en casa. No encontramos otra app de crianza que lo haga en el teléfono y sin grabar.
- **Cómo cuenta (`talk/TurnCounter`):** en el teléfono y en tiempo real, en trozos de 32 ms:
  1. Voz: un trozo más fuerte que el ruido del cuarto (dos veces el nivel de ruido, que se va midiendo) y con un tono claro (YIN, 60–900 Hz).
  2. Segmentos: trozos con voz unidos si la pausa es de menos de 300 ms; los de menos de 150 ms no cuentan.
  3. Quién: los adultos hablan más grave que los niños pequeños. Los segmentos de la sesión se separan en dos grupos por tono; el más agudo
     es la niña o el niño solo si es al menos 1,3 veces más agudo y pasa de 250 Hz. Si no, todo es una sola voz y no hay turnos.
  4. Turno: una voz y después la otra con menos de 5 s entre las dos, la ventana que usa la investigación.
  El tiempo sale de la cantidad de sonido procesado, no del reloj.
- **Privacidad:** el sonido va del micrófono al contador en trozos de 100 ms y se pisa con el siguiente. No se escribe en ningún lado y la
  app sigue sin internet. Se guarda solo la fecha, la hora de inicio, los segundos y el número de turnos (tabla `talk_session`). El micrófono
  se usa solo con la pantalla abierta: salir de la app termina la sesión (girar el teléfono no). Se para sola a los 15 minutos. Las sesiones
  de menos de 5 s no se guardan.
- **Permiso:** `RECORD_AUDIO`, pedido la primera vez que se pulsa "Empezar a escuchar". Si se niega, la pantalla lo explica y ofrece abrir
  los ajustes del teléfono. `android.hardware.microphone` es opcional: en una tableta sin micrófono la tarjeta no aparece.
- **Sin rachas ni metas:** no hay objetivo diario, récord ni felicitaciones. Solo el número de hoy y la semana, para comparar días (SPEC 15).
- **Base de datos 3:** nueva tabla `talk_session` con `AutoMigration(2→3)`; `schemas/3.json` está en el repositorio. Probado: una base de
  la versión 1 y otra de la 2 abren con sus datos.
- **Copia:** las sesiones van en `"conversaciones"`. Es un campo opcional, así que el formato sigue siendo 1: una copia de antes se importa
  (sin sesiones) y una app de antes ignora el campo. "Borrar todos mis datos" también las borra.
- **Límites conocidos [Seguro]:** probado solo con voces sintéticas (tono con armónicos, vibrato y ruido). Con esas:
  - Acierta: cuarto tranquilo, ruido de unos -25 dBFS (cocina con movimiento), papá a 120 Hz, mamá a 210 Hz, mamá con voz aguda de "habla
    para bebés" a 300 Hz frente a 430 Hz, y una niña o un niño 16 dB más bajo que el adulto.
  - Falla: ruido muy fuerte (-20 dBFS, como una aspiradora cerca) y un niño tan bajo como el ruido del cuarto.
  - Se confunde con: la tele o la radio con voces, dos niños, dos adultos de voz muy distinta (un hombre y una mujer cuentan como "adulto y
    niño" si ella pasa de 250 Hz y es 1,3 veces más aguda), y una persona adulta de voz aguda.
- **Precisión en una casa real [Suposición]:** no medida. LENA, con un grabador hecho para esto, tiene un error grande en turnos de
  conversación por sesión; un teléfono sobre la mesa lo hará peor. Por eso la pantalla dice "Es una estimación" y sirve para comparar días,
  no para evaluar a nadie. No se probó en un teléfono real.

## Firma con la llave del dueño

- **Por qué:** el repositorio es público y la llave de pruebas (`pruebas.keystore`, contraseña `android`) también. Cualquiera podría
  firmar con ella una APK que se instale encima de la tuya. La llave propia se guarda fuera del repositorio.
- **Dónde vive:** en los secretos de GitHub Actions (`RAIZ_KEYSTORE_BASE64`, `RAIZ_STORE_PASSWORD`; alias `raiz` por defecto) o, en
  una computadora, en `keystore.properties`. Las llaves que crea `keytool` (PKCS12) usan una sola contraseña, así que basta con dos
  secretos. El runner borra la llave al terminar.
- **Nunca con la de pruebas:** sin llave propia la release sale sin firmar. Con llave, Actions comprueba quién firmó la APK y el AAB
  y falla si es la de pruebas ("Android Debug").
- **Google Play [Probable]:** con la firma de apps de Google Play (obligatoria para apps nuevas), tu llave es la llave de subida y
  Google firma lo que instalan los teléfonos con la suya. Por eso la APK firmada por ti y la de Play no se actualizan una sobre otra.
- **Probado aquí [Seguro]** con una llave desechable: la APK y el AAB salen firmados con ella, sin llave salen sin firmar y con la de
  pruebas el control falla. Con los secretos reales en GitHub no se probó: los crea el dueño.

## Actualizar el contenido sin internet

- **No se descarga contenido.** Bajarlo de un servidor obligaría a pedir `INTERNET` y rompería la promesa principal de la app
  (SPEC 1, principio 3). El contenido nuevo llega con una versión nueva de la app.
- **El progreso no se pierde:** los teléfonos guardan ids (tareas marcadas, días de hábitos, favoritas, categorías elegidas).
  `shipped_ids.txt` lista cada id publicado y `ContentUpdateTest` falla si una actualización quita uno, si agrega uno sin
  registrarlo o si reutiliza uno retirado, en los dos idiomas. Los hábitos por edad se guardan por posición (`age-0`…), así que
  los nuevos van al final; esto la prueba no lo puede ver.
- **Las cantidades son mínimos:** `AssetCountsTest` pedía exactamente 142 tareas y 123 frases; ahora pide al menos eso, para
  que agregar contenido no rompa las pruebas. La forma del plan (6 etapas, de 15 a 228 meses, 10 hábitos núcleo) sigue fija.
- **Versión visible:** Ajustes → Acerca de dice qué versión del plan y de las frases tiene el teléfono. Las dos lenguas llevan
  siempre la misma.

## Privacidad

- La app sigue sin permiso de internet, sin cuentas y sin analíticas. La copia automática de Android (Auto Backup) sigue apagada.
- Nuevo permiso: micrófono, solo para Ida y vuelta, sin grabar (ver arriba).
