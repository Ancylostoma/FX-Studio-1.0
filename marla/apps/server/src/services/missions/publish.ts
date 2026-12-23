import { asObject, prisma } from '../../db.ts';
import { AppError } from '../../lib/errors.ts';
import { groupUrl } from '../communities.ts';
import { isOnline } from '../devices.ts';
import { createPublication, letGo, proposePublication } from '../publications.ts';
import type { StepInput } from './plan.ts';
import type { StepContext, StepOutput, StepResult } from './types.ts';

/* A step that publishes in one of the person's groups or in their profile. The publication is an ordinary one
 * (publications.ts): it has its card, its limits and its checks. The step asks for it once and then waits. */

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const WAIT_MS = 72 * 3600_000;
/** What Facebook puts in the way is the same in the next group: it is not tried again there. */
const BLOCKED = /^Facebook (ha puesto un l[ií]mite|pide)/;

/** The group that was only known by its name, once the person's list has been read. */
async function find(userId: string, name: string) {
  const mine = await prisma.facebookGroup.findMany({ where: { userId, membership: 'member' } });
  const exact = mine.filter((g) => plain(g.name) === plain(name));
  const like = exact.length ? exact : mine.filter((g) => plain(g.name).includes(plain(name)) || plain(name).includes(plain(g.name)));
  if (like.length === 1) return like[0]!;
  return like.length ? `Tienes varios grupos que se llaman parecido: ${like.slice(0, 5).map((g) => g.name).join(', ')}. Dime cuál.` : `No veo «${name}» entre tus grupos de Facebook. Pégame su enlace.`;
}

export async function publishFacebook(ctx: StepContext): Promise<StepResult> {
  const { mission: m, step } = ctx;
  const to = asObject<StepInput>(step.input).to!;
  const asked = asObject<{ asked?: boolean }>(step.state).asked;

  let p = await prisma.publication.findFirst({ where: { stepId: step.id, userId: m.userId }, orderBy: { createdAt: 'desc' } });
  if (!p) {
    const written = m.steps.filter((s) => s.position < step.position && s.kind === 'think' && s.output).at(-1);
    const text = (written?.output as unknown as StepOutput | undefined)?.text;
    if (!text) return { is: 'failed', error: 'No hay ningún texto preparado para publicar.' };
    let place = to;
    if (to.type === 'facebook_group' && !to.url) {
      const g = await find(m.userId, to.name!);
      if (typeof g === 'string') return { is: 'failed', error: g };
      place = { type: to.type, id: g.id, name: g.name, url: groupUrl(g.url) ?? g.url };
    }
    // The group may have been deleted from the list since the plan was made: its address is enough.
    if (place.id && !(await prisma.facebookGroup.count({ where: { id: place.id, userId: m.userId } }))) place = { ...place, id: undefined };
    p = await createPublication(m.userId, { text, destination: place, media: m.photos.map((id) => ({ id })), conversationId: m.conversationId }, 'agent', { missionId: m.id, stepId: step.id });
  }
  const where = p.destinationName ?? 'Facebook';

  const resting = ['draft_created', 'media_ready', 'failed'].includes(p.status);
  if (resting && !asked) {
    const blocked = await prisma.publication.findFirst({ where: { missionId: m.id, status: 'failed', id: { not: p.id }, updatedAt: { gt: m.startedAt ?? m.createdAt } }, orderBy: { updatedAt: 'desc' } });
    if (blocked?.error && BLOCKED.test(blocked.error)) return { is: 'failed', error: `No lo intenté en ${where}: ${blocked.error}` };
    try {
      const r = await proposePublication(m.userId, p.id, { words: m.words, why: `Es parte de «${m.title}».` });
      if (!r.approval) return { is: 'failed', error: r.check.reason };
    } catch (err) {
      // Already out, too many for today, everything stopped… None of it changes by trying again in a while.
      if (err instanceof AppError && err.statusCode < 500) return { is: 'failed', error: err.message };
      throw err;
    }
    try {
      await ctx.save({ asked: true });
    } catch (err) {
      // They paused or cancelled the mission just while it was being asked for.
      await letGo({ stepId: step.id }, 'El encargo se paró antes de publicar.');
      throw err;
    }
    return { is: 'again' };
  }

  const out = (text: string, verified: boolean | null): StepResult => ({ is: 'done', verified, output: { text, items: p.postUrl ? [{ title: `Ver la publicación en ${where}`, url: p.postUrl }] : [] } });
  switch (p.status) {
    case 'published':
      return out(`Publicado en ${where}.${p.verifiedBy === 'screen' ? ' La vi publicada en tu navegador.' : p.verifiedBy === 'api' ? ' Meta la muestra publicada.' : ''}${p.note ? ` ${p.note}` : ''}`, p.verifiedBy !== null);
    case 'partially_completed':
      return p.way === 'browser' ? out(`Enviada a ${where}. Todavía no se ve: la tiene que aprobar un administrador del grupo.`, null) : { is: 'failed', error: p.error ?? 'No salió completa.' };
    case 'user_assistance_required':
      return out(`En ${where} no pude ver si llegó a salir. Míralo allí y dímelo en «Publicaciones».`, false);
    case 'failed':
      return { is: 'failed', error: `No se publicó en ${where}. ${p.error ?? ''}`.trim() };
    case 'waiting_approval': {
      const a = p.approvalId ? await prisma.approval.findUnique({ where: { id: p.approvalId } }) : null;
      if (a?.status === 'expired' || (a?.expiresAt && a.expiresAt < new Date())) return { is: 'failed', error: 'La aprobación caducó sin respuesta.' };
      return { is: 'wait', reason: 'approval', detail: `Publicar en ${where}.${a?.why ? ` ${a.why}` : ''}`, until: a?.expiresAt ?? undefined };
    }
    case 'ready_to_publish':
    case 'publishing':
    case 'destination_checking': {
      const devices = await prisma.browserDevice.findMany({ where: { userId: m.userId, revokedAt: null } });
      if (p.status === 'ready_to_publish' && !devices.some((d) => isOnline(d))) return { is: 'wait', reason: 'browser', detail: `Abre Chrome en tu ordenador para que pueda publicar en ${where}.` };
      return { is: 'wait', reason: 'job', detail: `Publicando en ${where}`, until: new Date(Date.now() + 30_000) };
    }
  }
  // It was asked for and it is a draft again: they said no, they are changing it, or everything was stopped.
  const last = await prisma.approval.findFirst({ where: { stepId: step.id }, orderBy: { createdAt: 'desc' } });
  if (last?.status === 'rejected') return out(`No lo publiqué en ${where} porque lo rechazaste.`, false);
  if (p.updatedAt.getTime() < Date.now() - WAIT_MS) return { is: 'failed', error: 'Nadie dijo si se publicaba.' };
  return { is: 'wait', reason: 'approval', detail: `La publicación para ${where} está en «Publicaciones». Pulsa «Publicar ahora» si todavía la quieres, o cancela el encargo.` };
}
