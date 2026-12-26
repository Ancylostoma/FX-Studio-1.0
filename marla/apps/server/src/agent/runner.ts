import type { AgentRun, MediaAsset, Message } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { prisma, Prisma } from '../db.ts';
import { resolveProvider } from '../ai/router.ts';
import { BudgetError } from '../services/budget.ts';
import type { AiProvider, NeutralMessage, ToolCall } from '../ai/types.ts';
import { errorMessage } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { recordActivity } from '../services/audit.ts';
import { conversationApprovals } from '../services/approvals.ts';
import { publishEvent } from '../services/events.ts';
import { autoLine } from '../services/facebookAuto.ts';
import { answerWhich, WHICH } from '../services/missions/choose.ts';
import { wordsOfOrder } from '../services/given.ts';
import { imagesForAi, ownMedia } from '../services/media.ts';
import { BASE_SYSTEM, SPECIALISTS, contextBlock } from './prompts.ts';
import type { AgentTool, ToolContext } from './toolKit.ts';
import { buildTools } from './tools.ts';

export interface RunAgentInput {
  userId: string;
  input: string;
  trigger: 'chat' | 'schedule' | 'manual' | 'delegation';
  conversationId?: string | null;
  runId?: string;
  scheduleId?: string | null;
  specialist?: string;
  parentRunId?: string;
  depth?: number;
  /** Photos and documents that the person sends with this message. */
  mediaIds?: string[];
  documentIds?: string[];
  /** What the person themselves asked for. A specialist gets its task from the model, and this from the person. */
  personWords?: string;
  order?: string;
}

export interface RunAgentResult {
  run: AgentRun;
  output: string;
  /** It stopped because the month's AI budget has no room left. */
  outOfBudget?: boolean;
}

const PURPOSE = { chat: 'conversación', schedule: 'revisión programada', manual: 'tarea', delegation: 'especialista' } as const;

const HISTORY_LIMIT = 40;

type WithFiles = Message & { media?: { asset: MediaAsset }[] };

/** The model reads which files came with a message and how to name them. The pictures themselves go apart. */
function withFiles(content: string, photos: MediaAsset[], documents: { id: string; name: string }[]): string {
  const lines = [
    ...photos.map((p) => `- foto ${p.id}: «${p.name}», ${p.width}×${p.height}`),
    ...documents.map((d) => `- documento ${d.id}: «${d.name}» (léelo con read_document)`),
  ];
  return lines.length ? `${content}${content ? '\n\n' : ''}[Archivos que adjunta la persona]\n${lines.join('\n')}` : content;
}

export function toNeutral(m: WithFiles, documents: { id: string; name: string }[] = []): NeutralMessage {
  return {
    role: m.role as NeutralMessage['role'],
    content: withFiles(m.content, m.media?.map((x) => x.asset) ?? [], documents.filter((d) => m.documentIds.includes(d.id))),
    toolCalls: (m.toolCalls as ToolCall[] | null) ?? undefined,
    toolCallId: m.toolCallId ?? undefined,
    toolName: m.toolName ?? undefined,
    providerPayload: m.providerPayload ?? undefined,
    providerKind: m.providerKind ?? undefined,
  };
}

/** Drops leading tool/assistant messages so history never starts with an orphan tool result. */
export function trimHistory(messages: NeutralMessage[]): NeutralMessage[] {
  const firstUser = messages.findIndex((m) => m.role === 'user');
  return firstUser <= 0 ? messages : messages.slice(firstUser);
}

/** True when the emergency STOP is active or the run was cancelled/paused by the user. */
async function isStopped(userId: string, runId: string): Promise<boolean> {
  const [u, r] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { automationStopped: true } }),
    prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true } }),
  ]);
  return Boolean(u?.automationStopped) || r?.status === 'paused';
}

export async function createPendingRun(input: Omit<RunAgentInput, 'runId'>) {
  return prisma.agentRun.create({
    data: {
      userId: input.userId,
      conversationId: input.conversationId ?? null,
      trigger: input.trigger,
      scheduleId: input.scheduleId ?? null,
      specialist: input.specialist ?? null,
      parentRunId: input.parentRunId ?? null,
      status: 'pending',
      input: input.input,
    },
  });
}

/**
 * Agent loop (manual tool-use loop so every call goes through Juanita's permission policy).
 * Read/internal/draft tools execute directly; action tools only create approval requests.
 */
export async function runAgent(input: RunAgentInput, providerOverride?: AiProvider): Promise<RunAgentResult> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: input.userId } });
  const depth = input.depth ?? 0;
  let run = input.runId
    ? await prisma.agentRun.findUniqueOrThrow({ where: { id: input.runId } })
    : await createPendingRun(input);

  const setStatus = async (status: string, extra: Prisma.AgentRunUpdateInput = {}) => {
    run = await prisma.agentRun.update({ where: { id: run.id }, data: { status, ...extra } });
    await publishEvent(user.id, { type: 'run', runId: run.id, status: status as never, conversationId: run.conversationId });
  };

  // Emergency STOP halts every kind of agent work (chat included) until the user resumes.
  if (user.automationStopped) {
    const msg = 'La parada de emergencia está activa. Reanuda las automatizaciones en Ajustes y seguridad para que pueda trabajar.';
    await setStatus('paused', { error: 'Parada de emergencia activa', finishedAt: new Date() });
    if (run.conversationId) {
      await persistMessage(run.conversationId, run.id, { role: 'user', content: input.input }, { media: (await ownMedia(user.id, input.mediaIds ?? [])).map((m) => m.id), documents: input.documentIds });
      await persistMessage(run.conversationId, run.id, { role: 'assistant', content: msg });
    }
    return { run, output: msg };
  }

  // "En el de latinoamerica", right after Juanita asked in which group: it is the answer, and there is nothing to think.
  if (input.trigger === 'chat' && run.conversationId && !input.mediaIds?.length && !input.documentIds?.length) {
    const asked = await prisma.message.findFirst({ where: { conversationId: run.conversationId, role: { in: ['user', 'assistant'] }, content: { not: '' } }, orderBy: { createdAt: 'desc' } });
    const answer = asked?.role === 'assistant' && asked.content.includes(WHICH) ? await answerWhich(user.id, input.input, { conversationId: run.conversationId }) : null;
    if (answer) {
      const msg = `Voy a ello: lo publico en ${answer.picked.map((o) => o.name).join(', ')}. Te digo aquí cómo queda.`;
      await persistMessage(run.conversationId, run.id, { role: 'user', content: input.input });
      await persistMessage(run.conversationId, run.id, { role: 'assistant', content: msg });
      await setStatus('completed', { output: msg, startedAt: new Date(), finishedAt: new Date() });
      return { run, output: msg };
    }
  }

  let provider: AiProvider;
  let providerConfigId: string | null = null;
  try {
    if (providerOverride) provider = providerOverride;
    else {
      const resolved = await resolveProvider({ userId: user.id, purpose: PURPOSE[input.trigger], runId: run.id, scheduleId: input.scheduleId }, 'standard');
      provider = resolved.provider;
      providerConfigId = resolved.config.id;
    }
  } catch (err) {
    const msg = errorMessage(err);
    await setStatus('failed', { error: msg, finishedAt: new Date() });
    if (run.conversationId) await persistMessage(run.conversationId, run.id, { role: 'assistant', content: `⚠️ ${msg}` });
    return { run, output: msg };
  }

  await setStatus('running', { startedAt: new Date(), providerConfigId });
  await recordActivity({ userId: user.id, runId: run.id, type: 'agent.start', summary: `Agente trabajando (${input.trigger}): ${input.input.slice(0, 140)}`, details: { model: provider.model, provider: provider.kind } });

  // ---- Build context ----
  const specialist = input.specialist ? SPECIALISTS[input.specialist] : undefined;
  const memories = await prisma.memory.findMany({ where: { userId: user.id }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }], take: 25 });
  const waiting = run.conversationId ? await conversationApprovals(user.id, run.conversationId, ['pending']) : [];
  const system = BASE_SYSTEM + (specialist ? `\n\nRol especializado: ${specialist.prompt}` : '');
  const context = contextBlock({ now: new Date(), timezone: user.timezone, userName: user.name, memories: memories.map((m) => m.content), locale: user.locale, pendingApprovals: waiting.map((a) => a.title), facebook: await autoLine(user.id) });

  const allTools = await buildTools(user, specialist ? { only: specialist.tools } : {});
  const tools = depth > 0 ? allTools.filter((t) => t.def.name !== 'delegate_to_specialist') : allTools;
  const byName = new Map<string, AgentTool>(tools.map((t) => [t.def.name, t]));

  let messages: NeutralMessage[] = [];
  let photos: MediaAsset[] = [];
  let personWords = input.personWords ?? input.input;
  if (run.conversationId) {
    const history = await prisma.message.findMany({
      where: { conversationId: run.conversationId },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
      include: { media: { orderBy: { position: 'asc' }, include: { asset: true } } },
    });
    history.reverse();
    if (input.trigger === 'chat') personWords = await wordsOfOrder(run.conversationId, history, input.input);
    photos = history.findLast((m) => m.media.length)?.media.map((x) => x.asset) ?? [];
    const documents = await prisma.document.findMany({ where: { userId: user.id, id: { in: history.flatMap((m) => m.documentIds) } }, select: { id: true, name: true } });
    const neutral = history.map((m) => toNeutral(m, documents));
    // The last photos go on being seen while they are talked about, unless new ones come now.
    if (photos.length && !input.mediaIds?.length) neutral[history.findLastIndex((m) => m.media.length)]!.images = await imagesForAi(photos.map((p) => p.id));
    messages = trimHistory(neutral);
  }
  const sent = await ownMedia(user.id, input.mediaIds ?? []);
  if (sent.length) photos = sent;
  const documents = await prisma.document.findMany({ where: { userId: user.id, id: { in: input.documentIds ?? [] } }, select: { id: true, name: true } });
  messages.push({ role: 'user', content: withFiles(input.input, sent, documents), images: sent.length ? await imagesForAi(sent.map((p) => p.id)) : undefined });
  if (run.conversationId) await persistMessage(run.conversationId, run.id, { role: 'user', content: input.input }, { media: sent.map((p) => p.id), documents: documents.map((d) => d.id) });

  const ctx: ToolContext = {
    user,
    runId: run.id,
    conversationId: run.conversationId,
    depth,
    personWords,
    order: input.order ?? (input.trigger === 'chat' ? personWords : ''),
    photos: photos.map((p) => p.id),
    delegate: async (spec, task) => {
      const sub = await runAgent({ userId: user.id, input: task, trigger: 'delegation', specialist: spec, parentRunId: run.id, depth: depth + 1, personWords: ctx.personWords, order: ctx.order }, providerOverride);
      return sub.output || '(el especialista no devolvió texto)';
    },
  };

  let finalText = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let iterations = 0;
  try {
    while (iterations < config.AGENT_MAX_ITERATIONS) {
      if (await isStopped(user.id, run.id)) {
        await setStatus('paused', { error: run.error ?? 'Detenido por la parada de emergencia o cancelado', finishedAt: new Date() });
        await recordActivity({ userId: user.id, runId: run.id, type: 'agent.stopped', summary: 'Ejecución detenida por la parada de emergencia' });
        return { run, output: finalText };
      }
      iterations++;
      const res = await provider.chat({ system, context, messages, tools: tools.map((t) => t.def) });
      inputTokens += res.usage.inputTokens + (res.usage.cacheReadTokens ?? 0) + (res.usage.cacheWriteTokens ?? 0);
      outputTokens += res.usage.outputTokens;

      const assistant: NeutralMessage = {
        role: 'assistant',
        content: res.text,
        toolCalls: res.toolCalls.length ? res.toolCalls : undefined,
        providerPayload: res.providerPayload,
        providerKind: res.providerPayload ? provider.kind : undefined,
      };
      messages.push(assistant);
      if (run.conversationId) await persistMessage(run.conversationId, run.id, assistant);
      if (res.text) finalText = res.text;

      if (res.stopReason === 'refusal') {
        finalText = res.text || 'El modelo rechazó esta solicitud por sus políticas de seguridad. Reformula la petición o usa otro modelo.';
        if (run.conversationId && !res.text) await persistMessage(run.conversationId, run.id, { role: 'assistant', content: finalText });
        await recordActivity({ userId: user.id, runId: run.id, type: 'agent.refusal', summary: `El modelo rechazó la solicitud${res.refusalCategory ? ` (${res.refusalCategory})` : ''}` });
        break;
      }
      if (!res.toolCalls.length) {
        if (!res.text) {
          finalText = res.stopReason === 'max_tokens' ? 'La respuesta era demasiado larga y se cortó. Pídeme una parte más pequeña.' : 'El modelo no devolvió ninguna respuesta. Vuelve a intentarlo.';
          if (run.conversationId) await persistMessage(run.conversationId, run.id, { role: 'assistant', content: finalText });
        }
        break;
      }

      // Execute tool calls; results are returned together in the next request.
      for (const call of res.toolCalls) {
        const toolMsg = await executeToolCall(ctx, byName, call);
        messages.push(toolMsg);
        if (run.conversationId) await persistMessage(run.conversationId, run.id, toolMsg);
      }
    }

    if (iterations >= config.AGENT_MAX_ITERATIONS && !finalText) {
      finalText = 'Alcancé el límite de pasos para esta tarea. Puedes pedirme que continúe.';
      if (run.conversationId) await persistMessage(run.conversationId, run.id, { role: 'assistant', content: finalText });
    }

    // A cancel/STOP that arrived during the last model call wins over completion.
    if ((await prisma.agentRun.findUnique({ where: { id: run.id }, select: { status: true } }))?.status === 'paused') {
      return { run: await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } }), output: finalText };
    }
    const pendingApprovals = await prisma.approval.count({ where: { runId: run.id, status: 'pending' } });
    await setStatus(pendingApprovals ? 'awaiting_approval' : 'completed', {
      output: finalText,
      iterations,
      inputTokens,
      outputTokens,
      finishedAt: pendingApprovals ? null : new Date(),
    });
    await recordActivity({
      userId: user.id,
      runId: run.id,
      type: 'agent.finish',
      summary: pendingApprovals ? `Terminado; ${pendingApprovals} acción(es) esperan tu aprobación` : 'Agente terminó la tarea',
      details: { iterations, inputTokens, outputTokens },
    });
    return { run, output: finalText };
  } catch (err) {
    const msg = redactString(errorMessage(err));
    await setStatus('failed', { error: msg, iterations, inputTokens, outputTokens, finishedAt: new Date() });
    await recordActivity({ userId: user.id, runId: run.id, type: 'error', summary: `Error del agente: ${msg.slice(0, 200)}` });
    if (run.conversationId) await persistMessage(run.conversationId, run.id, { role: 'assistant', content: `⚠️ No pude completar la tarea: ${msg}` });
    return { run, output: msg, outOfBudget: err instanceof BudgetError };
  }
}

async function executeToolCall(ctx: ToolContext, byName: Map<string, AgentTool>, call: ToolCall): Promise<NeutralMessage> {
  const tool = byName.get(call.name);
  const base = { role: 'tool' as const, toolCallId: call.id, toolName: call.name };
  if (!tool) {
    return { ...base, content: `Herramienta desconocida o no permitida: ${call.name}`, isError: true };
  }
  await recordActivity({
    userId: ctx.user.id,
    runId: ctx.runId,
    type: 'tool.call',
    summary: `Usando ${call.name}${tool.kind === 'action' ? ' (requiere aprobación)' : ''}`,
    connector: tool.connector ?? null,
    requiresApproval: tool.kind === 'action',
    dataAccessed: tool.kind === 'read' ? call.name : null,
    details: { input: call.input, kind: tool.kind },
  });
  try {
    const out = await tool.execute(ctx, call.input);
    await recordActivity({ userId: ctx.user.id, runId: ctx.runId, type: 'tool.result', summary: `${call.name}: ${out.slice(0, 160)}`, connector: tool.connector ?? null });
    return { ...base, content: out };
  } catch (err) {
    const msg = redactString(errorMessage(err));
    await recordActivity({ userId: ctx.user.id, runId: ctx.runId, type: 'tool.error', summary: `${call.name} falló: ${msg.slice(0, 160)}`, connector: tool.connector ?? null });
    return { ...base, content: `Error: ${msg}`, isError: true };
  }
}

async function persistMessage(conversationId: string, runId: string, m: NeutralMessage, files: { media?: string[]; documents?: string[] } = {}) {
  const row = await prisma.message.create({
    data: {
      conversationId,
      runId,
      role: m.role,
      content: m.content,
      toolCalls: m.toolCalls ? (m.toolCalls as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      toolCallId: m.toolCallId ?? null,
      toolName: m.toolName ?? null,
      providerPayload: m.providerPayload ? (m.providerPayload as Prisma.InputJsonValue) : Prisma.JsonNull,
      providerKind: m.providerKind ?? null,
      documentIds: files.documents ?? [],
      media: { create: (files.media ?? []).map((assetId, position) => ({ assetId, position })) },
    },
  });
  await prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { userId: true } });
  if (conv) await publishEvent(conv.userId, { type: 'message', conversationId, messageId: row.id });
  return row;
}
