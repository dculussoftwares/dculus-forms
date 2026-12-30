/**
 * What the builder chat reads from an assistant message. Mirrors the operations the backend tools
 * return (apps/backend/src/lib/aiFormEditTools.ts) and the outcomes it stores (aiChatHistory.ts).
 */
import type { UIMessage } from 'ai';

export type CardOutcome = 'applied' | 'draft' | 'dismissed' | 'undone';

export interface CardResult {
  outcome: CardOutcome;
  /** The automation a card created. */
  resultId?: string;
}

/** Key under which "Undo" of a turn's form edits is remembered, next to the per-card outcomes. */
export const FORM_EDITS = 'edits';

export interface ChatMessageMetadata {
  /** Set on turns whose cards are rendered from the message; older turns only show a note. */
  cards?: boolean;
  /** Findings of the AI check before publishing. */
  review?: boolean;
  outcomes?: Record<string, CardResult>;
}

export interface ToolPart {
  type: `tool-${string}`;
  toolCallId: string;
  state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error';
  input?: any;
  output?: any;
  errorText?: string;
}

export type FormEditAgentUIMessage = Omit<UIMessage<ChatMessageMetadata>, 'parts'> & {
  parts: Array<{ type: 'text'; text: string } | { type: 'reasoning'; text: string } | { type: 'step-start' } | ToolPart>;
};

export const isToolPart = (part: { type: string }): part is ToolPart => part.type.startsWith('tool-');
export const toolNameOf = (part: ToolPart): string => part.type.slice(5);

/** True once a tool step has finished, successfully or not. */
export function isToolSettled(part: { state?: string }): boolean {
  return part.state === 'output-available' || part.state === 'output-error';
}

/**
 * True when a tool step failed: the SDK reports a thrown error as `output-error`, and the form
 * tools return `{ error }` (so the model can recover) instead of an operation.
 */
export function isToolFailed(part: { state?: string; output?: unknown }): boolean {
  if (part.state === 'output-error') return true;
  const output = part.output as { error?: unknown } | undefined;
  return part.state === 'output-available' && typeof output?.error === 'string';
}

// ── Cards: operations that wait for the user ─────────────────────────────────

export interface AISettingChange {
  setting: string;
  /** New value; null switches the setting off (no limit, no date). */
  value: string | number | boolean | null;
}

export type AutomationSummaryAction =
  | { type: 'email'; recipients: string | null; recipientFieldLabel: string | null; subject: string; message?: string }
  | { type: 'webhook'; url: string }
  | { type: 'google-sheets' | 'microsoft-sheets'; fileName: string | null };

export interface AutomationSummary {
  trigger:
    | { kind: 'submission' }
    | { kind: 'schedule'; frequency: 'daily' | 'weekly' | 'monthly'; dayOfWeek: string | null; dayOfMonth: number | null; time: string; timezone: string };
  combinator: 'all' | 'any';
  conditions: Array<{ fieldLabel: string; operator: string; value: string | null }>;
  wait: { amount: number; unit: 'minutes' | 'hours' | 'days' } | null;
  actions: AutomationSummaryAction[];
}

export type DestructiveOp =
  | {
      type: 'PROPOSE_DELETE_FIELDS';
      /** `kind` marks layout blocks (a grid, with its column count, or rich text) so the card can name them. */
      fields: Array<{ fieldId: string; label: string; responseCount: number; kind?: 'grid' | 'richtext'; columns?: number }>;
    }
  | { type: 'PROPOSE_DELETE_PAGE'; pageId: string; pageTitle: string; fieldCount: number; fieldIds: string[]; responseCount: number }
  | { type: 'PROPOSE_FIELD_TYPE_CHANGE'; fieldId: string; label: string; currentType: string; newFieldType: string; responseCount: number }
  | { type: 'PROPOSE_DELETE_CONDITION_RULE'; ruleId: string; ruleSummary: string };

export interface AutomationCreateOp {
  type: 'PROPOSE_CREATE_AUTOMATION';
  name: string;
  triggerType: 'form.submitted' | 'schedule';
  triggerConfig: { cron: string; timezone: string } | null;
  graph: { nodes: any[]; edges: any[] };
  summary: AutomationSummary;
}

export type AutomationChangeOp =
  | { type: 'PROPOSE_UPDATE_AUTOMATION'; automationId: string; name: string; updates: { name?: string; enabled?: boolean } }
  | { type: 'PROPOSE_DELETE_AUTOMATION'; automationId: string; name: string };

export interface BrandKitOp {
  type: 'PROPOSE_APPLY_BRAND_KIT';
  /** null = stop following the kit and keep the current look as the form's own. */
  kitId: string | null;
  kitName: string | null;
  previousKitName: string | null;
}

export interface SettingsOp {
  type: 'PROPOSE_SETTINGS_CHANGE';
  /** updateForm `input.settings`: whole top-level keys, merged over the stored settings by the server. */
  settings: Record<string, unknown>;
  changes: AISettingChange[];
}

export type ProposalOp = DestructiveOp | AutomationCreateOp | AutomationChangeOp | BrandKitOp | SettingsOp;

export const isProposalOp = (op: any): op is ProposalOp =>
  typeof op?.type === 'string' && op.type.startsWith('PROPOSE_');

/** What every card gets: its operation, what the user decided, and how to report a decision. */
export interface ProposalCardProps<Op extends ProposalOp = ProposalOp> {
  op: Op;
  result?: CardResult;
  onResult: (outcome: CardOutcome, resultId?: string) => void;
  /** The turn is still running: the form may change under the card. */
  disabled?: boolean;
}

export interface AskUserQuestion {
  question: string;
  options: string[];
}

/** The questions of an askUser step, or null while they are still arriving or when the call was invalid (the AI asks again). */
export function questionsOf(part: ToolPart): AskUserQuestion[] | null {
  if (toolNameOf(part) !== 'askUser' || part.state !== 'input-available') return null;
  const questions = (part.input?.questions ?? []).filter(
    (item: any) => typeof item?.question === 'string' && Array.isArray(item.options)
  );
  return questions.length > 0 ? questions : null;
}
