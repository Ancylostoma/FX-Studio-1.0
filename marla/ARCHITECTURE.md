# Arquitectura de Juanita

## Vista general

```
 Navegador / PWA ─┐                          ┌─ PostgreSQL 16 (Prisma 7)
                  ├─ HTTPS ─▶ API Fastify ───┤
 App Android ─────┘  (cookie o bearer)  │    │   datos, cola (pg-boss) y avisos (LISTEN/NOTIFY)
 (Capacitor 9, web empaquetada)         │              ▲
                                        ▼              │
                                 SSE /api/events   Worker (proceso aparte)
                                                    ├─ Scheduler (tick cada 30 s)
                                                    ├─ Ejecución de trabajos y del agente
                                                    └─ Mantenimiento diario
          Proveedores IA: Anthropic · OpenAI-compatible · Ollama
          Conectores: Canvas · GitHub · Google · Meta Pages · MCP · REST
```

La misma imagen Docker ejecuta la API (que también sirve la web compilada) y el worker (`node dist/worker.js`).

## Monorepo (`marla/`)

| Ruta | Contenido |
|---|---|
| `packages/shared` | Constantes y tipos compartidos: estados de tarea, tipos de programación, permisos MCP, etiquetas de procedencia y eventos en tiempo real. |
| `apps/server` | API Fastify 5 + worker. `src/routes` (unos 85 endpoints), `src/services` (scheduler, jobs, aprobaciones, notificaciones, briefing, auditoría, automatización), `src/agent` (bucle, herramientas, prompts), `src/ai` (proveedores, precios y enrutador), `src/connectors`, `src/lib` (cripto, redacción, HTTP con reintentos), `prisma/` (esquema y migraciones). |
| `apps/web` | React 19 + Vite 8 + Tailwind 4 + TanStack Query + react-router (HashRouter). PWA con `vite-plugin-pwa`. Proyecto Android en `apps/web/android`. |
| `e2e` | Smoke test con Playwright + un servidor simulado de OpenAI y de Anthropic. `server.sh` instala Juanita en un Ubuntu limpio (solo en CI). |
| `Dockerfile`, `docker-compose.yml` | Imagen multi-etapa y pila completa. |
| `docker-compose.cloud.yml`, `docker/`, `scripts/server-setup.sh` | Lo que añade un servidor en internet: Caddy, límites, copias e instalador. |

## Datos (PostgreSQL)

Modelos principales: `User`, `Session`, `AiProviderConfig` (credencial cifrada), `AiBudget`, `AiUsage`, `SystemMetric`, `SystemStatus`, `Project`, `Task`, `Conversation`, `Message`, `AgentRun`, `Memory`, `ActivityEvent`, `Approval`, `AuditLog`, `Schedule`, `JobRun`, `Notification`, `PushDevice`, `ConnectorAccount` (credenciales cifradas), `McpTool` (permiso por herramienta), `ConnectorSnapshot`, `OAuthState`, `Briefing`, `FacebookGroup`, `FacebookItem`, `Draft` y `Document`. Para los encargos: `Mission`, `MissionStep`, `BrowserDevice`, `PairingCode`, `RequestNonce`, `BrowserJob`, `SitePermission`, `Authorization` y `Suggestion`. Para publicar: `MediaAsset` y `MediaBlob` (fotos y sus copias), `Publication` y `PublicationMedia`.

Las migraciones se aplican con `prisma migrate deploy`, que no es destructivo. El contenedor lo hace al arrancar si `RUN_MIGRATIONS=true`.

## Autenticación

- **Web:** cookie httpOnly `marla_session` + token CSRF de doble envío.
- **Android:** `Authorization: Bearer` con el token guardado en el almacén seguro de Android. SSE se consume con `fetch` en streaming para poder enviar la cabecera.
- **Extensión de Chrome:** un `BrowserDevice` por navegador, conectado con un código de un solo uso. `Authorization: Bearer` con una llave de 15 minutos, válida solo en `/api/extension/*`, y otra que cambia en cada renovación.
- El cliente indica `client: 'web' | 'mobile'` al iniciar sesión; solo el móvil recibe el token en el cuerpo de la respuesta.

## Scheduler (el servidor manda, no el teléfono)

1. Cada `Schedule` guarda `nextRunAt`, que es la fuente de verdad. Se calcula con cron-parser o con el intervalo en la zona horaria del usuario (Luxon).
2. Cada `SCHEDULER_TICK_SECONDS` el worker reclama las programaciones vencidas con una actualización optimista (`updateMany` condicionado a `nextRunAt`), así que dos workers no ejecutan la misma.
3. Por cada ejecución planificada se crea un `JobRun` con `idempotencyKey = scheduleId:fechaPlanificada` (único). Si el servidor estuvo caído, las ejecuciones atrasadas se **colapsan en una sola**, en lugar de lanzar una por cada hueco perdido.
4. El `JobRun` se encola en pg-boss, en la misma base de datos, con `singletonKey = jobRun.id` (deduplicación) y se ejecuta con 3 intentos y backoff exponencial. Al reiniciar, el worker reencola lo pendiente y marca como fallidos los trabajos atascados.
5. Los resultados generan actividad, notificaciones (in-app, push y correo según preferencias) y, si procede, aprobaciones.

Tipos: `daily_briefing`, `weekly_report`, `connector_check` (detecta cambios: es el mecanismo "por evento"), `deadline_monitor`, `agent_prompt` y `mission` (repite un encargo). Las programaciones pueden asociarse a una cuenta de conector o a un proyecto.

## Agente

- Bucle de herramientas con como mucho `AGENT_MAX_ITERATIONS` vueltas, en el worker (`AGENT_EXECUTION=queue`) o dentro de la API (`inline`).
- Herramientas internas: `list_tasks`, `create_task`, `update_task`, `search_memory`, `save_memory`, `create_reminder`, `list_documents`, `read_document`, `create_draft`, `list_connectors`, `check_connector`, `canvas_overview`, `facebook_overview`, `list_photos`, `prepare_publication`, `get_briefing`, `propose_external_action` y `delegate_to_specialist` (subagente con un prompt especializado y sin herramientas de acción). Se añaden las herramientas MCP con permiso `read`, `draft` o `action`.
- **Ninguna herramienta ejecuta una acción externa directamente.** `propose_external_action` y las herramientas MCP `action` crean una `Approval`. Tras la aprobación, un ejecutor registrado (`facebook_page.publish`, `facebook_browser.publish`, `facebook_page.reply`, `github.comment`, `mcp.call`, `custom_rest.request`) la ejecuta **una vez** y guarda el resultado.
- El prompt del sistema obliga a marcar la procedencia: `[Verificado]`, `[Dado por ti]`, `[Suposición]` y `[Sugerencia]`. La interfaz las muestra como insignias.
- Antes de llamar a un proveedor externo se comprueba el consentimiento de IA del usuario y el permiso `ai` de cada conector cuyos datos entrarían en el contexto.
- El STOP global pausa las ejecuciones y programaciones, y el bucle comprueba el estado entre iteraciones.

## Encargos y navegador

`services/missions/` lleva los encargos de varios pasos: `plan.ts` (el modelo propone, el servidor recorta a una lista cerrada de pasos), `run.ts` (estados, turnos con arrendamiento, reintentos), `steps.ts` y `browse.ts` (un paso en una web, una acción por turno). Los adelanta el worker: al momento por la cola, y cada minuto los que esperan. La API nunca los ejecuta, así que **hace falta el worker** también en desarrollo.

Las acciones en una web son filas de `BrowserJob` que la extensión recoge en `POST /api/extension/work` y cuyo resultado devuelve en `/jobs/:id/result`. Los controles (`/api/control/*` para la web y Android, `/api/extension/control/*` para el panel) son las mismas rutas. Diseño, recuperación ante fallos y límites: [docs/BROWSER_AGENT.md](docs/BROWSER_AGENT.md).

## Publicaciones y fotos

`services/media.ts` guarda las fotos en PostgreSQL (el original y sus copias) y firma los enlaces. `services/destinations.ts` tiene un adaptador por tipo de sitio, que dice qué se puede hacer ahí y por qué vía: `api`, `browser` o `by_hand`. `services/publications.ts` lleva los estados; cada cambio es una actualización condicionada al estado anterior, así que dos peticiones a la vez no publican dos veces.

Por el navegador, la extensión recoge la publicación aprobada en `POST /api/extension/work`, `composer.js` la hace en la página y el resultado vuelve en `/api/extension/publications/:id/result`. Guía, estados y pruebas: [docs/PUBLICAR.md](docs/PUBLICAR.md).

## Proveedores de IA

Interfaz común `complete()` con herramientas:
- **Anthropic** (SDK oficial): `claude-sonnet-5-6` y `claude-haiku-5-5`, según el trabajo. Fallbacks de rechazo del lado del servidor (beta `server-side-fallback-2026-07-01`, `fallbacks: 'default'`) en los modelos que lo admiten, gestión de `stop_reason: refusal` y `effort` opcional.
- **Compatible con OpenAI:** `/chat/completions` y `/models` con `fetch` (OpenAI, OpenRouter, LM Studio, vLLM...).
- **Ollama:** API nativa `/api/chat`, local y sin coste.

### Enrutador y presupuesto

- Cada llamada declara su clase: `light` (clasificar, resumir, anuncios, briefing) o `standard` (conversación y agente). Lo que no necesita IA (fechas límite, detección de cambios) no la usa.
- Estrategias: `balanced` (Haiku para `light`, Sonnet para `standard`; si no se puede, Haiku y después Ollama), `economy` (todo Haiku), `local_first` (`light` en Ollama si responde) y `fixed` (el modelo del proveedor predeterminado).
- **Reserva previa:** antes de cada petición de pago se calcula el coste máximo y se reserva en una transacción que bloquea la fila del presupuesto (`gastado + reservado + coste <= parada`). Veinte peticiones a la vez no pueden pasar el tope. Al responder se anota el coste real; si la conexión se corta después de enviar, se cuenta la reserva entera, porque el proveedor pudo cobrarla.
- Al llegar al tope, o si Anthropic rechaza por saldo, no se reintenta: las peticiones nuevas van a Ollama o quedan en `waiting_budget`, y se avisa.
- Precios en `src/ai/pricing.ts`, con versión y fecha. `AI_PRICES_FILE` los sustituye sin cambiar código. Un modelo de pago sin precio conocido se rechaza.
- Caché de prompts: las instrucciones y herramientas fijas van primero y marcadas; lo que cambia (hora, aprobaciones pendientes) va aparte, para no invalidarla.

## Tiempo real

`GET /api/events` (SSE) emite eventos tipados (`notification`, `activity`, `run`, `message`, `approval`, `automation`, `mission`, `browser`, `suggestion`, `publication`) publicados por la API y el worker con `LISTEN/NOTIFY` de PostgreSQL. El cliente invalida las consultas de TanStack Query al recibirlos.

## Frontend

11 secciones en el menú (`components/sections.ts`, la única lista): Inicio, Encargos, Tareas (con Estudios, de Canvas LMS), Comunidades, Publicaciones (con Anuncios), Conversaciones, Documentos, Calendario (Mi día y Revisiones programadas), Conexiones, Estadísticas (Uso de IA e Historial) y Ajustes. Lo que va entre paréntesis son pestañas dentro de la sección. En el móvil hay cinco botones (Inicio, Chat, Encargos, Publicaciones y Más); en *Más* está el resto.

La portada tiene una caja para dar órdenes (`components/composer.tsx`, la misma que la conversación), cuatro atajos y lo que Juanita tiene entre manos (`services/recent.ts` y `/api/control`). «Agente activo», arriba en todas las páginas, dice si está en marcha y contiene **PARAR TODO**. Lo secundario va plegado (`Fold` en `components/ui.tsx`); un enlace con ancla (`/settings#privacy`) abre su apartado.

Además están las pantallas de aprobación y de inicio de sesión. Incluye estados de carga, vacío y error, navegación por teclado, `aria-*`, aspecto oscuro, claro o como el dispositivo (`lib/theme.ts`) y diseño adaptable. La PWA cachea solo los recursos estáticos (nunca `/api`).

## Despliegue

- `docker compose up -d --build`: `postgres`, `api` (migraciones + web) y `worker`; `ollama` es opcional (perfil).
- En un servidor, `docker-compose.cloud.yml` añade `caddy` (HTTPS automático) y `backup`. Lo instala `scripts/server-setup.sh`: ver [docs/SERVIDOR.md](docs/SERVIDOR.md).
- Vigilancia propia (`src/services/system.ts`): muestras de procesador, memoria, disco y conexiones; señal de vida del worker, que vigila la API; avisos al propietario.
- CI y releases en `.github/workflows/marla-ci.yml` y `marla-release.yml`.
