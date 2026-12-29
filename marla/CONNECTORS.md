# Conectores de Juanita

## Estados

| Estado | Significado |
|---|---|
| **Implementado** | El código existe. |
| **Probado con datos simulados** | Cubierto por tests automáticos contra servidores simulados que imitan la API oficial. |
| **Conectado a una cuenta real** | Se ha autenticado y leído datos de una cuenta real. |
| **Totalmente operativo** | Probado de punta a punta con cuenta real, incluidas las acciones aprobadas. |
| **Bloqueado** | No es posible por una restricción de la plataforma. |

**A fecha de esta versión, ningún conector ha pasado de "Probado con datos simulados".** No se ha usado ninguna credencial real durante el desarrollo. Cada instalación pasa a "Conectado" cuando su propietario añade sus credenciales; la pantalla *Conexiones* muestra el estado de ejecución real de cada cuenta (última comprobación, último error, desconectado).

| Conector | Estado del código | Autenticación | Lectura autónoma | Acciones (siempre con aprobación) |
|---|---|---|---|---|
| Canvas LMS | Probado con datos simulados | Token personal u OAuth2 (Developer Key); modo demo | Cursos, tareas, entregas, anuncios, módulos, calendario | Ninguna. Nunca entrega tareas ni exámenes |
| GitHub | Probado con datos simulados | Token fine-grained | Notificaciones, issues asignados, revisiones pendientes | Comentar en issue/PR |
| Gmail + Google Calendar | Probado con datos simulados | OAuth2 + PKCE | Correos importantes sin leer, próximos eventos | Ninguna (enviar correo no implementado) |
| Páginas de Facebook | Probado con datos simulados | OAuth de Meta | Publicaciones y comentarios de tus Páginas | Publicar textos y fotos, responder a comentarios |
| Grupos de Facebook y perfil | **Bloqueado** como integración oficial. Publicar en tu Chrome: probado con una imitación de Facebook | Tu sesión de Chrome (Juanita no la ve) | Pegar, importar o leer en tu Chrome lo que ordenes | Publicar textos y fotos, con visto bueno cada vez o con «Facebook automático» |
| Servidor MCP remoto | Probado con datos simulados | Cabecera/token | Herramientas con permiso `read` | Herramientas con permiso `action` |
| API REST personalizada | Probado con datos simulados | Cabeceras | `GET` | Otros métodos |
| Canva | Comprobado con una cuenta real: conectar, buscar y crear un diseño. Exportar, solo con datos simulados | OAuth (sin registrar ninguna app) | Buscar y leer diseños, listar carpetas | Crear y exportar diseños, siempre con aprobación |
| Slack, Notion, Dropbox, Microsoft 365, Google Drive | Planificado (sin adaptador nativo) | — | Vía servidor MCP oficial, si el proveedor lo ofrece | Según permiso por herramienta |

> Canvas LMS (plataforma educativa de Instructure) y Canva (diseño gráfico) son productos distintos y aquí se tratan por separado.

## Canvas LMS

**Qué hace:** lista cursos activos, tareas con fecha de entrega, anuncios recientes, módulos y páginas, y eventos de calendario. Con eso Juanita genera planes de estudio, avisos de entregas próximas y resúmenes por curso. Puedes elegir qué cursos se vigilan, y las programaciones (por ejemplo, vigilar fechas límite cada 6 h) se asocian a tu cuenta de Canvas. Programar por curso individual aún no está implementado.

**Lo que nunca hará:** entregar tareas, responder exámenes o cuestionarios, ni cualquier acción calificable en tu nombre.

**Autorizar con token personal (lo más simple):**
1. En Canvas: *Cuenta → Configuración → Nuevo token de acceso*. Algunas instituciones lo desactivan.
2. En Juanita: *Conexiones → Canvas LMS*, pon la URL (`https://tuinstitucion.instructure.com`) y el token.

**Autorizar con OAuth2:** el administrador de Canvas de tu institución crea una *Developer Key* con la URI de redirección `${PUBLIC_API_URL}/api/oauth/callback`. Después, en el servidor: `CANVAS_OAUTH_CLIENT_ID`, `CANVAS_OAUTH_CLIENT_SECRET` y `CANVAS_OAUTH_BASE_URL`.

**Sin credenciales:** el modo demo usa datos de ejemplo claramente marcados como tales, para probar la sección Académica.

Documentación oficial: https://developerdocs.instructure.com/services/canvas

## Canva

**Qué hace:** usa el [servidor MCP oficial de Canva](https://www.canva.dev/docs/mcp/) (`https://mcp.canva.com/mcp`). Puede buscar y leer tus diseños, y proponer crear o exportar uno. Cada creación o exportación espera tu aprobación.

**Conectar:**
1. En el ordenador donde está instalada Juanita, abre `http://localhost:8787` (Canva devuelve la respuesta a esa dirección, así que desde el móvil no funciona este paso; una vez conectado, sí se usa desde el móvil).
2. *Conexiones → Canva → Conectar*. Inicias sesión en la web de Canva y aceptas. Juanita nunca ve tu contraseña.
3. En la tarjeta de Canva, *Activar lo recomendado* y después el permiso *Enviar datos a la IA*.

**Permisos recomendados:** lectura para buscar, leer y consultar; aprobación para `create-design` y `export-design`; todo lo demás (comentar, mover, editar, borrar…) queda bloqueado hasta que lo cambies en *Herramientas MCP*. Las herramientas nuevas que Canva publique empiezan bloqueadas.

**Estado de las pruebas:** con una cuenta real se han comprobado el inicio de sesión, la búsqueda y la creación de un diseño. La exportación solo se ha probado contra un servidor simulado.

**Calidad de los diseños:** Canva solo ve el encargo (`brief`). Con una frase devuelve un fondo liso y una imagen, y rellena los huecos con datos inventados (fecha, hora, lugar). Por eso Juanita pide al modelo un encargo de diseñador, se lo devuelve una vez si es demasiado corto y añade siempre la orden de no inventar datos y dejar huecos como `[FECHA]`.

**Modelos pequeños (Ollama):** a veces mandan datos con un formato que Canva rechaza. Juanita los revisa contra el esquema de cada herramienta antes de pedir la aprobación: convierte lo evidente, pasa al texto del encargo lo que no encaja y, si falta algo imprescindible, no propone nada.

`CANVA_MCP_URL` cambia la dirección del servidor, solo por si Canva la mueve.

## Facebook: Páginas y Grupos

**La verdad incómoda:** Meta retiró la Groups API en abril de 2024 (permisos `publish_to_groups` y `groups_access_member_info`). **No existe forma oficial de que una app lea o publique en Grupos.** Juanita no usa scraping, endpoints ocultos, robo de sesión ni extracción de credenciales. Lo que sí hace, porque la persona lo pidió sabiendo el riesgo, es **publicar en un grupo o en el perfil desde su propio Chrome**, una publicación cada vez y con su visto bueno. Cómo funciona y qué riesgo tiene: [docs/PUBLICAR.md](docs/PUBLICAR.md).

Modos por grupo, con indicador de capacidad visible:
- **A — Oficial (solo Páginas):** Graph API con `pages_show_list`, `pages_read_engagement` y `pages_manage_posts`. Requiere una app de Meta con App Review aprobado (`META_APP_ID`, `META_APP_SECRET`, URI de redirección `${PUBLIC_API_URL}/api/oauth/callback`). Publica textos y fotos. Pasa por una aprobación, o por una autorización con límites que la persona haya dado.
- **B — Asistido:** pegas publicaciones y comentarios del grupo, o abres el [panel de la extensión](#extensión-de-chrome-carpeta-extension) al lado de Facebook. Juanita detecta preguntas sin responder, urgentes y repetidas, clasifica, resume y redacta respuestas. Las previsualizas, apruebas o rechazas, y **tú** las respondes a mano (copiar y abrir el grupo).
- **C — Importación autorizada:** subes un archivo (JSON/CSV/texto) que exportaste o te autorizaron a usar.

**Entrar en grupos.** Tampoco hay forma oficial de que un programa se una a un grupo, y hacerlo manejando la sesión de la persona es lo que lleva a Facebook a bloquear cuentas. Juanita abre la búsqueda de Facebook, guarda en qué punto está cada grupo (*Quiero unirme*, *Solicitud enviada*, *Soy miembro*) y prepara las respuestas a las preguntas de entrada solo con lo que la persona contó de sí misma; lo que falta queda como `[completar]`. El botón «Unirte al grupo» lo pulsa la persona. Los anuncios solo proponen grupos donde ya es miembro.

Un grupo **nunca** aparece como "conectado" o "monitorizado". La interfaz muestra "Asistido: sin acceso automático".

## Anuncios: Revolico y grupos de Facebook

**No es un conector.** Juanita no entra por su cuenta en ninguno de los dos sitios:
- **Revolico:** sus [condiciones de uso](https://help.revolico.com/es/articles/7263759-condiciones-de-uso) prohíben usar herramientas para publicar o renovar anuncios de forma masiva o automática sin su consentimiento escrito, y no aceptan anuncios duplicados, muy parecidos o en la categoría equivocada. (Consultadas a través de un buscador en diciembre de 2026: la web no era accesible desde el entorno de desarrollo.)
- **Facebook:** el texto del anuncio pasa a una publicación con «Preparar publicación» y se publica con el visto bueno de la persona. Ver el apartado anterior.

Qué hace la sección **Anuncios** (y `create_ad` / `list_ads` en el chat):
- Redacta título, descripción y texto para grupos usando solo lo que la persona escribió. Los números y las afirmaciones que no salen de sus datos (precio, teléfono, "original", "en buen estado", envíos…) se marcan para comprobarlos.
- Avisa si el anuncio se parece mucho a otro que ya se publicó en Revolico.
- Propone respuestas a un mensaje pegado y revisa un anuncio ajeno pegado. No conoce los precios del mercado ni a quien vende.
- Pide un cartel a Canva desde el chat, con la aprobación de siempre.
- "Ya lo publiqué" lo marca la persona. Juanita nunca lo da por hecho.

### Extensión de Chrome (carpeta `extension/`)

**En las webs que autorices** hace encargos de varios pasos: abre, lee, rellena y, con tu aprobación, pulsa. Cómo funciona y qué no hace: [docs/BROWSER_AGENT.md](docs/BROWSER_AGENT.md). En Facebook y Revolico se limita a lo que sigue.

**En Facebook.** El icono de Juanita abre un panel al lado de la página, en el Chrome de la persona y con su sesión de siempre. Juanita no conoce la contraseña ni las cookies.

- **Lee** el texto que hay en pantalla en el momento en que la persona pulsa un botón, o solo lo que haya marcado con el ratón. El panel enseña exactamente qué ha leído. «Mejorar lo que escribo» envía solo el texto de la persona. No lee los chats privados, no baja por la página y no guarda lo que lee.
- **Entra y lee cuando se lo ordenas,** si activaste «Facebook automático»: abre el grupo, baja por la página y apunta lo que sirve para tu encargo. Al leer solo pulsa lo que despliega texto («Ver más», «Ver más comentarios», «Todos los comentarios»).
- **Revisa por ti:** «mira si hay comentarios nuevos en los grupos de Revolico» abre tus avisos y todos tus grupos con ese nombre; en cada uno mira tus publicaciones con sus comentarios enteros y el muro, y marca lo que no estaba la última vez.
- **Entiende el nombre a medias:** «el grupo de Pokémon» es el tuyo que lleva esa palabra. Si hay varios, pregunta en cuál.
- **Trabaja en su propia ventana**, con una sola pestaña de Facebook, y dice lo que hace: la etiqueta «Juanita» al lado de la pestaña y una barra en el borde superior de la pestaña («Juanita está trabajando · Leyendo…»), con un botón «Parar».
- **Publica lo que apruebes.** Abre el cuadro, escribe el texto, pone las fotos y pulsa «Publicar» una vez, solo después de «Publicar ahora» en Juanita o de una orden tuya con «Facebook automático». «Preparar en Facebook» llega hasta el último paso y lo deja ahí. Ver [docs/PUBLICAR.md](docs/PUBLICAR.md).
- **Comentarios, respuestas y correcciones:** los escribe en el cuadro que la persona abrió, y el botón lo pulsa ella.
- **Riesgo que hay que conocer:** Meta [solo permite](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/) que un programa acceda a sus datos por su API o con permiso escrito, y ha demandado a empresas cuyas extensiones [recogían datos](https://about.fb.com/news/2021/01/combating-scraping-by-malicious-browser-extensions/). Leer una pantalla a petición de su dueño no es lo mismo, pero Meta no lo autoriza expresamente, y publicar con un programa en un grupo o en el perfil, tampoco. Podría limitar la cuenta.
- **Conexión:** en *Encargos* o en *Comunidades* → «Conectar la extensión». Si Juanita está en otra dirección, «Conectar con un código». «Desconectar» está en la pestaña *Permisos* del panel y en *Encargos → Permisos*.
- **Sin comprobar:** la página real de Facebook, que no es accesible desde el entorno de desarrollo. Está probada contra una imitación (`e2e/facebook.cjs`, `e2e/composer.cjs`, `e2e/auto.cjs`), también con Lexical, el editor de textos de Meta. Si Facebook no acepta el texto, el panel lo dice y queda el botón de copiar.

**En Revolico.** Abre el sitio y, cuando la persona lo pide, escribe título, descripción, precio, moneda y teléfono en el formulario que tiene delante. **Nunca pulsa Publicar, ni renueva, ni navega por el sitio.** Con el texto seleccionado en cualquier página, el menú del botón derecho lo lleva a Juanita para revisarlo o responderlo.

- **Instalación:** `chrome://extensions` → "Modo de desarrollador" → "Cargar descomprimida" → carpeta `extension`. Solo en el ordenador.
- **Permisos:** panel lateral, menú contextual, grupos de pestañas (para poner su nombre al lado), el tamaño de la pantalla (para poner su ventana al borde), saber si hay alguien en el ordenador, alarmas (despertarse cada 30 segundos), avisos, leer y rellenar páginas y guardar las llaves y el anuncio pendiente (dos horas como máximo). Al instalarla solo actúa en Juanita, Facebook y Revolico; cualquier otra web la pregunta Chrome cuando haga falta.
- **Sin comprobar:** el formulario real de Revolico. El sitio pide una verificación contra robots que no se intentó saltar, así que la extensión busca los campos por su etiqueta y está probada contra un formulario de imitación (`e2e/extension.cjs`). Lo que no encuentra lo dice, y quedan los botones de copiar.

### Modelos locales

Probado con `qwen3.5` real en Ollama 0.40, sin tarjeta gráfica (4 núcleos): unos 40 segundos por anuncio. Para estos textos Juanita pide al modelo que no razone antes de escribir: con el razonamiento activado, el mismo anuncio superaba los cinco minutos sin llegar a escribir nada.

## Gmail y Google Calendar

Solo lectura: `gmail.readonly` y `calendar.readonly`. Requiere un cliente OAuth de Google Cloud (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirección `${PUBLIC_API_URL}/api/oauth/callback`). Para que lo usen personas que no seas tú, `gmail.readonly` es un ámbito restringido y Google exige verificación de la app (y posiblemente una evaluación de seguridad). Para uso personal basta con añadirte como usuario de prueba.

## GitHub

Token *fine-grained* con permisos de lectura de notificaciones, issues y pull requests (y escritura de issues solo si quieres que Juanita proponga comentarios, que siempre pasan por aprobación). Admite GitHub Enterprise mediante una URL base.

## Servidores MCP

- Transporte remoto: Streamable HTTP o SSE, con `https` obligatorio en producción.
- Flujo: añadir → probar (diagnóstico y health check) → descubrir herramientas → asignar permiso a cada herramienta → activar.
- Permisos por herramienta: `blocked` (por defecto para las nuevas), `read`, `draft` y `action` (requiere aprobación en cada uso).
- Timeouts, logs de llamadas en la actividad y comprobación periódica de salud.
- Autenticación: cabecera fija, u OAuth como lo define la especificación MCP (descubrimiento, registro dinámico, PKCE y renovación automática). Si el proveedor no registra aplicaciones automáticamente, crea una en su portal con la URI `${PUBLIC_API_URL}/api/oauth/callback` e introduce su Client ID en *Avanzado*.
- El token solo se envía a la URL para la que se autorizó: si cambias la URL hay que autorizar de nuevo.

Catálogo de entradas sugeridas: Gmail, Calendar, Drive, GitHub, Slack, Notion, Canvas, Dropbox, Microsoft y REST personalizado. Las que no tienen adaptador nativo indican que se conectan a través del servidor MCP oficial del proveedor, si existe.

## API REST personalizada

URL base `https` y cabeceras (cifradas). `GET` cuenta como lectura; `POST`/`PUT`/`PATCH`/`DELETE` crean una aprobación con el cuerpo exacto antes de ejecutarse.

## Añadir un conector nuevo

1. Implementa el cliente en `apps/server/src/connectors/<nombre>.ts` (solo API oficial; credenciales a través de `vault`).
2. Regístralo en `connectors/registry.ts` con `maturity: 'tested_mock'` solo cuando tenga tests contra un mock.
3. Expón lecturas como herramientas del agente y las acciones mediante `propose_external_action` (aprobación).
4. Añade tests en `apps/server/test/connectors/`.
