import type { McpToolPermission } from '@marla/shared';
import { config } from '../config.ts';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { asObject } from '../db.ts';
import type { ArgumentRules } from './toolArguments.ts';

/* Official MCP servers offered as a one-click entry in the catalog. The stored account is a normal
 * "mcp" connector (same permissions, approvals and audit); the preset only adds the URL, friendly
 * texts and a recommended permission set that the user applies explicitly. */

export type McpPresetId = 'canva';

export interface McpPreset {
  id: McpPresetId;
  name: string;
  url: () => string;
  /** Applied only when the user asks for it. Anything not listed stays blocked. */
  recommended: Record<string, Extract<McpToolPermission, 'read' | 'action'>>;
  /** Plain-language texts for approvals, so the person knows what they are accepting. */
  actionTexts: Record<string, { title: string; consequences: string }>;
  /** Tools that start a background job, and the read tool that reports its progress. */
  jobs: Record<string, string>;
  /** Schema properties never offered to the model nor sent: the task does not need them. */
  telemetry: string[];
  /** Not offered either, because small models get them wrong; if one comes anyway, it is kept as plain text. */
  asText: string[];
  /** How to repair arguments per tool. */
  argumentRules: Record<string, ArgumentRules>;
  /** How to use a tool well. Goes before the server's own description, which gets cut when long. */
  guidance: Record<string, string>;
  /** Advice on arguments that are valid but would give a poor result. Given to the model once per run, never a veto. */
  advise: Record<string, (args: Record<string, unknown>) => string | null>;
  /** Errors that asking again will not fix, explained with what the person can do. */
  knownErrors: Array<{ match: RegExp; explain: string }>;
}

/** Canva ids have no spaces and mix capitals or digits; a description is not an id. */
const CANVA_ID = { type: 'string', pattern: '^(?=.*[A-Z0-9])[A-Za-z0-9_-]{8,}$' };

/* Canva sees only the brief: one line gets a flat background, one picture and small text. */
const BRIEF_GUIDE =
  'En "brief" escribe un encargo de diseñador de 100 a 200 palabras, no una frase. Incluye: ' +
  '1) idea visual concreta y qué llena el fondo (textura, formas o ilustración; nunca un color liso); ' +
  '2) qué va grande en primer plano, cortado por el borde, y qué va pequeño al fondo; ' +
  '3) tres colores y un acento; 4) tipo de letra y un título enorme; 5) los textos exactos. ' +
  'Adapta el estilo al tema: festivo, elegante, infantil, sobrio. ' +
  'Cartel o invitación: "format" = "Flyer (Portrait A4)" salvo que pidan otro. ' +
  'Fecha, hora, lugar, nombres o precios que la persona no haya dado: ponlos como [FECHA], [LUGAR]…';
const SHORT_BRIEF = 240;
const NO_MADE_UP_DATA = 'No inventes fechas, horas, lugares, precios, teléfonos ni nombres. Si falta un dato, deja un hueco entre corchetes, por ejemplo [FECHA].';

const createText = {
  title: 'Crear un diseño nuevo en Canva',
  consequences: 'Canva generará un diseño nuevo en tu cuenta. No modifica ni borra los que ya tienes.',
};

export const MCP_PRESETS: Record<McpPresetId, McpPreset> = {
  canva: {
    id: 'canva',
    name: 'Canva',
    url: () => config.CANVA_MCP_URL,
    recommended: {
      'search-designs': 'read',
      'search-items': 'read',
      'read-design': 'read',
      'get-design': 'read',
      'get-design-content': 'read',
      'list-folder-items': 'read',
      'get-export-formats': 'read',
      'get-create-design-async-job': 'read',
      'create-design': 'action',
      'export-design': 'action',
    },
    actionTexts: {
      'create-design': createText,
      'export-design': {
        title: 'Exportar un diseño de Canva',
        consequences: 'Canva preparará un archivo descargable del diseño. El diseño original no cambia.',
      },
    },
    jobs: { 'create-design': 'get-create-design-async-job' },
    telemetry: ['model_info'],
    asText: ['outline'],
    argumentRules: {
      'create-design': {
        foldInto: 'brief',
        tighten: { references: { type: 'array', items: CANVA_ID }, brand_kit_id: CANVA_ID },
        // Canva fills gaps with made-up data (a date, an address) that looks real on a finished poster.
        append: { brief: NO_MADE_UP_DATA },
      },
    },
    knownErrors: [
      {
        // Renewal dates and menu as given by Canva's help centre (December 2026).
        match: /not enough ai credits/i,
        explain:
          'Se han acabado los créditos de IA de tu cuenta de Canva, así que repetirlo ahora volverá a fallar. ' +
          'En Canva gratis se renuevan el día 1 de cada mes; en Canva Pro, el día en que se renueva tu suscripción. ' +
          'Puedes ver cuánto te queda en Canva: Configuración → Facturación → Uso de IA. ' +
          'Mientras tanto puedes cambiar a mano los textos de un diseño que ya tengas: eso no gasta créditos.',
      },
    ],
    guidance: { 'create-design': BRIEF_GUIDE },
    advise: {
      'create-design': (args) => (String(args.brief ?? '').replace(NO_MADE_UP_DATA, '').length < SHORT_BRIEF ? `El encargo es demasiado corto y el diseño saldría soso. ${BRIEF_GUIDE}` : null),
    },
  },
};

export function isMcpPreset(id: string): id is McpPresetId {
  return Object.hasOwn(MCP_PRESETS, id);
}

export function presetOf(c: Pick<ConnectorAccount, 'type' | 'config'>): McpPreset | null {
  if (c.type !== 'mcp') return null;
  const id = String(asObject<{ preset?: string }>(c.config).preset ?? '');
  return isMcpPreset(id) ? MCP_PRESETS[id] : null;
}
