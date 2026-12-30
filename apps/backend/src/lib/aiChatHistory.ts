/**
 * The conversation so far, as the model reads it: plain text turns only.
 *
 * The form itself is in <current_context> on every turn, so replaying old tool payloads would only
 * cost tokens. Each assistant turn instead carries one short note of what it did and what the user
 * decided about its cards, so "yes, turn it on" or "why isn't it sending?" still make sense.
 */
import { getToolName, isToolUIPart, type ModelMessage, type UIMessage } from 'ai';

export type CardOutcome = 'applied' | 'draft' | 'dismissed' | 'undone';
export const CARD_OUTCOMES: readonly CardOutcome[] = ['applied', 'draft', 'dismissed', 'undone'];

/** Outcome key for "Undo" of all form edits of a turn (the other keys are tool call ids). */
export const FORM_EDITS = 'edits';

/** Stored on an assistant message. `cards` marks turns whose cards are rendered from the message. */
export interface ChatMessageMetadata {
  cards?: boolean;
  /** Findings of the check before publishing; the chat offers to fix them. */
  review?: boolean;
  /** What the user decided, by tool call id; `resultId` is the automation that was created. */
  outcomes?: Record<string, { outcome: CardOutcome; resultId?: string }>;
}

/** Turns kept word for word; older ones are shortened. */
const RECENT_MESSAGES = 4;
const OLD_MESSAGE_CHARS = 300;

const OUTCOME_WORDS: Record<CardOutcome, string> = {
  applied: 'the user confirmed it',
  draft: 'the user saved it as a draft, not turned on',
  dismissed: 'the user declined it',
  undone: 'the user undid it',
};

const clip = (value: unknown, max: number): string => {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

const quotedList = (values: unknown[]): string => {
  const shown = values.slice(0, 12).map((value) => `"${clip(value, 60)}"`).join(', ');
  return values.length > 12 ? `${shown} and ${values.length - 12} more` : shown;
};

function describeOutput(output: any): string {
  switch (output?.type) {
    case 'BATCH': {
      const ops: any[] = Array.isArray(output.ops) ? output.ops : [];
      const fields = ops.filter((op) => op.type === 'ADD_FIELD').map((op) => op.label);
      const pages = ops.filter((op) => op.type === 'ADD_PAGE').map((op) => op.title);
      const moved = ops.filter((op) => op.type === 'RELOCATE_FIELD' || op.type === 'REORDER').length;
      return [
        pages.length > 0 && `added pages ${quotedList(pages)}`,
        fields.length > 0 && `added fields ${quotedList(fields)}`,
        ops.some((op) => op.type === 'ADD_RICH_TEXT') && 'added text blocks',
        moved > 0 && 'moved or copied fields',
      ].filter(Boolean).join('; ') || 'changed the form';
    }
    case 'ADD_CONDITION_RULE': return `added rule: ${clip(output.summary, 200)}`;
    case 'CHANGE_CONDITION_RULE': return `changed rule: ${clip(output.summary, 200)}`;
    case 'PROPOSE_CREATE_AUTOMATION': return `proposed automation "${clip(output.name, 80)}"`;
    case 'PROPOSE_SETTINGS_CHANGE':
      return `proposed settings ${(output.changes ?? []).map((change: any) => `${change.setting}=${change.value}`).join(', ')}`;
    default: return '';
  }
}

function describePart(part: any, metadata: ChatMessageMetadata | undefined): string {
  const name = getToolName(part);
  if (name === 'askUser') {
    // Rejected input (the model asked again right after): the user never saw it
    if (part.state === 'output-error') return '';
    const questions: any[] = Array.isArray(part.input?.questions) ? part.input.questions : [];
    return `asked ${questions.map((q) => `"${clip(q?.question, 200)}" (${(q?.options ?? []).map((o: unknown) => clip(o, 80)).join(' / ')})`).join(' and ')}`;
  }
  if (name === 'loadTools') return '';
  if (part.state !== 'output-available' || part.output?.error) return `${name} failed`;
  if (name === 'readLink') return `read the link ${clip(part.input?.url, 200)} (its content is not kept; open it again if needed)`;
  const done = describeOutput(part.output) || name;
  if (!String(part.output?.type ?? '').startsWith('PROPOSE_')) return done;
  const outcome = metadata?.outcomes?.[part.toolCallId]?.outcome;
  if (outcome && OUTCOME_WORDS[outcome]) return `${done}: ${OUTCOME_WORDS[outcome]}`;
  // Turns saved before outcomes were recorded say nothing rather than guess
  return metadata?.cards ? `${done}: the user has not answered yet` : done;
}

export function toModelHistory(messages: UIMessage[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  messages.forEach((message, index) => {
    if (message.role !== 'user' && message.role !== 'assistant') return;
    const parts: any[] = Array.isArray(message.parts) ? message.parts : [];
    // Messages persisted by older SDK versions may carry `content` instead of `parts`
    const written = parts.filter((part) => part?.type === 'text' && typeof part.text === 'string').map((part) => part.text.trim()).filter(Boolean).join('\n')
      || (typeof (message as any).content === 'string' ? (message as any).content : '');
    // Review findings are worked through one by one ("now number 5"), so they stay whole
    const isReview = (message.metadata as ChatMessageMetadata | undefined)?.review === true;
    const text = index < messages.length - RECENT_MESSAGES && !isReview ? clip(written, OLD_MESSAGE_CHARS) : written;
    if (message.role === 'user') {
      if (text) out.push({ role: 'user', content: text });
      return;
    }
    const metadata = message.metadata as ChatMessageMetadata | undefined;
    const notes = Array.from(new Set(parts.filter((part) => isToolUIPart(part)).map((part) => describePart(part, metadata)).filter(Boolean)));
    if (metadata?.outcomes?.[FORM_EDITS]?.outcome === 'undone') notes.push('the user then undid these form changes');
    const content = [text, notes.length > 0 ? `[done in this turn: ${notes.join('; ')}]` : ''].filter(Boolean).join('\n');
    if (content) out.push({ role: 'assistant', content });
  });
  return out;
}

/** Everything the user wrote in this chat, newest first. */
export const userTexts = (messages: UIMessage[], message: string): string[] => [
  message,
  ...messages
    .filter((entry) => entry.role === 'user')
    .flatMap((entry) => (entry.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])))
    .reverse(),
];

/** The text that decides which tool groups to preload: the message and the turn it answers. */
export function recentTexts(messages: UIMessage[], message: string): string[] {
  return [message, ...toModelHistory(messages.slice(-2)).map((entry) => String(entry.content))];
}
