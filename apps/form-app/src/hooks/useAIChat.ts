// apps/form-app/src/hooks/useAIChat.ts
import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useMutation, useQuery } from '@apollo/client/react';
import { toastError } from '@dculus/ui';
import { trackEvent } from '@dculus/utils';
import { useTranslation } from './useTranslation';

// Mirrors the backend's MAX_CHAT_MESSAGE_CHARS (routes/aiChat.ts).
export const MAX_CHAT_MESSAGE_CHARS = 4000;
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import {
  LIST_AI_CHAT_CONVERSATIONS,
  GET_AI_CHAT_CONVERSATION,
  CREATE_AI_CHAT_CONVERSATION,
  DELETE_AI_CHAT_CONVERSATION,
  RENAME_AI_CHAT_CONVERSATION,
} from '../graphql/aiChat';
import { applyAIOp } from '../lib/applyAIOp';
import { getApiBaseUrl, isCardFormsEnabled, isGridLayoutEnabled } from '../lib/config';
import { useYjsUndoManager } from './useYjsUndoManager';
import { MUTATION_TOOL_NAMES, PROPOSAL_TOOL_NAMES, type FormEditAgentUIMessage } from '../lib/aiAgentTypes';
import type { AskAIBuilderContext } from '../lib/askAIContext';

const API_URL = getApiBaseUrl();

/** The `t` of useTranslation('aiEditDrawer'); buildOpLabel lives outside a component, so callers pass it in. */
export type OpLabelTranslate = (key: string, options?: { values?: Record<string, string | number> }) => string;

const countOf = (list: unknown) => (Array.isArray(list) ? list.length : 0);
const textOf = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : null);

/** Chip label for one applied AI operation, from the `opLabel` keys of the aiEditDrawer namespace. */
export function buildOpLabel(op: Record<string, unknown>, t: OpLabelTranslate): string {
  const counted = (count: number, one: string, many: string) =>
    count > 1 ? t(many, { values: { count } }) : t(one);
  const named = (name: string | null, key: string) =>
    name ? t(key, { values: { name } }) : t(`${key}Unnamed`);

  switch (op?.type) {
    case 'ADD_FIELD': return named(textOf(op.label), 'opLabel.addedField');
    case 'UPDATE_FIELDS': return counted(countOf(op.fieldIds), 'opLabel.updatedField', 'opLabel.updatedFields');
    case 'UPDATE_FIELDS_BATCH': return counted(countOf(op.items), 'opLabel.updatedField', 'opLabel.updatedFields');
    case 'REMOVE_FIELDS': return counted(countOf(op.fieldIds), 'opLabel.removedField', 'opLabel.removedFields');
    case 'RELOCATE_FIELD': return t(op.mode === 'copy' ? 'opLabel.copiedField' : 'opLabel.movedField');
    case 'REORDER': return t(op.scope === 'pages' ? 'opLabel.reorderedPages' : 'opLabel.reorderedFields');
    case 'UPDATE_LAYOUT': return t('opLabel.updatedLayout');
    case 'RENAME_PAGE': return named(textOf(op.newTitle), 'opLabel.renamedPage');
    case 'ADD_PAGE': return named(textOf(op.title), 'opLabel.addedPage');
    case 'REMOVE_PAGE': return t('opLabel.removedPage');
    case 'ADD_RICH_TEXT': return t('opLabel.addedTextBlock');
    case 'UPDATE_RICH_TEXT': return t('opLabel.updatedTextBlock');
    case 'CREATE_GRID': return t('opLabel.addedGrid', { values: { count: Array.isArray(op.columnWidths) ? op.columnWidths.length : 2 } });
    case 'PLACE_IN_GRID': return counted(countOf(op.assignments), 'opLabel.placedFieldInGrid', 'opLabel.placedFieldsInGrid');
    case 'REMOVE_FROM_GRID': return t('opLabel.removedFromGrid');
    case 'SET_THANK_YOU_MESSAGE': return t('opLabel.updatedThankYou');
    default: return t('opLabel.changedForm');
  }
}

export function useAIChat({
  formId,
  organizationId,
  builderContext,
}: {
  formId: string;
  organizationId: string;
  /** Active tab + rail selection, threaded into the outgoing request payload the same
   * way `currentPageId` is below — an additive field the backend contract doesn't
   * need to change to accept. See ticket #232. */
  builderContext?: AskAIBuilderContext;
}) {
  const { t } = useTranslation('aiEditDrawer');
  const store = useFormBuilderStore();
  // Pinned to its form: when the builder moves to another form, the conversation is dropped in that
  // same render, so a response still streaming for the old form is neither applied nor queued here.
  const [pinned, setPinned] = useState<{ id: string; formId: string } | null>(null);
  const activeConversationId = pinned?.formId === formId ? pinned.id : null;
  const { canUndo, beginBatch, clearBatch, undo, getUndoStackDepth } = useYjsUndoManager();
  const appliedToolCallIds = useRef(new Set<string>());
  const undoDepthBeforeRef = useRef<number>(0);
  const messageUndoDepths = useRef(new Map<string, number>());
  const currentPageIdRef = useRef<string | undefined>(undefined);
  const builderContextRef = useRef<AskAIBuilderContext | undefined>(undefined);

  // ── Conversation management (Apollo) ─────────────────────────────────────
  const { data: conversationsData, loading: conversationsLoading, refetch: refetchConversations } = useQuery(
    LIST_AI_CHAT_CONVERSATIONS,
    { variables: { formId, organizationId }, skip: !formId }
  );

  const { data: activeConvData, loading: activeConvLoading } = useQuery(GET_AI_CHAT_CONVERSATION, {
    variables: { id: activeConversationId!, organizationId },
    skip: !activeConversationId,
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
  currentPageIdRef.current = (store as any).selectedPageId ?? (store.pages as any[])[0]?.id;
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

  const { messages: rawMessages, sendMessage, status, stop } = useChat({
    id: chatConversationId ?? '__no_conversation__',
    messages: initialMessages as any,
    transport,
    onError: (error) => {
      const raw = error.message ?? String(error);
      // The streaming endpoint returns JSON on errors (e.g. 402 token limit).
      // Parse it so we show the human-readable message, not a raw JSON string.
      let displayMsg = raw;
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.error === 'string') displayMsg = parsed.error;
      } catch {
        // raw was plain text — use as-is
      }
      const lowered = displayMsg.toLowerCase();
      if (lowered.includes('message is too long')) {
        toastError(t('genericErrorTitle'), t('messageTooLongError', { values: { max: MAX_CHAT_MESSAGE_CHARS } }));
        return;
      }
      if (lowered.includes('too many ai requests')) {
        toastError(t('genericErrorTitle'), t('tooManyRequestsError'));
        return;
      }
      const isLimit = lowered.includes('token limit');
      toastError(
        isLimit ? 'AI Token Limit Reached' : 'AI Error',
        isLimit ? displayMsg : 'AI processing failed. Please try again.'
      );
    },
  });

  const messages = rawMessages as unknown as FormEditAgentUIMessage[];

  // ── Apply mutation ops to Y.js store as tool results arrive ──────────────
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;

    // Skip historical messages loaded from the persisted conversation on reload.
    // Their mutations are already reflected in Y.js; their proposals (e.g. validation
    // suggestions) were already accepted or dismissed by the user.
    const isHistorical = initialMessages.some((m) => m.id === last.id);
    if (isHistorical) return;

    let mutationApplied = false;
    for (const part of last.parts ?? []) {
      if (
        part.type.startsWith('tool-') &&
        MUTATION_TOOL_NAMES.has(part.type.slice(5)) &&
        (part as any).state === 'output-available' &&
        !appliedToolCallIds.current.has((part as any).toolCallId)
      ) {
        appliedToolCallIds.current.add((part as any).toolCallId);
        const result = applyAIOp((part as any).output, store, formId, (part as any).toolCallId);
        if (result === 'INTRO_RECALL_TOKENS_PRESERVED') {
          toastError(t('introRecallPreservedTitle'), t('introRecallPreservedMessage'));
        }
        if (result === 'THANK_YOU_RECALL_TOKENS_PRESERVED') {
          toastError(t('thankYouRecallPreservedTitle'), t('introRecallPreservedMessage'));
        }
        mutationApplied = true;
      }
    }

    if (mutationApplied && last?.id) {
      const depth = getUndoStackDepth() - undoDepthBeforeRef.current;
      if (depth > 0) messageUndoDepths.current.set(last.id, depth);
    }

    // Handle proposal parts separately — these do NOT mutate the form; they enqueue a
    // confirmation (validation suggestions, or destructive delete/convert actions). The real
    // mutation happens when the user clicks Accept in the corresponding card.
    for (const part of last.parts ?? []) {
      if (
        PROPOSAL_TOOL_NAMES.has(part.type.replace('tool-', '')) &&
        part.type.startsWith('tool-') &&
        (part as any).state === 'output-available' &&
        !appliedToolCallIds.current.has((part as any).toolCallId)
      ) {
        appliedToolCallIds.current.add((part as any).toolCallId);
        applyAIOp((part as any).output, store, formId, (part as any).toolCallId);
      }
    }
  }, [messages, t]);

  // Clear applied tool call IDs and undo depth map when conversation switches
  useEffect(() => {
    appliedToolCallIds.current.clear();
    messageUndoDepths.current.clear();
  }, [activeConversationId]);

  // ── Conversation CRUD ─────────────────────────────────────────────────────
  const createConversation = useCallback(async () => {
    const { data } = await createConvMutation({ variables: { formId, organizationId } });
    const conv = data?.createAIChatConversation;
    if (conv) {
      setPinned({ id: conv.id, formId });
      refetchConversations();
    }
    return conv ?? null;
  }, [formId, organizationId, createConvMutation, refetchConversations]);

  const selectConversation = useCallback((id: string) => {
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
      if (!chatConversationId || status !== 'ready') return;
      clearBatch();
      undoDepthBeforeRef.current = getUndoStackDepth(); // always 0 after clear = correct baseline
      beginBatch();
      sendMessage({ text: content });
      trackEvent('ai_assist_used', { surface: 'builder_chat' });
    },
    [chatConversationId, status, clearBatch, beginBatch, sendMessage, getUndoStackDepth]
  );

  const conversations = conversationsData?.listAIChatConversations ?? [];
  const activeConversation = activeConvData?.getAIChatConversation ?? null;
  const isStreaming = status !== 'ready';

  const lastMutatingMessageId = Array.from(messageUndoDepths.current.keys()).at(-1) ?? null;

  const undoMessage = useCallback(
    (messageId: string) => {
      const depth = messageUndoDepths.current.get(messageId) ?? 0;
      for (let i = 0; i < depth; i++) undo();
      messageUndoDepths.current.delete(messageId);
    },
    [undo]
  );

  return {
    conversations,
    conversationsLoading,
    activeConversationId,
    // True once activeConversationId is set AND its conversation data has finished loading —
    // i.e. once useChat's internal Chat instance has actually switched to this conversation's
    // id/transport. UI send triggers must gate on this, not activeConversationId, to avoid
    // racing the underlying Chat instance recreation (see handleSendMessage above).
    isConversationReady: Boolean(chatConversationId),
    activeConversation,
    activeConvLoading,
    messages,
    isStreaming,
    status,
    canUndo,
    undo,
    cancel: stop,
    createConversation,
    selectConversation,
    deleteConversation,
    renameConversation,
    sendMessage: handleSendMessage,
    lastMutatingMessageId,
    undoMessage,
  };
}
