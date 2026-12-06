import { applyBrandToNewFormSchema, isBrandLocked } from './brandKitService.js';
import {
  Form as IForm,
  FormSchema,
  FormPage,
  FormField,
  FormLayout,
  ThemeType,
  SpacingType,
  LayoutCode,
  PageModeType,
  DEFAULT_THANK_YOU_CONTENT
} from '@dculus/types';
import { initializeHocuspocusDocument } from './hocuspocus.js';
import { generateShortUrl, generateId } from '@dculus/utils';
import { sendFormPublishedNotification } from './emailService.js';
import { checkFormAccess, PermissionLevel } from '../graphql/resolvers/formSharing.js';
import { randomUUID } from 'crypto';
import { getFormSchemaFromHocuspocus } from './hocuspocus.js';
import { copyFileForForm } from './fileUploadService.js';
import { disableFormIntegrations } from './formDeletionCleanup.js';
import { formRepository, createFormRepository } from '../repositories/index.js';
import type { Prisma } from '#prisma-client';
import { withPrisma } from '../repositories/baseRepository.js';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { audit } from '../lib/audit.js';
import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import {
  mergeFormSettings,
  hasAccessControlChanged,
  hasCollectRespondentEmailChanged,
} from '../lib/formSettingsAccess.js';
import { copyAutomationsToForm } from './automation/copyAutomation.js';
import { copyPluginsToForm } from './copyFormPlugins.js';
import { copyPdfTemplatesToForm } from './copyPdfTemplates.js';

export interface Form extends Omit<IForm, 'formSchema'> {
  formSchema: any; // JsonValue from Prisma
  settings?: any; // JsonValue from Prisma
}

export type { FormSchema, FormPage, FormField, FormLayout, ThemeType, SpacingType };

const generateUniqueShortUrl = async (): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const length = attempt < 8 ? 8 : 12; // escalate to 12 chars after 8 collisions
    const shortUrl = await generateShortUrl(length);
    if (!(await formRepository.findByShortUrl(shortUrl))) return shortUrl;
  }
  // UUID-based hard stop — effectively collision-proof
  return randomUUID().replace(/-/g, '').substring(0, 16);
};

export const getAllForms = async (organizationId?: string): Promise<Form[]> => {
  const forms = await formRepository.listByOrganization(organizationId);

  return forms.map((form: any) => ({
    ...form,
    description: form.description || undefined,
  }));
};

export const getFormById = async (id: string): Promise<Form | null> => {
  try {
    const form = await formRepository.findById(id);

    if (!form) return null;

    return {
      ...form,
      description: form.description || undefined,
    };
  } catch (error) {
    logger.error('Error fetching form by ID:', error);
    return null;
  }
};

/**
 * Form IDs within an organization that a user can actually access (owner,
 * explicit non-NO_ACCESS permission grant, or ALL_ORG_MEMBERS sharing with a
 * non-NO_ACCESS default permission). Callers still need to separately verify
 * organization membership — this only scopes forms, not org access.
 */
export const getAccessibleFormIds = async (
  organizationId: string,
  userId: string
): Promise<string[]> => {
  const forms = await formRepository.listAccessibleByOrganization(organizationId, userId);
  return forms.map((form) => form.id);
};

export const getFormByShortUrl = async (shortUrl: string): Promise<Form | null> => {
  try {
    const form = await formRepository.findByShortUrl(shortUrl);

    if (!form) return null;

    return {
      ...form,
      description: form.description || undefined,
    };
  } catch (error) {
    logger.error('Error fetching form by short URL:', error);
    return null;
  }
};

export const createForm = async (
  formData: Omit<Form, 'createdAt' | 'updatedAt' | 'formSchema'>,
  templateFormSchema?: FormSchema,
  options: { useDefaultBrandKit?: boolean } = {}
): Promise<Form> => {
  const normalizedSettings = (() => {
    if (formData.settings === undefined || formData.settings === null) {
      return undefined;
    }
    if (typeof formData.settings === 'string') {
      try {
        return JSON.parse(formData.settings);
      } catch (error) {
        logger.warn(`⚠️ Failed to parse form settings for form ${formData.id ?? 'new'}`, error);
        return formData.settings;
      }
    }
    return formData.settings;
  })();

  // Create a default form schema if no template is provided
  const defaultFormSchema: FormSchema = {
    pages: [],
    layout: {
      theme: ThemeType.LIGHT,
      textColor: '#000000',
      spacing: SpacingType.NORMAL,
      code: 'L1' as LayoutCode,
      content: '',
      thankYouContent: DEFAULT_THANK_YOU_CONTENT,
      customBackGroundColor: '#ffffff',
      customCTAButtonName: 'Get Started',
      backgroundImageKey: '',
      backgroundDominantColor: '',
      pageMode: PageModeType.MULTIPAGE,
      isCustomBackgroundColorEnabled: false
    },
    isShuffleEnabled: false
  };

  // Generate unique short URL
  const shortUrl = await generateUniqueShortUrl();

  // Determine schema upfront so it can be stored in both the DB column (fallback)
  // and the Hocuspocus document (primary source for the form-viewer).
  const schemaToInitialize = templateFormSchema || defaultFormSchema;

  // Brand kit: keep a valid link, link the default kit when asked or when the brand is locked
  let brandKitId: string | null = null;
  try {
    ({ brandKitId } = await applyBrandToNewFormSchema(formData.organizationId, schemaToInitialize, {
      useDefaultKit: options.useDefaultBrandKit,
    }));
  } catch (error) {
    // A locked brand must not be bypassed by a failed lookup: only an organisation
    // confirmed to be unlocked gets the form without its brand kit.
    const locked = await isBrandLocked(formData.organizationId).catch(() => true);
    if (locked) throw error;
    logger.error('Failed to apply the brand kit to a new form; creating it unbranded', error);
    const layout = (schemaToInitialize as { layout?: { tokens?: { kitId?: string } } } | undefined)?.layout;
    if (layout?.tokens?.kitId) delete layout.tokens.kitId;
  }

  // P2-03: Wrap form creation and owner permission in a single transaction so a
  // failure in createOwnerPermission never leaves an orphan form without an owner,
  // and a form record is never created without a corresponding OWNER permission row.
  const result = await prisma.$transaction(async (tx) => {
    // Create a transaction-scoped repository so both writes share the same
    // Prisma transaction client and are committed (or rolled back) atomically.
    const txRepo = createFormRepository(withPrisma(tx as any));

    const newForm = await txRepo.createForm({
      id: formData.id,
      title: formData.title,
      description: formData.description,
      shortUrl,
      formSchema: schemaToInitialize as any,
      isPublished: formData.isPublished || false,
      organizationId: formData.organizationId,
      createdById: formData.createdById,
      settings: normalizedSettings,
      ...(brandKitId ? { brandKitId } : {}),
    });

    await txRepo.createOwnerPermission({
      id: randomUUID(),
      formId: newForm.id,
      userId: formData.createdById,
      permission: 'OWNER',
      grantedById: formData.createdById, // Self-granted
    });

    logger.info(`✅ Created OWNER permission for form creator: ${newForm.id}`);
    return { ...newForm, description: newForm.description || undefined };
  });

  // Initialize Hocuspocus document for collaborative editing
  logger.info(`🔄 Initializing Hocuspocus document for form: ${result.id}`);

  try {
    await initializeHocuspocusDocument(result.id, schemaToInitialize);
    logger.info(`✅ Hocuspocus document initialized successfully for form: ${result.id}`);
  } catch (error) {
    logger.error(`❌ Failed to initialize Hocuspocus document for form ${result.id}:`, error);
    logger.warn(`⚠️ Form ${result.id} created but collaboration initialization failed`);
  }

  return result;
};

export const duplicateForm = async (formId: string, userId: string): Promise<Form> => {
  const existingForm = await formRepository.findById(formId);

  if (!existingForm) {
    throw new Error('Form not found');
  }

  // The live collaborative document is the source of truth for the schema, but it can be
  // absent (form never opened in the builder, or Hocuspocus init failed at creation time)
  // or time out under connection-pool pressure. Every other reader falls back to the
  // persisted formSchema column — duplication must too, or the copy silently lands with
  // zero pages and fields while still reporting success.
  let liveSchema: any = null;
  try {
    liveSchema = await getFormSchemaFromHocuspocus(formId);
  } catch (error) {
    logger.error(
      `❌ Failed to read live schema for form ${formId} during duplication; falling back to stored formSchema:`,
      error
    );
  }
  const sourceSchema = liveSchema ?? existingForm.formSchema ?? undefined;
  const schemaClone = sourceSchema ? JSON.parse(JSON.stringify(sourceSchema)) : undefined;

  const newFormId = generateId();

  // Copy background image/video file in R2 (if present) — do this before form creation to get
  // the new S3 key. The FormFile DB record must be created AFTER the form row exists (FK constraint).
  let copiedFileAsset: { key: string; type: string; originalName: string; url: string; size: number; mimeType: string } | null = null;
  if (schemaClone?.layout?.backgroundImageKey) {
    try {
      const copiedFile = await copyFileForForm(schemaClone.layout.backgroundImageKey, newFormId);
      schemaClone.layout.backgroundImageKey = copiedFile.key;
      copiedFileAsset = copiedFile;
    } catch (error) {
      logger.error(`❌ Failed to copy background image for duplicated form ${formId}:`, error);
      if (schemaClone?.layout) {
        schemaClone.layout.backgroundImageKey = '';
      }
    }
  }

  let copiedVideoAsset: { key: string; type: string; originalName: string; url: string; size: number; mimeType: string } | null = null;
  if (schemaClone?.layout?.backgroundVideoKey) {
    try {
      const copiedVideo = await copyFileForForm(schemaClone.layout.backgroundVideoKey, newFormId);
      schemaClone.layout.backgroundVideoKey = copiedVideo.key;
      copiedVideoAsset = copiedVideo;
    } catch (error) {
      logger.error(`❌ Failed to copy background video for duplicated form ${formId}:`, error);
      if (schemaClone?.layout) {
        schemaClone.layout.backgroundVideoKey = '';
      }
    }
  }

  const duplicateTitle = existingForm.title
    ? `${existingForm.title} (Copy)`
    : 'Untitled Form (Copy)';

  const newForm = await createForm(
    {
      id: newFormId,
      title: duplicateTitle,
      description: existingForm.description || undefined,
      shortUrl: '',
      isPublished: false,
      organizationId: existingForm.organizationId,
      createdById: userId,
      settings: existingForm.settings || undefined,
    },
    schemaClone
  );

  // Now that the form row exists, create the FormFile record(s) for the copied background image/video
  if (copiedFileAsset) {
    try {
      await formRepository.createFormAsset({
        id: randomUUID(),
        key: copiedFileAsset.key,
        type: 'FormBackground',
        formId: newFormId,
        originalName: copiedFileAsset.originalName,
        url: copiedFileAsset.url,
        size: copiedFileAsset.size,
        mimeType: copiedFileAsset.mimeType,
      });
    } catch (error) {
      logger.error(`❌ Failed to create FormFile record for duplicated form ${newFormId}:`, error);
    }
  }
  if (copiedVideoAsset) {
    try {
      await formRepository.createFormAsset({
        id: randomUUID(),
        key: copiedVideoAsset.key,
        type: 'FormBackground',
        formId: newFormId,
        originalName: copiedVideoAsset.originalName,
        url: copiedVideoAsset.url,
        size: copiedVideoAsset.size,
        mimeType: copiedVideoAsset.mimeType,
      });
    } catch (error) {
      logger.error(`❌ Failed to create FormFile record for duplicated form ${newFormId}:`, error);
    }
  }

  // Automations, plugins, and PDF templates were all silently dropped by form duplication
  // until now — a customer who built a multi-step flow, wired submission-notification
  // emails, or set up certificate generation and cloned the form for next quarter lost all
  // of it with no warning. Each copier is best-effort (logs, never throws) so a failure in
  // one never fails the whole duplication:
  //   - automations land as DRAFTs with integration bindings stripped
  //   - plugins land disabled
  //   - PDF generators land with autoRunOnSubmit off
  // so a clone can never start delivering alongside the original on its own.
  //
  // Run them independently (allSettled): the copiers already swallow their own errors, but
  // if a regression ever let one reject, a sequential `await` chain would skip the rest —
  // an unrelated plugin-copy failure must not also cost the clone its PDF templates.
  const copyOutcomes = await Promise.allSettled([
    copyAutomationsToForm(formId, newFormId, userId),
    copyPluginsToForm(formId, newFormId),
    copyPdfTemplatesToForm(formId, newFormId, userId),
    // Field Insights dashboard layout: field ids are preserved on duplication, so no remapping.
    // The public live-results link is deliberately NOT copied.
    existingForm.insightsLayout
      ? formRepository.update({
          where: { id: newFormId },
          data: { insightsLayout: existingForm.insightsLayout as Prisma.InputJsonValue },
        })
      : Promise.resolve(null),
  ]);
  for (const outcome of copyOutcomes) {
    if (outcome.status === 'rejected') {
      logger.error(
        `❌ Post-duplication copy step failed for form ${newFormId}:`,
        outcome.reason
      );
    }
  }

  return {
    ...newForm,
    description: newForm.description || undefined,
    settings: existingForm.settings || undefined,
  };
};

export const updateForm = async (id: string, formData: Partial<Omit<Form, 'id' | 'createdAt' | 'updatedAt' | 'organizationId' | 'createdById' | 'shortUrl'>>, userId?: string): Promise<Form | null> => {
  try {
    // First, get the current form state to check if it's being published
    const currentForm = await formRepository.findById(id);

    if (!currentForm) {
      throw new Error('Form not found');
    }

    // If userId is provided, validate permissions at service layer
    if (userId) {
      // Analyze formData to determine required permission level
      const hasProp = (prop: string) =>
        Object.prototype.hasOwnProperty.call(formData, prop);
      const hasLayoutChanges =
        ['title', 'description', 'settings'].some(hasProp);
      const hasCriticalChanges = hasProp('isPublished');

      // Determine required permission level based on update type
      let requiredPermission: string = PermissionLevel.EDITOR;

      if (hasCriticalChanges) {
        // Critical changes like publishing require OWNER
        requiredPermission = PermissionLevel.OWNER;
      } else if (hasLayoutChanges) {
        // Layout and content changes require EDITOR
        requiredPermission = PermissionLevel.EDITOR;
      }

      // Check if user has required access level
      const accessCheck = await checkFormAccess(userId, id, requiredPermission as any);
      if (!accessCheck.hasAccess) {
        const permissionName = requiredPermission === 'OWNER' ? 'owner' : 'editor';
        throw new Error(`Access denied: ${permissionName} permissions required for this type of update`);
      }

      logger.info(`✅ Permission validated for user ${userId} on form ${id}: ${requiredPermission}`);

      // Defense in depth for the resolver's own check: who may respond
      // (accessControl / collectRespondentEmail) is OWNER-only, including
      // when an EDITOR drops those keys from a full-replacement `settings`.
      if (formData.settings != null) {
        const mergedSettings = mergeFormSettings(currentForm.settings, formData.settings);
        const changesOwnerOnlySettings =
          hasAccessControlChanged(currentForm.settings, mergedSettings) ||
          hasCollectRespondentEmailChanged(currentForm.settings, mergedSettings);
        if (changesOwnerOnlySettings && accessCheck.permission !== PermissionLevel.OWNER) {
          throw createGraphQLError(
            'Access denied: owner permissions required to change who can respond to this form',
            GRAPHQL_ERROR_CODES.NO_ACCESS
          );
        }
      }
    }

    const updateData: any = {};

    if (formData.title) updateData.title = formData.title;
    if (formData.description !== undefined) updateData.description = formData.description;
    if (formData.isPublished !== undefined) updateData.isPublished = formData.isPublished;
    // `settings` is a full-replacement JSON column: absent keys mean unchanged.
    if (formData.settings != null) {
      updateData.settings = mergeFormSettings(currentForm.settings, formData.settings);
    }

    const updatedForm = await formRepository.updateForm(id, updateData);

    // Check if form is being published (changed from false to true)
    const isBeingPublished = !currentForm.isPublished && formData.isPublished === true;

    if (isBeingPublished) {
      try {
        // Send email notification to form owner
        const formUrl = `${process.env.FORM_VIEWER_URL || 'http://localhost:5173'}/f/${updatedForm.shortUrl}`;

        await sendFormPublishedNotification({
          formTitle: updatedForm.title,
          formDescription: updatedForm.description || undefined,
          formUrl,
          ownerName: updatedForm.createdBy.name || updatedForm.createdBy.email,
        }, updatedForm.createdBy.email);

        logger.info(`Form published notification sent to: ${updatedForm.createdBy.email}`);
      } catch (emailError) {
        // Log email error but don't fail the form update
        logger.error('Failed to send form published notification:', emailError);
      }
    }

    return {
      ...updatedForm,
      description: updatedForm.description || undefined,
    };
  } catch (error) {
    logger.error('Error updating form:', error);
    throw error; // Re-throw to let GraphQL handle the error message
  }
};

export const regenerateShortUrl = async (id: string): Promise<Form | null> => {
  try {
    // Generate a new unique short URL
    const newShortUrl = await generateUniqueShortUrl();

    const updatedForm = await formRepository.updateForm(id, { shortUrl: newShortUrl });

    return {
      ...updatedForm,
      description: updatedForm.description || undefined,
    };
  } catch (error) {
    logger.error('Error regenerating short URL:', error);
    throw error;
  }
};

export const deleteForm = async (id: string, userId?: string): Promise<boolean> => {
  try {
    // If userId is provided, validate permissions at service layer
    if (userId) {
      // Check if user has OWNER access to delete this form
      const accessCheck = await checkFormAccess(userId, id, PermissionLevel.OWNER);
      if (!accessCheck.hasAccess) {
        throw new Error('Access denied: Only the form owner can delete this form');
      }

      logger.info(`✅ Permission validated for user ${userId} to delete form ${id}: OWNER`);
    }

    await formRepository.deleteForm(id); // Soft delete: sets deletedAt timestamp
    await disableFormIntegrations(id);
    await audit('form.deleted', 'Form', id, userId);
    return true;
  } catch (error) {
    logger.error('Error deleting form:', error);
    return false;
  }
};
