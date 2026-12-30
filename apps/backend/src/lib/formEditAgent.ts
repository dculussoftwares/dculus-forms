import { ToolLoopAgent, isStepCount, pruneMessages, type InferAgentUIMessage, type ModelMessage } from 'ai';
import { getChatModel } from './ai.js';
import { createFormEditTools, type AIFormSchema, type FormEditToolOptions } from './aiFormEditTools.js';
import { CORE_TOOLS, LINK_TOOLS, READ_TOOLS, TOOL_GROUPS, TOOL_GROUP_NAMES, type ToolGroup } from './aiToolGroups.js';

const COMPACTION_THRESHOLD_TOKENS = 50_000;
/** A whole form takes 3-4 steps; the rest is room for a retry after a tool error. */
const MAX_STEPS = 12;
const estimateTokens = (msgs: ModelMessage[]) => JSON.stringify(msgs).length / 4;

export interface FormEditAgentOptions extends FormEditToolOptions {
  /** System prompt. Keep this BYTE-STABLE across turns so the prefix cache hits. */
  instructions?: string;
  /** Offer listFields/getField: the context cannot show the whole form. */
  includeReadTools?: boolean;
}

export function createFormEditAgent(schema: AIFormSchema, options: FormEditAgentOptions = {}) {
  const { instructions, toolGroups = [], includeReadTools = false, ...toolOptions } = options;
  const tools = createFormEditTools(schema, { ...toolOptions, toolGroups });
  type ToolName = keyof typeof tools;
  const available = new Set(Object.keys(tools));
  if (!toolOptions.links?.length) available.delete('readLink');
  if (toolGroups.length === TOOL_GROUP_NAMES.length) available.delete('loadTools');

  /** Always the same order, so adding a group only extends the cached prefix. */
  const activeTools = (groups: ReadonlySet<ToolGroup>): ToolName[] =>
    [
      ...CORE_TOOLS,
      ...(includeReadTools ? READ_TOOLS : []),
      ...LINK_TOOLS,
      ...TOOL_GROUP_NAMES.filter((group) => groups.has(group)).flatMap((group) => TOOL_GROUPS[group] as readonly string[]),
    ].filter((name) => available.has(name)) as ToolName[];

  return new ToolLoopAgent({
    model: getChatModel(),
    stopWhen: isStepCount(MAX_STEPS),
    tools,
    toolOrder: activeTools(new Set(TOOL_GROUP_NAMES)),
    prepareStep: ({ messages, steps }) => {
      const groups = new Set<ToolGroup>(toolGroups);
      for (const result of steps.flatMap((step) => step.toolResults)) {
        if (result?.toolName !== 'loadTools') continue;
        for (const group of (result.output as { loaded?: ToolGroup[] }).loaded ?? []) groups.add(group);
      }
      return {
        activeTools: activeTools(groups),
        ...(estimateTokens(messages) > COMPACTION_THRESHOLD_TOKENS && {
          messages: pruneMessages({ messages, reasoning: 'all', toolCalls: 'before-last-3-messages', emptyMessages: 'remove' }),
        }),
      };
    },
    ...(instructions ? { instructions } : {}),
  });
}

export type FormEditAgentUIMessage = InferAgentUIMessage<ReturnType<typeof createFormEditAgent>>;
