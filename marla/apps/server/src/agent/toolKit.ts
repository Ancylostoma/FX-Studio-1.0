import { z } from 'zod';
import type { User } from '../generated/prisma/client.ts';
import type { JsonSchema, ToolDef } from '../ai/types.ts';

/**
 * Tool policy:
 *  read      — reads authorized information
 *  internal  — changes data inside Juanita only (tasks, memories, reminders)
 *  draft     — prepares content inside Juanita, never leaves it
 *  action    — external effect: executing the tool only creates an approval request
 */
export type ToolKind = 'read' | 'internal' | 'draft' | 'action';

export interface ToolContext {
  user: User;
  runId: string;
  conversationId: string | null;
  depth: number;
  /** What the person wrote themselves in this turn: how far a publication may go is read from here. */
  personWords: string;
  /** What the person has ordered in the chat, or nothing if this turn did not start with them (a schedule). */
  order: string;
  /** The last photos that they attached. */
  photos: string[];
  delegate?: (specialist: string, task: string) => Promise<string>;
}

export interface AgentTool {
  def: ToolDef;
  kind: ToolKind;
  connector?: string;
  execute(ctx: ToolContext, input: Record<string, unknown>): Promise<string>;
}

export const obj = (properties: Record<string, unknown>, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new Error(`Parámetros inválidos: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return r.data;
}
