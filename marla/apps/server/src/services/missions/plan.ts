import { z } from 'zod';
import type { Mission } from '../../generated/prisma/client.ts';
import { MISSION_OVER, SITE_LEVELS, STEP_KINDS, type SiteLevel, type StepKind } from '@marla/shared';
import { prisma } from '../../db.ts';
import { askJson } from '../../ai/complete.ts';
import { permissionsOf } from '../../connectors/base.ts';
import { list, shape, str } from '../ads.ts';
import { levelAllows, noAutomation, siteOf } from '../sites.ts';

/* Turns what the person asked for into a list of steps taken from a closed catalogue.
 * The model proposes; the rules below decide what is possible, how far each step goes and what is not. */

export const GATHER_SOURCES = ['tasks', 'groups', 'group_posts', 'ads', 'documents', 'connectors', 'approvals', 'notifications', 'schedules', 'missions'] as const;
export type GatherSource = (typeof GATHER_SOURCES)[number];
export const SAVE_AS = ['draft', 'tasks', 'groups'] as const;

export interface StepInput {
  instructions?: string;
  sources?: GatherSource[];
  connectorId?: string;
  url?: string;
  site?: string;
  topics?: string[];
  place?: string;
  saveAs?: (typeof SAVE_AS)[number];
  /** By hand: whether what the person sees there is needed for the next steps. */
  capture?: boolean;
}
export interface PlannedStep {
  kind: StepKind;
  title: string;
  level: SiteLevel | 'manual';
  input: StepInput;
}
export interface Unsupported {
  what: string;
  why: string;
  instead: string;
}
export interface Plan {
  title: string;
  understanding: string;
  steps: PlannedStep[];
  unsupported: Unsupported[];
}

export const MAX_STEPS = 10;

const word = z.string().trim().catch('');
const answer = z.object({
  title: z.string().trim().min(1),
  understanding: z.string().trim().min(1),
  steps: z
    .array(
      z.object({
        kind: z.string(),
        title: word,
        instructions: word,
        url: word,
        level: word,
        sources: z.array(z.string()).catch([]),
        connector: word,
        topics: z.array(z.string()).catch([]),
        place: word,
        save_as: word,
      }),
    )
    .min(1),
  unsupported: z.array(z.object({ what: z.string(), why: word, instead: word })).catch([]),
});
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
const ANSWER = shape({
  title: str,
  understanding: str,
  steps: list(shape({ kind: oneOf(STEP_KINDS), title: str, instructions: str, url: str, level: oneOf(['', ...SITE_LEVELS]), sources: list(oneOf(GATHER_SOURCES)), connector: str, topics: list(str), place: str, save_as: oneOf(['', ...SAVE_AS]) })),
  unsupported: list(shape({ what: str, why: str, instead: str })),
});

const step = (s: Partial<Record<'kind' | 'title' | 'instructions' | 'url' | 'level' | 'connector' | 'place' | 'save_as', string>> & { sources?: string[]; topics?: string[] }) => ({
  kind: '', title: '', instructions: '', url: '', level: '', sources: [], connector: '', topics: [], place: '', save_as: '', ...s,
});

const SYSTEM = `Eres la planificadora de Juanita, una asistente personal. Conviertes un encargo en un plan corto de pasos (de 2 a 7). No haces el trabajo: solo el plan.

Tipos de paso, y no hay otros:
- gather: reunir datos que Juanita ya tiene. sources: tasks (tareas), groups (grupos de Facebook guardados), group_posts (publicaciones de grupos guardadas), ads (anuncios), documents, connectors, approvals (aprobaciones pendientes), notifications, schedules, missions (encargos).
- check: revisar un servicio conectado. connector: su código (c1, c2…).
- browse: Juanita trabaja en UNA web con el navegador. url: dirección completa con https://. level: read (solo leer), prepare (rellenar un formulario sin enviarlo) o execute (pulsar botones; cada uno pide aprobación). instructions: qué buscar o hacer allí.
- by_hand: algo que hace la persona. url: qué abrir. instructions: qué hacer allí, en segunda persona.
- compare_groups: comparar grupos de Facebook encontrados en pasos anteriores con los que la persona ya tiene. topics: temas. place: lugar.
- think: analizar, comparar, clasificar, resumir o redactar con los datos de los pasos anteriores. instructions: qué escribir.
- save: guardar el resultado del paso anterior en Juanita. save_as: draft (borrador), tasks (tareas) o groups (lista de grupos para unirse).
- publish_page: publicar en una Página de Facebook conectada el texto del paso anterior. connector: su código. Siempre pide aprobación.

Reglas:
- Facebook, Instagram, WhatsApp y Revolico: nunca browse. Usa by_hand y pide lo que la persona vea allí.
- En los grupos de Facebook, leer, comentar y unirse lo hace la persona. Publicar en un grupo o en el perfil no es un paso de un encargo: ponlo en unsupported y en instead di que se hace en «Publicaciones», con sus fotos y su visto bueno. Las Páginas son otra cosa.
- No inventes direcciones: usa solo webs que la persona nombre, sitios autorizados o servicios muy conocidos.
- Si falta algo o no se puede hacer, dilo en unsupported con el motivo y qué se puede hacer en su lugar.
- Antes de think o save tiene que haber un paso que traiga datos, salvo que el encargo ya los traiga.
- Los campos que no uses van vacíos. Escribe en el idioma del encargo.

Ejemplo 1. Encargo: «Busca grupos de Facebook de compraventa en Holguín, mira en cuáles no estoy y hazme una lista para unirme».
${JSON.stringify({
  title: 'Grupos de compraventa en Holguín',
  understanding: 'Quieres encontrar grupos de compraventa de Holguín en los que todavía no estás y tener una lista ordenada para unirte.',
  steps: [
    step({ kind: 'by_hand', title: 'Buscar los grupos en Facebook', url: 'https://www.facebook.com/search/groups/?q=compraventa%20Holgu%C3%ADn', instructions: 'Abre la búsqueda. Cuando veas los grupos, pulsa «Leer lo que veo» en el panel de Juanita.' }),
    step({ kind: 'compare_groups', title: 'Comparar con los grupos que ya tienes', topics: ['compraventa', 'ventas', 'anuncios'], place: 'Holguín' }),
    step({ kind: 'save', title: 'Guardar la lista para unirte', save_as: 'groups' }),
  ],
  unsupported: [{ what: 'Unirme sola a los grupos', why: 'Facebook no permite que un programa se una por ti.', instead: 'Te dejo la lista con enlaces: abres cada grupo y pulsas Unirte.' }],
})}

Ejemplo 2. Encargo: «Mira en tiendaejemplo.com qué lavadoras hay y cuánto cuestan, y hazme un resumen».
${JSON.stringify({
  title: 'Lavadoras en tiendaejemplo.com',
  understanding: 'Quieres saber qué lavadoras vende tiendaejemplo.com y a qué precio.',
  steps: [
    step({ kind: 'browse', title: 'Buscar las lavadoras', url: 'https://tiendaejemplo.com/', level: 'read', instructions: 'Encuentra las lavadoras a la venta. Apunta modelo, precio y enlace de cada una.' }),
    step({ kind: 'think', title: 'Resumir y comparar', instructions: 'Resume las lavadoras encontradas, de la más barata a la más cara, con su precio y enlace.' }),
  ],
  unsupported: [],
})}`;

/** What Juanita has at hand, so that the plan only counts on things that exist. */
async function surroundings(userId: string) {
  const [connectors, sites, groups, devices] = await Promise.all([
    prisma.connectorAccount.findMany({ where: { userId, status: { in: ['connected', 'demo', 'error'] } }, orderBy: { createdAt: 'asc' } }),
    prisma.sitePermission.findMany({ where: { userId } }),
    prisma.facebookGroup.groupBy({ by: ['membership'], where: { userId }, _count: true }),
    prisma.browserDevice.count({ where: { userId, revokedAt: null } }),
  ]);
  const usable = connectors.filter((c) => permissionsOf(c).read && permissionsOf(c).ai);
  return {
    usable,
    text: [
      `Servicios conectados: ${usable.map((c, i) => `c${i + 1} = ${c.label} (${c.type}${permissionsOf(c).action ? ', admite acciones' : ''})`).join('; ') || 'ninguno'}`,
      `Webs autorizadas para browse: ${sites.map((s) => `${s.site} (${s.level})`).join(', ') || 'ninguna todavía; se puede pedir permiso para una'}`,
      `Grupos de Facebook guardados: ${groups.map((g) => `${g._count} ${g.membership === 'member' ? 'donde ya está' : 'por unirse'}`).join(', ') || 'ninguno'}`,
      `Navegador con la extensión: ${devices ? 'sí' : 'no conectado todavía'}`,
      `Fecha: ${new Date().toISOString().slice(0, 10)}`,
    ].join('\n'),
  };
}

export async function makePlan(m: Pick<Mission, 'id' | 'userId' | 'goal'>): Promise<Plan> {
  const { usable, text } = await surroundings(m.userId);
  const raw = await askJson(m.userId, answer, ANSWER, SYSTEM, `${text}\n\nEncargo:\n${m.goal}`, 'plan de un encargo', m.id);
  return settlePlan(raw, usable.map((c) => ({ id: c.id, type: c.type, label: c.label, action: permissionsOf(c).action })));
}

type Raw = z.infer<typeof answer>;
type Usable = { id: string; type: string; label: string; action: boolean };

/** Keeps what can be done, turns into manual what a site does not allow, and says what is left out. */
export function settlePlan(raw: Raw, connectors: Usable[]): Plan {
  const steps: PlannedStep[] = [];
  const unsupported: Unsupported[] = raw.unsupported.slice(0, 6).map((u) => ({ what: u.what.slice(0, 200), why: u.why.slice(0, 400), instead: u.instead.slice(0, 400) }));
  const leaveOut = (what: string, why: string, instead: string) => {
    if (!unsupported.some((u) => u.what === what)) unsupported.push({ what, why, instead });
  };
  const connectorOf = (code: string) => connectors[Number(/^c(\d+)$/.exec(code)?.[1]) - 1] ?? connectors.find((c) => c.label === code);

  for (const s of raw.steps.slice(0, MAX_STEPS)) {
    const title = (s.title || s.instructions || 'Paso').slice(0, 150);
    const instructions = s.instructions.slice(0, 1500);
    const add = (kind: StepKind, level: PlannedStep['level'], input: StepInput) => steps.push({ kind, title, level, input });
    switch (s.kind) {
      case 'gather': {
        const sources = GATHER_SOURCES.filter((g) => s.sources.includes(g));
        if (sources.length) add('gather', 'read', { sources });
        break;
      }
      case 'check':
      case 'publish_page': {
        const c = connectorOf(s.connector);
        if (!c) leaveOut(title, 'Ese servicio no está conectado con Juanita.', 'Conéctalo en Aplicaciones conectadas y repite el encargo.');
        else if (s.kind === 'check') add('check', 'read', { connectorId: c.id });
        else if (c.type !== 'facebook_pages') leaveOut(title, `${c.label} no es una Página de Facebook.`, 'Juanita te deja el texto preparado para que lo publiques tú.');
        else if (!c.action) leaveOut(title, `${c.label} no tiene activado el permiso de acciones.`, 'Actívalo en Aplicaciones conectadas.');
        else add('publish_page', 'execute', { connectorId: c.id });
        break;
      }
      case 'browse': {
        const url = /^https?:\/\//i.test(s.url) ? s.url : `https://${s.url}`;
        const site = siteOf(url);
        const no = site && noAutomation(site);
        if (!site) leaveOut(title, 'No tengo la dirección de la web.', 'Repite el encargo con la dirección, por ejemplo tienda.com.');
        else if (no) {
          leaveOut(`Trabajar sola en ${site}`, no.reason, no.byHand);
          add('by_hand', 'manual', { url, site, instructions: instructions || title, capture: true });
        } else add('browse', levelAllows(s.level, 'read') ? (s.level as SiteLevel) : 'read', { url, site, instructions: instructions || title });
        break;
      }
      case 'by_hand': {
        const url = /^https:\/\//i.test(s.url) && URL.canParse(s.url) ? s.url : undefined;
        add('by_hand', 'manual', { url, site: (url && siteOf(url)) || undefined, instructions: instructions || title, capture: true });
        break;
      }
      case 'compare_groups':
        add('compare_groups', 'read', { topics: s.topics.map((t) => t.trim()).filter(Boolean).slice(0, 12), place: s.place.slice(0, 80) });
        break;
      case 'think':
        add('think', 'read', { instructions: instructions || title });
        break;
      case 'save':
        if ((SAVE_AS as readonly string[]).includes(s.save_as)) add('save', 'prepare', { saveAs: s.save_as as StepInput['saveAs'] });
        break;
    }
  }
  // Something done by hand at the very end brings nothing for later: the person only says that it is done.
  const last = steps.at(-1);
  if (last?.kind === 'by_hand') last.input.capture = false;
  // Data without anybody to read it is not an answer.
  if (last && ['gather', 'check'].includes(last.kind)) steps.push({ kind: 'think', title: 'Resumir lo encontrado', level: 'read', input: { instructions: 'Responde al encargo con los datos reunidos.' } });
  return { title: raw.title.slice(0, 120), understanding: raw.understanding.slice(0, 600), steps, unsupported };
}

/** Replaces the steps of a mission that has not started. */
export async function savePlan(missionId: string, plan: Plan) {
  await prisma.$transaction([
    prisma.missionStep.deleteMany({ where: { missionId } }),
    prisma.mission.update({
      where: { id: missionId, status: { notIn: [...MISSION_OVER, 'paused'] } },
      data: {
        title: plan.title,
        understanding: plan.understanding,
        unsupported: plan.unsupported as object[],
        steps: { create: plan.steps.map((s, position) => ({ position, kind: s.kind, title: s.title, level: s.level, input: s.input as object })) },
      },
    }),
  ]);
}
