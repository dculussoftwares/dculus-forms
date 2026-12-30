import { generateText, isToolUIPart } from 'ai';
import type { UIMessage } from 'ai';
import { aiChatRepository } from '../repositories/aiChatRepository.js';
import { getFastModel } from '../lib/ai.js';
import { logger } from '../lib/logger.js';
import { recordAITokenUsage } from './aiUsageService.js';
import { FORM_EDITS, type CardOutcome, type ChatMessageMetadata } from '../lib/aiChatHistory.js';

/** Persisted messages loaded into context per turn (about 6 turns), as compact text (toModelHistory). */
export const MAX_HISTORY_MESSAGES = 12;

/** Bills the fast-model tokens of a side call (the title). Errors are logged, never thrown. */
async function billSideCall(organizationId: string | undefined, tokens: number | undefined, purpose: string): Promise<void> {
  if (!organizationId || !tokens || tokens <= 0) return;
  try {
    await recordAITokenUsage(organizationId, tokens, 'nano');
  } catch (err) {
    logger.warn({ err, organizationId, purpose }, 'Failed to record AI side-call token usage');
  }
}

export const MAX_TOOL_RESULT_CHARS = 8_000;

/**
 * Cap oversized read results (e.g. listFields on a large form) before they are persisted.
 * Operations (`output.type`) are kept whole: the chat renders its change list and cards from them.
 */
export function truncateToolResults(messages: UIMessage[]): UIMessage[] {
  return messages.map((msg) => {
    // Messages persisted by older SDK versions may carry `content` instead of `parts`.
    if (msg.role !== 'assistant' || !msg.parts?.some(isToolUIPart)) return msg;
    const parts = msg.parts.map((part) => {
      if (!isToolUIPart(part) || part.state !== 'output-available') return part;
      if (typeof (part.output as { type?: unknown } | null)?.type === 'string') return part;
      const serialized = typeof part.output === 'string' ? part.output : JSON.stringify(part.output);
      if (serialized.length <= MAX_TOOL_RESULT_CHARS) return part;
      return { ...part, output: `${serialized.slice(0, MAX_TOOL_RESULT_CHARS)}\n...[truncated]` };
    });
    return { ...msg, parts };
  });
}

export async function createConversation(
  formId: string,
  organizationId: string,
  userId: string
) {
  return aiChatRepository.createConversation({
    formId, organizationId, userId, title: 'New conversation',
  });
}

/** A conversation that starts with messages already in it; written together or not at all. */
export async function createConversationWithMessages(
  owner: { formId: string; organizationId: string; userId: string },
  title: string,
  messages: UIMessage[],
  tokensUsed: number
) {
  return aiChatRepository.createConversation({ ...owner, title, messages: { create: messageRows(messages, tokensUsed) } });
}

export async function listConversations(
  formId: string,
  organizationId: string,
  userId: string
) {
  const conversations = await aiChatRepository.listConversationsByForm(
    formId, organizationId, userId
  );

  return conversations.map((c) => ({
    ...c,
    messageCount: c._count.messages,
    messages: [],
  }));
}

export async function getConversation(id: string, userId: string) {
  const conv = await aiChatRepository.findConversationById(id, userId);
  if (!conv) return null;
  return { ...conv, messageCount: conv._count.messages };
}

/** Ownership lookup without loading the message history — used on every chat turn. */
export async function findOwnedConversation(id: string, userId: string) {
  return aiChatRepository.findConversationByUser(id, userId);
}

export async function deleteConversation(id: string, userId: string) {
  const conv = await aiChatRepository.findConversationByUser(id, userId);
  if (!conv) return false;
  await aiChatRepository.deleteConversation(id);
  return true;
}

export async function renameConversation(id: string, userId: string, title: string) {
  const conv = await aiChatRepository.findConversationByUser(id, userId);
  if (!conv) return null;
  const safeTitle = title.trim().slice(0, 100) || 'Untitled conversation';
  return aiChatRepository.updateConversation(id, { title: safeTitle });
}

export async function loadConversationMessages(conversationId: string): Promise<UIMessage[]> {
  const messages = await aiChatRepository.listRecentMessages(conversationId, MAX_HISTORY_MESSAGES);
  return messages.reverse().map((m) => m.data as unknown as UIMessage);
}

/**
 * Records what the user decided about a card, on the message that shows it, so the card keeps its
 * state after a reload and the next turn knows the answer. False when there is no such card.
 */
export async function recordCardOutcome(
  conversationId: string,
  messageId: string,
  toolCallId: string,
  outcome: CardOutcome,
  resultId?: string
): Promise<boolean> {
  const row = await aiChatRepository.findAssistantMessage(conversationId, messageId);
  const message = row?.data as unknown as UIMessage<ChatMessageMetadata> | undefined;
  if (!row || !message?.parts?.some((part) => isToolUIPart(part) && (toolCallId === FORM_EDITS || part.toolCallId === toolCallId))) return false;
  await aiChatRepository.setMessageOutcome(row.id, toolCallId, { outcome, ...(resultId && { resultId }) });
  return true;
}

function messageRows(messages: UIMessage[], tokensUsed: number) {
  // Messages arrive in correct order (user turn first, then assistant). Persisting them with
  // Promise.all gave every row of the batch an identical createdAt (Postgres now() = the
  // transaction start time), so `orderBy createdAt asc` on reload was non-deterministic and could
  // render the bubbles out of order. Stamp each message with a createdAt staggered by its index so
  // the saved order is preserved deterministically. Base is captured once so a batch is monotonic
  // and strictly after any earlier batch.
  const base = Date.now();
  return messages.map((msg, i) => {
    const isLast = i === messages.length - 1;
    const textPart = (msg.parts as any[])?.find((p: any) => p.type === 'text');
    const textContent = textPart?.text ?? (msg as any).content ?? '';
    return {
      role: msg.role,
      content: textContent,
      data: msg as any,
      tokensUsed: isLast && msg.role === 'assistant' ? tokensUsed : 0,
      createdAt: new Date(base + i),
    };
  });
}

export async function saveConversationMessages(
  conversationId: string,
  messages: UIMessage[],
  tokensUsed: number
): Promise<void> {
  for (const row of messageRows(messages, tokensUsed)) {
    await aiChatRepository.createConversationMessage({ conversationId, ...row });
  }
  await aiChatRepository.touchConversation(conversationId);
}

// Fire-and-forget: generates a short title from the first user message. Its tokens are billed to
// `organizationId` (when given); every failure is logged, never thrown.
export function autoGenerateTitle(conversationId: string, firstMessage: string, organizationId?: string): void {
  generateText({
    model: getFastModel(),
    prompt: `Generate a short title (max 7 words, no quotes) for a form editing conversation that starts with: "${firstMessage.slice(0, 200)}"`,
  })
    .then(async ({ text, usage }) => {
      await billSideCall(organizationId, usage?.totalTokens, 'conversation-title');
      try {
        const title = text.trim().slice(0, 60);
        await aiChatRepository.updateConversation(conversationId, { title });
      } catch (err) {
        logger.warn({ err, conversationId }, 'Failed to save auto-generated title');
      }
    })
    .catch((err) => logger.warn({ err, conversationId }, 'Failed to auto-generate conversation title'));
}
