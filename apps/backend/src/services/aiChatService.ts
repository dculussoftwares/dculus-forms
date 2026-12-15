import { generateText, getToolName, isToolUIPart } from 'ai';
import type { UIMessage } from 'ai';
import { aiChatRepository } from '../repositories/aiChatRepository.js';
import { getFastModel } from '../lib/ai.js';
import { logger } from '../lib/logger.js';
import { recordAITokenUsage } from './aiUsageService.js';

/**
 * Maximum number of persisted messages to load into context per turn (about 6 turns). Older
 * messages in that window are summarised (see summarizeHistoryIfNeeded) instead of carried
 * verbatim. This must hold more than SUMMARISE_AFTER_USER_TURNS user turns, or summarisation
 * can never fire (it was 6 messages = 3 user turns, so it never did).
 */
export const MAX_HISTORY_MESSAGES = 12;

/**
 * Summarise history when the loaded window holds more than this many user turns. Below this
 * threshold we don't bother — the cost saving is minimal and the summary adds latency.
 */
export const SUMMARISE_AFTER_USER_TURNS = 4;

/** Messages at the end of the history that are always kept verbatim (the last 2 turns). */
export const RECENT_MESSAGES_KEPT = 4;

/** Bills the fast-model tokens of a side call (title, summary). Errors are logged, never thrown. */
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
 * Cap oversized tool outputs (e.g. listFields on a large form) before they are persisted or
 * replayed to the model. Operates on AI SDK v5+ tool parts (`tool-<name>` with
 * `state: 'output-available'` and an `output` payload).
 */
export function truncateToolResults(messages: UIMessage[]): UIMessage[] {
  return messages.map((msg) => {
    // Messages persisted by older SDK versions may carry `content` instead of `parts`.
    if (msg.role !== 'assistant' || !msg.parts?.some(isToolUIPart)) return msg;
    const parts = msg.parts.map((part) => {
      if (!isToolUIPart(part) || part.state !== 'output-available') return part;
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
 * Strip tool call payloads from messages that are older than the most recent 2
 * turns. Tool inputs/outputs are often large (full schema snapshots, long field
 * lists), and the model doesn’t need them verbatim — recent tool results are
 * what matter for continuity.
 *
 * Leaves a compact annotation so the model still understands what tools ran:
 *   "[used tools: addField, updateFields]"
 */
export function pruneToolCallsFromHistory(messages: UIMessage[]): UIMessage[] {
  if (messages.length <= 4) return messages; // too few to bother pruning

  // Keep the last 4 messages (2 turns) verbatim; prune everything before.
  const cutoff = messages.length - 4;

  return messages.map((msg, i) => {
    if (i >= cutoff || msg.role !== 'assistant') return msg;

    const toolParts = (msg.parts ?? []).filter(isToolUIPart);
    if (toolParts.length === 0) return msg;

    // Replace the tool parts with a single text note so the model still knows what ran.
    const toolNames = [...new Set(toolParts.map(getToolName))];
    const textParts = msg.parts.filter((p) => p.type === 'text');
    return {
      ...msg,
      parts: [...textParts, { type: 'text' as const, text: `[used tools: ${toolNames.join(', ')}]` }],
    };
  });
}

/**
 * When the conversation is long enough (more than SUMMARISE_AFTER_USER_TURNS user turns in the
 * loaded window), summarise everything except the last RECENT_MESSAGES_KEPT messages with the
 * fast ('nano' tier) model, and inject the summary as a synthetic user message at the start of
 * the context so the model keeps the conversation's intent without every old message verbatim.
 * The summary's tokens are billed to `organizationId` (when given).
 *
 * Returns the (possibly summarised) message list. Never mutates the input, never throws.
 */
export async function summarizeHistoryIfNeeded(
  messages: UIMessage[],
  organizationId?: string
): Promise<UIMessage[]> {
  const userTurns = messages.filter((m) => m.role === 'user').length;
  if (userTurns <= SUMMARISE_AFTER_USER_TURNS || messages.length <= RECENT_MESSAGES_KEPT) return messages;

  const older = messages.slice(0, -RECENT_MESSAGES_KEPT);
  const recent = messages.slice(-RECENT_MESSAGES_KEPT);

  // Extract text content from older messages for summarisation input (all text parts, so the
  // "[used tools: …]" note left by pruneToolCallsFromHistory is kept).
  const olderText = older
    .map((m) => {
      const parts = ((m.parts as any[]) ?? []).filter((p: any) => p?.type === 'text' && typeof p.text === 'string');
      const text = parts.length > 0 ? parts.map((p: any) => p.text).join(' ') : ((m as any).content ?? '');
      return text ? `${m.role === 'user' ? 'User' : 'AI'}: ${String(text).slice(0, 400)}` : '';
    })
    .filter(Boolean)
    .join('\n');

  if (!olderText.trim()) return messages;

  try {
    const { text: summary, usage } = await generateText({
      model: getFastModel(), // use nano — cheap, fast, good enough for summary
      prompt: `Summarise this form-editing conversation in 2-3 sentences (actions taken, what changed):\n\n${olderText}`,
    });
    await billSideCall(organizationId, usage?.totalTokens, 'history-summary');

    const summaryMsg: UIMessage = {
      id: `history-summary-${Date.now()}`,
      role: 'user',
      parts: [{
        type: 'text',
        text: `[Earlier conversation summary: ${summary.trim()}]`,
      }],
    };

    return [summaryMsg, ...recent];
  } catch (err) {
    // Non-fatal — if summarisation fails, fall back to full history.
    logger.warn({ err }, 'History summarisation failed — using full history');
    return messages;
  }
}

export async function saveConversationMessages(
  conversationId: string,
  messages: UIMessage[],
  tokensUsed: number
): Promise<void> {
  // Messages arrive in correct order (user turn first, then assistant). Persisting them with
  // Promise.all gave every row of the batch an identical createdAt (Postgres now() = the
  // transaction start time), so `orderBy createdAt asc` on reload was non-deterministic and could
  // render the bubbles out of order. Stamp each message with a createdAt staggered by its index so
  // the saved order is preserved deterministically. Base is captured once so a batch is monotonic
  // and strictly after any earlier batch.
  const base = Date.now();
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const isLast = i === messages.length - 1;
    const textPart = (msg.parts as any[])?.find((p: any) => p.type === 'text');
    const textContent = textPart?.text ?? (msg as any).content ?? '';
    await aiChatRepository.createConversationMessage({
      conversationId,
      role: msg.role,
      content: textContent,
      data: msg as any,
      tokensUsed: isLast && msg.role === 'assistant' ? tokensUsed : 0,
      createdAt: new Date(base + i),
    });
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
