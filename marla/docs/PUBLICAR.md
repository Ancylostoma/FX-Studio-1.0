# Publicar en Facebook con Juanita

Describes lo que quieres publicar, adjuntas las fotos y dices dónde. Juanita escribe el texto, lo prepara todo y, cuando pulsas **«Publicar ahora»**, lo publica y mira si ha salido.

## Lo primero: qué es oficial y qué no

| Dónde | Vía | Qué hace falta | ¿Oficial? |
|---|---|---|---|
| **Página** conectada | API de Meta ([publicaciones](https://developers.facebook.com/docs/graph-api/reference/page/feed/), [fotos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)) | Conectar la Página con `pages_show_list`, `pages_read_engagement` y `pages_manage_posts`, y poder crear contenido en ella | **Sí.** Funciona también desde el móvil, sin ordenador |
| **Grupo** donde ya eres miembro | Tu propio Chrome, con la extensión | El ordenador encendido y tu visto bueno en cada publicación | **No.** Meta [retiró la API de Grupos](https://developers.facebook.com/docs/graph-api/changelog/version19.0/) en 2024 |
| **Tu perfil** | Tu propio Chrome, con la extensión | Lo mismo | **No.** |
| Otro sitio | A mano | Texto y fotos listos para copiar | — |

**Riesgo en grupos y en el perfil:** Meta no autoriza que un programa publique ahí y puede limitar o suspender la cuenta, sobre todo si se publica mucho o lo mismo en muchos grupos. Quien usa Juanita asume ese riesgo. Por eso:

- Cada publicación lleva tu visto bueno. **No se puede autorizar por adelantado** (lo decide una regla del servidor, no la IA).
- Van de una en una y con un tope al día (`BROWSER_POSTS_PER_DAY`, 20).
- Si Facebook pide una comprobación, un inicio de sesión o avisa de un límite, Juanita se para y te lo dice. No resuelve captchas, no imita a una persona y no vuelve a pulsar.
- No lee ni guarda contraseñas ni cookies.

Leer grupos en bloque, unirse y comentar siguen siendo cosa tuya.

## Cómo se usa

1. En el chat, en *Publicaciones* o en el panel de la extensión, pulsa **«Adjuntar fotografías»** (hasta 10) y di qué quieres publicar y dónde.
2. Sale una tarjeta con el sitio, el texto y las fotos. Se puede cambiar todo: texto, orden, quitar, sustituir, pie de foto y descripción.
3. **«Publicar ahora»** la publica. **«Preparar en Facebook»** la deja escrita en Facebook con sus fotos para que pulses tú allí. **«Guardar borrador»** no hace nada fuera.

Lo que pidas decide hasta dónde llega: «escríbeme…» se queda en borrador; «prepárala en el grupo…» la deja escrita; «publícala en…» pide tu visto bueno. El servidor mira tus palabras: si el modelo intentara ir más lejos, se queda en borrador.

Desde el móvil funciona igual. En un grupo o en el perfil, la publicación la hace tu ordenador; si está apagado, espera hasta 12 horas, y después no publica nada.

## Qué comprueba antes, durante y después

- **Antes:** qué se puede hacer en ese sitio. Capacidades: `api_publish_supported`, `api_media_publish_supported`, `authorized_browser_assistance`, `user_assisted_only`, `unsupported` y `permission_required`. Si falta algo, dice qué y cómo arreglarlo. Los sitios son adaptadores (`services/destinations.ts`): añadir otro es añadir el suyo.
- **Durante, en el navegador:** busca las cosas por su función y su nombre, como un lector de pantalla. Distingue el cuadro de una publicación del de un comentario, no escribe encima de algo que dejaste a medias, comprueba que el texto y las fotos están y pulsa cada botón una sola vez.
- **Después:** solo pone «Publicada» si lo ha visto (Meta la devuelve, o aparece en la página) o si tú lo confirmas. Si no lo sabe, lo dice y **no la repite**.
- **Sin duplicados:** pulsar dos veces, perder la respuesta o reiniciar el servidor no la publica dos veces. Si el mismo texto ya salió ahí, pregunta antes.

| Estado | Significado |
|---|---|
| `draft_created` / `media_ready` | Borrador sin fotos / con fotos |
| `media_uploading` | Fotos subiendo |
| `destination_checking` | Mirando si se puede publicar ahí |
| `waiting_approval` | Espera tu visto bueno |
| `ready_to_publish` | Aprobada; espera a tu ordenador |
| `publishing` | En marcha |
| `published` | Vista publicada, o confirmada por ti |
| `partially_completed` | Enviada y pendiente de los administradores del grupo, o fotos subidas a la Página sin que saliera la publicación; dice cuál |
| `failed` | No salió, con el motivo |
| `user_assistance_required` | Te toca a ti: está preparada en Facebook, o hay que mirar si salió |

## Dos formas de autorizar

- **Cada vez** (por defecto).
- **Con límites, solo en Páginas conectadas:** Página, tipo de contenido, si puede llevar fotos y cuántas, veces en total y al día, horario y fecha de fin. Se ve y se quita en *Centro de control → Permisos*.

## Las fotos

- JPG, PNG, GIF y WebP; hasta 25 MB cada una y 500 MB por persona (`MEDIA_MAX_MB`, `MEDIA_QUOTA_MB`). El tipo se decide por su contenido, no por el nombre.
- Se guardan en la base de datos de Juanita, así que entran en las copias de seguridad cifradas. El original no se toca y solo lo descarga su dueño.
- Lo que se enseña, se manda a la IA o se publica es una copia **sin la ubicación ni los datos del teléfono**, en el formato y tamaño que admite cada sitio. Si hay que convertirla, avisa antes.
- Los enlaces van firmados y caducan (entre una hora y hora y media). Nadie puede usar las fotos de otra persona.
- Las que no se usan en 180 días se borran (`MEDIA_KEEP_DAYS`), salvo las de una publicación sin terminar.
- Antivirus opcional: con `CLAMAV_HOST`, lo que no se puede revisar no se guarda. Sin él, las fotos constan como «sin revisar».
- La IA ve las fotos de verdad. Un modelo local que no admite imágenes recibe el aviso de que no puede verlas.

## Las 18 pruebas pedidas

**Todo lo de esta tabla es simulado en la parte de Facebook.** El servidor, PostgreSQL, el worker, la extensión y Chromium son reales; Meta y facebook.com son imitaciones. No había una Página de pruebas ni credenciales, y facebook.com no se puede abrir desde el entorno de desarrollo.

| # | Qué | Dónde se prueba |
|---|---|---|
| 1 | Publicación a partir de una frase | `e2e/composer.cjs`, `test/agent/publications` |
| 2 | Destino correcto | `test/agent/publications`, `e2e/smoke.cjs` |
| 3 | Leer una pestaña permitida | `e2e/facebook.cjs`, `e2e/composer.cjs` |
| 4 | Falta el permiso de la web | `e2e/composer.cjs`, `e2e/facebook.cjs` |
| 5 | Dar el permiso opcional | **En parte:** se prueba el botón y lo que pasa después; la ventana de Chrome no la puede pulsar una prueba |
| 6 | Preparar sin tocar el cuadro | `e2e/composer.cjs` |
| 7, 8 | Una foto y varias | `test/services/publications`, `e2e/composer.cjs` |
| 9, 10 | Reordenar y quitar | `e2e/composer.cjs` (panel y móvil), `publications.test.tsx` |
| 11, 12 | Página: texto y fotos | `test/services/publications` (Meta de imitación) |
| 13 | Grupo sin vía oficial | `test/services/publications`, `e2e/smoke.cjs` |
| 14 | Pedir autorización | `test/services/publications`, `e2e/composer.cjs` (desde el móvil) |
| 15 | Sin duplicados | `test/services/publications`, `e2e/composer.cjs` |
| 16 | Resultado comprobado | `test/services/publications`, `e2e/composer.cjs` (publicada, en revisión, sin respuesta, con límite) |
| 17 | Las fotos siguen al reintentar | `test/services/publications`, `test/services/media` |
| 18 | 50 personas a la vez, cada una con lo suyo | `test/services/publications` |

`e2e/composer.cjs` también puede usar Lexical, el editor de textos de Meta (`E2E_EDITOR`).

## Sin comprobar

- **facebook.com real.** Los nombres de los botones se eligieron por cómo los lee un lector de pantalla en español e inglés. Si Facebook los cambia o ignora los clics de un programa, Juanita se para, lo dice y deja el texto y las fotos para copiar.
- **Una Página real de Meta.** La descripción de las fotos (`alt_text_custom`) no está confirmada en su documentación: si Meta la rechaza, se publica sin ella.
- **El selector de fotos en un Android físico.** El APK compila con él; en Android 10 o posterior no pide permisos.

Para probar una Página de verdad: crea una Página de pruebas, conéctala en *Aplicaciones conectadas* y publica primero un texto, luego una foto y luego tres.
