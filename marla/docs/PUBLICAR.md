# Publicar en Facebook con Juanita

Describes lo que quieres publicar, adjuntas las fotos y dices dónde. Juanita escribe el texto, lo prepara todo y, cuando pulsas **«Publicar ahora»**, lo publica y mira si ha salido.

## Lo primero: qué es oficial y qué no

| Dónde | Vía | Qué hace falta | ¿Oficial? |
|---|---|---|---|
| **Página** conectada | API de Meta ([publicaciones](https://developers.facebook.com/docs/graph-api/reference/page/feed/), [fotos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)) | Conectar la Página con `pages_show_list`, `pages_read_engagement` y `pages_manage_posts`, y poder crear contenido en ella | **Sí.** Funciona también desde el móvil, sin ordenador |
| **Grupo** donde ya eres miembro | Tu propio Chrome, con la extensión | El ordenador encendido, y tu visto bueno cada vez o «Facebook automático» | **No.** Meta [retiró la API de Grupos](https://developers.facebook.com/docs/graph-api/changelog/version19.0/) en 2024 |
| **Tu perfil** | Tu propio Chrome, con la extensión | Lo mismo | **No.** |
| Otro sitio | A mano | Texto y fotos listos para copiar | — |

**Riesgo en grupos y en el perfil:** Meta no autoriza que un programa publique ahí y puede limitar o suspender la cuenta, sobre todo si se publica mucho o lo mismo en muchos grupos. Quien usa Juanita asume ese riesgo. Por eso:

- Nada sale sin tu visto bueno o sin una orden tuya dentro de «Facebook automático», que se apaga solo en la fecha que pusiste.
- Van de una en una y con un tope al día (`BROWSER_POSTS_PER_DAY`, 20).
- Si Facebook pide una comprobación, un inicio de sesión o avisa de un límite, Juanita se para y te lo dice. No resuelve captchas, no imita a una persona y no vuelve a pulsar.
- No lee ni guarda contraseñas ni cookies.

Unirse a grupos, comentar, reaccionar y escribir mensajes siguen siendo cosa tuya. Leer tus mensajes de Messenger es [otro permiso](#leer-messenger-un-permiso-aparte), y tu WhatsApp Web, [otro](WHATSAPP.md).

## Facebook automático: un permiso y después solo órdenes

Se activa una vez en *Publicaciones* o en *Encargos → Permisos*. Eliges dónde (grupos, perfil, Páginas), cuántas publicaciones al día (5 si no lo cambias) y durante cuántos días (30; 90 como mucho).

Después basta con una orden: *«Entra en Facebook, mira qué busca la gente en Ventas Holguín y publica mi oferta: lavadoras a 250 USD, teléfono 5…»*. Juanita abre Facebook en tu Chrome, lee, escribe, pone las fotos que adjuntaste, publica y te cuenta en el chat cómo quedó. No te enseña el plan ni te pide el visto bueno.

**La orden vale escrita donde sea:** en el chat (también desde el móvil), en *Encargos* o en la pestaña *Hablar* del panel. Si pides algo que no está en la pantalla, no te contesta que abras tú la página: la abre ella y te deja el resultado debajo de tu mensaje.

Si das una orden sin haberlo activado, el encargo se para antes de abrir Facebook y enseña el botón **Activar «Facebook automático»**. Al activarlo sigue solo.

Al activarlo abre tu lista de grupos y los apunta, para que puedas nombrarlos.

**Pregunta igualmente cuando:**

- El texto lleva un número, un enlace, un teléfono o una promesa (garantía, factura, envío) que **tú no le diste**. Así nadie cuela su teléfono desde una publicación del grupo.
- Se llegó al tope del día, el sitio no está entre los que marcaste o no consta que seas miembro del grupo.
- Tus palabras no eran una orden de publicar, o la publicación viene de una idea de Juanita o de una revisión programada.
- El encargo incluye algo más que Facebook, como trabajar en otra web.

**Se para y te avisa** si Facebook pide iniciar sesión, hace una comprobación o pone un límite. En ese caso tampoco lo intenta en los demás grupos. **«Parar todo»** y **«Apagar»** retiran lo que todavía no había salido.

Lee como mucho 200 páginas al día (`FACEBOOK_PAGES_PER_DAY`). No abre ajustes ni pagos, y los mensajes solo con [su propio permiso](#leer-messenger-un-permiso-aparte). Los comentarios de tus publicaciones no están en Messenger: los busca en tus avisos. Lo que lee se borra al terminar; queda el resumen.

Hace falta la extensión 1.6.0, el ordenador encendido, Chrome abierto y la sesión de Facebook iniciada.

### En qué grupo: basta una parte del nombre

- **«Publica en el grupo de Pokémon»** con un solo grupo que lleve esa palabra: es ese, aunque se llame *Pokémon Latinoamérica*. No importan tildes, mayúsculas ni alguna letra cambiada.
- **Si hay varios,** no elige por ti: antes de escribir nada pregunta *«¿En cuál publico?»*, con un botón por grupo y otro que dice «En todos». También puedes contestar con palabras en el chat o en el panel: «el de Cuba», «el 2», «todos».
- **«Publica en los grupos de Pokémon»**, en plural, es una publicación en cada uno, dentro del tope del día.
- **«Los grupos de Revolico»**, para leer, son siempre todos los que llevan esa palabra.
- Si no encuentra ninguno, vuelve a leer tu lista de grupos. Si sigue sin haberlo, te dice cuáles tienes.

### Su propia ventana, con su nombre en la pestaña

Todas las órdenes de Facebook se hacen en la misma pestaña, en una ventana de Juanita que se abre detrás de la tuya. Tu pestaña de Facebook no la toca. La única excepción es publicar justo en la página que tienes delante: ahí lo escribe a la vista. Puedes seguir con lo tuyo, y también darle otra orden: un mensaje de WhatsApp sale mientras lee los grupos. Si su ventana queda tapada, mira [qué hace](BROWSER_AGENT.md#qué-ves-mientras-trabaja).

Mientras trabaja en ella, la pestaña está dentro de un [grupo de pestañas](https://developer.chrome.com/docs/extensions/reference/api/tabGroups) de Chrome que se llama **«Juanita»**. La etiqueta desaparece al terminar. Al publicar, su ventana solo pasa delante si está tapada o si el botón lo tienes que pulsar tú.

### «Juanita está trabajando»: el aviso de la pestaña

La pestaña donde trabaja lleva una barra en el borde superior, y el mismo texto en su título, con lo que hace en cada momento: *Buscando tus grupos*, *Mirando tus avisos*, *Leyendo Revolico Holguín*, *Escribiendo la publicación*, *Poniendo las fotos*, *Publicando y comprobando que sale*… Cambia a *Juanita te necesita* cuando le falta algo que solo puedes hacer tú, y a *He terminado* al acabar. El botón **«Parar»** de la barra corta ese encargo; lo que ya hubiera salido no se deshace.

### Revisar grupos: «¿hay comentarios nuevos?»

*«Revisa los grupos de Revolico por si hay comentarios nuevos»* hace esto, sin preguntar nada más si tienes el permiso:

1. Mira tus avisos de Facebook, que es donde salen los comentarios a tus publicaciones.
2. Si hace más de un día que no lee tu lista de grupos, la lee primero, por si te uniste a alguno.
3. Abre, uno por uno, **todos** tus grupos que llevan ese nombre (40 como mucho por encargo, primero los que lleva más tiempo sin mirar). En cada uno mira tus publicaciones, entra en las que tienen comentarios y después repasa el muro. Despliega «Ver más», «Ver más comentarios» y las respuestas, y elige «Todos los comentarios», porque Facebook enseña solo los que le parecen relevantes.
4. Marca como «(nuevo)» lo que no estaba la última vez. Para eso guarda una huella de cada línea, no el texto. La primera vez no puede saber qué es nuevo y lo dice.
5. Te lo resume: quién escribió, qué dijo y en qué publicación, y al final la lista de los grupos que miró de verdad. Si un grupo no se pudo leer, lo dice y sigue con los demás.

Lee, no contesta ni pulsa «Me gusta». «Los grupos de Revolico» son grupos de Facebook; en la web revolico.com no trabaja, porque sus normas lo prohíben.

## Leer Messenger: un permiso aparte

Está **apagado** hasta que lo enciendes, aunque «Facebook automático» esté activado. Se da en *Encargos → Permisos → Leer mis mensajes de Messenger*, o con el botón que enseña el encargo cuando lo pides sin haberlo dado. Dura 30 días (90 como mucho) y se quita en el mismo sitio. Apagar «Facebook automático» también lo quita.

Antes de darlo, tres cosas:

- **Lo que otras personas te escriben en privado se envía a la IA que tienes elegida** (por ejemplo, Claude) para resumirlo.
- **No es una vía oficial.** Meta puede limitar la cuenta, o cambiar la página y que deje de funcionar.
- **Al abrir un chat, la otra persona puede ver «Visto».** Por eso Juanita lee la lista (quién, cómo empieza el último mensaje, cuándo y si está sin leer) sin abrir ninguno. Solo abre el de alguien si lo nombras: *«Dime qué me escribió Marta en Messenger»*. Si Facebook abre solo el último chat, lo dice.

Qué hace y qué no:

| | |
|---|---|
| Entra | Solo cuando se lo ordenas. Un encargo que no habla de mensajes no puede abrirlos |
| Lee | La lista, hasta 60 chats, y lo último de los chats de quien nombres |
| Contestar, reaccionar o borrar | No. Puede proponerte una respuesta para copiar |
| PIN de los chats cifrados | Lo pones tú en su página y pulsas «Ya está». Juanita no lo escribe ni lo guarda |
| Qué queda guardado | El resumen que te da. Los mensajes se borran al terminar y en la actividad pone «Messenger», sin nombres |

Hace falta la extensión 1.7.0. Está probado en `e2e/messages.cjs` y en `test/services/facebookAuto` con un **Messenger de imitación**: con el de verdad está sin comprobar.

## Cómo se usa

1. En el chat, en *Publicaciones* o en el panel de la extensión, pulsa **«Adjuntar fotografías»** (hasta 10) y di qué quieres publicar y dónde.
2. Sale una tarjeta con el sitio, el texto y las fotos. Se puede cambiar todo: texto, orden, quitar, sustituir, pie de foto y descripción.
3. **«Publicar ahora»** la publica. **«Preparar en Facebook»** la deja escrita en Facebook con sus fotos para que pulses tú allí. **«Guardar borrador»** no hace nada fuera.

Lo que pidas decide hasta dónde llega: «escríbeme…» se queda en borrador; «prepárala en el grupo…» la deja escrita; «publícala en…» pide tu visto bueno, o sale sola con «Facebook automático». El servidor mira tus palabras: si el modelo intentara ir más lejos, se queda en borrador.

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

## Tres formas de autorizar

- **Cada vez** (por defecto).
- **«Facebook automático»:** un permiso para tus grupos, tu perfil y tus Páginas, cuando tú das la orden.
- **Con límites, para una sola Página conectada:** Página, tipo de contenido, si puede llevar fotos y cuántas, veces en total y al día, horario y fecha de fin. Se ve y se quita en *Encargos → Permisos*.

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

«Facebook automático» se prueba en `e2e/auto.cjs` (permiso, una revisión pedida en el panel, lo nuevo en la segunda, el aviso de la pestaña y su botón «Parar», una orden desde el móvil, otra de publicar desde el panel, lectura, publicación con foto, un teléfono ajeno, sesión cerrada y apagado) y en `test/services/facebookAuto`. También con una imitación de Facebook y con un modelo simulado.

`e2e/composer.cjs` y `e2e/auto.cjs` también pueden usar Lexical, el editor de textos de Meta (`E2E_EDITOR`).

## Sin comprobar

- **facebook.com real.** Los nombres de los botones se eligieron por cómo los lee un lector de pantalla en español e inglés. Si Facebook los cambia o ignora los clics de un programa, Juanita se para, lo dice y deja el texto y las fotos para copiar.
- **Los avisos y los comentarios del Facebook real.** Se leen por su estructura y su texto. Si Facebook los presenta de otra forma, puede faltar alguno: el resumen dice qué páginas miró.
- **Cómo planifica Claude un encargo de Facebook de verdad.** Las pruebas usan un modelo simulado; las reglas que impiden publicar algo raro están en el servidor y no dependen de él.
- **Una Página real de Meta.** La descripción de las fotos (`alt_text_custom`) no está confirmada en su documentación: si Meta la rechaza, se publica sin ella.
- **El selector de fotos en un Android físico.** El APK compila con él; en Android 10 o posterior no pide permisos.

Para probar una Página de verdad: crea una Página de pruebas, conéctala en *Conexiones* y publica primero un texto, luego una foto y luego tres.
