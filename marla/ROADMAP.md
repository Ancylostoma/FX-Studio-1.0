# Roadmap de Marla

## Fase 1 — Base ✅
Monorepo con npm workspaces, PostgreSQL + Prisma, Redis, autenticación (cookie, CSRF, bearer), configuración validada, auditoría, Docker multi-etapa y Compose.

## Fase 2 — Motor de IA ✅
Proveedores Anthropic, compatible con OpenAI y Ollama; consentimiento de IA; bucle de agente con herramientas internas, procedencia y delegación a especialistas; memoria, documentos y borradores.

## Fase 3 — Automatización ✅
Scheduler con idempotencia, catch-up colapsado, BullMQ con reintentos y backoff, recuperación tras reinicio, briefing diario, informe semanal, vigilancia de fechas límite, notificaciones in-app, push y correo, aprobaciones de un solo uso y STOP.

## Fase 4 — Conectores ✅ (probados con datos simulados)
Canvas LMS, GitHub, Gmail + Calendar, Páginas de Meta, MCP remoto con permisos por herramienta, REST personalizado y asistente de Grupos de Facebook (asistido e importación).

## Fase 5 — Frontend ✅
12 secciones, PWA, i18n es/en, tiempo real por SSE, voz, accesibilidad, móvil y E2E con Playwright.

## Fase 6 — Distribución ✅ / ⏳
- ✅ Proyecto Android (Capacitor 9), APK debug compilado y revisado.
- ✅ CI (tests, E2E, Docker, APK) y workflow de release por etiqueta `marla-v*`.
- ⏳ Primera release pública: requiere crear la etiqueta y, para un APK firmado de release, los secretos de firma.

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
