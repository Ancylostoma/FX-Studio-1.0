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
}

/** Canva ids have no spaces and mix capitals or digits; a description is not an id. */
const CANVA_ID = { type: 'string', pattern: '^(?=.*[A-Z0-9])[A-Za-z0-9_-]{8,}$' };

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
      'create-design': { foldInto: 'brief', tighten: { references: { type: 'array', items: CANVA_ID }, brand_kit_id: CANVA_ID } },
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
