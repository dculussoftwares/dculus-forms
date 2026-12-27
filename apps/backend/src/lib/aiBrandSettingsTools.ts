import { tool } from 'ai';
import { z } from 'zod';
import {
  DEFAULT_QUIZ_SETTINGS,
  isBotProtectionEnabled,
  isSaveProgressEnabled,
  sanitizeDesignTokens,
  sanitizeQuizSettings,
  type FormDesignTokens,
  type FormSettings,
  type QuizSettings,
} from '@dculus/types';
import { prisma } from './prisma.js';
import { isSelfHosted } from './edition.js';
import { botProtectionConfig } from './env.js';

/**
 * AI chat tools for two things that live in Postgres rather than the form's Y.js document:
 * the organisation's brand kits and the form's settings (`Form.settings`).
 *
 * Neither is applied here. Brand kit links and settings changes are proposals: the builder
 * shows a card and, after the user confirms, applies them through the same GraphQL mutations
 * the kit picker (`setFormBrandKit`) and the settings page (`updateForm`) use, so the server
 * checks (form access, brand lock, OWNER-only settings) stay the final gate.
 */

/** The settings the AI may propose. Each maps onto one `updateForm` settings key. */
export const AI_SETTING_KEYS = [
  'maxResponses',
  'openAt',
  'closeAt',
  'requireSignIn',
  'saveProgress',
  'botProtection',
  'quizEnabled',
  'quizPassPercent',
  'quizShowScore',
  'quizShowCorrectAnswers',
] as const;
export type AISettingKey = (typeof AI_SETTING_KEYS)[number];

export interface AISettingChange {
  setting: AISettingKey;
  /** The new value; null switches the setting off (no limit, no date). */
  value: string | number | boolean | null;
}

/** Same cap as the settings page (SubmissionLimitsSettings). */
export const MAX_RESPONSE_LIMIT = 10000;

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The instant a time-window boundary stands for, read the way timeWindowEnforcement.ts reads it. */
const boundaryInstant = (value: string, boundary: 'start' | 'end'): Date =>
  DATE_ONLY_RE.test(value) ? new Date(value + (boundary === 'start' ? 'T00:00:00' : 'T23:59:59')) : new Date(value);

const dateSchema = z
  .string()
  .refine((value) => DATE_ONLY_RE.test(value) || z.iso.datetime({ offset: true }).safeParse(value).success, {
    message: 'Use YYYY-MM-DD for a whole day, or an ISO 8601 date-time with a time zone offset',
  });

const settingsInputSchema = z.object({
  maxResponses: z
    .number()
    .int()
    .min(1)
    .max(MAX_RESPONSE_LIMIT)
    .nullable()
    .optional()
    .describe(`Stop accepting responses after this many (1-${MAX_RESPONSE_LIMIT}); null removes the limit`),
  openAt: dateSchema.nullable().optional().describe('Start accepting responses: YYYY-MM-DD (whole day) or ISO date-time with offset; null removes it'),
  closeAt: dateSchema.nullable().optional().describe('Stop accepting responses after: YYYY-MM-DD (through that day) or ISO date-time with offset; null removes it'),
  requireSignIn: z.boolean().optional().describe('Respondents must sign in to respond (form owner only)'),
  saveProgress: z.boolean().optional().describe('Signed-in respondents can save and resume later'),
  botProtection: z.boolean().optional().describe('Bot check (Turnstile) on the public form'),
  quizEnabled: z.boolean().optional().describe('Turn quiz grading on or off'),
  quizPassPercent: z.number().min(0).max(100).optional().describe('QUIZ: pass mark in percent'),
  quizShowScore: z.boolean().optional().describe('QUIZ: show respondents their total score'),
  quizShowCorrectAnswers: z.boolean().optional().describe('QUIZ: show respondents the correct answers'),
});
type SettingsInput = z.infer<typeof settingsInputSchema>;

type FormRecord = {
  organizationId: string;
  brandKitId: string | null;
  settings: unknown;
  organization: { brandLocked: boolean } | null;
};

type KitRecord = { id: string; name: string; isDefault: boolean; tokens: unknown };

/** One short line describing a kit's look, e.g. "primary #1d4ed8, fonts inter/lora, radius md". */
export function summarizeKitTokens(raw: unknown): string {
  const tokens: FormDesignTokens | undefined = sanitizeDesignTokens(raw);
  if (!tokens) return 'default look';
  const parts: string[] = [];
  if (tokens.primaryColor) parts.push(`primary ${tokens.primaryColor}`);
  if (tokens.surfaceColor) parts.push(`surface ${tokens.surfaceColor}`);
  if (tokens.headingFont || tokens.bodyFont) parts.push(`fonts ${tokens.headingFont ?? '-'}/${tokens.bodyFont ?? '-'}`);
  if (tokens.radius) parts.push(`radius ${tokens.radius}`);
  if (tokens.buttonStyle) parts.push(`buttons ${tokens.buttonStyle}`);
  if (tokens.logoKey) parts.push('logo');
  return parts.length > 0 ? parts.join(', ') : 'default look';
}

/** Kit names are typed by people: quote them as one JSON string, never as instructions. */
const quoteName = (name: string): string => JSON.stringify(name.replace(/[<>\r\n]+/g, ' ').slice(0, 80));

const LOCKED_ERROR =
  "The organisation's brand is locked, so only the organisation owner can change which brand kit this form uses or give it its own look. Nothing was changed; tell the user to ask the owner.";

export interface BrandSettingsToolOptions {
  formId?: string;
  /** The organisation the chat turn is billed to; must be the form's organisation. */
  organizationId?: string;
  /** The caller's organisation member role ('owner' | 'member'). */
  memberRole?: string;
  /** The caller's resolved form permission ('OWNER' | 'EDITOR' | ...). */
  formPermission?: string;
}

export function createBrandSettingsTools(opts: BrandSettingsToolOptions) {
  const { formId, organizationId, memberRole, formPermission } = opts;
  const isOrgOwner = memberRole === 'owner';
  const isFormOwner = formPermission === 'OWNER';
  // updateForm's settings are an EDITOR-level change (some keys need OWNER, checked per key)
  const canEditSettings = isFormOwner || formPermission === 'EDITOR';

  // One read per turn; later tool calls in the same turn reuse it.
  let formPromise: Promise<FormRecord | null> | null = null;
  const loadForm = (): Promise<FormRecord | null> => {
    if (!formId) return Promise.resolve(null);
    formPromise ??= prisma.form.findUnique({
      where: { id: formId },
      select: {
        organizationId: true,
        brandKitId: true,
        settings: true,
        organization: { select: { brandLocked: true } },
      },
    }) as Promise<FormRecord | null>;
    return formPromise;
  };

  /** The form, only when it belongs to the organisation this turn runs for. */
  const loadOwnForm = async (): Promise<FormRecord | null> => {
    const form = await loadForm();
    if (!form || !organizationId || form.organizationId !== organizationId) return null;
    return form;
  };

  const loadKits = async (orgId: string): Promise<KitRecord[]> =>
    (await prisma.organizationBrandKit.findMany({
      where: { organizationId: orgId },
      select: { id: true, name: true, isDefault: true, tokens: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    })) as KitRecord[];

  /**
   * Why a colour/font change must not be applied, or null when it may be. The builder disables
   * its style controls while a form follows a kit ("Customise this form" detaches it first), and
   * the brand lock puts a locked kit's look back for non-owners — so the AI refuses the same way
   * instead of making a change that would be overwritten.
   */
  const tokenEditRefusal = async (): Promise<{ error: string } | null> => {
    let form: FormRecord | null;
    try {
      form = await loadForm();
    } catch {
      return null; // the builder applies the same check before changing anything
    }
    if (!form?.brandKitId) return null;
    if (form.organization?.brandLocked && !isOrgOwner) return { error: LOCKED_ERROR };
    let kitName = 'the brand kit';
    try {
      const kit = await prisma.organizationBrandKit.findUnique({ where: { id: form.brandKitId }, select: { name: true } });
      if (kit?.name) kitName = `the brand kit ${quoteName(kit.name)}`;
    } catch {
      /* the name is only for the message */
    }
    return {
      error: `This form follows ${kitName}, so its colours and fonts come from the kit. Nothing was changed. To give this form its own look, first propose detaching it with applyBrandKit (kitId null); the style can be changed after the user confirms.`,
    };
  };

  const listBrandKits = tool({
    description:
      "List the organisation's brand kits: id|\"name\"|default|look. Also says which kit this form follows and whether the brand is locked. Call before applyBrandKit.",
    inputSchema: z.object({}),
    execute: async () => {
      const form = await loadOwnForm();
      if (!form) return { error: 'Brand kits are unavailable for this form.' };
      const kits = await loadKits(form.organizationId);
      const locked = form.organization?.brandLocked === true;
      const current = kits.find((kit) => kit.id === form.brandKitId);
      return {
        summary: `${kits.length} brand kit${kits.length !== 1 ? 's' : ''}`,
        followsKit: current ? quoteName(current.name) : null,
        locked,
        // Under a lock, non-owners may only bring an unlinked form back to the default kit
        canChooseAnyKit: !locked || isOrgOwner,
        kits: kits.map(
          (kit) => `${kit.id}|${quoteName(kit.name)}|${kit.isDefault ? 'default' : '-'}|${summarizeKitTokens(kit.tokens)}`
        ),
      };
    },
  });

  const applyBrandKit = tool({
    description:
      "PROPOSAL: make this form follow one of the organisation's brand kits (its colours, fonts and logo), or kitId null to stop following it and keep the current look as the form's own. User must confirm in the card.",
    inputSchema: z.object({
      kitId: z
        .string()
        .min(1)
        .nullable()
        .describe('Kit id from listBrandKits (or its exact name); "default" for the default kit; null to detach'),
      rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
    }),
    execute: async ({ kitId, rationale }) => {
      const form = await loadOwnForm();
      if (!form) return { error: 'Brand kits are unavailable for this form.' };
      const kits = await loadKits(form.organizationId);
      const locked = form.organization?.brandLocked === true && !isOrgOwner;
      const current = kits.find((kit) => kit.id === form.brandKitId) ?? null;

      if (kitId === null) {
        if (!form.brandKitId) return { error: 'This form does not follow a brand kit, so there is nothing to detach.' };
        if (locked) return { error: LOCKED_ERROR };
        return {
          type: 'PROPOSE_APPLY_BRAND_KIT' as const,
          kitId: null,
          kitName: null,
          previousKitName: current?.name ?? null,
          rationale,
        };
      }

      if (kits.length === 0) {
        return { error: 'This organisation has no brand kits yet. The owner can create one under Settings, Brand.' };
      }
      const wanted = kitId.trim().toLowerCase();
      const byName = kits.filter((kit) => kit.name.trim().toLowerCase() === wanted);
      const kit =
        kits.find((candidate) => candidate.id === kitId) ??
        (wanted === 'default' ? kits.find((candidate) => candidate.isDefault) : undefined) ??
        (byName.length === 1 ? byName[0] : undefined);
      if (!kit) {
        return { error: `No brand kit matches "${kitId}". Kits: ${kits.map((k) => quoteName(k.name)).join(', ')}.` };
      }
      if (kit.id === form.brandKitId) {
        return { error: `This form already follows the brand kit ${quoteName(kit.name)}. Nothing to change.` };
      }
      if (locked) {
        // Same rule as setFormBrandKit: a non-owner may only bring an unlinked form back to the default kit
        const defaultKit = kits.find((candidate) => candidate.isDefault) ?? kits[0];
        if (form.brandKitId || kit.id !== defaultKit?.id) return { error: LOCKED_ERROR };
      }
      return {
        type: 'PROPOSE_APPLY_BRAND_KIT' as const,
        kitId: kit.id,
        kitName: kit.name,
        previousKitName: current?.name ?? null,
        rationale,
      };
    },
  });

  const getFormSettings = tool({
    description:
      'Read the form settings: response limit, open/close dates, sign-in, save progress, bot check, quiz. Call before proposeSettingsChange.',
    inputSchema: z.object({}),
    execute: async () => {
      const form = await loadOwnForm();
      if (!form) return { error: 'Settings are unavailable for this form.' };
      const settings = (form.settings ?? {}) as FormSettings;
      const limits = settings.submissionLimits;
      const window = limits?.timeWindow?.enabled ? limits.timeWindow : undefined;
      const quiz = settings.quiz;
      return {
        maxResponses: limits?.maxResponses?.enabled ? limits.maxResponses.limit : null,
        openAt: window?.startDate || null,
        closeAt: window?.endDate || null,
        requireSignIn: settings.accessControl?.enabled === true,
        collectRespondentEmail: settings.collectRespondentEmail === true,
        saveProgress: isSaveProgressEnabled(settings),
        botProtection: isBotProtectionEnabled(settings),
        quiz: quiz?.enabled
          ? {
              passPercent: quiz.passThresholdPercent ?? null,
              showScore: quiz.respondentVisibility?.totalScore === true,
              showCorrectAnswers: quiz.respondentVisibility?.correctAnswers === true,
            }
          : null,
        canEdit: canEditSettings,
        ownerOnly: ['requireSignIn'],
      };
    },
  });

  /** Builds the `updateForm` settings payload (whole top-level keys) and the change list. */
  const buildSettingsChange = (
    settings: FormSettings,
    input: SettingsInput
  ): { settings: Partial<FormSettings>; changes: AISettingChange[] } | { error: string } => {
    const out: Partial<FormSettings> = {};
    const changes: AISettingChange[] = [];

    // submissionLimits is replaced as a whole (updateForm merges top-level keys only)
    const touchesLimits = input.maxResponses !== undefined || input.openAt !== undefined || input.closeAt !== undefined;
    if (touchesLimits) {
      const current = settings.submissionLimits ?? {};
      const maxResponses =
        input.maxResponses === undefined
          ? current.maxResponses
          : input.maxResponses === null
            ? { enabled: false, limit: current.maxResponses?.limit || 100 }
            : { enabled: true, limit: input.maxResponses };
      if (input.maxResponses !== undefined) changes.push({ setting: 'maxResponses', value: input.maxResponses });

      let timeWindow = current.timeWindow;
      if (input.openAt !== undefined || input.closeAt !== undefined) {
        const keep = current.timeWindow?.enabled ? current.timeWindow : undefined;
        const startDate = input.openAt === undefined ? keep?.startDate || undefined : input.openAt ?? undefined;
        const endDate = input.closeAt === undefined ? keep?.endDate || undefined : input.closeAt ?? undefined;
        if (startDate && endDate && boundaryInstant(endDate, 'end') <= boundaryInstant(startDate, 'start')) {
          return { error: 'The close date must be after the open date. Nothing was proposed.' };
        }
        if (input.closeAt && boundaryInstant(input.closeAt, 'end') <= new Date()) {
          return { error: `The close date ${input.closeAt} is already in the past. Ask the user for a future date.` };
        }
        timeWindow = startDate || endDate ? { enabled: true, startDate, endDate } : { enabled: false };
        if (input.openAt !== undefined) changes.push({ setting: 'openAt', value: input.openAt });
        if (input.closeAt !== undefined) changes.push({ setting: 'closeAt', value: input.closeAt });
      }
      out.submissionLimits = {
        ...(maxResponses && { maxResponses: { enabled: maxResponses.enabled, limit: maxResponses.limit } }),
        ...(timeWindow && {
          timeWindow: {
            enabled: timeWindow.enabled,
            ...(timeWindow.startDate && { startDate: timeWindow.startDate }),
            ...(timeWindow.endDate && { endDate: timeWindow.endDate }),
          },
        }),
      };
    }

    if (input.requireSignIn !== undefined) {
      // Changing who can respond needs form OWNER (updateForm checks it too)
      if (!isFormOwner) {
        return {
          error:
            'Only the form owner can change whether respondents must sign in. Nothing was proposed; tell the user to ask the form owner.',
        };
      }
      out.accessControl = input.requireSignIn
        ? { enabled: true, requireSignIn: true, allowedDomains: settings.accessControl?.allowedDomains ?? [] }
        : { enabled: false, requireSignIn: false, allowedDomains: [] };
      changes.push({ setting: 'requireSignIn', value: input.requireSignIn });
    }

    if (input.saveProgress !== undefined) {
      out.saveProgress = { enabled: input.saveProgress };
      changes.push({ setting: 'saveProgress', value: input.saveProgress });
    }
    if (input.botProtection !== undefined) {
      if (input.botProtection && isSelfHosted() && !botProtectionConfig.turnstileSecretKey) {
        return {
          error:
            'Bot protection is not set up on this instance (it needs Cloudflare Turnstile keys). Nothing was proposed; tell the user to ask their administrator.',
        };
      }
      out.botProtection = { enabled: input.botProtection };
      changes.push({ setting: 'botProtection', value: input.botProtection });
    }

    const touchesQuiz =
      input.quizEnabled !== undefined ||
      input.quizPassPercent !== undefined ||
      input.quizShowScore !== undefined ||
      input.quizShowCorrectAnswers !== undefined;
    if (touchesQuiz) {
      const existing = sanitizeQuizSettings(settings.quiz);
      const enabled = input.quizEnabled ?? existing?.enabled ?? false;
      if (!enabled && input.quizEnabled === undefined) {
        return { error: 'Quiz grading is off for this form. Turn it on (quizEnabled true) before changing quiz options.' };
      }
      const base: QuizSettings = existing ?? DEFAULT_QUIZ_SETTINGS;
      const next = sanitizeQuizSettings({
        ...base,
        enabled,
        ...(input.quizPassPercent !== undefined && { passThresholdPercent: input.quizPassPercent }),
        respondentVisibility: {
          ...base.respondentVisibility,
          ...(input.quizShowScore !== undefined && { totalScore: input.quizShowScore }),
          ...(input.quizShowCorrectAnswers !== undefined && { correctAnswers: input.quizShowCorrectAnswers }),
        },
      });
      if (!next) return { error: 'Those quiz settings are not valid. Nothing was proposed.' };
      out.quiz = next;
      if (input.quizEnabled !== undefined) changes.push({ setting: 'quizEnabled', value: input.quizEnabled });
      if (input.quizPassPercent !== undefined) changes.push({ setting: 'quizPassPercent', value: input.quizPassPercent });
      if (input.quizShowScore !== undefined) changes.push({ setting: 'quizShowScore', value: input.quizShowScore });
      if (input.quizShowCorrectAnswers !== undefined) {
        changes.push({ setting: 'quizShowCorrectAnswers', value: input.quizShowCorrectAnswers });
      }
    }

    if (changes.length === 0) return { error: 'No setting to change. Name at least one setting.' };
    return { settings: out, changes };
  };

  const proposeSettingsChange = tool({
    description:
      'PROPOSAL: change form settings: response limit, open/close date, require sign-in, save progress, bot check, quiz grading options. User must confirm in the card. Send only the settings to change.',
    inputSchema: settingsInputSchema.extend({
      rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
    }),
    execute: async ({ rationale, ...input }) => {
      const form = await loadOwnForm();
      if (!form) return { error: 'Settings are unavailable for this form.' };
      const built = buildSettingsChange((form.settings ?? {}) as FormSettings, input);
      if ('error' in built) return built;
      return { type: 'PROPOSE_SETTINGS_CHANGE' as const, settings: built.settings, changes: built.changes, rationale };
    },
  });

  const refusingSettingsTool = tool({
    description: proposeSettingsChange.description,
    inputSchema: proposeSettingsChange.inputSchema,
    execute: async () => ({
      error:
        "You need edit access to this form to change its settings. Nothing was proposed; tell the user to ask the form's owner.",
    }),
  });

  const setThankYouMessage = tool({
    description:
      'Replace the thank-you screen shown after submitting. HTML: <h1> heading + <p> text only. Keep every {{fieldId}} recall token already in it.',
    inputSchema: z.object({
      content: z.string().min(1).max(10000).describe('HTML, e.g. <h1>Thanks!</h1><p>We will reply within a day.</p>'),
    }),
    execute: async ({ content }) => ({ type: 'SET_THANK_YOU_MESSAGE' as const, content }),
  });

  return {
    tools: {
      listBrandKits,
      applyBrandKit,
      getFormSettings,
      proposeSettingsChange: canEditSettings ? proposeSettingsChange : refusingSettingsTool,
      setThankYouMessage,
    },
    tokenEditRefusal,
  };
}

export type BrandSettingsOperation =
  | { type: 'PROPOSE_APPLY_BRAND_KIT'; kitId: string | null; kitName: string | null; previousKitName: string | null; rationale: string }
  | { type: 'PROPOSE_SETTINGS_CHANGE'; settings: Partial<FormSettings>; changes: AISettingChange[]; rationale: string }
  | { type: 'SET_THANK_YOU_MESSAGE'; content: string };
