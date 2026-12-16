import { ToolLoopAgent, InferAgentUIMessage, isStepCount, pruneMessages, type ModelMessage } from 'ai';
import { getRoutedModel, buildPromptCacheOptions } from './ai.js';
import { createFormEditTools, type ToolTier } from './aiFormEditTools.js';

const COMPACTION_THRESHOLD_TOKENS = 50_000;
const estimateTokens = (msgs: ModelMessage[]) => JSON.stringify(msgs).length / 4;

export interface FormEditAgentOptions {
  /** System prompt. Keep this BYTE-STABLE across turns so the prefix cache hits. */
  instructions?: string;
  /** Stable per-conversation key for prefix-cache affinity (the conversation id). */
  cacheKey?: string;
  /** Omit read tools (listFields/getField) when the form snapshot is already in context. */
  includeReadTools?: boolean;
  /** Form id — lets delete/convert tools query response counts for confirmation warnings. */
  formId?: string;
  /**
   * Model tier for two-tier routing:
   *   'nano' → fast deployment, isStepCount(8)     — simple CRUD ops + questions
   *   'mini' → primary deployment, isStepCount(15) — complex analysis, remix, bulk edits
   * (Both deployments currently serve the same model, gpt-6-luna.)
   * Defaults to 'mini' (existing behaviour) so callers not yet routing remain unaffected.
   */
  modelTier?: 'nano' | 'mini';
  /**
   * Tool tier for conditional tool inclusion.
   * Defaults to 'full' (all tools) so callers not yet routing remain unaffected.
   */
  toolTier?: ToolTier;
  /**
   * True when the caller's resolved form permission is OWNER. Gates the plugin
   * (integration) tools — plugins send data to external systems, and the GraphQL
   * mutations they target require OWNER. Defaults to false (tools not offered).
   */
  canManagePlugins?: boolean;
  /** Builder flag for card forms, sent by the client (see createFormEditTools). */
  cardFormsEnabled?: boolean;
  /** Signed-in user's address, for "email me" automations (aiAutomationTools.ts). */
  currentUserEmail?: string;
  /** Builder flag for grid layouts, sent by the client (see createFormEditTools). */
  gridLayoutEnabled?: boolean;
  /** Brand kit + settings tools: the turn's organisation (must own the form). */
  organizationId?: string;
  /** The caller's organisation member role ('owner' | 'member'); the brand lock binds non-owners. */
  memberRole?: string;
  /** The caller's resolved form permission; settings changes need EDITOR, sign-in changes OWNER. */
  formPermission?: string;
}

export function createFormEditAgent(
  schema: Parameters<typeof createFormEditTools>[0],
  options: FormEditAgentOptions = {}
) {
  const { instructions, cacheKey, includeReadTools = true, formId, modelTier = 'mini', toolTier = 'full', canManagePlugins = false, cardFormsEnabled, currentUserEmail, gridLayoutEnabled, organizationId, memberRole, formPermission } = options;
  const tools = createFormEditTools(schema, { includeReadTools, formId, toolTier, canManagePlugins, cardFormsEnabled, currentUserEmail, gridLayoutEnabled, organizationId, memberRole, formPermission });
  const providerOptions = buildPromptCacheOptions(cacheKey);

  // nano handles simple single-step ops — cap at 8 steps to fail fast on unexpected loops.
  // mini handles complex multi-step ops — keep 15 steps for remix/merge/bulk analysis.
  const maxSteps = modelTier === 'nano' ? 8 : 15;

  return new ToolLoopAgent({
    model: getRoutedModel(modelTier),
    stopWhen: isStepCount(maxSteps),
    tools,
    // Set once on the constructor — the AI SDK merges call-level providerOptions into every
    // step of the tool loop, so the cache key reaches each model call.
    ...(providerOptions ? { providerOptions } : {}),
    prepareStep: ({ messages }) => {
      if (estimateTokens(messages) > COMPACTION_THRESHOLD_TOKENS) {
        return {
          messages: pruneMessages({
            messages,
            reasoning: 'all',
            toolCalls: 'before-last-3-messages',
            emptyMessages: 'remove',
          }),
        };
      }
      return undefined;
    },
    ...(instructions ? { instructions } : {}),
  });
}

export type FormEditAgentUIMessage = InferAgentUIMessage<ReturnType<typeof createFormEditAgent>>;
