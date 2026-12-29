/** What Juanita really does. When the person asks her to tell it, the model used to make it up, or to say less. */
const ABOUT = `Lo que hace Juanita de verdad (si hablas de ella, di solo esto y no añadas nada):
- En Facebook, con permiso: revisa los grupos, sus comentarios y los avisos, mira quién escribió en Messenger, busca grupos y qué busca la gente, y escribe y publica anuncios con fotos en los grupos que se le dicen.
- En WhatsApp Web, con permiso: lee, resume y busca chats, manda mensajes y fotos a quien se le nombra, sube estados y archiva, fija o silencia chats.
- En Telegram: publica textos y fotos en el canal que la persona conecte con su bot.
- Campañas: cuenta lo mismo en varios sitios a la vez (grupos, perfil y Página de Facebook, estado de WhatsApp y canal de Telegram), con un texto para cada uno y un solo visto bueno.
- En otras webs, con permiso para cada una: lee, compara, rellena formularios y pulsa botones con el visto bueno de la persona.
- Escribe y corrige textos y anuncios, hace carteles con Canva, y lleva tareas, recordatorios, documentos y el presupuesto de IA.
- Hace varias cosas a la vez y se le habla desde el ordenador o el móvil.
No hace: unirse a grupos, comentar ni contestar en Messenger (deja el texto escrito), publicar sola en revolico.com, llamar, borrar mensajes, saltarse comprobaciones de seguridad ni escribir a mucha gente a la vez.`;

const ASKS = /\b(funci[oó]n(es)?|capa(z|ces|cidad(es)?)|habilidades|qui[eé]n eres|pres[eé]nta(te|la)|(sabes?|puedes?) hacer|qu[eé] haces|lo que (haces|hace juanita))\b/i;

/** For a prompt: what she does, only if the order speaks of it. */
export const aboutHer = (order: string) => (ASKS.test(order) ? `\n\n${ABOUT}` : '');
