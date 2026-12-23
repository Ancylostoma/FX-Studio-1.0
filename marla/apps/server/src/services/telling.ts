import { prisma } from '../db.ts';
import { publishEvent } from './events.ts';

/** Writes in the conversation where something was asked for how it went, so that the assistant knows it too. */
export async function tellConversation(userId: string, conversationId: string | null, content: string) {
  if (!conversationId || !(await prisma.conversation.count({ where: { id: conversationId, userId } }))) return;
  const row = await prisma.message.create({ data: { conversationId, role: 'assistant', content } });
  await prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  await publishEvent(userId, { type: 'message', conversationId, messageId: row.id });
}
