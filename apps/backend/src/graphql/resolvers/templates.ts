import { createGraphQLError, GraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import {
  getAllTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  getTemplatesByCategory,
  getTemplateCategories,
  getPublicTemplateCatalog,
  getPublicTemplateBySlug,
  buildTemplateSchemaFromForm,
  TemplateValidationError,
  type CreateTemplateFromFormInput,
  type TemplatePublishingInput,
} from '../../services/templateService.js';
import { createForm, getFormById } from '../../services/formService.js';
import { getFormSchemaFromHocuspocus } from '../../services/hocuspocus.js';
import { constructCdnUrl } from '../../utils/cdn.js';
import { randomUUID } from 'crypto';
import { copyFileForForm } from '../../services/fileUploadService.js';
import { createFormFile } from '../../services/formFileService.js';
import { requireSystemLevelRole, requireAuthentication, type AuthContext } from '../../utils/auth.js';
import { requireOrganizationMembership, BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { logger } from '../../lib/logger.js';

/** Turn a service-level validation failure into a client-facing input error. */
const rethrowValidation = (error: unknown): void => {
  if (error instanceof TemplateValidationError) {
    throw createGraphQLError(error.message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  }
};

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export interface CreateTemplateArgs {
  input: TemplatePublishingInput & {
    name: string;
    description?: string;
    category?: string;
    formSchema: any;
  };
}

export interface UpdateTemplateArgs {
  id: string;
  input: TemplatePublishingInput & {
    name?: string;
    description?: string;
    category?: string;
    formSchema?: any;
    isActive?: boolean;
  };
}

export interface CreateFormFromTemplateArgs {
  templateId: string;
  organizationId: string;
  title: string;
}

export const templatesResolvers = {
  FormTemplate: {
    thumbnailUrl: (parent: { thumbnailKey?: string | null }) =>
      constructCdnUrl(parent.thumbnailKey ?? null),
  },

  PublicTemplate: {
    updatedAt: (parent: { updatedAt: Date | string }) => toIso(parent.updatedAt),
  },

  Query: {
    // Public gallery — deliberately unauthenticated (dculus.com builds its
    // template pages from this, and sign-up resolves ?template=<slug> with it).
    publicTemplateCatalog: async () => {
      try {
        return await getPublicTemplateCatalog();
      } catch (error) {
        logger.error('Error fetching public template catalog:', error);
        throw createGraphQLError('Failed to fetch templates', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    publicTemplate: async (_: any, args: { slug: string }) => {
      try {
        return await getPublicTemplateBySlug(args.slug);
      } catch (error) {
        logger.error('Error fetching public template:', error);
        throw createGraphQLError('Failed to fetch template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    templates: async (_: any, args: { category?: string }, context: AuthContext) => {
      try {
        // Template queries require any authenticated user
        requireAuthentication(context);
        return await getAllTemplates(args.category);
      } catch (error) {
        logger.error('Error fetching templates:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to fetch templates', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    template: async (_: any, args: { id: string }, context: AuthContext) => {
      try {
        // Template queries require any authenticated user
        requireAuthentication(context);
        const template = await getTemplateById(args.id);
        if (!template) {
          throw createGraphQLError('Template not found', GRAPHQL_ERROR_CODES.TEMPLATE_NOT_FOUND);
        }
        return template;
      } catch (error) {
        logger.error('Error fetching template:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to fetch template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    templatesByCategory: async (_: any, args: any, context: AuthContext) => {
      try {
        // Template queries require any authenticated user
        requireAuthentication(context);
        const templatesByCategory = await getTemplatesByCategory();
        return Object.entries(templatesByCategory).map(([category, templates]) => ({
          category,
          templates,
        }));
      } catch (error) {
        logger.error('Error fetching templates by category:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to fetch templates by category', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    templateCategories: async (_: any, args: any, context: AuthContext) => {
      try {
        // Template queries require any authenticated user
        requireAuthentication(context);
        return await getTemplateCategories();
      } catch (error) {
        logger.error('Error fetching template categories:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to fetch template categories', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },
  },

  Mutation: {
    createTemplate: async (_: any, args: CreateTemplateArgs, context: AuthContext) => {
      try {
        // Only system-level roles (admin, superAdmin) can create templates
        requireSystemLevelRole(context);
        return await createTemplate(args.input);
      } catch (error) {
        rethrowValidation(error);
        logger.error('Error creating template:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to create template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    updateTemplate: async (_: any, args: UpdateTemplateArgs, context: AuthContext) => {
      try {
        // Only system-level roles (admin, superAdmin) can update templates
        requireSystemLevelRole(context);
        let updatedTemplate;
        try {
          updatedTemplate = await updateTemplate(args.id, args.input);
        } catch (error) {
          rethrowValidation(error);
          throw error;
        }
        if (!updatedTemplate) {
          throw createGraphQLError('Template not found', GRAPHQL_ERROR_CODES.TEMPLATE_NOT_FOUND);
        }
        return updatedTemplate;
      } catch (error) {
        logger.error('Error updating template:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to update template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    deleteTemplate: async (_: any, args: { id: string }, context: AuthContext) => {
      try {
        // Only system-level roles (admin, superAdmin) can delete templates
        requireSystemLevelRole(context);
        return await deleteTemplate(args.id);
      } catch (error) {
        logger.error('Error deleting template:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to delete template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    createTemplateFromForm: async (
      _: any,
      args: { formId: string; input: CreateTemplateFromFormInput },
      context: AuthContext
    ) => {
      try {
        requireSystemLevelRole(context);

        const form = await getFormById(args.formId);
        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }

        // The collaborative (Y.js) document is the live copy; the column can lag behind.
        const liveSchema = (await getFormSchemaFromHocuspocus(args.formId)) ?? form.formSchema;
        const formSchema = buildTemplateSchemaFromForm(liveSchema, (form as any).settings);

        return await createTemplate({ ...args.input, formSchema });
      } catch (error) {
        rethrowValidation(error);
        logger.error('Error creating template from form:', error);
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to save form as template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    createFormFromTemplate: async (_: any, args: CreateFormFromTemplateArgs, context: AuthContext & { auth: BetterAuthContext }) => {
      try {
        // Ensure user is authenticated first - any authenticated user can create forms from templates
        const user = requireAuthentication(context);

        // 🔒 SECURITY: Verify user is a member of the target organization before creating form
        await requireOrganizationMembership(context.auth, args.organizationId);

        // Get the template
        const template = await getTemplateById(args.templateId);
        if (!template) {
          throw createGraphQLError('Template not found', GRAPHQL_ERROR_CODES.TEMPLATE_NOT_FOUND);
        }

        // Generate form ID upfront
        const newFormId = randomUUID();

        // Clone the template schema to avoid modifying the original
        const formSchema = JSON.parse(JSON.stringify(template.formSchema));

        // Copy the background image/video file in R2 (if present) — do this before form
        // creation to get the new S3 key, but defer the FormFile DB record (below) until
        // after the form row exists, since FormFile.formId is a real FK constraint.
        type CopiedAsset = { key: string; originalName: string; url: string; size: number; mimeType: string };

        // Check if template has a background image and copy it for the new form
        // Check for both truthy value AND non-empty string
        let copiedImageAsset: CopiedAsset | null = null;
        if (formSchema.layout && formSchema.layout.backgroundImageKey && formSchema.layout.backgroundImageKey.trim() !== '') {
          try {
            const copiedFile = await copyFileForForm(formSchema.layout.backgroundImageKey, newFormId);
            formSchema.layout.backgroundImageKey = copiedFile.key;
            copiedImageAsset = copiedFile;
          } catch (copyError) {
            logger.error('Error copying background image:', copyError);
            // Continue with form creation even if image copy fails
            // But remove the backgroundImageKey to avoid broken references
            formSchema.layout.backgroundImageKey = '';
          }
        } else {
          // Ensure backgroundImageKey is set to empty string if not present
          if (formSchema.layout) {
            formSchema.layout.backgroundImageKey = formSchema.layout.backgroundImageKey || '';
          }
        }

        // Same treatment for a background video, if the template has one
        let copiedVideoAsset: CopiedAsset | null = null;
        if (formSchema.layout && formSchema.layout.backgroundVideoKey && formSchema.layout.backgroundVideoKey.trim() !== '') {
          try {
            const copiedVideo = await copyFileForForm(formSchema.layout.backgroundVideoKey, newFormId);
            formSchema.layout.backgroundVideoKey = copiedVideo.key;
            copiedVideoAsset = copiedVideo;
          } catch (copyError) {
            logger.error('Error copying background video:', copyError);
            formSchema.layout.backgroundVideoKey = '';
          }
        } else if (formSchema.layout) {
          formSchema.layout.backgroundVideoKey = formSchema.layout.backgroundVideoKey || '';
        }

        // Create a new form using the modified schema and initialize YJS
        const newForm = await createForm({
          id: newFormId,
          title: args.title,
          description: `Created from template: ${template.name}`,
          shortUrl: '', // Will be generated in createForm service
          isPublished: false,
          organizationId: args.organizationId,
          createdById: user.id,
        }, formSchema, { useDefaultBrandKit: true }); // Initialize YJS document with modified schema

        // Now that the form row exists, persist FormFile records for any copied assets
        if (copiedImageAsset) {
          try {
            await createFormFile({
              id: randomUUID(),
              key: copiedImageAsset.key,
              type: 'FormBackground',
              formId: newFormId,
              originalName: copiedImageAsset.originalName,
              url: copiedImageAsset.url,
              size: copiedImageAsset.size,
              mimeType: copiedImageAsset.mimeType,
            });
          } catch (error) {
            logger.error('Error creating FormFile record for copied background image:', error);
          }
        }
        if (copiedVideoAsset) {
          try {
            await createFormFile({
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
            logger.error('Error creating FormFile record for copied background video:', error);
          }
        }

        return newForm;
      } catch (error) {
        logger.error('Error creating form from template:', error);
        // Re-throw GraphQLError as-is to preserve auth error messages
        if (error instanceof GraphQLError) {
          throw error;
        }
        throw createGraphQLError('Failed to create form from template', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },
  },
};

