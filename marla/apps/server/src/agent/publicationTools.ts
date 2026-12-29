import { z } from 'zod';
import { CONTENT_CATEGORIES, DESTINATION_TYPES, MAX_PHOTOS } from '@marla/shared';
import { prisma } from '../db.ts';
import { errorMessage } from '../lib/errors.ts';
import { facebookRule } from '../services/authorizations.ts';
import { groupUrl } from '../services/communities.ts';
import { groupsNamed, meant, wordsOf } from '../services/groupNames.ts';
import { checkDestination, listDestinations } from '../services/destinations.ts';
import { atMost } from '../services/intent.ts';
import { createPublication, destinationInput, destinationOf, getPublication, prepareInBrowser, proposePublication, updatePublication } from '../services/publications.ts';
import { obj, parse, type AgentTool } from './toolKit.ts';

type Place = z.infer<typeof destinationInput>;

/** From what the person calls a place to the place: a part of the name is enough. If it fits several, they choose. */
async function findPlace(userId: string, words: string, d: { type: Place['type']; name?: string; url?: string }): Promise<{ place: Place | null; doubt?: string }> {
  if (d.type === 'facebook_profile') return { place: { type: d.type } };
  if (d.type === 'other') return { place: { type: d.type, name: d.name } };
  const { pages, groups, telegram, errors } = await listDestinations(userId);
  const known: Place[] = { facebook_page: pages, facebook_group: groups, telegram_channel: telegram }[d.type];
  // "Mi canal": there is only one.
  if (d.type === 'telegram_channel' && telegram.length === 1) return { place: telegram[0]! };
  const wanted = d.type === 'facebook_group' && d.url ? groupUrl(d.url) : null;
  if (d.url && d.type === 'facebook_group' && !wanted) return { place: null, doubt: 'Ese enlace no es de un grupo de Facebook.' };
  if (wanted) return { place: { type: d.type, name: d.name, url: wanted } };
  const name = d.name ?? '';
  const named = known.map((k) => ({ ...k, name: k.name ?? '' }));
  let found = groupsNamed(name, named);
  // The model completes the name by itself: what counts is whether the person's words fit another one as well.
  const said = found.length === 1 && d.type === 'facebook_group' ? meant(found[0]!, words, named) : null;
  if (said) found = said.groups;
  if (found.length === 1) return { place: found[0]! };
  const kind = { facebook_page: 'Páginas', facebook_group: 'grupos', telegram_channel: 'canales de Telegram' }[d.type];
  if (found.length > 1) return { place: null, doubt: said?.all ? `Son varios (${found.map((f) => f.name).join(', ')}) y los quiere todos: para publicar en todos usa start_mission.` : `Hay varios: ${found.slice(0, 12).map((f) => f.name).join(', ')}. Pregúntale en cuál, con esos nombres.` };
  return { place: null, doubt: `${wordsOf(name).length ? `No encuentro «${d.name}» entre sus ${kind}` : `No tiene ${kind} en Juanita`}${known.length ? ` (${known.map((k) => k.name).slice(0, 10).join(', ')})` : ''}. ${errors[0] ?? (d.type !== 'facebook_group' ? 'Se conectan en Conexiones.' : 'Si es un grupo suyo, usa start_mission: mira sus grupos y publica. O pídele el enlace.')}` };
}

export const listPhotos: AgentTool = {
  kind: 'read',
  def: { name: 'list_photos', description: 'Fotos que la persona tiene guardadas en Juanita, con su id, para usarlas en una publicación.', inputSchema: obj({}) },
  async execute(ctx) {
    const rows = await prisma.mediaAsset.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: 'desc' }, take: 40 });
    return rows.length ? rows.map((m) => `${m.id}: «${m.name}», ${m.width}×${m.height}, ${m.createdAt.toISOString().slice(0, 10)}`).join('\n') : 'No tiene fotos guardadas.';
  },
};

const input = z.object({
  text: z.string().trim().max(20_000),
  destination: z.object({ type: z.enum(DESTINATION_TYPES), name: z.string().max(150).optional(), url: z.string().max(500).optional() }).optional(),
  intent: z.enum(['draft', 'prepare', 'publish']),
  category: z.enum(CONTENT_CATEGORIES).optional(),
  photos: z.array(z.object({ id: z.string(), caption: z.string().max(1000).optional(), altText: z.string().max(500).optional() })).max(MAX_PHOTOS).optional(),
  publicationId: z.string().optional(),
});

export const preparePublication: AgentTool = {
  kind: 'action',
  def: {
    name: 'prepare_publication',
    description:
      'Prepara UNA publicación para un sitio de Facebook (Página, grupo o perfil) o un canal de Telegram, con su texto y sus fotos, y la enseña a la persona en la conversación. Con intent "draft" se queda en borrador; "prepare" la deja escrita en Facebook si se hace por el navegador; "publish" la publica: sale sola si la persona activó «Facebook automático» (o su permiso de Telegram), y si no, espera su visto bueno. Para lo mismo en varios sitios usa start_mission, que hace una campaña. Para cambiar una que ya existe, pasa su publicationId.',
    inputSchema: obj(
      {
        text: { type: 'string', description: 'Texto completo y final, con sus párrafos y emojis' },
        destination: obj({ type: { type: 'string', enum: [...DESTINATION_TYPES] }, name: { type: 'string', description: 'Nombre de la Página, del grupo o del canal, como lo dijo la persona' }, url: { type: 'string', description: 'Enlace del grupo, si lo dio' } }, ['type']),
        intent: { type: 'string', enum: ['draft', 'prepare', 'publish'] },
        category: { type: 'string', enum: [...CONTENT_CATEGORIES], description: 'promotion = vende u ofrece algo' },
        photos: {
          type: 'array',
          description: 'En el orden en que deben salir. Si no lo pones, van todas las que la persona acaba de adjuntar.',
          items: obj({ id: { type: 'string' }, caption: { type: 'string', description: 'Pie de foto, solo si lo pidió' }, altText: { type: 'string', description: 'Descripción de lo que se ve, para quien no puede verla' } }, ['id']),
        },
        publicationId: { type: 'string' },
      },
      ['text', 'intent'],
    ),
  },
  async execute(ctx, raw) {
    const p = parse(input, raw);
    const userId = ctx.user.id;
    const intent = atMost(p.intent, ctx.personWords);
    const { place, doubt } = p.destination ? await findPlace(userId, ctx.personWords, p.destination) : { place: undefined, doubt: undefined };
    const media = p.photos?.length ? p.photos : undefined;

    let pub;
    if (p.publicationId) {
      pub = await updatePublication(userId, p.publicationId, { text: p.text, ...(place ? { destination: place } : {}), ...(p.category ? { category: p.category } : {}), ...(media ? { media } : {}) });
    } else {
      const wanted = { text: p.text, destination: place, category: p.category, conversationId: ctx.conversationId, media: media ?? ctx.photos.map((id) => ({ id })) };
      // A model that calls twice for the same thing gets the one that is already there.
      const same = ctx.conversationId && (await prisma.publication.findFirst({ where: { userId, conversationId: ctx.conversationId, text: p.text, destinationType: place?.type ?? null, createdAt: { gt: new Date(Date.now() - 15 * 60_000) }, status: { notIn: ['published', 'failed'] } } }));
      pub = same ? await getPublication(userId, same.id) : await createPublication(userId, wanted, 'agent');
    }

    const order = Boolean(await facebookRule(userId));
    const photos = pub.media.length ? ` con ${pub.media.length} foto(s)` : ' sin fotos';
    const saved = `Preparada${photos} (publicationId ${pub.id}). La persona la ve en la conversación y puede cambiarla.`;
    const d = destinationOf(pub);
    if (!d) return `${saved} Falta elegir dónde publicarla. ${doubt ?? 'Pregúntale en qué sitio.'}`;
    const check = await checkDestination(userId, d);
    const how = `Destino: ${d.name ?? d.url}. ${check.reason}`;
    if (intent === 'draft') return `${saved} Es un BORRADOR: no se ha publicado nada. ${how}${p.intent === 'draft' ? '' : ' No has publicado ni preparado nada en Facebook porque la persona no lo ha pedido con sus palabras: ella decide con los botones de la tarjeta.'}`;
    try {
      if (intent === 'prepare') {
        if (check.way !== 'browser' || !check.ready) return `${saved} NO se ha publicado. ${how} Dile que la revise y pulse «Publicar ahora» en la tarjeta.`;
        await prepareInBrowser(userId, pub.id);
        return `${saved} Ahora mismo se está escribiendo en Facebook, en su navegador${photos}. NO se publica: el último botón lo pulsa la persona allí, o «Publicar ahora» aquí. ${how}`;
      }
      const r = await proposePublication(userId, pub.id, { runId: ctx.runId, words: ctx.order });
      if (!r.approval) return `${saved} NO se ha publicado. ${how}`;
      if (r.publication.status === 'published') return `Publicada en ${d.name}, con una autorización que la persona dio de antemano. ${r.publication.postUrl ?? ''}`;
      if (['ready_to_publish', 'publishing'].includes(r.publication.status)) return `${saved} La persona ya dio permiso con «Facebook automático»: sale sola en ${d.name ?? 'Facebook'}, desde su navegador, y no tiene que pulsar nada. Todavía NO está publicada; el resultado llegará a esta conversación. ${check.ready ? '' : check.reason}`;
      if (r.publication.status === 'waiting_approval') return `${saved} ${order && r.approval.why ? `No sale sola: ${r.approval.why} ` : ''}Espera su visto bueno: dile que la revise y pulse «Publicar ahora» en la tarjeta. NO está publicada todavía. ${how}`;
      return `${saved} No se ha publicado: ${r.publication.error ?? r.publication.status}`;
    } catch (err) {
      return `${saved} NO se ha publicado. ${errorMessage(err)}`;
    }
  },
};
