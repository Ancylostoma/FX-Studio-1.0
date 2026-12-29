# Juanita AI Assistant

> Antes se llamaba Marla. Por dentro (carpeta `marla/`, variables `MARLA_*`, contenedores y base de datos) conserva ese nombre: cambiarlo dejaría a las instalaciones existentes sin su cuenta y sus datos.

Asistente personal de IA, autoalojado y extensible: conversa, planifica, gestiona tareas, vigila tus cuentas conectadas en segundo plano, redacta borradores y **pide tu aprobación antes de cualquier acción externa**. Funciona como web, como PWA instalable y como app Android (Capacitor). El servidor ejecuta las revisiones programadas aunque cierres el navegador o el teléfono.

> **Estado honesto (v0.1.0).** Todo lo descrito aquí está implementado y probado con tests automáticos. Con cuentas reales solo se han usado **Canva** (buscar y crear un diseño), **Ollama** y la **app Android** en un móvil. El resto (Canvas, Google, GitHub, Meta y la API de Claude) está *Probado con datos simulados* hasta que pongas credenciales. Detalle en [CONNECTORS.md](CONNECTORS.md).

| Inicio | Asistente | Facebook (honesto) |
|---|---|---|
| ![Inicio](docs/screenshots/01-home.png) | ![Asistente](docs/screenshots/02-assistant.png) | ![Facebook](docs/screenshots/03-facebook.png) |
| **Académico (Canvas)** | **STOP de emergencia** | **Móvil** |
| ![Académico](docs/screenshots/04-academic.png) | ![Detenido](docs/screenshots/05-stopped.png) | ![Móvil](docs/screenshots/06-mobile.png) |
| **Uso de IA** (servidor simulado) | | |
| ![Uso de IA](docs/screenshots/07-ai.png) | | |

El aspecto y la ilustración salen de un boceto facilitado por el dueño del proyecto. Todo lo que muestra la portada es real: si no hay encargos, sugerencias o conexiones, lo dice o no aparece.

## Qué hace

- **Asistente IA** con herramientas internas (tareas, memoria, recordatorios, documentos, borradores, conectores), delegación a especialistas, entrada por voz (Web Speech API) y etiquetas de procedencia visibles: *Verificado*, *Dado por ti*, *Suposición*, *Sugerencia*.
- **Proveedores de IA elegibles por usuario:** Anthropic (Sonnet para conversar y Haiku para lo sencillo), cualquier API compatible con OpenAI, y **Ollama** local. No existe una clave de IA global del servidor y nunca se usa una suscripción de forma implícita.
- **Presupuesto de IA con tope real**: 10 USD al mes, avisos a los 7 y a los 9, y parada a los 9,50. Cada petición reserva su coste antes de salir. **Uso de IA** muestra el gasto por modelo y por tipo de trabajo y deja elegir la estrategia (automática, económica, primero tu ordenador o modelo fijo).
- **Servidor propio 24 horas** con un solo comando: HTTPS, cortafuegos y copias cifradas que se comprueban solas. Ver [docs/SERVIDOR.md](docs/SERVIDOR.md).
- **Tareas y proyectos** con estados *Pendiente, En curso, Esperando aprobación, Completada, Fallida, Pausada* y línea de tiempo de actividad.
- **Revisiones programadas** (briefing diario, informe semanal, revisión de conectores, vigilancia de fechas límite, instrucción personalizada al agente) cada 1/2/4/6/12 h, diarias, semanales o cron; con zona horaria, claves de idempotencia, reintentos con backoff y recuperación tras reinicio.
- **Aprobaciones**: toda acción externa muestra acción, cuenta, contenido exacto, destino y consecuencias; una aprobación vale **una sola vez** y caduca. Registro de auditoría y **botón STOP** que detiene toda la automatización.
- **Publicar en Facebook con fotos**: dices qué y dónde, adjuntas las fotos (también desde el móvil) y Juanita escribe, prepara y publica cuando pulsas «Publicar ahora». Páginas por la API oficial; grupos y perfil en tu propio Chrome, **sin vía oficial**. Con «Facebook automático» das permiso una vez, con tope diario y fecha de fin, y después basta con una orden: entra, lee y publica sola. Ver [docs/PUBLICAR.md](docs/PUBLICAR.md).
- **Comunidades de Facebook**: ordena y resume lo que pegas o importas de tus grupos, porque la API de Grupos se retiró en abril de 2024. Nunca se muestra un grupo como "conectado". Ayuda a encontrar grupos y prepara las respuestas a las preguntas de entrada; **entrar lo haces tú**.
- **Encargos en el navegador** (extensión de Chrome): le das una orden, escrita en el chat o en el panel, y la hace en las webs que autorices, en una ventana suya que dice arriba lo que está haciendo, mientras tú sigues con lo tuyo; hace varias a la vez si son de webs distintas; **pregunta antes de pulsar**, salvo lo que ya autorizaste. Si cierras Chrome, espera y sigue después. Se maneja desde el panel lateral, la web o Android (*Encargos*). En Facebook solo leen y publican; en Revolico no trabajan. Ver [docs/BROWSER_AGENT.md](docs/BROWSER_AGENT.md).
- **Campañas**: una orden y un texto distinto para cada sitio (tu canal de Telegram, tus grupos y Página de Facebook, tu estado de WhatsApp), con un solo visto bueno. Ver [docs/CAMPANAS.md](docs/CAMPANAS.md).
- **Tu WhatsApp Web**, con un permiso aparte: lee, busca, resume, escribe a quien nombras, sube tu estado y ordena chats. **Sin vía oficial**: WhatsApp puede bloquear el número. Ver [docs/WHATSAPP.md](docs/WHATSAPP.md).
- **Juanita al lado de Facebook** (extensión de Chrome): lee lo que tienes en pantalla cuando se lo pides, publica con sus fotos lo que apruebes u ordenes y escribe comentarios y correcciones en el cuadro que abras; **el botón de los comentarios lo pulsas tú.** Ver [CONNECTORS.md](CONNECTORS.md#extensión-de-chrome-carpeta-extension).
- **Anuncios (Revolico y grupos de Facebook)**: redacta el anuncio con los datos que das, propone respuestas a compradores, revisa anuncios ajenos y puede pedir un cartel a Canva. En Facebook se publica desde la misma pantalla; en Revolico la extensión rellena el formulario y **publicas tú**, porque sus normas prohíben hacerlo con programas. Ver [CONNECTORS.md](CONNECTORS.md#anuncios-revolico-y-grupos-de-facebook).
- **Canvas LMS**: cursos, tareas, entregas próximas, anuncios, módulos, plan de estudio. **Nunca entrega tareas ni exámenes.** (Canvas LMS ≠ Canva.)
- **Canva**: buscar y leer diseños; crear y exportar con aprobación, mediante su servidor oficial. Ver [CONNECTORS.md](CONNECTORS.md#canva).
- **MCP**: servidores remotos (Streamable HTTP/SSE) con descubrimiento de herramientas y permiso por herramienta: *bloqueada / lectura / borrador / acción*.
- **Notificaciones** in-app (SSE en tiempo real), push Android (FCM HTTP v1) y correo (SMTP).
- Interfaz en **español** (por defecto) e **inglés**.

## Arranque rápido (Docker Compose)

Requisitos: Docker con Compose v2.

```bash
cd marla
cp .env.example .env
```

Edita `.env` y cambia al menos `POSTGRES_PASSWORD` y `MARLA_ENCRYPTION_KEY`. Genera la clave con:

```bash
openssl rand -base64 32
```

Levanta la pila:

```bash
docker compose up -d --build
```

**En Windows** puedes saltarte los pasos anteriores: con Docker Desktop abierto, abre PowerShell en la carpeta `marla` y ejecuta `powershell -ExecutionPolicy Bypass -File scripts\windows-setup.ps1`. El script crea `.env` con una contraseña y una clave aleatorias, arranca la pila y espera a que responda.

**Actualizar en Windows** conservando la cuenta y los datos (encuentra sola la carpeta y no toca `.env` ni la base de datos):

```powershell
irm https://raw.githubusercontent.com/Ancylostoma/FX-Studio-1.0/claude/youthful-sagan-8qrkgi/marla/scripts/windows-update.ps1 | iex
```

Abre `http://localhost:8787`. La primera cuenta registrada es la del propietario; después el registro queda cerrado (`ALLOW_REGISTRATION=false`). Luego, en **Ajustes → Proveedores de IA**, añade tu proveedor (clave de Anthropic, endpoint compatible con OpenAI u Ollama).

Ollama local opcional:

```bash
docker compose --profile ollama up -d
```

En ese caso el proveedor Ollama usa la URL `http://ollama:11434`.

> **Servidor en internet:** usa el instalador de [docs/SERVIDOR.md](docs/SERVIDOR.md), que ya incluye HTTPS. Si lo montas a mano, publica el servidor detrás de HTTPS (Caddy, Nginx, Cloudflare Tunnel...). Las cookies de sesión son `Secure` en producción y la app Android **solo** se conecta por HTTPS.

## Desarrollo local

Requisitos: Node 22+ y PostgreSQL 16.

```bash
cd marla && npm ci
```

```bash
cp .env.example apps/server/.env
```

Ajusta `DATABASE_URL` y `MARLA_ENCRYPTION_KEY` en `apps/server/.env`, y pon `NODE_ENV=development`, `PUBLIC_WEB_URL=http://localhost:5173`. Después:

```bash
npm run db:deploy -w @marla/server
```

```bash
npm run dev:server
```

```bash
npm run dev:worker
```

```bash
npm run dev:web
```

La web queda en `http://localhost:5173` (Vite redirige `/api` al servidor en 8787).

## App Android

Requisitos: Node 24+ (lo exige el CLI de Capacitor 9), JDK 21 y Android SDK (`ANDROID_HOME`).

```bash
cd marla/apps/web && npm run android:debug
```

El APK queda en `apps/web/android/app/build/outputs/apk/debug/app-debug.apk` (en GitHub se descarga como `Juanita.apk`). Al abrirla, la app pide la URL **https** de tu servidor; el token de sesión se guarda en el almacén seguro de Android (Keystore). Para push, coloca tu `google-services.json` de Firebase en `apps/web/android/app/` (no se versiona), compila la web con `VITE_FCM_ENABLED=true` antes de `cap:sync` y configura `FCM_*` en el servidor. Sin esa variable la app no toca el plugin de push: sin Firebase, ese plugin cierra la app al registrarse.

**Acceso desde el móvil.** La app solo se conecta por https. Dos formas de publicar un servidor que corre en tu PC:

- **Tailscale** (recomendado: dirección fija y privada, solo para tus dispositivos). Instala Tailscale en el PC y en el móvil con la misma cuenta y, en una PowerShell de administrador, ejecuta `tailscale serve --bg 8787`. La app usa la dirección `https://<pc>.<tailnet>.ts.net` que muestra el comando.
- **Túnel rápido de Cloudflare**: `cloudflared tunnel --url http://localhost:8787`. Sin cuenta, pero la dirección es pública y cambia cada vez que se abre.

La app apunta a Android 16 (`targetSdk` 36) a propósito. Con `targetSdk` 37, Android 17 bloquea el tráfico de la app hacia la red local (incluidas las direcciones 100.x de Tailscale) hasta que pida `ACCESS_LOCAL_NETWORK`, y la conexión se queda esperando hasta agotar el tiempo. Además, las peticiones de la app tienen un límite de 20 s para lecturas y 5 min para escrituras, para que un servidor que no responde no la deje bloqueada en la pantalla de carga.

## Tests

```bash
cd marla && npm test
```

Ejecuta los tests del servidor (necesita PostgreSQL local; usa la base `marla_test`) y los de la web. El E2E con Playwright crea y borra su propia base de datos:

```bash
cd marla && npm run build && bash e2e/run.sh
```

## Versiones y releases

- CI: `.github/workflows/marla-ci.yml` (typecheck, tests, E2E, instalación completa en un Ubuntu limpio, APK debug).
- Release: al empujar una etiqueta `marla-vX.Y.Z`, `.github/workflows/marla-release.yml` publica en GitHub Releases el APK, el bundle web y `SHA256SUMS.txt`. La firma usa los secretos `MARLA_KEYSTORE_BASE64`, `MARLA_KEYSTORE_PASSWORD`, `MARLA_KEY_ALIAS` y `MARLA_KEY_PASSWORD`; sin ellos se publica un APK firmado en modo debug y así se indica.

## Documentación

- [PROJECT_BLUEPRINT.md](PROJECT_BLUEPRINT.md): visión, alcance y principios.
- [ARCHITECTURE.md](ARCHITECTURE.md): componentes, datos, scheduler, agente, flujo de aprobaciones.
- [docs/SERVIDOR.md](docs/SERVIDOR.md): costes, instalación en un servidor, copias y recuperación.
- [docs/BROWSER_AGENT.md](docs/BROWSER_AGENT.md): encargos en el navegador, permisos, recuperación, límites y qué se probó con qué.
- [docs/WHATSAPP.md](docs/WHATSAPP.md): qué hace Juanita en tu WhatsApp Web, sus límites y el riesgo.
- [docs/CAMPANAS.md](docs/CAMPANAS.md): la misma cosa en varios sitios con una orden, y cómo conectar Telegram.
- [docs/PUBLICAR.md](docs/PUBLICAR.md): publicar en Facebook con fotos, qué es oficial, estados y las 18 pruebas.
- [CONNECTORS.md](CONNECTORS.md): estado real de cada conector y cómo autorizarlo.
- [SECURITY.md](SECURITY.md): modelo de amenazas, controles y hallazgos abiertos.
- [ROADMAP.md](ROADMAP.md): fases, qué está hecho y qué falta.
