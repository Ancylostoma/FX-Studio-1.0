# Juanita en tu WhatsApp Web

## Lo primero: puede costarte el número

WhatsApp prohíbe los mensajes en masa y los automáticos, y lo que hace al detectarlos es [bloquear el número](https://faq.whatsapp.com/5957850900902049/?locale=en_US). Trabajar en WhatsApp Web con una extensión **no es una vía oficial**. Los límites de abajo bajan el riesgo; no lo quitan. Si vives de ese número, usa el permiso «Solo leer».

La vía oficial es WhatsApp Business Platform. Es para empresas y [no se ofrece en todos los países](https://developers.facebook.com/documentation/business-messaging/whatsapp/support); Cuba está entre los que no.

## Qué hace

Está **apagado** hasta que lo enciendes en *Encargos → Permisos → WhatsApp*, o con el botón que enseña el encargo cuando lo pides sin haberlo dado. Hay dos permisos: **Solo leer**, y **Leer y escribir lo que yo ordene**. Duran 30 días. Chrome pregunta además por su cuenta, en el panel de la extensión.

| Le dices | Hace |
|---|---|
| «¿Tengo WhatsApps sin leer?» | Lee la lista (60 chats como mucho) sin abrir ninguno y te dice quién espera respuesta |
| «Léeme los WhatsApp sin leer» | Abre los no leídos, 8 como mucho, y te los resume |
| «¿Qué me dijo Marta en el WhatsApp?» | Abre ese chat, lee los últimos 80 mensajes y te responde |
| «Busca en mi WhatsApp quién habló de la factura» | Usa el buscador de WhatsApp en todos los chats |
| «Dile a Luis por WhatsApp que llego tarde» | Lo escribe y lo envía, con las fotos que adjuntes |
| «Escríbele al +53 5 123 4567 que me interesa» | Lo mismo con un número que no tienes guardado. Hace falta el código del país |
| «Sube a mi estado que vendo esta lavadora a 250 USD» | Lo sube a tu estado, con texto, con las fotos que adjuntes o con las dos cosas |
| «Hazme un estado para vender la nevera» | Lo escribe y te lo enseña. No sale hasta que lo apruebas |
| «Mira qué quiere Marta y contéstale que sí» | Lee, redacta y envía |
| «Archiva el chat de Luis en WhatsApp» | También fijar, silenciar y marcar como leído o no leído |

Si el nombre vale para varios chats, o está escrito de otra forma, pregunta cuál es antes de escribir.

Puede hacerlo mientras revisa Facebook. WhatsApp Web solo funciona en una pestaña a la vez, así que usa la tuya: si no la estás mirando, la lleva un momento a su ventana y la devuelve. Si la estás mirando, trabaja delante de ti; espera a que acabe antes de escribir ahí. Si no tienes WhatsApp abierto, lo abre ella, y cierra el suyo cuando abres el tuyo.

## Qué no hace

- **Mandar en masa.** Cinco chats por orden como mucho, 10 mensajes al día (se cambia en *Permisos*) y nunca más de 30 (`WHATSAPP_MESSAGES_PER_DAY`).
- **Llenar tu estado.** 3 al día como mucho (`WHATSAPP_STATUSES_PER_DAY`), uno por orden. Cada foto cuenta como un estado, porque WhatsApp los separa así. Texto de 700 letras como mucho. Sin vídeos.
- **Tocar la privacidad de tus estados.** Los ven quienes ya tengas puestos en WhatsApp. Revísalo tú antes de subir algo.
- **Contestar por su cuenta.** Solo entra cuando se lo ordenas. Si un encargo se repite solo, cada mensaje espera tu visto bueno.
- **Llamar, borrar, bloquear, entrar en grupos nuevos, crearlos o dejarlos, ver o contestar los estados de otros, borrar un estado, notas de voz, documentos, ajustes ni mensajes a una hora fija.** Eso lo haces tú.
- **Esconderse.** No imita a una persona para engañar a WhatsApp. Si WhatsApp pone un límite, se para y te lo dice.

## Cuándo pregunta aunque tenga permiso

Con «Leer y escribir», tu orden es el permiso, aunque la escribas con prisa: «esribele a Luis», «madale un mensaje a Ana» y «redacta un mensaje a Marta» también salen solos. Cada vez que pregunta, la tarjeta dice por qué y cómo evitarlo. Aun así espera tu visto bueno si:

- la persona a la que va no la nombraste tú;
- el texto que redactó lleva un precio, teléfono, enlace o promesa que no diste;
- hoy ya le mandaste, o ya subiste, eso mismo;
- se pasó el tope del día;
- el envío anterior se cortó y no se sabe si salió;
- pediste el texto, pero no que lo mandara: «prepárame un mensaje para Ana», «redáctame…», «escríbelo y no lo mandes»;
- pediste que te escribiera un estado, pero no que lo subiera;
- hablaste de tu estado, pero no está claro que mandaras subirlo. Te lo enseña en vez de descartarlo.

Si diste el permiso de escribir antes de la versión 1.9.0, los estados no entran en él: cada uno espera tu visto bueno hasta que pulses «Dejar que suba mis estados» en *Permisos*.

## Lo que comprueba antes de enviar

1. Que el título del chat abierto es el que pediste. Si hay dos chats con el mismo nombre, no escribe en ninguno.
2. Que en ese chat no hay nada tuyo a medio escribir.
3. Que el cuadro tiene el texto entero y ningún otro.
4. Que no pulsaste «Parar».

Pulsa «Enviar» una sola vez y busca el mensaje en el chat. Si sale con el aviso rojo, lo dice. Si se queda con el reloj, dice que todavía no ha salido. Si se corta justo ahí, dice que no lo sabe y no lo repite. Un mensaje que esperó más de 12 horas con Chrome cerrado no sale.

Con un estado hace lo mismo: escribe solo en la ventana que se abre al añadirlo, nunca en un chat, comprueba el texto, pulsa «Enviar» una vez y mira «Mi estado». Si pasa de «Enviando…» a una hora, está subido. Si no ve ningún cambio, dice que no lo sabe.

## Privacidad

- Lo que otras personas te escriben **se envía a la IA que tienes elegida** (por ejemplo, Claude) para resumirlo. Si nombras a alguien, solo va ese chat.
- Al abrir un chat, la otra persona puede ver que lo leíste.
- Los mensajes leídos se borran al terminar. Quedan el resumen que te da y los mensajes que enviaste tú.
- El código QR lo escaneas tú. Juanita no lee claves ni lo que WhatsApp guarda en el navegador.

## Qué se ha probado

Hace falta la extensión 1.8.0, la 1.9.0 para los estados y la 1.10.0 para que lo haga a la vez que otras cosas. `apps/server/test/services/whatsapp.test.ts` prueba el servidor y `e2e/whatsapp.cjs` la extensión en Chromium, contra un **WhatsApp Web de imitación** (`e2e/whatsapp-page.cjs`). Con web.whatsapp.com de verdad, quien la usa ha confirmado un mensaje y un estado de texto. **El resto está sin comprobar ahí**, también el estado con foto: no se puede abrir desde el entorno de desarrollo, y WhatsApp cambia su página sin avisar. Si algo no está donde se espera, Juanita se para y dice qué no encontró.
