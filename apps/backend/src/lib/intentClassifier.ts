/**
 * Heuristic intent classifier for the AI chat form editor.
 *
 * Zero-latency classification via regex — no API call overhead.
 * Determines which model tier and tool tier to use for a given user message.
 *
 * Routing decisions:
 *   'simple'   → 'nano' tier (fast deployment)    + 'core' tools  (single ops: add, rename, remove, reorder)
 *   'complex'  → 'mini' tier (primary deployment) + 'full' tools  (analysis, remix, bulk validation)
 *   'question' → 'nano' tier (fast deployment)    + 'minimal' tools, skip ToolLoopAgent (no edits expected)
 *
 * Both deployments currently serve the same model (gpt-6-luna); see ai.ts.
 */

// Phase 2.1: type lives in @dculus/types. Re-exported for backward compat.
export type { IntentTier } from '@dculus/types/ai.js';
import type { IntentTier } from '@dculus/types/ai.js';

// Matches requests that are likely complex multi-step operations requiring the
// full mini model and all tools (analysis, bulk ops, remixing, merging pages).
/** Lookahead that rejects messages opening like a question ("how do I…", "can you explain…"). */
const NOT_A_QUESTION = '^(?!\\s*(how|why|what|explain|can\\s+you\\s+(explain|tell))\\b)';

const COMPLEX_PATTERNS: RegExp[] = [
  /\b(analy[sz]e|review|audit|assess|evaluate)\b/i,
  /\b(remix|transform|redesign|rebuild|rethink|reimagine)\b/i,
  /\b(suggest|recommend|propose)\b.{0,30}\b(validation|rules|improvements?|changes?|structure)\b/i,
  /\b(generate|create|build)\b.{0,30}\b(all|multiple|several|a\s+complete|a\s+full)\b/i,
  /\b(merge|combine|consolidate)\b.{0,20}\bpages?\b/i,
  /\b(reorgani[sz]e|restructure|refactor)\b/i,
  /\bmake\s+(this\s+form\s+)?better\b/i,
  /\bwhat('s|\s+is)\s+(wrong|missing|off)\b/i,
  /\bimprove\b.{0,30}\b(form|structure|flow|fields)\b/i,
  /\ball\s+(fields?|questions?)\b.{0,20}\b(required|optional|validation)\b/i,
  /\b(apply|add)\b.{0,20}\bvalidation\b.{0,30}\b(all|every|each)\b/i,
  /\bconvert\b.{0,30}\b(into|to)\b.{0,30}\b(form|survey|quiz)\b/i,
  // Whole-form translation touches every field, page title and the intro (many steps)
  new RegExp(`${NOT_A_QUESTION}.*\\b(translate|translation)\\b`, 'i'),
  // ── Edits that only full-tier tools can perform ────────────────────────────
  // The 'core' tier has no upsertConditionRule, proposeFieldTypeChange or relocateField, so
  // routing these as 'simple' leaves the model unable to act (it can only describe the change).
  // Each pattern starts with NOT_A_QUESTION so "How do I show X only when Y?" stays a question.
  // Conditional logic → upsertConditionRule
  new RegExp(`${NOT_A_QUESTION}.*\\b(show|hide|skip|jump)\\b.{0,80}\\b(if|when|unless|only\\s+(if|when|for))\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(add|create|set\\s*up|make|use)\\b.{0,30}\\b(conditions?|conditional|logic|rules?|branching)\\b`, 'i'),
  // Existing logic → listConditionRules + proposeConditionChange (full tier only). Deliberately
  // NOT gated by NOT_A_QUESTION: "why doesn't my rule work?" needs the rules, which a no-tool
  // question turn cannot see. Each pattern needs a fix/disable verb or a "broken" signal, so
  // "How do conditions work?" stays a question.
  /\b(fix|repair|debug|troubleshoot|check|clean\s*up)\b.{0,40}\b(logic|conditions?|conditional|rules?|branching)\b/i,
  /\b(logic|conditions?|rules?|branching)\b.{0,40}\b(broken|not\s+working|(does|is|do|are)\s*n[o']t\s+work(ing)?|wrong|failing|never\s+(fires?|works?|shows?))\b/i,
  /\bwhy\b.{0,40}\b(isn'?t|aren'?t|doesn'?t|don'?t|won'?t|not|never)\b.{0,40}\b(show(s|ing|n)?|appear(s|ing)?|hid(e|es|ing|den)|skip(s|ping)?|work(s|ing)?|fir(e|es|ing)|trigger(s|ing)?)\b/i,
  /\b(disable|enable|turn\s+(off|on)|switch\s+(off|on)|pause|delete|remove|edit|change|update|replace)\b.{0,40}\b(rules?|conditions?|logic|branching)\b/i,
  /\b(list|show\s+me)\b.{0,20}\b(my|the|all|existing|current)\b.{0,15}\b(rules|conditions|logic)\b/i,
  /\bwhat\b.{0,20}\b(rules|conditions|logic)\b.{0,20}\b(does|do|are|is)\b.{0,20}\b(this|my|the)\s+form\b/i,
  // Field type change → proposeFieldTypeChange
  new RegExp(
    `${NOT_A_QUESTION}.*\\b(change|convert|turn|switch|make)\\b.{0,40}\\b(field|question|input|it)\\b.{0,15}\\b(to|into)\\s+(an?\\s+)?(dropdown|select|radio|checkbox(es)?|multiple[-\\s]choice|text\\s*area|paragraph|number|date|email|phone|file|hidden\\s+field|url|website|link|time|yes[-/\\s]?no|slider|image\\s+choice|picture\\s+choice|signature|matrix|likert|address|ranking|rank(ed)?\\s+list)\\b`,
    'i'
  ),
  // Cross-page move/copy → relocateField (same-page moves stay 'simple' via reorder)
  new RegExp(`${NOT_A_QUESTION}.*\\b(move|copy|duplicate)\\b.{0,50}\\b(to|onto|into)\\b.{0,30}\\bpage\\b`, 'i'),
  // ── Automation requests ─────────────────────────────────────────────────────
  // Always complex regardless of phrasing simplicity: automation tools are full-tier only,
  // and automations have external side effects that warrant the mini model. Patterns are
  // deliberately scoped to webhook/notification/spreadsheet phrasing (users also say "plugin" or
  // "integration") so the mini-model cost doesn't leak onto unrelated requests.
  /\bwebhooks?\b/i,
  /\b(plugin|integration|automation)s?\b/i,
  /\b(send|sends|fire|trigger|notify|alert)\b.{0,50}\b(email|notification|message)\b/i,
  /\b(email|notify|alert)\b.{0,40}\b(me|us|when|on|after|every)\b.{0,40}\b(submit|submission|response|filled)/i,
  // "send responses to Google Sheets", "add each submission to an Excel file"
  new RegExp(`${NOT_A_QUESTION}.*\\b(send|add|save|sync|log|push|export|copy|append|write|connect)\\b.{0,60}\\b(google\\s+sheets?|excel|spreadsheets?)\\b`, 'i'),
  // "email me when someone answers yes": an automation request even without "submit" wording
  new RegExp(`${NOT_A_QUESTION}.*\\b(email|notify|alert)\\s+(me|us)\\b`, 'i'),
  // Scheduled or delayed workflows → proposeAutomation ("every Monday send a summary",
  // "weekly digest", "send a follow-up 3 days later")
  new RegExp(`${NOT_A_QUESTION}.*\\b(every|each)\\s+(day|week|month|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b`, 'i'),
  /\b(daily|weekly|monthly)\b.{0,30}\b(summary|summaries|digest|report|email|update)s?\b/i,
  /\bfollow[-\s]?up\b.{0,40}\b(email|message|later|after)\b/i,
  // ── Grid layout (columns side by side) → createGrid / placeFieldsInGrid / removeFromGrid ──
  // Full-tier tools: a grid is created, then questions are added or moved into its columns.
  new RegExp(`${NOT_A_QUESTION}.*\\b(side[-\\s]+by[-\\s]+side|next\\s+to\\s+each\\s+other|same\\s+row|in\\s+(one|a)\\s+row)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(two|three|four|2|3|4|multi(ple)?)[-\\s]+columns?\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(grids?|column\\s+layout|(in|into)\\s+(\\w+\\s+)?columns)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(ungroup|un-group)\\b`, 'i'),
  // ── Brand kits and form settings ────────────────────────────────────────────
  // listBrandKits/applyBrandKit, getFormSettings/proposeSettingsChange and setThankYouMessage
  // are full-tier only, so these requests must not land on 'simple' (core) or 'question'.
  new RegExp(`${NOT_A_QUESTION}.*\\bbrand(ing)?\\s*kits?\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(use|apply|switch\\s+to|follow|match)\\b.{0,30}\\b(our|my|the|company|org(ani[sz]ation)?'?s?)\\s+brand(ing)?\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(thank[-\\s]?you|thanks|confirmation|ending|end)\\s+(message|screen|page|text|note)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(close|stop|end|limit|cap|disable)\\b.{0,40}\\b(after|at)\\s+\\d+\\s*(responses?|submissions?|entries|replies)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(response|submission)\\s+(limit|cap|deadline)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(close|open|stop\\s+accepting|start\\s+accepting|deadline)\\b.{0,30}\\b(the\\s+form|responses|submissions|on|at|by|after|from)\\b.{0,30}(\\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next|end\\s+of)`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(require|need|must|force|turn\\s+(on|off)|enable|disable)\\b.{0,30}\\b(sign[-\\s]?in|log[-\\s]?in)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(save[-\\s](and[-\\s])?resume|save\\s+progress|bot\\s+(protection|check)|captcha|turnstile)\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(form|quiz)\\s+settings?\\b`, 'i'),
  new RegExp(`${NOT_A_QUESTION}.*\\b(pass(ing)?\\s+(mark|score|threshold|percent(age)?)|show\\b.{0,20}\\b(score|correct\\s+answers|results))\\b`, 'i'),
];

// Matches requests that are likely pure questions (no edits) — no tool loop needed.
const QUESTION_PATTERNS: RegExp[] = [
  /\bwhat\b.{0,30}\b(field\s+types?|types?\s+of\s+fields?|can\s+you\s+do|support)\b/i,
  /\bhow\s+(do|can|should)\b/i,
  /\bcan\s+you\s+(help|explain|tell|show|list)\b/i,
  /\bwhat('s|\s+is)\b.{0,30}\b(the\s+difference|a\s+[a-z]+\s+field)\b/i,
  /\bdo\s+you\s+(support|have|know)\b/i,
  /\bexplain\b/i,
  /\bwhat\s+are\s+(the\s+)?(options|available|supported)\b/i,
];

// Matches clear simple single-operation requests.
// These take priority over question patterns to avoid mis-routing "add a text field" as a question.
const SIMPLE_PATTERNS: RegExp[] = [
  /\b(add|create|insert|put|include)\b.{0,30}\b(field|question|input|dropdown|checkbox|radio|email|number|date|text|file)\b/i,
  /\b(rename|change\s+(the\s+)?name\s+of|relabel)\b/i,
  /\b(remove|delete|get\s+rid\s+of)\b.{0,30}\b(field|question|page)\b/i,
  /\b(make|set)\b.{0,30}\b(required|optional|mandatory)\b/i,
  /\b(reorder|move|swap|rearrange|drag)\b.{0,30}\b(field|page|question|order)\b/i,
  /\b(update|change|edit|modify)\b.{0,30}\b(label|placeholder|hint|options?|title|description)\b/i,
  /\b(add|create|insert)\b.{0,20}\bpage\b/i,
  /\b(rename|change\s+(the\s+)?title\s+of)\b.{0,20}\bpage\b/i,
  /\b(move|copy)\b.{0,30}\b(field|question)\b.{0,20}\b(to|onto|into)\b/i,
  /\bchange\b.{0,30}\bbutton\b/i,
  /\bupdate\b.{0,30}\b(intro|header|cta)\b/i,
  // Rich text blocks → addRichText / updateRichText (core tier)
  /\b(add|create|insert|put|include|write)\b.{0,30}\b(heading|header|paragraph|text\s+block|rich\s+text|instructions?|note|section\s+title|description)\b/i,
  /\b(update|change|edit|rewrite|reword)\b.{0,30}\b(heading|paragraph|text\s+block|rich\s+text|instructions)\b/i,
];

/**
 * A letter from a non-Latin script (Tamil, Devanagari, …). The patterns here are English-only,
 * so such a message could never match a complex pattern and used to fall through to 'simple'
 * (core tools: no conditions, type changes or cross-page moves).
 */
const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u;

/**
 * Classify a user message into an intent tier.
 * Order: complex → simple → non-Latin text → question → fallback to 'simple'
 * Non-Latin messages without a clear English simple match go to 'complex': the English regexes
 * cannot read them, and both model tiers now cost the same, so this only widens the tool set.
 */
export function classifyIntent(message: string): IntentTier {
  const trimmed = message.trim();
  if (!trimmed) return 'simple';

  // Complex check first — these take highest priority as they need the more capable model
  if (COMPLEX_PATTERNS.some((p) => p.test(trimmed))) return 'complex';

  // Simple single-op check next — catches "add email field" before question check
  if (SIMPLE_PATTERNS.some((p) => p.test(trimmed))) return 'simple';

  // Tamil (or any other non-Latin) message: the English patterns can't classify it
  if (NON_LATIN_LETTER.test(trimmed)) return 'complex';

  // Pure question — no edits expected, skip tool loop
  if (QUESTION_PATTERNS.some((p) => p.test(trimmed))) return 'question';

  // Ambiguous / short messages — default to simple (nano, cost-saving)
  return 'simple';
}

/**
 * Maps an intent tier to the appropriate model tier.
 * 'simple' and 'question' use nano; 'complex' uses mini.
 */
export function intentToModelTier(intent: IntentTier): 'nano' | 'mini' {
  return intent === 'complex' ? 'mini' : 'nano';
}

/**
 * Maps an intent tier to the appropriate tool tier.
 * 'question' → 'minimal' (no heavy tool schemas)
 * 'simple'   → 'core'    (CRUD tools, no proposals/relocation)
 * 'complex'  → 'full'    (all tools)
 */
export function intentToToolTier(intent: IntentTier): 'minimal' | 'core' | 'full' {
  if (intent === 'question') return 'minimal';
  if (intent === 'simple') return 'core';
  return 'full';
}
