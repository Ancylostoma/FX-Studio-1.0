# Mis Tutorías para la computadora (Windows)

La misma app que en el teléfono (`tutor-android/app/src/main/assets/www/index.html`), dentro de una ventana de Windows hecha con Electron, más:

- **Recordatorios cada hora** en las notificaciones de Windows con lo vencido, lo que vence hoy y lo que toca según el plan. En Ajustes ⚙ se cambia cada cuántos minutos y en qué horario (por defecto cada 60 minutos, de 8:00 a 21:00). Sábados y domingos solo avisa de fechas de entrega, salvo que el plan incluya fines de semana.
- **Cobros pendientes** una vez al día, en una notificación aparte; al hacer clic abre la pestaña Cobros.
- **Bandeja del sistema**: cerrar la ventana la deja junto al reloj para que los avisos sigan llegando. Clic derecho en el icono: abrir, ver lo pendiente ahora, abrir el plan del día, abrir al iniciar Windows, salir.
- **Se abre sola al encender la computadora**, directamente en la bandeja (se puede desactivar desde la bandeja).
- **Reporte Word**: Guardar lo pide en una carpeta y lo abre en Word. WhatsApp lo guarda en `Documentos\Mis Tutorías\Reportes`, abre esa carpeta y WhatsApp, y se arrastra al chat (WhatsApp no deja que otra app adjunte archivos).
- **Recordar por WhatsApp** abre WhatsApp Desktop con el mensaje escrito (o WhatsApp Web si no está instalado).

- **Copia automática diaria** en `Documentos\Mis Tutorías\Respaldos` (o la carpeta que elijas en Ajustes ⚙; mejor una dentro de OneDrive o Google Drive). Se guarda un archivo por día, se actualiza con cada cambio y se conservan los últimos 30.

Los datos se guardan en la computadora, separados de los del teléfono. Para pasar los datos de uno a otro: Ajustes ⚙ → Guardar respaldo en uno, y Restaurar respaldo en el otro (reemplaza todo lo que haya).

## Descargar

GitHub → Actions → **Build Mis Tutorías Escritorio** → artefacto `mis-tutorias-windows`:

- `Mis-Tutorias-Instalador-….exe`: se instala con acceso directo en el escritorio.
- `Mis-Tutorias-Portable-….exe`: se abre sin instalar.

No está firmado con un certificado, así que la primera vez Windows muestra "Windows protegió su PC": **Más información → Ejecutar de todas formas**.

## Desarrollo

```bash
npm install
npm start      # abre la app con la página de tutor-android
npm test       # pruebas de los recordatorios
```
