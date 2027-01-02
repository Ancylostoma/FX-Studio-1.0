# Campañas: una orden, varios sitios

*«Haz una campaña de mis galletas a 50 pesos en mi canal, en el grupo de ventas y en mi estado».* Juanita escribe un texto distinto para cada sitio, te los enseña juntos y, con un solo visto bueno, los publica.

## Dónde publica

| Sitio | Vía | ¿Oficial? | Qué hace falta |
|---|---|---|---|
| **Canal o grupo de Telegram** | [API de bots](https://core.telegram.org/bots/api) con un bot tuyo | **Sí.** Funciona sin Chrome | Conectar el bot en *Conexiones* y hacerlo administrador del canal |
| **Página de Facebook** | API de Meta | **Sí** | La Página conectada ([PUBLICAR.md](PUBLICAR.md)) |
| **Grupos y perfil de Facebook** | Tu Chrome, con la extensión | **No.** Meta puede limitar la cuenta | El ordenador encendido y ser ya miembro del grupo |
| **Tu estado de WhatsApp** | Tu Chrome, con la extensión | **No.** WhatsApp puede bloquear el número | El permiso de WhatsApp ([WHATSAPP.md](WHATSAPP.md)) |

Instagram, YouTube, TikTok y los vídeos no están. Juanita lo dice cuando se los piden y no simula que publica.

## Cómo se pide

- **Con palabras**, en la portada, en el chat o en el panel. Si no dices dónde, propone los sitios de tu última campaña, o los que más usas, y te lo pregunta siempre.
- **Con el formulario**: *Publicaciones → Nueva campaña*. Escribes qué anuncias, pones las fotos y marcas los sitios (10 como mucho).

Después sale **una tarjeta con todos los textos**. En cada sitio puedes corregir el suyo o quitar la marca para que no se publique ahí. Hasta que pulsas *«Publicar en N sitios»* no sale nada.

**Sin preguntarte** solo si se cumple todo esto: lo ordenaste con palabras claras («lanza», «publica»), dijiste los sitios, cada uno tiene su permiso activado y con hueco ese día, y el texto no lleva ningún precio, teléfono o enlace que no dieras tú. Con «haz una campaña», con el formulario o en un encargo que se repite, siempre te la enseña.

Cada sitio va por su lado: si uno falla, los demás siguen y el resumen dice cuál no salió. Si no se puede saber si salió, dice eso y no lo repite. Un visto bueno vale 12 horas; pasado ese tiempo, lo que quede vuelve a preguntar. Con *Parar todo* también.

## Conectar Telegram

1. En Telegram, abre **@BotFather** (el de la marca azul), escríbele `/newbot`, ponle un nombre y un usuario que termine en `bot`.
2. Te manda un mensaje con una clave larga. En Juanita: *Conexiones → Telegram → Conectar*, pega ahí el mensaje entero. **Quien tenga esa clave manda en tu bot**: no la pongas en ningún chat. Si se escapa, `/revoke` en @BotFather la anula.
3. En tu canal: *Administradores → Añadir administrador*, busca tu bot y deja activado **Publicar mensajes**.
4. En Juanita, *«Buscar mis canales»*. Telegram solo guarda ese aviso 24 horas: si no aparece y el canal es público, escribe su `@nombre`; si es privado, quita al bot y vuelve a ponerlo.

*«Publicar sin preguntarme»* es un permiso aparte, con un tope al día y fecha de fin.

- La clave se guarda cifrada en tu servidor. No llega a la web, a la extensión ni a los registros.
- El bot solo publica. No lee tus chats ni a tus seguidores, no contesta y no crea canales.
- Una foto con texto admite 1024 letras; sin foto, 4096. Hasta 10 fotos.
- 20 publicaciones al día como mucho (`TELEGRAM_POSTS_PER_DAY`), aunque las apruebes tú.
- Si se corta la conexión justo al publicar, Telegram no permite preguntar si salió: Juanita te pide que lo mires en vez de arriesgarse a repetirla.

## Cuánto cuesta

Todos los textos de una campaña salen de **una sola petición** a la IA, dentro del mismo tope mensual. Publicar en Telegram no cuesta nada.

## Qué está comprobado

| | Estado |
|---|---|
| Textos, permisos, topes, repeticiones, cortes a medias | Probado con imitaciones: `apps/server/test/services/campaigns.test.ts` y `telegram.test.ts` |
| De la orden a los tres sitios, en Chromium con la extensión | Probado con imitaciones: `e2e/campaign.cjs` |
| `api.telegram.org` de verdad, con un bot y un canal | Conectar, encontrar el canal y publicar una vez: **funcionó**, según quien la usa (31 de diciembre de 2026). Fotos y cortes a medias, sin probar allí |
| Una campaña entera de verdad, con los textos de Qwen en el ordenador propio | En el canal, y otra en el canal y el estado de WhatsApp: **salieron**, según quien la usa (2 de enero de 2027). En un grupo de Facebook, sin probar |
| Lo bien que escribe cada texto el modelo que uses | **Sin medir.** En las pruebas la IA es una imitación |
