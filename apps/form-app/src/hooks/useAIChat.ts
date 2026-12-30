import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useMutation, useQuery } from '@apollo/client/react';
import { toastError } from '@dculus/ui';
import { trackEvent } from '@dculus/utils';
import { useTranslation } from './useTranslation';
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import {
  LIST_AI_CHAT_CONVERSATIONS,
  GET_AI_CHAT_CONVERSATION,
  CREATE_AI_CHAT_CONVERSATION,
  DELETE_AI_CHAT_CONVERSATION,
  RENAME_AI_CHAT_CONVERSATION,
} from '../graphql/aiChat';
import { applyAIOp } from '../lib/applyAIOp';
import { saveCardOutcome } from '../lib/aiChatApi';
import { getApiBaseUrl, isCardFormsEnabled, isGridLayoutEnabled } from '../lib/config';
import { useYjsUndoManager } from './useYjsUndoManager';
import { FORM_EDITS, isToolPart, type CardOutcome, type CardResult, type FormEditAgentUIMessage } from '../lib/aiAgentTypes';
import type { AskAIBuilderContext } from '../lib/askAIContext';

// Mirrors the backend's MAX_CHAT_MESSAGE_CHARS (routes/aiChat.ts).
export const MAX_CHAT_MESSAGE_CHARS = 4000;

const API_URL = getApiBaseUrl();

/** Why the last turn failed, as a key of `error.*` in the aiEditDrawer namespace. */
export type ChatErrorKind = 'busy' | 'tooMany' | 'credits' | 'tooLong' | 'failed';

/** The server answers with JSON before the stream starts, and with a bare code inside it. */
export function chatErrorKind(error: Error): ChatErrorKind {
  let text = error.message ?? '';
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.error === 'string') text = parsed.error;
  } catch {
    // plain text: use as is
  }
  if (text === 'AI_BUSY') return 'busy';
  const lowered = text.toLowerCase();
  if (lowered.includes('too many ai requests')) return 'tooMany';
  if (lowered.includes('message is too long')) return 'tooLong';
  if (lowered.includes('token limit') || lowered.includes('credit limit')) return 'credits';
  return 'failed';
}

/**
 * The store as it is now, not as it was at the last render: the parts of one AI turn build on each
 * other (a page, then its fields, then a rule about them) within a single effect.
 */
const liveStore = new Proxy({} as ReturnType<typeof useFormBuilderStore.getState>, {
  get: (_target, key) => (useFormBuilderStore.getState() as any)[key],
});

export function useAIChat({
  formId,
  organizationId,
  builderContext,
}: {
  formId: string;
  organizationId: string;
  /** Active tab + rail selection, sent with each message so "this field" means something. */
  builderContext?: AskAIBuilderContext;
}) {
  const { t } = useTranslation('aiEditDrawer');
  const selectedPageId = useFormBuilderStore((state) => state.selectedPageId);
  const firstPageId = useFormBuilderStore((state) => state.pages[0]?.id);
  // Pinned to its form: when the builder moves to another form, the conversation is dropped in that
  // same render, so a response still streaming for the old form is not applied here.
  const [pinned, setPinned] = useState<{ id: string; formId: string } | null>(null);
  const activeConversationId = pinned?.formId === formId ? pinned.id : null;
  const { beginStep, capture, depth, undo } = useYjsUndoManager();
  const appliedToolCallIds = useRef(new Set<string>());
  const currentPageIdRef = useRef<string | undefined>(undefined);
  const builderContextRef = useRef<AskAIBuilderContext | undefined>(undefined);
  /** Messages whose form edits can be undone, oldest first; one undo step each. */
  const [undoable, setUndoable] = useState<string[]>([]);
  /** Decisions made since the conversation was loaded, over the stored ones. */
  const [outcomes, setOutcomes] = useState<Record<string, Record<string, CardResult>>>({});
  const [errorKind, setErrorKind] = useState<ChatErrorKind | null>(null);

  // ── Conversation management (Apollo) ─────────────────────────────────────
  const { data: conversationsData, loading: conversationsLoading, refetch: refetchConversations } = useQuery(
    LIST_AI_CHAT_CONVERSATIONS,
    { variables: { formId, organizationId }, skip: !formId }
  );

  const { data: activeConvData, loading: activeConvLoading } = useQuery(GET_AI_CHAT_CONVERSATION, {
    variables: { id: activeConversationId!, organizationId },
    skip: !activeConversationId,
    // Streamed messages never reach the Apollo cache, so coming back to a conversation reads it again
    fetchPolicy: 'network-only',
    nextFetchPolicy: 'cache-first',
  });

  const [createConvMutation] = useMutation(CREATE_AI_CHAT_CONVERSATION);
  const [deleteConvMutation] = useMutation(DELETE_AI_CHAT_CONVERSATION);
  const [renameConvMutation] = useMutation(RENAME_AI_CHAT_CONVERSATION);

  // ── Build initialMessages from Apollo conversation data ───────────────────
  const apolloMessages = activeConvData?.getAIChatConversation?.messages;
  const initialMessages = useMemo<FormEditAgentUIMessage[]>(
    () =>
      (apolloMessages ?? []).map((m: { id?: string; data: unknown }, i: number) => {
        const data = m.data as FormEditAgentUIMessage;
        // Older persisted messages can lack an `id`. Backfill a stable one (prefer the DB row id)
        // so React keys and undo lookups don't collide on null ids.
        return data?.id ? data : ({ ...data, id: m.id ?? `persisted-${i}` } as FormEditAgentUIMessage);
      }),
    [apolloMessages]
  );

  // ── useChat — streaming + message state ───────────────────────────────────
  // Keep a ref so the transport closure always reads the latest page ID at send-time
  currentPageIdRef.current = selectedPageId ?? firstPageId;
  // Same pattern for builder context — updates live while the drawer is open, without
  // recreating the transport (and therefore the useChat instance) on every selection
  // change.
  builderContextRef.current = builderContext;

  const transport = useMemo(
    () => new DefaultChatTransport({
      api: `${API_URL}/api/ai/chat`,
      credentials: 'include',
      prepareSendMessagesRequest: ({ messages: allMsgs }) => ({
        body: {
          message: allMsgs[allMsgs.length - 1],
          conversationId: activeConversationId,
          organizationId,
          currentPageId: currentPageIdRef.current,
          builderContext: builderContextRef.current,
          // The backend can't read the builder's runtime flag; it refuses style changes when off
          cardFormsEnabled: isCardFormsEnabled(),
          // Same for grid layouts: the AI's grid tools refuse when the builder flag is off
          gridLayoutEnabled: isGridLayoutEnabled(),
        },
      }),
    }),
    [activeConversationId, organizationId]
  );

  // Only activate useChat with a real conversation ID once Apollo has loaded the
  // conversation's messages. This prevents useChat seeding with [] and never
  // picking up the historical messages that arrive afterwards.
  const chatConversationId =
    activeConversationId && !activeConvLoading ? activeConversationId : null;

  const { messages: rawMessages, sendMessage, regenerate, status, stop } = useChat({
    id: chatConversationId ?? '__no_conversation__',
    messages: initialMessages as any,
    transport,
    onError: (error) => setErrorKind(chatErrorKind(error)),
    // The first turn names the conversation
    onFinish: () => void refetchConversations(),
  });
  const messages = rawMessages as unknown as FormEditAgentUIMessage[];
  const isStreaming = status === 'submitted' || status === 'streaming';

  // ── Apply form edits as their tool results arrive ────────────────────────
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    // Edits in messages loaded from the server are already in the form
    if (initialMessages.some((m) => m.id === last.id)) return;

    for (const part of last.parts ?? []) {
      if (!isToolPart(part) || part.state !== 'output-available' || appliedToolCallIds.current.has(part.toolCallId)) continue;
      appliedToolCallIds.current.add(part.toolCallId);
      const op = part.output;
      if (typeof op?.type !== 'string' || op.type.startsWith('PROPOSE_')) continue;

      const before = depth();
      const result = capture(() => applyAIOp(op, liveStore, formId));
      if (depth() > before) setUndoable((ids) => (ids.includes(last.id) ? ids : [...ids, last.id]));
      if (result === 'INTRO_RECALL_TOKENS_PRESERVED') toastError(t('introRecallPreservedTitle'), t('introRecallPreservedMessage'));
      if (result === 'THANK_YOU_RECALL_TOKENS_PRESERVED') toastError(t('thankYouRecallPreservedTitle'), t('introRecallPreservedMessage'));
      if (result === 'NOT_CONNECTED') toastError(t('destructive.failedTitle'), t('destructive.failedMessage'));

      // Show what was built when it landed on another page
      const added = op.type === 'BATCH' ? op.ops?.find((item: any) => item.type === 'ADD_FIELD' || item.type === 'ADD_PAGE') : null;
      if (added?.pageId && added.pageId !== liveStore.selectedPageId) liveStore.setSelectedPage(added.pageId);
    }
  }, [messages, t]);

  // A conversation keeps its own applied ids, undo steps and errors
  useEffect(() => {
    appliedToolCallIds.current.clear();
    setUndoable([]);
    setOutcomes({});
    setErrorKind(null);
  }, [activeConversationId]);

  // ── What the user decided on the cards ───────────────────────────────────
  const outcomesOf = useCallback(
    (message: FormEditAgentUIMessage): Record<string, CardResult> => ({ ...message.metadata?.outcomes, ...outcomes[message.id] }),
    [outcomes]
  );

  const resolveCard = useCallback(
    (messageId: string, toolCallId: string, outcome: CardOutcome, resultId?: string) => {
      const result: CardResult = { outcome, ...(resultId && { resultId }) };
      setOutcomes((current) => ({ ...current, [messageId]: { ...current[messageId], [toolCallId]: result } }));
      if (activeConversationId) void saveCardOutcome({ conversationId: activeConversationId, messageId, toolCallId, ...result });
    },
    [activeConversationId]
  );

  /** Only the latest turn that still has its edits: undo steps come off one at a time. */
  const undoableMessageId = !isStreaming ? (undoable[undoable.length - 1] ?? null) : null;
  const undoMessage = useCallback(
    (messageId: string) => {
      if (undoable[undoable.length - 1] !== messageId) return;
      undo();
      setUndoable((ids) => ids.slice(0, -1));
      resolveCard(messageId, FORM_EDITS, 'undone');
    },
    [undoable, undo, resolveCard]
  );

  // ── Conversation CRUD ─────────────────────────────────────────────────────
  const selections = useRef(0);
  const createConversation = useCallback(async () => {
    const selection = ++selections.current;
    const { data } = await createConvMutation({ variables: { formId, organizationId } });
    const conv = data?.createAIChatConversation;
    if (conv) {
      // Another conversation picked in the meantime (a review, for example) stays open
      if (selection === selections.current) setPinned({ id: conv.id, formId });
      refetchConversations();
    }
    return conv ?? null;
  }, [formId, organizationId, createConvMutation, refetchConversations]);

  const selectConversation = useCallback((id: string) => {
    selections.current++;
    setPinned({ id, formId });
  }, [formId]);

  const deleteConversation = useCallback(
    async (id: string) => {
      await deleteConvMutation({ variables: { id, organizationId } });
      if (id === activeConversationId) setPinned(null);
      refetchConversations();
    },
    [organizationId, activeConversationId, deleteConvMutation, refetchConversations]
  );

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      await renameConvMutation({ variables: { id, organizationId, title } });
      refetchConversations();
    },
    [organizationId, renameConvMutation, refetchConversations]
  );

  const handleSendMessage = useCallback(
    async (content: string) => {
      // Gate on `chatConversationId` (not the raw `activeConversationId`) — useChat's
      // internal Chat instance only gets recreated with a fresh transport once its `id`
      // option changes to the real conversation ID. Sending while `chatConversationId` is
      // still null (activeConversationId set but activeConvLoading not yet finished) would
      // hit the stale Chat instance / transport closure, sending conversationId: null to
      // the backend.
      if (!chatConversationId || isStreaming) return;
      setErrorKind(null);
      beginStep();
      sendMessage({ text: content });
      trackEvent('ai_assist_used', { surface: 'builder_chat' });
    },
    [chatConversationId, isStreaming, beginStep, sendMessage]
  );

  // A turn that already changed something is saved, so sending it again would do its work twice
  const last = messages[messages.length - 1];
  const canRetry =
    (errorKind === 'busy' || errorKind === 'failed' || errorKind === 'tooMany') &&
    (last?.role === 'user' || !last?.parts?.some((part) => isToolPart(part) || (part.type === 'text' && part.text)));
  const retry = useCallback(() => {
    if (isStreaming) return;
    setErrorKind(null);
    beginStep();
    void regenerate();
  }, [isStreaming, beginStep, regenerate]);

  const conversations = conversationsData?.listAIChatConversations ?? [];

  return {
    conversations,
    conversationsLoading,
    refetchConversations,
    activeConversationId,
    // True once activeConversationId is set AND its conversation data has finished loading —
    // i.e. once useChat's internal Chat instance has actually switched to this conversation's
    // id/transport. UI send triggers must gate on this, not activeConversationId, to avoid
    // racing the underlying Chat instance recreation (see handleSendMessage above).
    isConversationReady: Boolean(chatConversationId),
    activeConversation: conversations.find((conversation: { id: string }) => conversation.id === activeConversationId) ?? null,
    activeConvLoading,
    messages,
    isStreaming,
    errorKind,
    canRetry,
    retry,
    cancel: stop,
    createConversation,
    selectConversation,
    deleteConversation,
    renameConversation,
    sendMessage: handleSendMessage,
    outcomesOf,
    resolveCard,
    undoableMessageId,
    undoMessage,
  };
}
