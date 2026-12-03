# Mis Tutorías

> Versión general (rama `claude/mis-tutorias-version-general`): los estados de actividad son falta por hacer, falta algo por revisar, pendiente de video/audios y completada.

App Android (WebView, sin internet) para llevar el control de alumnos, sus cursos y las actividades de cada curso.

- Alumnos, cursos (abiertos, por hacer, completados) y actividades: todo se puede crear, renombrar, reordenar y borrar.
- Estado al lado de cada actividad y sumatoria por alumno y por curso.
- Pestaña **Pendientes**: todo lo que falta por hacer, revisar o entregar, de todos los alumnos, filtrable por estado.
- **Base de datos de cursos** (icono del libro): código, área y nombre completo de cada assessment; editable, y se puede pegar la lista copiada del Word. Trae cursos de Psicología y Enfermería; al actualizar la app se añaden los cursos de fábrica nuevos sin tocar los que editaste. `{alumno}` en una actividad se cambia por el nombre del alumno (y se actualiza si le cambias el nombre). Al crear un curso con ese código, sus assessments se agregan solos; si no está, el botón agrega Assessment 1 a 8.
- Reporte Word: **Guardar** o **enviar por WhatsApp** (WhatsApp pregunta a qué chat).
- Nota y **fecha de entrega** opcionales en cada actividad; fecha límite opcional por curso.
- **Días para terminar todos los cursos** de cada alumno (por ejemplo, todo Enfermería en 80 días): la app reparte las actividades de todos sus cursos, primero los abiertos y luego los por hacer, en días hábiles (sin sábados ni domingos, configurable) hasta 2 días antes del plazo. Un curso puede tener además su propia fecha límite. Cada actividad muestra qué día toca.
- **Recordar por WhatsApp** en las actividades pendientes de video/audios: mensaje formal editable, con el número del alumno guardado.
- Pestaña **Plan** (sin conexión): reparte lo pendiente por días según tu capacidad diaria, dice si vas a buen ritmo, justo o atrasado, y cuánto necesitas hacer por día.
- **Aviso diario** a la hora que elijas con lo vencido, lo que vence hoy y lo que toca según el plan (Ajustes ⚙).
- Aviso cuando un alumno llega a 10 actividades (el número se cambia en Ajustes ⚙).
- **Reporte Word**: genera un `.docx` con cada curso y sus actividades enumeradas.
- **Registro real**: cada actividad guarda cuándo se hizo y cuándo se completó. La pestaña Plan muestra las hechas esta semana y este mes y tu ritmo real por día; en Ajustes el plan puede usar ese ritmo en vez de un número fijo.
- **Intentos y calificación** por actividad (Distinguido, Competente, Básico, No aprobado), visibles en el curso y, si se elige, en el reporte Word.
- **Reenvíos**: al poner Básico o No aprobado, la actividad guarda ese intento en su historial, sube el intento y vuelve al plan como trabajo completo; si ya estaba cobrada, no se cobra dos veces.
- **Recordatorio de cobro**: si un alumno debe al menos el mínimo (12 USD) y pasaron los días elegidos (7) desde su último pago o recordatorio, aparece en Cobros y en la pantalla principal, y en el aviso diario del teléfono o una vez al día en la computadora. Enviar el estado de cuenta por WhatsApp o registrar un pago reinicia la cuenta.
- **Cobros**: precio por actividad de licenciatura (12 USD) y de maestría (14 USD), editables en Ajustes, con precio especial por alumno o por actividad. Cada actividad fija su precio al volverse cobrable. Por alumno: total, pagos registrados, saldo y estado de cuenta por WhatsApp o en el reporte Word. Pestaña **Cobros** con lo que falta por cobrar.
- **Resumen del mes en Word** (pestaña Cobros): totales del mes, tabla por alumno (hechas, completadas, generado, cobrado y saldo) y, si se elige, el detalle de actividades y pagos de cada uno. Se guarda o se envía por WhatsApp.
- **Buscador** en la pestaña Alumnos: busca alumnos, cursos, actividades y notas, sin importar acentos ni mayúsculas.
- **Copia automática** (Ajustes ⚙): se elige una vez un archivo, por ejemplo en Google Drive, y la app lo reescribe sola cada vez que cambia algo.
- Respaldo manual: Ajustes ⚙ → Guardar / Restaurar respaldo. Antes de restaurar, la app compara el respaldo con los datos actuales y avisa si es más antiguo; **Deshacer restauración** recupera lo que había.

## Compilar

GitHub → Actions → **Build Mis Tutorías APK** → descargar el artefacto `mis-tutorias-apk`.
Toda la pantalla está en `app/src/main/assets/www/index.html`.

## Versión para la computadora

La misma página funciona en Windows con recordatorios cada hora: ver [`tutor-desktop`](../tutor-desktop/README.md).
