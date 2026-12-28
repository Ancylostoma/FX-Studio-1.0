# Seguridad de Juanita

Este documento describe los controles que **existen en el código**, los riesgos que se aceptan y los hallazgos abiertos. Si algo no aparece aquí, no hay que suponer que esté protegido.

## Modelo de amenazas (resumen)

| Activo | Amenaza principal | Control |
|---|---|---|
| Credenciales de integraciones (tokens OAuth, claves de IA, cabeceras MCP/REST) | Robo de la base de datos o de los logs | Cifrado AES-256-GCM en reposo, redacción en logs, nunca se devuelven al cliente |
| Sesiones | Robo de cookie, CSRF, fuerza bruta | Cookie httpOnly + SameSite=Lax + Secure en producción, token de doble envío CSRF, rate limit en auth |
| Cuentas externas del usuario | Que la IA actúe sin permiso | Aprobación explícita por acción, de un solo uso y con caducidad; STOP global; permisos por herramienta |
| Contenido privado | Envío a proveedores de IA sin consentimiento | Consentimiento explícito por usuario + permiso `ai` por conector; Ollama/endpoints privados no cuentan como externos |
| Plataformas (Meta, Canvas) | Uso no autorizado | APIs oficiales, sin scraping, endpoints ocultos ni extracción de sesiones. **Excepción:** publicar en grupos y en el perfil, que Meta no ofrece por API, se hace en el Chrome de la persona con su visto bueno cada vez (ver «Riesgos aceptados») |
| Fotos de la persona | Que las vea otra, o que revelen dónde se hicieron | Dueño comprobado en cada petición, enlaces firmados que caducan, copias sin ubicación |

## Controles implementados

**Autenticación y sesiones**
- Contraseñas con `scrypt` (sal por usuario, comparación en tiempo constante).
- Tokens de sesión aleatorios de 256 bits; en la base solo se guarda su `sha256`. Caducidad configurable (`SESSION_TTL_DAYS`). Listado de sesiones y cierre de sesión.
- Web: cookie `marla_session` httpOnly, `SameSite=Lax`, `Secure` en producción. Android: token bearer guardado en el almacén seguro de Android (Keystore) vía `capacitor-secure-storage-plugin`; nunca en `localStorage`.
- CSRF: doble envío (`marla_csrf` en cookie + cabecera `x-marla-csrf`) en toda petición que cambia estado con cookie.
- Registro cerrado tras la primera cuenta (`ALLOW_REGISTRATION=false`). En un servidor, esa primera cuenta pide además el código que escribe el instalador (`SETUP_CODE`), para que nadie se adelante.

**Superficie HTTP**
- Rate limit global de 300 peticiones/min y 10 intentos/15 min en login y registro.
- Helmet con CSP estricta (`default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`), CORS con lista blanca (`CORS_ORIGINS`), lista blanca de orígenes también para SSE.
- Validación de toda entrada con `zod`; límites de tamaño en subidas (`UPLOAD_MAX_MB`).

**Secretos**
- Vault AES-256-GCM con `MARLA_ENCRYPTION_KEY` (32 bytes base64). Rotación: se pone la clave antigua en `MARLA_ENCRYPTION_KEY_PREVIOUS` y la nueva en `MARLA_ENCRYPTION_KEY`; los secretos antiguos se siguen leyendo y quedan cifrados con la clave nueva cuando se vuelven a guardar.
- Redacción de tokens, contraseñas, cabeceras de autorización, correos y claves con forma conocida (`sk-…`, `ghp_…`, JWT, etc.) en logs y en el registro de auditoría.
- `.env.example` solo contiene valores de ejemplo. `.gitignore` excluye `.env*`, `*.keystore`, `*.jks` y `google-services.json`.
- El APK no contiene secretos: lo verificamos con un escaneo de patrones sobre los assets del APK generado. La firma de release solo se lee de variables de entorno o de secretos de GitHub Actions.

**OAuth**
- Parámetro `state` de un solo uso con caducidad y PKCE (S256) donde el proveedor lo admite. El inicio del flujo es un POST autenticado con CSRF.

**IA y acciones**
- No hay clave de IA del servidor. Cada usuario configura su proveedor; la sesión de desarrollo o la suscripción de Claude **no** se usan como credencial.
- Antes de enviar contenido privado a un proveedor externo (Anthropic o un endpoint público) hace falta el consentimiento del usuario (`aiConsent`), y cada conector tiene un permiso `ai` independiente.
- Lectura, resumen, clasificación, borradores, informes y recordatorios internos son autónomos. **Toda acción externa** crea una aprobación con la acción, la cuenta, el contenido exacto, el destino y las consecuencias. Se ejecuta una sola vez y caduca a los 7 días (24 horas si es un botón de una web). Una aprobación nunca autoriza acciones futuras: para eso hay que crear una **autorización con límites** (acción, cuenta, sitio exacto, veces, veces al día, fecha de fin y condiciones), que se ve y se revoca en *Encargos → Permisos*. Borrar, pagar, compartir y cambiar permisos o seguridad no se puede autorizar por adelantado; lo decide una regla (`services/risk.ts`), no el modelo.
- El agente solo ve herramientas internas acotadas y las herramientas MCP con permiso explícito (`read`/`draft`/`action`; las `action` pasan por aprobación). No hay ejecución de código ni acceso arbitrario.
- Tope de gasto de IA aplicado antes de cada petición, con reserva atómica. Cambiarlo exige confirmación y queda en la auditoría. El cliente de Anthropic usa solo la clave que guardó la persona, nunca credenciales del entorno de la máquina.
- STOP de emergencia: pausa programaciones, cancela ejecuciones en curso y bloquea nuevas acciones hasta que se reanude.
- Juanita nunca entrega tareas, exámenes ni evaluaciones de Canvas, y en Revolico el botón lo pulsa siempre la persona.
- Publicar en un grupo o en el perfil de Facebook necesita el visto bueno de esa publicación (texto, fotos y sitio; si algo cambia, se pregunta otra vez) o el permiso «Facebook automático». Ese permiso lo da la persona una vez, con tope diario, sitios y fecha de fin, y solo vale para una orden con sus propias palabras: `services/intent.ts` mira si pidió publicar y `services/given.ts` retiene cualquier número, enlace o promesa que no haya dado ella. Ninguna de las dos cosas depende del modelo.
- La extensión recibe solo la publicación aprobada, una cada vez, y pulsa «Publicar» una sola vez. Si se corta en ese momento, queda como «no sé si salió» y no se repite. Se detiene ante captchas, inicios de sesión y límites.
- Extensión de Chrome, en Facebook y Revolico: lee cuando la persona pulsa un botón y, en Facebook, también cuando ordena un encargo y dio ese permiso (200 páginas al día como mucho, `FACEBOOK_PAGES_PER_DAY`). Al leer solo pulsa lo que despliega texto: «Ver más», «Ver más comentarios», «Ver respuestas» y «Todos los comentarios»; nunca «Me gusta», «Responder» ni «Unirte». Nunca los ajustes ni los pagos; los chats, solo como dice el punto siguiente. El texto leído se borra al terminar el paso.
- Leer Messenger es un permiso propio (`facebook.com/messages`), apagado de fábrica, con fecha de fin y solo de lectura. Lo comprueban el servidor (plan, permiso y cada enlace) y la extensión, que solo abre `/messages` en un trabajo marcado para ello y pone ahí `messages.js`, que no pulsa ni escribe nada. Solo se abre el chat de alguien que la persona nombró. El texto se envía a la IA elegida, se borra al terminar el paso y no pasa a la actividad ni a la auditoría.
- WhatsApp Web es un permiso propio (`web.whatsapp.com`), apagado de fábrica, con fecha de fin y en dos partes: leer, y escribir lo que ordena la persona. Escribir usa una aprobación por mensaje, que consume una autorización con tope diario; `WHATSAPP_MESSAGES_PER_DAY` (30) no se puede superar. Los estados tienen su propia autorización (`whatsapp.status`) y su tope, `WHATSAPP_STATUSES_PER_DAY` (3), donde cuenta cada foto y lo que pudo salir; quien dio el permiso de escribir antes de que existieran no los ha autorizado. El servidor retiene el mensaje, sin depender del modelo, si la persona no pidió escribir, no nombró al destinatario, o el texto lleva datos que no dio. La extensión solo hace ahí cuatro trabajos (`chats`, `message`, `status`, `tidy`), que no valen en ninguna otra web; no escribe si el título del chat no es el pedido, pulsa «Enviar» una vez y no lo repite si se corta. No imita a una persona ni esquiva controles. Lo leído se borra al terminar el paso. Ver [docs/WHATSAPP.md](docs/WHATSAPP.md).
- Los tokens de las Páginas no salen del servidor: ni la web, ni el APK, ni la extensión los reciben.
- Extensión de Chrome, en las demás webs: trabaja solo en las que tienen el permiso de la persona **y** el de Chrome, pedidos de una en una. Cada botón necesita aprobación. No lee ni escribe contraseñas, tarjetas, códigos ni cookies, y se detiene ante captchas, inicios de sesión, pagos y bloqueos.
- Llaves de la extensión: 15 minutos la de uso, y otra de renovación que cambia cada vez; si se presenta una gastada, el navegador queda desconectado. Abren solo `/api/extension/*`, con control de origen y sin aceptar dos veces la misma petición. Se anulan al desconectar o al cambiar la contraseña.
- El texto de las webs llega al modelo como información, dentro de un bloque marcado. Si aun así una página lo engañara, solo podría elegir entre las acciones permitidas en esa web.

**Fotos**
- Solo entran por una petición con sesión. El tipo se decide por el contenido (JPEG, PNG, GIF, WebP), con límite de peso, de píxeles y de espacio por persona. Antivirus opcional (ClamAV): si está puesto y no responde, no se guardan.
- Cada consulta filtra por dueño; una foto ajena responde «no existe». Los enlaces llevan una firma HMAC con caducidad, y valen para una sola copia de una sola foto.
- Las copias que se ven, se mandan a la IA o se publican no llevan metadatos (ubicación, teléfono, fecha). El original, con ellos, solo lo descarga su dueño.
- Se guardan en PostgreSQL. No van cifradas una a una: quien tenga acceso a la base de datos puede verlas. Las copias de seguridad sí van cifradas.

**Servidor en internet** (`scripts/server-setup.sh`)
- Solo Caddy recibe tráfico de fuera. La API escucha en `127.0.0.1` y PostgreSQL no publica puerto. Cortafuegos con límite de intentos en SSH, actualizaciones de seguridad automáticas, contenedores sin escalada de privilegios y la aplicación sin usuario root.
- `.env` legible solo por root, con claves generadas en el propio servidor.
- Copias cifradas (AES-256, clave derivada con PBKDF2 y 600 000 vueltas) antes de guardarse o enviarse.

**Datos del usuario**
- Exportación (`GET /api/account/export`), borrado de la cuenta, desconexión de conectores (borra credenciales), revocación de permisos por herramienta y retención configurable (el job diario borra lo antiguo; la auditoría se conserva el doble).

## Riesgos aceptados y hallazgos abiertos

1. **Keystores versionados en la raíz del repositorio (fuera de `marla/`)**: `debug.keystore`, `remesas-android/remesas.keystore` y `tutor-android/tutor.keystore` están en el historial de git. Juanita no los usa, pero si alguno firma apps publicadas, **debe considerarse comprometido**: rota la clave (Play App Signing permite subir una nueva clave de subida) y elimínalos del historial. No los he tocado porque pertenecen a otros proyectos.
2. **`npm audit`: 4 avisos "high"** en dependencias de producción, todos del CLI de Prisma: `effect` (ReDoS en `Schema.TemplateLiteral`, GHSA-7589-6fvf-x4pw) y `mysql2` (inyección SQL en un modo especial de MySQL, GHSA-f763-mv98-7rv9; Juanita solo usa PostgreSQL y nunca lo carga). El CLI de Prisma solo se ejecuta al aplicar migraciones (`migrate deploy`) con la configuración local y no procesa datos de usuarios. La "solución" de `npm audit fix --force` degrada a Prisma 6 (incompatible). Se acepta hasta que Prisma publique una versión corregida.
3. **Peticiones a hosts internos (SSRF)**: un usuario autenticado puede dar URLs de proveedor de IA, MCP o REST que apunten a direcciones privadas. Es intencionado (Ollama local, MCP en tu LAN) y en producción se exige `https` para MCP, REST y Canvas. En un despliegue **multiusuario** habría que añadir una lista de destinos permitidos.
4. **OAuth de MCP**: Juanita confía en los metadatos que publica el servidor MCP para saber dónde iniciar sesión (solo `https`). El token queda ligado a la URL autorizada y no se envía a otra. Conecta solo servidores en los que confíes.
5. **Límite de peticiones por dirección:** 600 por minuto en la API. Detrás de Docker o Tailscale todos los aparatos comparten dirección, así que protege frente a abusos torpes, no a una persona de otra. Los ficheros de la web no cuentan.
6. **Sin 2FA** todavía. Mitigación: registro cerrado, rate limit y contraseñas largas.
7. **Publicar en grupos y en el perfil de Facebook no es una vía oficial.** Meta [exige](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/) su API o un permiso escrito para el acceso automático y puede limitar o suspender la cuenta. Leer con un encargo está en el mismo caso. Se incluye a petición de la persona, con visto bueno en cada publicación o con un permiso acotado, de una en una, con tope diario (`BROWSER_POSTS_PER_DAY`) y sin ocultar que lo hace un programa. Para no usarlo: `BROWSER_POSTS_PER_DAY=0`.
8. El WebView de Android no recibe la cabecera CSP del servidor (la web va empaquetada en el APK). El riesgo es bajo porque el renderizado Markdown no admite HTML y solo enlaza `http(s)`.

## Configuración segura recomendada

- HTTPS obligatorio delante del servidor. Mantén `NODE_ENV=production`.
- `MARLA_ENCRYPTION_KEY` única por instalación y guardada fuera del servidor (gestor de secretos). Perderla equivale a perder todas las credenciales guardadas.
- Restringe `CORS_ORIGINS` a tus dominios reales más `https://localhost` y `capacitor://localhost` (app Android).
- Copias cifradas fuera del servidor: [docs/SERVIDOR.md](docs/SERVIDOR.md#3-copias-de-seguridad).

## Cómo informar de una vulnerabilidad

Abre un aviso de seguridad privado en el repositorio de GitHub (Security → Report a vulnerability). No publiques detalles en issues abiertos.
