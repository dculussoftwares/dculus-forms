import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import ReactMarkdown from 'react-markdown';
import { AlertCircle, ArrowUp, CheckCircle2, ChevronDown, Eye, Loader2, Plus, RotateCcw, Square, Trash2, X, XCircle } from 'lucide-react';
import { GradientSparkles } from './GradientSparkles.js';
import { cn } from '@dculus/utils';
import { resolveLabelForDisplay } from '@dculus/types';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dculus/ui';
import { useTranslation } from '../../hooks/useTranslation';
import { useAIChat, MAX_CHAT_MESSAGE_CHARS } from '../../hooks/useAIChat';
import { useAIChips } from '../../hooks/useAIChips';
import { useFormBuilderStore } from '../../store/useFormBuilderStore';
import {
  FORM_EDITS,
  isProposalOp,
  isToolFailed,
  isToolPart,
  isToolSettled,
  questionsOf,
  toolNameOf,
  type AutomationCreateOp,
  type CardOutcome,
  type CardResult,
  type FormEditAgentUIMessage,
  type ProposalOp,
  type ToolPart,
} from '../../lib/aiAgentTypes';
import type { ChangeTarget } from '../../lib/aiOpSummary';
import { resolveAskAIContextDetail, type AskAIBuilderContext } from '../../lib/askAIContext';
import { pricingPath } from '../../lib/upgradeAnalytics';
import ChangeSummaryCard from './tool-parts/ChangeSummaryCard';
import DestructiveActionCard from './tool-parts/DestructiveActionCard';
import AutomationProposalCard from './tool-parts/AutomationProposalCard';
import BrandKitProposalCard from './tool-parts/BrandKitProposalCard';
import SettingsProposalCard from './tool-parts/SettingsProposalCard';
import QuestionCard from './tool-parts/QuestionCard';
import AITokenMeter from './AITokenMeter';

interface AIEditDrawerProps {
  formId: string;
  organizationId: string;
  isOpen: boolean;
  onClose: () => void;
  initialMessage?: string;
  /** A saved conversation to switch to, once the current turn is done. */
  conversationId?: string;
  onConversationOpened?: () => void;
  /** Active tab + rail selection, seeded by CollaborativeFormBuilder. See ticket #232. */
  builderContext: AskAIBuilderContext;
  onPreview?: () => void;
}

function UserBubble({ message }: { message: FormEditAgentUIMessage }) {
  const textPart = message.parts.find((p) => p.type === 'text') as { type: 'text'; text: string } | undefined;
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">
        {textPart?.text ?? (message as any).content}
      </div>
    </div>
  );
}

function ReplyText({ text, isStreaming }: { text: string; isStreaming?: boolean }) {
  return (
    <div className="break-words text-sm leading-relaxed text-foreground">
      <ReactMarkdown
        components={{
          p: ({ children }) => <p className="mb-1.5 last:mb-0">{children}</p>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          ul: ({ children }) => <ul className="my-1 ml-4 list-disc space-y-0.5">{children}</ul>,
          ol: ({ children }) => <ol className="my-1 ml-4 list-decimal space-y-0.5">{children}</ol>,
          code: ({ children }) => <code className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-xs">{children}</code>,
        }}
      >
        {text}
      </ReactMarkdown>
      {isStreaming && <span className="ml-0.5 inline-block h-3.5 w-0.5 animate-pulse bg-foreground/50 align-text-bottom" />}
    </div>
  );
}

/** Steps that only fetch something for the model are not worth a line. */
const SILENT_TOOLS = new Set(['loadTools', 'listFields', 'getField', 'askUser']);

/** What the AI is doing right now, one line per step, with a count while questions stream in. */
function ProgressSteps({ parts }: { parts: ToolPart[] }) {
  const { t } = useTranslation('aiEditDrawer');
  const label = (part: ToolPart): string => {
    if (toolNameOf(part) === 'addFields') {
      const pages: any[] = Array.isArray(part.input?.pages) ? part.input.pages : [];
      const count = pages.reduce((sum, page) => sum + (Array.isArray(page?.fields) ? page.fields.length : 0), 0);
      if (count > 0) return t('toolStatus.addFieldsCount', { values: { count } });
    }
    const key = `toolStatus.${toolNameOf(part)}`;
    const text = t(key);
    return text === key ? t('toolStatus.default') : text;
  };
  return (
    <ul className="space-y-1.5" data-testid="ai-progress">
      {parts.map((part) => (
        <li key={part.toolCallId} className="flex items-center gap-2 text-xs text-muted-foreground">
          {isToolFailed(part) ? <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
            : isToolSettled(part) ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-600" />
            : <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />}
          {label(part)}
        </li>
      ))}
    </ul>
  );
}

function ThinkingDots() {
  const { t } = useTranslation('aiEditDrawer');
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="ai-thinking">
      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
      {t('typing')}
    </div>
  );
}

function ProposalCard({ op, ...props }: {
  op: ProposalOp;
  formId: string;
  result?: CardResult;
  onResult: (outcome: CardOutcome, resultId?: string) => void;
  disabled: boolean;
}) {
  switch (op.type) {
    case 'PROPOSE_CREATE_AUTOMATION':
    case 'PROPOSE_UPDATE_AUTOMATION':
    case 'PROPOSE_DELETE_AUTOMATION':
      return <AutomationProposalCard op={op} {...props} />;
    case 'PROPOSE_APPLY_BRAND_KIT':
      return <BrandKitProposalCard op={op} {...props} />;
    case 'PROPOSE_SETTINGS_CHANGE':
      return <SettingsProposalCard op={op} {...props} />;
    case 'PROPOSE_DELETE_FIELDS':
    case 'PROPOSE_DELETE_PAGE':
    case 'PROPOSE_FIELD_TYPE_CHANGE':
    case 'PROPOSE_DELETE_CONDITION_RULE':
      return <DestructiveActionCard op={op} {...props} />;
    default:
      return null;
  }
}

interface AssistantMessageProps {
  message: FormEditAgentUIMessage;
  formId: string;
  isStreaming: boolean;
  isLast: boolean;
  outcomes: Record<string, CardResult>;
  onResult: (toolCallId: string, outcome: CardOutcome, resultId?: string) => void;
  onUndo?: () => void;
  onAnswer: (answer: string) => void;
  onShow: (target: ChangeTarget) => void;
}

function AssistantMessage({ message, formId, isStreaming, isLast, outcomes, onResult, onUndo, onAnswer, onShow }: AssistantMessageProps) {
  const { t } = useTranslation('aiEditDrawer');
  // Text from separate steps (before and after tool calls) arrives as separate parts; join them as
  // paragraphs so "I'll add it." and "Done!" don't run together as "I'll add it.Done!".
  const text = message.parts.flatMap((p) => (p.type === 'text' && p.text.trim() ? [p.text.trim()] : [])).join('\n\n');
  const toolParts = message.parts.filter(isToolPart);
  const steps = toolParts.filter((part) => !SILENT_TOOLS.has(toolNameOf(part)));
  const proposals = toolParts.filter((part) => part.state === 'output-available' && isProposalOp(part.output));
  // The model often corrects itself; only a step that did not succeed afterwards is worth mentioning
  const failed = steps.some(
    (part, at) => isToolFailed(part) && !steps.slice(at + 1).some((other) => toolNameOf(other) === toolNameOf(part) && isToolSettled(other) && !isToolFailed(other))
  );

  return (
    <div className="space-y-2.5">
      {isStreaming && steps.length > 0 && <ProgressSteps parts={steps} />}
      {isStreaming && !text && steps.every(isToolSettled) && <ThinkingDots />}
      {text && <ReplyText text={text} isStreaming={isStreaming} />}
      {toolParts.map((part) => {
        const questions = questionsOf(part);
        return questions && <QuestionCard key={part.toolCallId} questions={questions} active={isLast && !isStreaming} onAnswer={onAnswer} />;
      })}
      {!isStreaming && <ChangeSummaryCard message={message} onUndo={onUndo} undone={outcomes[FORM_EDITS]?.outcome === 'undone'} onShow={onShow} />}
      {message.metadata?.cards
        ? proposals.map((part) => (
            <ProposalCard
              key={part.toolCallId}
              op={part.output}
              formId={formId}
              result={outcomes[part.toolCallId]}
              onResult={(outcome, resultId) => onResult(part.toolCallId, outcome, resultId)}
              disabled={isStreaming}
            />
          ))
        : !isStreaming && proposals.length > 0 && <p className="text-xs text-muted-foreground">{t('earlierSuggestion')}</p>}
      {!isStreaming && failed && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {t('toolFailed')}
        </p>
      )}
    </div>
  );
}

/**
 * Small "Context: Content · Field "X" selected" line rendered at the top of the
 * drawer, seeded from the builder's active tab + rail selection. Only Content-tab
 * selections render a detail suffix (matches the prototype's `updateAiCtx`) — Logic
 * and Automations show just the tab name, since rail selection is Content-only
 * state. See docs/form-builder-redesign.md §2.7.
 */
function ContextLine({ builderContext }: { builderContext: AskAIBuilderContext }) {
  const { t } = useTranslation('askAI');
  const pages = useFormBuilderStore((state) => state.pages);
  const tabLabel = t(`tabs.${builderContext.activeTab}`);
  const detail = resolveAskAIContextDetail(builderContext, pages);
  // The AI payload keeps raw tokens; the owner reads them as "[Full name]"
  const labelSource = useMemo(() => ({ pages }), [pages]);

  let detailText = '';
  if (detail.kind === 'intro') detailText = t('contextLine.introSelected');
  else if (detail.kind === 'thankYou') detailText = t('contextLine.thankYouSelected');
  else if (detail.kind === 'field') {
    detailText = t('contextLine.fieldSelected', { values: { field: resolveLabelForDisplay(detail.fieldLabel, labelSource) } });
  } else if (detail.kind === 'page') {
    detailText = t('contextLine.pageSelected', { values: { page: resolveLabelForDisplay(detail.pageTitle, labelSource) } });
  }

  return (
    <div
      className="truncate border-b border-border px-4 py-1.5 text-xs text-muted-foreground"
      data-testid="ai-context-line"
    >
      {t('contextLine.prefix')} <span className="font-semibold text-foreground">{tabLabel}</span>
      {detailText}
    </div>
  );
}

const AIEditDrawer: React.FC<AIEditDrawerProps> = ({
  formId,
  organizationId,
  isOpen,
  onClose,
  initialMessage,
  conversationId,
  onConversationOpened,
  builderContext,
  onPreview,
}) => {
  const { t } = useTranslation('aiEditDrawer');
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const setSelection = useFormBuilderStore((state) => state.setSelection);
  const setSelectedField = useFormBuilderStore((state) => state.setSelectedField);
  const hasFields = useFormBuilderStore((state) => state.pages.some((page) => (page.fields?.length ?? 0) > 0));

  const {
    conversations,
    conversationsLoading,
    refetchConversations,
    activeConversationId,
    isConversationReady,
    activeConversation,
    activeConvLoading,
    messages,
    isStreaming,
    errorKind,
    canRetry,
    retry,
    cancel,
    createConversation,
    selectConversation,
    deleteConversation,
    sendMessage,
    outcomesOf,
    resolveCard,
    undoableMessageId,
    undoMessage,
  } = useAIChat({ formId, organizationId, builderContext });

  // Emails set up in this chat need not be suggested again
  const emails = messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      if (!isToolPart(part) || part.output?.type !== 'PROPOSE_CREATE_AUTOMATION') return [];
      const outcome = outcomesOf(message)[part.toolCallId]?.outcome;
      return outcome === 'applied' || outcome === 'draft' ? (part.output as AutomationCreateOp).summary.actions.filter((action) => action.type === 'email') : [];
    })
  );
  const suggestions = useAIChips(
    [emails.some((email) => email.recipientFieldLabel) && 'thankYouEmail', emails.some((email) => email.recipients) && 'notifyMe'].filter(Boolean).join(' ')
  );

  // Right after a review, acting on its findings comes first
  const chips = messages[messages.length - 1]?.metadata?.review
    ? [{ key: 'fixReview', label: t('chips.fixReview.label'), prompt: t('chips.fixReview.prompt') }, ...suggestions.filter((chip) => chip.key !== 'reviewForm')]
    : suggestions;

  // Focus management: remember what opened the panel, move focus into the chat
  // input, and hand focus back when the panel closes (Escape or the close button),
  // so keyboard users do not land on <body> and restart from the top of the page.
  useEffect(() => {
    if (!isOpen) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      // The "Ask AI" pill unmounts while the panel is open, so fall back to its fresh copy.
      requestAnimationFrame(() => {
        const target =
          opener && opener.isConnected && opener !== document.body
            ? opener
            : document.querySelector<HTMLElement>('[data-testid="ask-ai-pill"]');
        target?.focus();
      });
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isConversationReady && !isStreaming) inputRef.current?.focus();
  }, [isOpen, isConversationReady, isStreaming]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, errorKind, isStreaming]);

  // The box grows with what is typed, up to its max height
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
  }, [input, isOpen]);

  // Waits for a running turn: its edits are applied only while its conversation is open
  useEffect(() => {
    if (!isOpen || !conversationId || isStreaming) return;
    selectConversation(conversationId);
    void refetchConversations();
    onConversationOpened?.();
  }, [isOpen, conversationId, isStreaming]);

  useEffect(() => {
    if (!isOpen || conversationsLoading || conversationId || activeConversationId) return;
    if (conversations.length === 0) {
      createConversation();
    } else {
      selectConversation(conversations[0].id);
    }
  }, [isOpen, conversationsLoading, conversations.length]);

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming || !isConversationReady) return;
    setInput('');
    sendMessage(trimmed);
  }, [input, isStreaming, isConversationReady, sendMessage]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter also confirms a word in an input method (Tamil, Japanese…): that is not "send"
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  /** Opens the place a change was made. */
  const handleShow = useCallback(
    (target: ChangeTarget) => {
      if (builderContext.activeTab !== target.tab) navigate(`/dashboard/form/${formId}/builder/${target.tab}`);
      if (target.tab !== 'content') return;
      if (target.select.kind === 'field') setSelectedField(target.select.fieldId);
      else setSelection(target.select);
    },
    [builderContext.activeTab, formId, navigate, setSelectedField, setSelection]
  );

  const initialMessageSentRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      initialMessageSentRef.current = false;
      return;
    }
    if (!initialMessage || initialMessageSentRef.current) return;
    if (!isConversationReady || isStreaming) return;
    initialMessageSentRef.current = true;
    sendMessage(initialMessage);
  }, [isOpen, initialMessage, isConversationReady, isStreaming, sendMessage]);

  if (!isOpen) return null;

  const lastMsg = messages[messages.length - 1];
  const isLoading = (conversationsLoading || activeConvLoading) && messages.length === 0;
  const isEmpty = messages.length === 0 && !isStreaming && !isLoading;
  const lastAsks = lastMsg?.role === 'assistant' && lastMsg.parts.some((part) => isToolPart(part) && questionsOf(part));
  // A card of the last turn still waits for a decision: that comes before new ideas
  const lastWaits =
    lastMsg?.metadata?.cards === true &&
    lastMsg.parts.some((part) => isToolPart(part) && part.state === 'output-available' && isProposalOp(part.output) && !outcomesOf(lastMsg)[part.toolCallId]);
  const showChips = !isStreaming && isConversationReady && !errorKind && !lastAsks && !lastWaits && input === '';

  const chipButtons = chips.map((chip) => (
    <button
      key={chip.key}
      type="button"
      onClick={() => sendMessage(chip.prompt)}
      className={cn(
        'rounded-lg border border-border bg-background text-left text-xs text-foreground transition-colors hover:border-primary hover:bg-accent',
        isEmpty ? 'w-full px-3 py-2.5' : 'shrink-0 whitespace-nowrap px-2.5 py-1.5'
      )}
    >
      {isEmpty ? chip.prompt : chip.label}
    </button>
  ));

  return (
    <aside
      aria-label={t('panelAriaLabel')}
      className="fixed inset-0 z-40 flex h-full flex-col border-l border-border bg-background md:static md:z-auto md:w-[380px] md:shrink-0 2xl:w-[440px]"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <GradientSparkles size={16} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="mr-auto min-w-0 gap-1 px-2 text-sm font-semibold">
              <span className="truncate">{activeConversation?.title ?? t('title')}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem className="gap-2 text-xs" onClick={() => createConversation()}>
              <Plus className="h-3.5 w-3.5" />
              {t('newChat')}
            </DropdownMenuItem>
            {conversations.length > 0 && <DropdownMenuSeparator />}
            {conversations.map((conv: { id: string; title: string }) => (
              <DropdownMenuItem
                key={conv.id}
                className={cn('group text-xs', conv.id === activeConversationId && 'bg-accent')}
                onClick={() => selectConversation(conv.id)}
              >
                <span className="flex-1 truncate">{conv.title}</span>
                <button
                  type="button"
                  aria-label={t('delete')}
                  className="ml-2 rounded p-0.5 opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteConversation(conv.id);
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {onPreview && hasFields && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onPreview} data-testid="ai-preview">
            <Eye className="h-3.5 w-3.5" />
            {t('preview')}
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={t('closeAriaLabel')}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <ContextLine builderContext={builderContext} />

      {/* Messages — a polite live region so new assistant replies are announced */}
      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label={t('messagesAriaLabel')}
        className="flex-1 space-y-5 overflow-y-auto px-4 py-4"
      >
        {isLoading && <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-muted-foreground" />}
        {isEmpty && (
          <div className="space-y-4 pt-6">
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">{t(hasFields ? 'empty.editTitle' : 'empty.startTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('empty.hint')}</p>
            </div>
            {isConversationReady && <div className="space-y-2">{chipButtons}</div>}
          </div>
        )}
        {messages.map((msg, i) =>
          msg.role === 'user' ? (
            <UserBubble key={msg.id ?? `msg-${i}`} message={msg} />
          ) : (
            <AssistantMessage
              key={msg.id ?? `msg-${i}`}
              message={msg}
              formId={formId}
              isStreaming={isStreaming && msg === lastMsg}
              isLast={msg === lastMsg}
              outcomes={outcomesOf(msg)}
              onResult={(toolCallId, outcome, resultId) => resolveCard(msg.id, toolCallId, outcome, resultId)}
              onUndo={msg.id === undoableMessageId ? () => undoMessage(msg.id) : undefined}
              onAnswer={sendMessage}
              onShow={handleShow}
            />
          )
        )}
        {isStreaming && lastMsg?.role !== 'assistant' && <ThinkingDots />}
        {errorKind && (
          <div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100" data-testid="ai-error">
            <p>{t(`error.${errorKind}`, { values: { max: MAX_CHAT_MESSAGE_CHARS } })}</p>
            {canRetry && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={retry}>
                <RotateCcw className="h-3.5 w-3.5" />
                {t('error.retry')}
              </Button>
            )}
            {errorKind === 'credits' && <a href={pricingPath('paywall')} className="font-medium underline">{t('tokenMeter.upgrade')}</a>}
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="space-y-2 border-t border-border px-4 py-3">
        {showChips && !isEmpty && <div className="flex gap-1.5 overflow-x-auto pb-1">{chipButtons}</div>}
        <div className="flex items-end gap-2 rounded-xl border border-border bg-background px-3 py-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
          <textarea
            ref={inputRef}
            aria-label={t('inputAriaLabel')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={MAX_CHAT_MESSAGE_CHARS}
            placeholder={t('inputPlaceholder')}
            disabled={!isConversationReady}
            rows={1}
            className="max-h-40 min-h-6 flex-1 resize-none overflow-y-auto bg-transparent py-1 text-base leading-5 outline-none placeholder:text-muted-foreground disabled:opacity-50 md:text-sm"
          />
          {isStreaming ? (
            <Button size="icon" variant="outline" className="h-8 w-8 shrink-0" onClick={cancel} aria-label={t('stop')}>
              <Square className="h-3 w-3 fill-current" />
            </Button>
          ) : (
            <Button size="icon" className="h-8 w-8 shrink-0" onClick={handleSend} disabled={!input.trim() || !isConversationReady} aria-label={t('send')}>
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      <AITokenMeter organizationId={organizationId} />
    </aside>
  );
};

export default AIEditDrawer;
