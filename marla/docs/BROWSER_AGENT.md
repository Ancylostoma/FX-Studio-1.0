# Juanita en el navegador: auditoría, diseño y límites

Este documento dice qué había antes, qué se cambió, cómo funciona ahora y qué **no** hace. Lo que solo se ha probado con webs de imitación está marcado como tal.

## Lo primero: tres límites

1. **«La nube» es el ordenador donde está instalada Juanita.** Si se instala en el PC de casa, con el PC apagado no trabaja nada. El servidor puede estar en otra máquina ([SERVIDOR.md](SERVIDOR.md)); entonces sí sigue con el PC apagado, menos los pasos que necesitan Chrome, que esperan.
2. **En Instagram y Revolico los encargos no trabajan, ni con permiso. En Facebook, solo leen y publican. En WhatsApp Web, solo con [su propio permiso](WHATSAPP.md).** Meta retiró la API de Grupos en abril de 2024 y sus normas piden usar su API o tener su permiso; las de Revolico prohíben publicar y renovar con programas. Con el permiso «Facebook automático», Juanita entra en Facebook cuando se lo ordenas, lee y publica. No es una vía oficial y Meta puede limitar la cuenta. No se une, no comenta, no reacciona y no escribe mensajes; leerlos necesita [otro permiso](PUBLICAR.md#leer-messenger-un-permiso-aparte), apagado de fábrica. Ver [PUBLICAR.md](PUBLICAR.md#facebook-automático-un-permiso-y-después-solo-órdenes).
3. **No salta comprobaciones para humanos, inicios de sesión, pagos ni bloqueos.** Se para, lo dice y ofrece hacerlo a mano.

## Auditoría de lo que había (versión 1.1.0 de la extensión)

| Pieza | Estado | Qué se hizo |
|---|---|---|
| Clave de Claude solo en el servidor, enrutador, presupuesto con reserva | Funcionaba | Se conserva. Los encargos pasan por ahí y cada petición lleva anotado su encargo |
| Aprobaciones de un solo uso, STOP, auditoría | Funcionaba | Se conserva y se amplía: motivo, riesgo, permisos, si es oficial, si se puede comprobar, editar antes de aprobar |
| Programaciones en el servidor (`Schedule`, pg-boss) | Funcionaba | Se conserva. Tipo nuevo `mission` para repetir un encargo |
| Panel en Facebook: leer lo visible y escribir en el cuadro abierto | Funcionaba | Se conserva como pestaña «Hablar» |
| Formulario de Revolico | Funcionaba con una imitación | Se conserva |
| Llave de la extensión | Incompleto: una sola, larga y sin renovar | Se sustituye por un dispositivo con llaves cortas que cambian. **Hay que conectar otra vez** |
| `background.js` | Incompleto: solo abría el panel y el menú | Pide trabajo, lo hace, se recupera y avisa |
| Encargos de varios pasos | No existía: el agente respondía en un turno | Motor nuevo con estados en la base de datos |
| Permisos por web, autorizaciones con límites | No existían | Nuevos |
| Ideas | No existían | Nuevas; se calculan contando datos reales, sin IA |
| Centro de control | No existía | Nuevo en el panel, la web y Android |

No se quitó ninguna función ni se duplicó ningún módulo.

## Cómo funciona

```
 Persona ── panel de Chrome, web o Android
   │  «Busca lavadoras en tienda.com»
   ▼
 API ──► encargo (PostgreSQL) ──► worker: plan ─► empieza (tú lo ordenaste)
                                    │
             pasos sin navegador ◄──┤──► pasos con navegador ──► trabajo en cola
             (conectores, análisis,                                 │
              comparar grupos, guardar)                             ▼
                                              extensión: abre, lee, escribe o pulsa
                                                    │ informe
                                                    ▼
                                    worker: comprueba y decide lo siguiente
```

- **El servidor decide, la extensión ejecuta.** La extensión no tiene IA ni claves de IA. Recibe una sola cosa cada vez: abrir, escribir en un cuadro o pulsar un botón ya aprobado.
- **El plan se compone de una lista cerrada** de pasos: reunir datos de conectores, comprobar conexiones, trabajar en una web, hacerlo a mano, analizar, comparar grupos, leer la lista de tus grupos, guardar, publicar en una *Página* de Facebook por la vía oficial y publicar en un grupo o en el perfil. Lo que no cabe ahí aparece en el plan como no disponible, con su motivo y la alternativa.
- **Una orden empieza sola.** Escrita en el chat, en *Encargos* o en *Hablar*, no espera a que aceptes el plan: los permisos que falten se piden cuando hacen falta, y cada botón que envía algo sigue necesitando el suyo. El plan se enseña y espera tu «Empezar» cuando no lo ordenaste tú (una idea de Juanita) o cuando incluye publicar en Facebook y tus palabras no eran una orden de publicar.
- **Lo que no va a hacer se dice**, en el encargo y al terminar («Lo que no hice yo»), con la alternativa.
- **Estados** de un encargo: `created`, `planning`, `waiting_approval`, `waiting_browser`, `waiting_authorization`, `ready`, `running`, `verifying`, `completed`, `partially_completed`, `failed`, `paused`, `cancelled`.
- **Coste:** unas décimas de céntimo por petición con el modelo económico; cada encargo muestra sus peticiones y su coste. Un paso con navegador usa 15 peticiones como mucho.

### Trabajar en segundo plano

Chrome apaga el service worker a los 30 segundos y no se intenta evitar. Una alarma lo despierta cada 30 segundos, y mientras hay un encargo usando el navegador pide el siguiente paso al terminar cada uno, durante 10 minutos como mucho.

| Qué pasa | Qué hace Juanita |
|---|---|
| Se cierra el panel, se cambia de pestaña o se usa otra ventana | Nada: trabaja en su propia ventana y no te quita la tuya ni el teclado |
| Se da otra orden mientras hace la primera | Las dos avanzan si son de webs distintas; si son de la misma, por turnos |
| Se cierra su ventana a mitad de una lectura | La abre otra vez y sigue, una vez en cada página |
| Su ventana queda tapada o minimizada | Lo dice y espera dos minutos; después lee lo que haya y avisa de que puede faltar algo |
| Chrome apaga el worker | Lo que hacía está apuntado. Abrir y escribir se repiten; un botón, no |
| Se apagó mientras esperaba trabajo | El servidor le vuelve a dar lo que no llegó a recibir |
| Se cierra Chrome o se apaga el PC | Los pasos con navegador esperan (`waiting_browser`), hay un aviso y siguen solos al volver |
| Se cerró con una aprobación pendiente | La página ya no existe: la prepara otra vez y **vuelve a preguntar** |
| Se cortó justo al pulsar | Estado «no sé si llegó a hacerse». No lo repite; pide que lo compruebe la persona |
| Se cae el servidor o el worker del servidor | Cada paso guarda su punto; otro worker lo retoma. Dos a la vez no lo hacen dos veces |
| No hay presupuesto | El encargo espera; nunca se sube el tope |

### Qué ves mientras trabaja

Trabaja en **su propia ventana** de Chrome, que se abre detrás de la tuya, y no usa tus pestañas. La excepción es WhatsApp, que solo funciona en una pestaña a la vez: si la tienes abierta y no la estás mirando, la lleva a su ventana mientras trabaja, sin recargarla, y la devuelve a su sitio. Si la estás mirando, trabaja ahí, delante de ti.

Chrome [deja de dibujar una ventana que está tapada del todo](https://chromium.googlesource.com/chromium/src/+/main/docs/windows_native_window_occlusion_tracking.md); si asoma una parte, la dibuja entera. Por eso la suya se pone en el borde derecho de la pantalla, y si la de Chrome que estás usando la tapa, la estrecha 110 píxeles mientras trabaja y la deja como estaba al acabar. Se puede apagar en *Permisos → Este navegador*. No finge estar a la vista cuando no lo está.

Chrome pone la etiqueta «Juanita» al lado de la pestaña donde trabaja: es un grupo de pestañas con su nombre, y desaparece al terminar. En Facebook usa siempre la misma pestaña; en las webs donde rellena formularios, una para cada encargo.

La extensión pone una barra en el borde superior de la pestaña donde trabaja, y lo mismo en su título: «Juanita está trabajando · Leyendo Revolico Holguín». El texto sale del paso en el que está de verdad, no de una animación. Dice también cuándo te necesita y cuándo ha terminado, y tiene un botón «Parar» que solo obedece a una pulsación de una persona. La página no puede leerla ni pulsarla, y Juanita no la lee como si fuera parte de la página.

### Hasta dónde puede llegar

Cuatro niveles: **leer**, **rellenar sin enviar**, **pulsar con aprobación** y **acciones delicadas**. Para trabajar en una web hacen falta dos permisos distintos, y cualquiera de los dos se puede quitar:

1. El de la persona a Juanita, por web y con su nivel (*Permisos*).
2. El de Chrome a la extensión, que Chrome pregunta en su propia ventana. La extensión no pide «todas las webs»: las declara opcionales y las solicita de una en una.

**Cada botón** crea una tarjeta con qué, dónde, con qué cuenta, para qué, qué pasará, el contenido exacto y si es una vía oficial. Se puede aprobar una vez, corregir antes, rechazar, cancelar el encargo o convertir en autorización con límites. Si la página o el contenido cambian después de aprobar, no pulsa y pregunta de nuevo. Caduca a las 24 horas.

**Autorizaciones con límites:** servicio, cuenta, acción, sitio exacto, veces en total (200 como mucho), veces al día, fecha de fin (90 días como mucho) y condiciones (texto que debe contener, largo, horas). Se ven y se revocan en *Permisos*. Borrar, pagar, comprar, compartir, cambiar permisos o seguridad se aprueba **siempre** de uno en uno; lo decide una regla del servidor, no el modelo.

**Comprobar el resultado:** después de pulsar, el modelo tiene que citar las palabras de la página que lo demuestran y el servidor mira que estén. Si no están, el encargo queda «terminado a medias» y lo dice.

### Comunidades de Facebook

«Busca grupos de Bayamo y hazme una lista» se convierte en: Juanita abre la búsqueda y apunta nombre, enlace y lo que Facebook pone debajo (sin el permiso de Facebook, la abre la persona con un botón y pulsa «Leer lo que veo»); los compara con los que ya tiene apuntados, los ordena por tema y zona, dice qué falta por saber y los guarda como «quiero unirme». Unirse lo pulsa la persona. La pertenencia se apunta cuando la persona la confirma, cuando el grupo sale en su lista de Facebook o cuando se ve publicada una publicación suya allí.

### Ideas

Tareas vencidas, preguntas sin responder, conectores caídos, anuncios sin publicar, grupos pendientes o sin revisar, encargos que se repiten, encargos esperando y siguientes pasos de un encargo terminado. Cada una dice por qué aparece. Seis como máximo a la vez. Se aceptan, se posponen, se rechazan (no vuelven en 30 días) o se apaga el tipo entero. Aceptar abre una pantalla o prepara un plan: **nunca ejecuta nada fuera**.

## Seguridad de la conexión

- **Conectar:** código de un solo uso que vale 5 minutos.
- **Llaves:** una de 15 minutos y otra que solo sirve para renovarla y cambia cada vez. Si aparece una ya gastada, se desconecta el navegador. El servidor guarda solo sus huellas.
- **Alcance:** esas llaves abren únicamente `/api/extension/*`. Los scripts que corren dentro de las webs no pueden leerlas.
- **Repeticiones:** cada petición lleva un identificador que no se acepta dos veces, y se comprueba el origen.
- **HTTPS** obligatorio salvo en `http://localhost`.
- **Desconectar** (panel o web) y cambiar la contraseña anulan las llaves.
- **Texto de las webs:** llega al modelo marcado como información y no como órdenes. Aunque lo engañara, solo puede elegir entre las acciones permitidas, en esa web, y cada botón necesita aprobación.
- **Lo que no lee ni escribe:** contraseñas, tarjetas, códigos, cookies ni ficheros. El texto de las páginas se borra al terminar, fallar o cancelar el paso; quedan el resultado y qué páginas se abrieron.

## Qué se ha probado y con qué

| Prueba | Con qué | ¿Real? |
|---|---|---|
| `apps/server/test/services/{missions,permissions,scheduler}.test.ts`, `test/api/extension.test.ts` | Servidor y PostgreSQL reales; modelo y navegador fingidos | Motor real, webs simuladas |
| `e2e/agent.cjs` | Servidor, worker, extensión y Chromium reales; tienda local y modelo simulado | La pulsación en «Permitir» de Chrome está simulada: una prueba no puede hacerla |
| `e2e/facebook.cjs`, `e2e/composer.cjs`, `e2e/auto.cjs`, `e2e/messages.cjs`, `e2e/whatsapp.cjs`, `e2e/together.cjs`, `e2e/extension.cjs` | Extensión real sobre imitaciones de Facebook, Messenger, WhatsApp Web y Revolico | Webs simuladas |

`e2e/agent.cjs` cubre: conexión, orden que empieza sola, permiso por web, lectura en otra pestaña, formulario, edición antes de aprobar, una sola pulsación aunque muera el worker, pausa, STOP, cierre y vuelta de Chrome con una aprobación pendiente, y desconexión.

`e2e/together.cjs` cubre: un mensaje de WhatsApp que sale mientras se leen los grupos, que tus pestañas y el teclado sigan contigo, cerrar su ventana a mitad, su ventana tapada (con una marca en la página, porque una prueba no puede tapar una ventana), estrechar y devolver la tuya, y «Parar» en una orden sin tocar la otra.

**Sin comprobar:** cuándo deja Windows de dibujar una ventana tapada, facebook.com, Messenger, web.whatsapp.com y revolico.com reales, cómo de bien elige Claude los pasos en webs reales, la suspensión de un PC de verdad (se prueba cortando la conexión y cerrando Chrome) y un servidor alquilado.

## Lo que se pidió y no se hizo así

- **Unirse o comentar solo en grupos:** no existe una vía permitida. Lo hace la persona, con la lista y los textos preparados. Leer y publicar sí, con su permiso: [PUBLICAR.md](PUBLICAR.md).
- **Offscreen document y capturas de pantalla:** no hicieron falta. La página se lee por su texto y sus elementos accesibles, sin coordenadas; una captura mandaría a la IA más de lo necesario.
- **Trabajo del navegador con Chrome cerrado:** imposible; espera y se dice.
