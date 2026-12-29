# Roadmap de Juanita

## Fase 1 — Base ✅
Monorepo con npm workspaces, PostgreSQL + Prisma, autenticación (cookie, CSRF, bearer), configuración validada, auditoría, Docker multi-etapa y Compose.

## Fase 2 — Motor de IA ✅
Proveedores Anthropic, compatible con OpenAI y Ollama; consentimiento de IA; bucle de agente con herramientas internas, procedencia y delegación a especialistas; memoria, documentos y borradores.

## Fase 3 — Automatización ✅
Scheduler con idempotencia, catch-up colapsado, cola con reintentos y backoff, recuperación tras reinicio, briefing diario, informe semanal, vigilancia de fechas límite, notificaciones in-app, push y correo, aprobaciones de un solo uso y STOP.

## Fase 4 — Conectores ✅ (probados con datos simulados)
Canvas LMS, GitHub, Gmail + Calendar, Páginas de Meta, MCP remoto con permisos por herramienta, REST personalizado y asistente de Grupos de Facebook (asistido e importación).

## Fase 5 — Frontend ✅
15 secciones, PWA, i18n es/en, tiempo real por SSE, voz, accesibilidad, móvil y E2E con Playwright.

## Fase 6 — Distribución ✅ / ⏳
- ✅ Proyecto Android (Capacitor 9), APK debug compilado y revisado.
- ✅ CI (tests, E2E, Docker, APK) y workflow de release por etiqueta `marla-v*`.
- ⏳ Primera release pública: requiere crear la etiqueta y, para un APK firmado de release, los secretos de firma.

## Fase 7 — Nube y presupuesto ✅ / ⏳
- ✅ Presupuesto mensual con reserva previa, enrutador entre Haiku, Sonnet y Ollama, y Centro de IA.
- ✅ Sin Redis: cola y avisos en PostgreSQL, para caber en 2 GB.
- ✅ Instalador para Ubuntu con HTTPS y copias cifradas fuera del servidor, probado entero en CI.
- ⏳ Clave real de Anthropic y servidor alquilado: dependen de que la persona cree las cuentas.
- ⏳ Llevar los datos del ordenador al servidor sin empezar de cero.
- ⏳ Batch API (mitad de precio) para trabajos sin prisa. Aplazado: hoy esos trabajos usan Haiku y cuestan décimas de céntimo; el ahorro no compensa esperar hasta 24 horas.
- ⏳ Agente local que conecte el Ollama del ordenador hacia fuera. Aplazado: Tailscale ya une los dos equipos sin abrir puertos.
- ⏳ Alta disponibilidad (más de un servidor).

## Fase 8 — Encargos y navegador ✅ / ⏳
- ✅ Encargos de varios pasos con plan, estados en la base de datos y recuperación. Extensión 1.2.0 con panel, permisos por web, aprobaciones que se pueden corregir, autorizaciones con límites, ideas y Centro de control.
- ✅ Probado en un Chromium real con webs de imitación ([docs/BROWSER_AGENT.md](docs/BROWSER_AGENT.md)).
- ⏳ Probar con Claude en webs reales y ajustar el plan y los límites a lo que se vea.
- ⏳ Facebook y Revolico reales: no se pueden abrir desde el entorno de desarrollo.

## Fase 9 — Publicar con fotos ✅ / ⏳
- ✅ Fotos privadas, página *Publicaciones*, tarjeta en el chat, Páginas con varias fotos por la API oficial, y grupos y perfil desde el Chrome de la persona. Extensión 1.3.0 ([docs/PUBLICAR.md](docs/PUBLICAR.md)).
- ✅ Las 18 pruebas pedidas, con Meta y Facebook de imitación.
- ✅ «Facebook automático» (extensión 1.4.0): un permiso con límites y después basta con una orden para entrar, leer y publicar. Probado con una imitación de Facebook.
- ✅ Extensión 1.5.0: una orden vale escrita donde sea y empieza sola; revisa tus grupos por su nombre y marca los comentarios nuevos; la pestaña dice arriba lo que está haciendo. Probado con una imitación de Facebook.
- ✅ Extensión 1.6.0: revisa a fondo todos los grupos que llevan ese nombre (tus publicaciones, todos sus comentarios y el muro); basta una parte del nombre para publicar, y si hay varios pregunta en cuál; usa una sola pestaña de Facebook, con la etiqueta «Juanita» al lado. Probado con una imitación de Facebook.
- ✅ Interfaz más sencilla (extensión 1.6.1, app 0.7.0): portada con una sola caja, 11 secciones en el menú y 5 botones en el móvil, lo secundario plegado, aspecto oscuro o claro. No se ha quitado ninguna función.
- ✅ Leer Messenger (extensión 1.7.0, app 0.7.1): permiso aparte y apagado de fábrica; resume la lista de chats sin abrirlos, abre solo el de quien nombras y no contesta a nadie. Probado con una imitación.
- ✅ WhatsApp Web (extensión 1.8.0, app 0.7.2): permiso aparte y apagado de fábrica; lee, busca, resume, escribe a quien nombras (con fotos) y ordena chats, con topes ([docs/WHATSAPP.md](docs/WHATSAPP.md)). Probado con una imitación.
- ✅ Estados de WhatsApp (extensión 1.9.0, app 0.7.3): texto y fotos, solo cuando lo ordenas, 3 al día, sin tocar tu privacidad. Probado con una imitación; un estado de texto, confirmado en un WhatsApp real.
- ✅ Varias cosas a la vez (extensión 1.10.0): trabaja en su propia ventana, sin quitarte la tuya; un mensaje de WhatsApp sale mientras lee Facebook; el panel acepta otra orden sin esperar a la primera. Probado con imitaciones.
- ✅ Campañas (extensión 1.10.1, app 0.7.4): una orden o un formulario, un texto para cada sitio y un solo visto bueno; Telegram por su API oficial de bots ([docs/CAMPANAS.md](docs/CAMPANAS.md)). Probado con imitaciones.
- ⏳ Un bot y un canal reales de Telegram.
- ⏳ Compartir desde Android y biblioteca con vídeos; después marca, plantillas y calendario; después vídeos; Instagram y YouTube cuando haya un servidor público.
- ⏳ Ver en un Windows real cuándo queda tapada su ventana.
- ⏳ web.whatsapp.com real.
- ⏳ facebook.com real y una Página real de pruebas.
- ⏳ Publicaciones programadas con fotos. Hoy un encargo programado publica solo texto en una Página.

## Próximo hito: v0.2 "Cuentas reales"
1. Conectar al menos Canvas y un proveedor de IA con credenciales reales y pasar esos conectores a "Conectado a una cuenta real" (prueba manual documentada).
2. Probar el APK en un dispositivo físico, incluida la notificación push de FCM de punta a punta. Hecho en parte: la app abre e inicia sesión en un móvil real a través de un túnel de Cloudflare y de Tailscale (`tailscale serve`, con `targetSdk` 36). Falta FCM. No está comprobado si bajar a 36 era necesario: el último fallo se debió a que Tailscale estaba apagado en el móvil.
3. ~~OAuth dinámico para MCP~~ hecho: lo usa la conexión con Canva. Falta confirmarla con una cuenta real: Canva acepta el registro y la dirección de retorno, pero lo que pasa después de iniciar sesión solo se ha probado con un servidor simulado.
4. 2FA (TOTP) y lista de destinos permitidos para URLs salientes en despliegues multiusuario.
5. Programaciones por curso de Canvas y vista semanal en el panel académico.
6. Reducir la imagen Docker (unos 950 MB) separando las dependencias de producción del workspace web.
7. Volver a `targetSdk` 37 pidiendo `ACCESS_LOCAL_NETWORK` en tiempo de ejecución solo cuando el servidor está en la red local o en Tailscale (Android 17).

## Después
- Envío de correo con aprobación (Gmail `send`, ámbito restringido).
- Adaptadores nativos para Drive, Notion y Slack si sus servidores MCP oficiales no bastan.
- Organizaciones y roles.
- App iOS (Capacitor) cuando haya un entorno macOS para compilarla.
