# Raíz: app Android de crianza con frases de apoyo

> **Cambio de alcance (después de la fase 1, pedido por el dueño).** La app es de crecimiento, no de crisis.
> Se quitaron Momento difícil (911, 988, líneas, contactos, pasos de llanto y de "explotar"), el chequeo del domingo,
> "Ella también", `ayuda.json` y las frases de `seguridad`. De la fase 3 queda solo lo de esposo.
> En la fase 2 el dueño pidió reescribir `frases.json` (versión 2, 123 frases); eso manda sobre la sección 15.
> En la fase 3 pidió tres frases al día en una notificación grande; eso manda sobre "1 frase al día" de la sección 7.5.
> Donde este documento diga otra cosa, manda "Cambio de alcance" en `DECISIONS.md`. El resto del texto se deja como se entregó.

Especificación para Claude Code. Nombre de trabajo: **Raíz** (cámbialo si quieres).

## 0. Instrucciones para Claude Code

- Lee este archivo completo y los tres archivos de `app/src/main/assets/` antes de escribir código.
- Construye por fases (sección 12). Al terminar cada fase:
  1. Ejecuta `./gradlew assembleDebug` y `./gradlew testDebugUnitTest`.
  2. Si algo falla, arréglalo antes de seguir.
  3. Resume lo hecho y detente a esperar confirmación.
- El texto del plan y de las frases vive en los JSON. **No lo copies al código ni lo reescribas.** Si un texto no encaja en la interfaz, adapta la interfaz.
- Textos de la interfaz en español, en `strings.xml`. Código, nombres de clases y comentarios en inglés.
- Si una decisión no está en este documento, elige la opción más simple y anótala en `DECISIONS.md`.

## 1. Para qué es la app

Acompaña a un **esposo y padre** que cría a su hija o hijo con el **Plan de crianza 15 meses a 18 años**. Sostiene la casa con su trabajo y tiene que mostrarse fuerte cuando todavía no lo está. Muchas veces lo hace sin apoyo en ese momento, con sobrecarga de trabajo y de casa, y con la relación de pareja bajo presión. (También sirve a una madre: ver 1.1.)

La app hace tres cosas:

1. Muestra qué toca hoy según la edad de la niña o el niño: hábitos del día y tareas de la etapa.
2. Pone frases de apoyo en la pantalla del teléfono: widget, fondo de pantalla y una notificación al día.
3. Da un camino rápido a ayuda real cuando el momento se pone difícil (botón **Momento difícil**).

### Principios de diseño (no negociables)

1. **La app quita carga, no la añade.** Cumplir el 80 % de los días es éxito. Nada de rachas que se rompen, nada de rojo por tareas pendientes, nada de mensajes de "no cumpliste".
2. **Uso de 1 a 3 minutos y con una mano.** El usuario suele tener al bebé en brazos. Botones grandes y lo importante en la primera pantalla.
3. **Privacidad total.** Sin cuentas, sin servidor, sin analítica, sin anuncios. La app **no declara el permiso `INTERNET`**. Todo se guarda en el teléfono.
4. **No es consejo médico.** Lo dice en el onboarding y en Ajustes. Ante cualquier duda de salud remite al pediatra.
5. **Las frases validan primero y proponen un paso pequeño.** Nunca culpan ni exigen estar feliz.

### 1.1 Para quién y con qué voz

**Usuario principal:** un hombre de 25 a 45 años, proveedor, con poco tiempo y poca costumbre de hablar de lo que siente. Valora la responsabilidad, la firmeza y cumplir con su familia. Probablemente no buscaría ayuda por iniciativa propia.

**Lo que la app hace con eso:** no discute sus valores; los usa. Ser fuerte se redefine como **sostener sin romperse y sin descargar en la familia**, y pedir ayuda se presenta como lo que hace un líder: pedir refuerzos a tiempo.

**Voz:** directa, corta, sin cursilerías, sin emojis y sin diminutivos. Como un amigo que ya pasó por eso o un buen entrenador. Prohibido: "los hombres no lloran", burlarse de la vulnerabilidad, y también el sermón ("deberías expresar tus emociones").

**Por qué importa el diseño:**

- En los hombres, el agotamiento y la depresión muchas veces no se ven como tristeza, sino como **irritabilidad, ira, trabajo sin parar, alcohol o aislamiento**. Por eso hay un módulo "Antes de explotar" (6.7) y un chequeo semanal que pregunta por eso (6.8).
- Cuanto más se apega un hombre a la autosuficiencia, menos busca ayuda psicológica. Por eso el camino a la ayuda tiene que estar a 2 toques y sin pedir que hable de sentimientos.
- Su pareja también puede estar mal; la depresión de uno se asocia a la del otro. Por eso existe "Ella también" (6.9).

**Si la usa una madre:** el onboarding pregunta quién la usa; si no es "Papá", se ocultan las frases con `voz: "masculina"` y los textos de 6.9 cambian a "tu pareja".

## 2. Stack técnico

| Pieza | Elección |
| --- | --- |
| Lenguaje | Kotlin (última versión estable) |
| UI | Jetpack Compose + Material 3, una sola Activity |
| Navegación | Navigation Compose |
| Persistencia | Room (progreso, registros) + DataStore Preferences (ajustes) |
| Tareas en segundo plano | WorkManager |
| Widget | Jetpack Glance (`androidx.glance:glance-appwidget`) |
| JSON de assets | kotlinx.serialization |
| Inyección de dependencias | Manual (`AppContainer`); sin Hilt |
| SDK | `minSdk 26`; `compileSdk` y `targetSdk` en la última versión estable |
| Tests | JUnit + Turbine para flows; un test instrumentado para Room |

No añadas otras dependencias sin anotarlo en `DECISIONS.md` con el motivo.

## 3. Datos

### 3.1 Assets (solo lectura)

| Archivo | Contenido | Conteos esperados |
| --- | --- | --- |
| `plan_crianza.json` | Principios, 7 pilares, énfasis por etapa, hábitos, 6 etapas con bloques y tareas, errores a evitar, revisión trimestral, fuentes | 6 etapas, 27 bloques, 142 tareas, 10 hábitos núcleo, 8 áreas de revisión |
| `frases.json` | 110 frases originales en 14 categorías, con `momento` del día, marca `seguridad` y `voz: "masculina"` en 38 de ellas | 110 frases |
| `ayuda.json` | 911; líneas de ayuda de EE. UU. (988, salud mental materna, PSI, violencia doméstica); pasos para cuando el llanto supera; pasos "antes de explotar"; bloque `ella_tambien` | 4 líneas, 6 + 6 pasos |

Reglas de los assets:

- Las edades van en **meses**: `desde_meses` incluido, `hasta_meses` excluido.
- Los rangos de bloques pueden **solaparse un mes** (p. ej. 23–25 y 24–27). Si la edad cae en dos bloques, se muestran los dos.
- `confianza` puede ser `Seguro`, `Probable`, `Suposición` o `null`. Se muestra como un chip pequeño; `null` no muestra chip.
- Crea modelos `@Serializable` que reflejen exactamente estos JSON y un test que cargue los tres y compruebe los conteos de la tabla.

### 3.2 Datos del usuario

Tablas de Room:

- `TaskState(taskId: String PK, done: Boolean, doneAt: Long?)`
- `HabitLog(date: LocalDate, habitId: String, done: Boolean)` con clave compuesta
- `Review(id, date, answersJson: String)` para la revisión trimestral
- `WeeklyCheck(weekStart: LocalDate PK, answers: String)` (opcional, ver 6.8) y `WeeklyChore(weekStart: LocalDate PK, text: String, done: Boolean)` (ver 6.9)
- `FavoritePhrase(phraseId PK)`, `CustomPhrase(id, text, category)` y `ShownPhrase(phraseId, shownAt)` para no repetir

DataStore: nombre de la niña o el niño (opcional), fecha de nacimiento, contactos de confianza (nombre + teléfono, máximo 3), ajustes de widget, fondo, notificaciones y horas de silencio, y si el chequeo del domingo está activado.

## 4. Lógica de edad y etapa

- `ageMonths` = meses completos entre la fecha de nacimiento y hoy (usa `java.time.Period`).
- La etapa actual es la que cumple `desde_meses <= ageMonths < hasta_meses`; si hay dos, la de número mayor.
- Los bloques actuales son todos los que contienen `ageMonths`.
- Las **tareas pendientes** son las de bloques anteriores sin marcar. Se muestran plegadas bajo "De antes (opcional)", en color neutro.
- Si la edad es menor de 15 meses, se muestra el bloque 1 con el aviso "El plan empieza a los 15 meses". Si es de 228 meses o más, se muestra "El plan terminó" y se mantiene el acceso al historial.
- Las fechas de calendario de cada bloque se calculan desde la fecha de nacimiento. Nunca se escriben a mano.

Tests obligatorios: nacimiento hoy, 29 de febrero, fin de mes (31 → 30), edad justo en un límite (24 meses) y edad dentro de un solape.

## 5. Mapa de pantallas

Barra inferior con 4 pestañas: **Hoy · Plan · Frases · Ajustes**. El botón **Momento difícil** está visible en todas las pantallas (arriba a la derecha, con buen contraste y sin parecer una alarma).

## 6. Pantallas en detalle

### 6.1 Onboarding (3 pasos, todos omitibles salvo la fecha)

1. Fecha de nacimiento (obligatoria), nombre (opcional) y "¿Quién usa la app?": Papá / Mamá / Otra persona que cuida (por defecto, Papá).
2. Contactos de confianza: hasta 3, escritos a mano o elegidos con el selector del sistema. Usa `Intent.ACTION_PICK` con tipo `ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE`: devuelve el número elegido con acceso temporal y no necesita el permiso `READ_CONTACTS`.
3. Aviso de que no es consejo médico, permiso de notificaciones (Android 13+) y oferta del chequeo del domingo (6.8), desactivado por defecto, con el texto: "5 preguntas de sí o no, una vez por semana. Nadie más las ve."

### 6.2 Hoy

De arriba abajo:

1. **Frase del día** en una tarjeta grande, con botones "otra" y "guardar".
2. Edad ("1 año y 3 meses") y etapa actual con su foco.
3. **Hábitos de hoy**: casillas. Entre 15 y 36 meses salen los 10 hábitos núcleo (`habitos_nucleo`); desde los 36 meses, las filas de `habitos_por_edad` para su rango, como casillas.
4. Botón **"10 min de juego especial"**: temporizador a pantalla completa con un recordatorio fijo ("{nombre} dirige. Tú imitas y describes. Teléfono abajo."; sin nombre: "Tu peque dirige…") y una vibración suave al terminar.
5. **Tareas de la etapa**: las 3 primeras sin marcar del bloque actual y un enlace "ver todas".

### 6.3 Plan

- Lista de etapas. Cada etapa se abre en foco, notas y bloques; cada bloque muestra su rango en fechas reales y sus tareas con casilla y chip de confianza.
- Un filtro "Solo mi etapa" activado por defecto.
- Arriba, el **gráfico de énfasis**: una rejilla de 7 pilares × 6 etapas con puntos de 3 tamaños (`enfasis_por_etapa`: 3 alto, 2 medio, 1 base) y la columna de la etapa actual sombreada. Dibújalo con Canvas de Compose.
- Secciones "Principios", "Pilares", "Errores a evitar" y "Fuentes" (las fuentes abren el navegador con `Intent.ACTION_VIEW`, que no necesita el permiso `INTERNET`).

### 6.4 Hábitos semanales (dentro de Hoy, como resumen)

Una línea: "Esta semana: 5 de 7 días con la mayoría de hábitos". Un día cuenta si se marcó al menos el 60 % de sus hábitos. Sin rachas, sin gráficos que castiguen. Si la semana va por debajo de 3 días, el mensaje es "Semana dura. Mañana, solo lectura y juego especial: con eso basta."

### 6.5 Revisión trimestral

- Formulario con las 8 áreas de `revision_trimestral`. Cada área se responde "Sí / A medias / No" con una nota opcional.
- Si la respuesta es "No", se muestra debajo la `accion` de esa área.
- Se guarda en el historial y programa un recordatorio a los 90 días.
- Acceso desde Plan y desde la notificación.

### 6.6 Frases

- Explorar por categoría, marcar favoritas y añadir frases propias (máximo 140 caracteres).
- En cada frase: "Usar como fondo ahora" y "Fijar en el widget".
- Ajustes de rotación: categorías activas, incluir o no las propias, y **modo discreto** (ver 7.4).

### 6.7 Momento difícil

Pantalla tranquila: fondo oscuro suave, sin animaciones bruscas y con texto grande. Arriba, en una línea: "Si tú o tu bebé están en peligro: **911**" (botón que marca).

Cinco botones grandes, en este orden:

1. **"Estoy a punto de explotar"**: los 6 pasos de `ayuda.json → antes_de_explotar_pasos`, uno por pantalla. En el paso 3, un botón **"Vuelvo en 20"** que:
   - arranca un temporizador de 20 minutos a pantalla completa con respiración guiada y el texto "No ensayes la discusión. Mueve el cuerpo.";
   - ofrece enviar a la pareja un SMS prellenado (`ACTION_SENDTO`) con "Necesito 20 minutos para calmarme. Vuelvo a las HH:MM para hablar." (la hora calculada);
   - al terminar, vibra y pregunta "¿Listo para volver o necesitas más tiempo?".
2. **"El llanto me supera"**: los 6 pasos de `ayuda.json → llanto_pasos`, uno por pantalla con "siguiente", y al final dos botones: "Llamar a alguien" y "Respirar 1 minuto".
3. **"Respirar 1 minuto"**: un círculo que crece 4 s y baja 6 s, 6 ciclos, con vibración opcional.
4. **"Hablar con alguien"**: los contactos de confianza, con botones de llamar y de mensaje. El mensaje va prellenado: "¿Puedes llamarme cuando puedas? Hoy me está costando."
5. **"Líneas de ayuda"**: las de `ayuda.json`, mostrando `para`, `horario` e instrucciones. Los botones abren el marcador con `Intent.ACTION_DIAL` y la app de mensajes con `ACTION_SENDTO` (`smsto:`, mensaje prellenado). **Nunca `ACTION_CALL`** y nunca el permiso `CALL_PHONE`: el usuario confirma la llamada.

Esta pantalla no registra nada de lo que se toca.

### 6.8 Chequeo del domingo (opcional, desactivado por defecto)

Una tarjeta en Hoy los domingos, que se puede omitir. Cinco preguntas de sí o no sobre los últimos 7 días:

1. ¿Estuviste más irritable o con menos paciencia de lo normal?
2. ¿Te refugiaste en el trabajo, el teléfono o el alcohol para no pensar?
3. ¿Te sentiste lejos de tu familia aunque estuvieras en casa?
4. ¿Dormiste mal o te faltó energía casi todos los días?
5. ¿Perdiste las ganas de cosas que antes te gustaban?

Reglas:

- Si hay 3 o más "sí" **dos semanas seguidas**, aparece una tarjeta: "Lo que marcaste puede ser agotamiento o depresión. En los hombres muchas veces se ve como irritabilidad, no como tristeza. Revisarlo con un médico también es cuidar a tu familia." con los botones "Líneas de ayuda" y "Ocultar". El umbral es un criterio de diseño, no clínico; guárdalo como constante configurable.
- No es un diagnóstico y la tarjeta lo dice. Las respuestas nunca salen del teléfono y se borran con "Borrar todos mis datos".
- Se guarda en `WeeklyCheck` (3.2).

### 6.9 Ella también

Una sección en Hoy, plegada por defecto, que aparece una vez por semana (los miércoles):

- **"Pregúntale hoy: ¿cómo estás de verdad?"** y debajo: "Escucha sin arreglar. No hace falta tener la respuesta."
- **"Esta semana, de esto me encargo yo:"** él elige una tarea de la casa (texto libre o una lista corta: compras, baños de la noche, lavar los biberones, la ropa, una noche entera con el bebé). Se muestra en Hoy hasta que la marca como hecha. Sin recordatorios insistentes.
- **Señales a vigilar en ella**: las 3 de `ayuda.json → ella_tambien.senales`, el texto `urgente` destacado y un botón para la línea `tlc-mama`, con la nota de que también atiende a la pareja.

Si quien usa la app no es "Papá", los textos dicen "tu pareja" en vez de "ella".

### 6.10 Ajustes

Datos de la niña o el niño, contactos de confianza, widget, fondo de pantalla, notificaciones, horas de silencio (por defecto 22:00–07:00), quién usa la app, chequeo del domingo, **exportar e importar una copia** (un JSON con el Storage Access Framework), "Borrar todos mis datos" (con confirmación) y "Acerca de" con el aviso médico y las fuentes.

## 7. Frases en la pantalla del teléfono

Android no deja escribir texto encima del fondo actual; hay que **generar una imagen con la frase y ponerla como fondo**. Se ofrecen tres vías.

### 7.1 Widget de inicio (Fase 2, principal)

- Widget con Glance en dos tamaños: 4×2 (frase + botón "otra") y 4×1 (solo la frase).
- Tocar la frase abre la app en Hoy.
- Se actualiza cada 6 horas con WorkManager y al pulsar "otra".
- Respeta el modo oscuro del sistema.

### 7.2 Fondo de pantalla rotativo (Fase 2)

- `WallpaperRenderer` crea un `Bitmap` del tamaño de la pantalla:
  - Fondo: uno de 8 degradados suaves predefinidos o una foto del usuario elegida con el Photo Picker (`PickVisualMedia`, sin permiso de almacenamiento).
  - Velo oscuro sobre la foto para que el texto cumpla contraste 4.5:1.
  - Texto centrado en la **franja segura**: entre el 35 % y el 75 % de la altura, para no chocar con el reloj de la pantalla de bloqueo ni con el dock. Márgenes laterales del 10 %.
  - Tamaño de letra ajustado automáticamente, entre 22 sp y 34 sp, con hasta 5 líneas.
- Se aplica con `WallpaperManager.setBitmap(bitmap, null, true, which)`, donde `which` es `FLAG_SYSTEM`, `FLAG_LOCK` o ambos, según elija el usuario. Permiso `SET_WALLPAPER` (normal, sin diálogo).
- La rotación usa un `PeriodicWorkRequest` con frecuencia a elegir: cada 6 h, 12 h o diaria (**por defecto, diaria**), con la restricción de batería no baja.
- Pantalla de vista previa con "Aplicar ahora" y "Desactivar". Al desactivar se avisa: "Para volver a tu fondo anterior, elígelo en los ajustes del teléfono."

### 7.3 Fondo animado (Fase 4, opcional)

`WallpaperService` que dibuja la frase sobre un degradado y hace un fundido a la siguiente cada pocas horas. Solo si las fases 1–3 están terminadas.

### 7.4 Qué frase se elige

- Franjas del día: madrugada 0–5 h, mañana 6–11 h, tarde 12–17 h, noche 18–23 h.
- Candidatas: frases cuyo `momento` es la franja actual o `cualquiera`, de categorías activas, más las propias si están activadas. Las de la franja actual pesan el doble.
- Se excluyen las últimas 20 mostradas (`ShownPhrase`).
- Las frases con `seguridad: true` **nunca van al fondo de pantalla**: solo al widget de madrugada y a Momento difícil.
- **Modo discreto** (activado por defecto para la pantalla de bloqueo): el fondo excluye las categorías `pareja`, `pedir_ayuda`, `esposo` e `ira`, porque cualquiera puede ver esa pantalla.
- Si quien usa la app no es "Papá", se excluyen las frases con `voz: "masculina"`. Si es "Papá", esas frases pesan el doble.

### 7.5 Notificaciones

- Como máximo **1 frase al día**, a la hora que elija el usuario (por defecto 20:30).
- Recordatorio de la revisión trimestral.
- Recordatorio de consulta pediátrica cuando el bloque actual tiene una tarea que empieza por "Consulta".
- Nada dentro de las horas de silencio. Canales separados para que el usuario apague cada tipo.

## 8. Tono de la interfaz

- Estados vacíos: "Nada pendiente. Disfruta el rato." Nunca "¡Vamos, tú puedes!".
- Al completar un bloque: "Bloque completo." y nada más. Sin confeti ni presión.
- Las tareas pendientes de antes se ofrecen, no se exigen.
- Nunca se usa rojo para progreso o tareas; el rojo se reserva para el 911.
- Lenguaje neutro de género para el adulto (madre o padre).

## 9. Seguridad y privacidad

- Sin `INTERNET`, sin analítica, sin informes de fallos remotos y sin SDK de terceros con red.
- `android:allowBackup="false"`; la copia de seguridad es solo la exportación manual.
- No se registra el uso de Momento difícil.
- Los números de ayuda solo se cambian editando `ayuda.json`.
- Aviso visible: "Esta app no reemplaza a tu pediatra ni a un profesional de salud mental."

## 10. Accesibilidad

Etiquetas para TalkBack en todos los controles, objetivos táctiles de 48 dp o más, texto escalable, tema claro y oscuro, y contraste AA en la app y en los fondos generados.

## 11. Arquitectura sugerida

```
app/src/main/java/.../raiz/
  data/      assets (loaders y modelos), db (Room), prefs (DataStore), repositorios
  domain/    AgeCalculator, StageResolver, PhrasePicker, WeeklySummary
  ui/        today/, plan/, phrases/, sos/, review/, settings/, onboarding/, theme/
  widget/    PhraseWidget (Glance)
  wallpaper/ WallpaperRenderer, WallpaperWorker
  work/      PhraseNotificationWorker, ReviewReminderWorker
  AppContainer.kt
```

ViewModels con `StateFlow`. La lógica de `domain/` es Kotlin puro y tiene tests unitarios.

## 12. Fases y criterios de aceptación

### Fase 1: base

- Proyecto que compila; assets cargados con test de conteos (142 tareas, 110 frases, 6 + 6 pasos de ayuda).
- Onboarding, Hoy (sin widget ni fondo) y Plan con casillas que persisten tras reiniciar.
- `AgeCalculator` y `StageResolver` con los tests de la sección 4.
- **Hecho cuando** `app-debug.apk` se instala, pides la fecha de nacimiento y Hoy muestra los hábitos y tareas correctos para 15 meses.

### Fase 2: frases en pantalla

- Pestaña Frases, `PhrasePicker` con tests (franjas, no repetir, exclusión de `seguridad`, modo discreto y filtro por `voz`).
- Widget Glance, fondo rotativo con vista previa, notificación diaria y horas de silencio.
- **Hecho cuando** el fondo cambia al pulsar "Aplicar ahora", el widget muestra otra frase al tocar "otra" y ninguna notificación sale en horas de silencio.

### Fase 3: apoyo

- Momento difícil completo (con "Estoy a punto de explotar" y "Vuelvo en 20"), revisión trimestral, resumen semanal de hábitos, chequeo del domingo, "Ella también", exportar, importar y borrar.
- **Hecho cuando** desde cualquier pantalla se llega al marcador del 988 en 2 toques o menos, "Vuelvo en 20" se inicia en 3 toques o menos, y una copia exportada se puede importar en una instalación limpia.

### Fase 4: opcional

Fondo animado, interfaz en inglés y preparación para la Play Store (icono, capturas, ficha, política de privacidad que diga que no se recoge ningún dato).

> **Nota (fase 4 hecha en parte):** a pedido del dueño se hizo primero la simplificación, íconos e ilustraciones propias, el selector de tema,
> el inglés (interfaz y contenido, adaptado para familias de habla inglesa) y el fondo animado. Falta la preparación para la Play Store.
> Detalles en `DECISIONS.md`, "Fase 4" y "Fondo animado (7.3)".
>
> **Nota (añadido, fuera de la SPEC original):** a pedido del dueño, el plan y las frases en español se reescribieron para cualquier familia
> (excepción a la sección 15), y se agregó "Ida y vuelta", un contador de turnos de conversación con el micrófono que no graba. Usa el
> permiso `RECORD_AUDIO`. Detalles en `DECISIONS.md`, "Plan en español para cualquier familia" e "Ida y vuelta".

## 13. Generar el APK

- Debug: `./gradlew assembleDebug` → `app/build/outputs/apk/debug/app-debug.apk`.
- Release:
  1. Crear un keystore con `keytool -genkeypair -v -keystore raiz-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias raiz`.
  2. Guardar las claves en `keystore.properties` (incluido en `.gitignore`; nunca se sube al repositorio).
  3. Configurar `signingConfigs` leyendo ese archivo y ejecutar `./gradlew assembleRelease`.
- Agrega al `README.md` cómo instalarlo con `adb install` o copiando el APK al teléfono.

## 14. Riesgos técnicos conocidos

- **[Probable]** En Android 12+ con colores dinámicos, cada cambio de fondo cambia la paleta del sistema y puede recrear las Activities abiertas. Por eso la rotación por defecto es diaria; además, la app debe sobrevivir a la recreación (estado en ViewModel y `SavedStateHandle`).
- **[Probable]** Algunas capas de fabricante (Xiaomi, algunos Samsung con temas) ignoran `FLAG_LOCK` o recortan la imagen. Hay que probarlo en un teléfono real y avisar en la interfaz si el cambio de la pantalla de bloqueo no se aplicó.
- **[Seguro]** WorkManager no permite periodos de menos de 15 minutos y el sistema puede retrasar los trabajos. La hora de la notificación diaria es aproximada; para exactitud usar `AlarmManager` sin alarmas exactas.
- **[Seguro]** Las líneas de ayuda son de EE. UU. Para otros países hay que añadir otro `ayuda_<país>.json`; no se inventan números.

## 15. Lo que la app NO debe hacer

- Pedir cuenta, conectarse a internet o mostrar anuncios.
- Inventar contenido médico, cifras o frases atribuidas a personas reales.
- Reescribir el texto del plan o de las frases.
- Usar rachas, puntos, rankings o notificaciones de culpa.
- Usar frases del tipo "los hombres no lloran", "aguanta como hombre", ni ridiculizar la vulnerabilidad; tampoco sermonear sobre emociones.
- Llamar directamente (`ACTION_CALL`) o leer los contactos del teléfono.
