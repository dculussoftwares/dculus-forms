/**
 * Which tools the builder chat sends to the model.
 *
 * Every tool schema is paid for on every step, so a turn starts with a small core set that covers
 * building and everyday edits. The rest is split into groups. Keywords in the message preload the
 * groups it clearly needs (saving a step), and the model can load any group itself with
 * `loadTools`. Keywords therefore only ever save tokens: a typo, another language or a bare "yes"
 * never leaves the model without a tool.
 */
export const TOOL_GROUPS = {
  logic: ['upsertConditionRule', 'listConditionRules', 'changeConditionRule'],
  automations: ['proposeAutomation', 'listAutomations', 'updateAutomation', 'removeAutomation'],
  settings: ['proposeSettingsChange', 'getFormSettings'],
  brand: ['listBrandKits', 'applyBrandKit'],
  structure: ['moveFields', 'reorder', 'renamePage', 'removePage', 'updateRichText', 'createGrid', 'placeFieldsInGrid', 'removeFromGrid'],
} as const;

export type ToolGroup = keyof typeof TOOL_GROUPS;
export const TOOL_GROUP_NAMES = Object.keys(TOOL_GROUPS) as [ToolGroup, ...ToolGroup[]];

/** What each group is for, as `loadTools` tells the model. */
export const GROUP_PURPOSE: Record<ToolGroup, string> = {
  logic: 'show/hide/require/skip rules',
  automations: 'emails, webhooks, spreadsheets, summaries',
  settings: 'limits, dates, sign-in, bot check, quiz',
  brand: 'brand kits',
  structure: 'move, reorder, merge or rename pages, text blocks, side-by-side columns',
};

/** Always offered. The order is part of the cached prompt prefix: append, don't reorder. */
export const CORE_TOOLS = [
  'addFields',
  'updateFields',
  'removeFields',
  'proposeFieldTypeChange',
  'updateLayout',
  'setThankYouMessage',
  'askUser',
  // Last: it names only the groups a turn lacks, so everything before it stays cached
  'loadTools',
] as const;

/** Offered when the snapshot in the context cannot show everything (see shouldIncludeReadTools). */
export const READ_TOOLS = ['listFields', 'getField'] as const;

/** Offered when the user wrote a link in the chat. */
export const LINK_TOOLS = ['readLink'] as const;

// One small verb/noun list per group; matched against the last few messages, not just the latest.
// "email" alone is a request to send one; "email field" is a question on the form.
const GROUP_HINTS: Record<ToolGroup, RegExp> = {
  logic: /\b(if|when|unless|only|logic|conditions?|conditional(ly)?|rules?|show|hide|hidden|skip|jump|branch(es|ing)?|depend(s|ing)?|otherwise)\b/i,
  automations: /\b(e-?mails?(?! (address|fields?|questions?)\b)|mails?|notif(y|ies|ications?)|remind(er)?s?|webhooks?|automat\w*|integrat\w*|sheets?|excel|spreadsheets?|slack|zapier|crm|follow[- ]?ups?|every (day|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|daily|weekly|monthly|summary|digest)\b/i,
  settings: /\b(settings?|limits?|clos(e|es|ing)|open(s|ing)?|deadline|expir\w*|until|stop accepting|sign[- ]?in|log[- ]?in|captcha|bots?|spam|save progress|resume later|quiz|pass(ing)? (mark|score|percent\w*)|score|grad(e|es|ing))\b/i,
  brand: /\bbrand( kits?|ing)?\b/i,
  structure: /\b(mov(e|ing)|reorder|re-?arrange|reorgani[sz]e|merge|consolidat\w*|combine|swap|order|side by side|columns?|grid|rename|page titles?|delete (the |this )?\w* ?page|remove (the |this )?\w* ?page|text block|heading|paragraph)\b/i,
};

/** The groups worth preloading for these texts (the new message plus the turn it answers). */
export function predictToolGroups(texts: string[]): ToolGroup[] {
  const text = texts.join('\n');
  return TOOL_GROUP_NAMES.filter((group) => GROUP_HINTS[group].test(text));
}
