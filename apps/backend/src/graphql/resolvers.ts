import { betterAuthResolvers } from './resolvers/better-auth.js';
import { formsResolvers } from './resolvers/forms.js';
import { extendedResponsesResolvers } from './resolvers/responses.js';
import { botProtectionResolvers } from './resolvers/botProtection.js';
import { templatesResolvers } from './resolvers/templates.js';
import { fileUploadResolvers } from './resolvers/fileUpload.js';
import { formFileResolvers } from './resolvers/formFiles.js';
import { unifiedExportResolvers } from './resolvers/unifiedExport.js';
import { adminResolvers } from './resolvers/admin.js';
import { guardBillingResolvers } from './billingGuard.js';
import { instanceResolvers } from './resolvers/instance.js';
import { analyticsResolvers } from './resolvers/analytics.js';
import { fieldAnalyticsResolvers } from './resolvers/fieldAnalytics.js';
import { insightsResolvers } from './resolvers/insights.js';
import { invitationResolvers } from './resolvers/invitations.js';
import { formSharingResolvers } from './resolvers/formSharing.js';
import { pluginsResolvers } from './resolvers/plugins.js';
import { automationsResolvers } from './resolvers/automations.js';
import { connectionsResolvers } from './resolvers/connections.js';
import { pdfTemplatesResolvers } from './resolvers/pdfTemplates.js';
import { pdfGeneratorsResolvers } from './resolvers/pdfGenerators.js';
import { responseFilesResolvers } from './resolvers/responseFiles.js';
import { subscriptionResolvers } from './resolvers/subscriptions.js';
import { tagResolvers } from './resolvers/tags.js';
import { brandKitResolvers } from './resolvers/brandKit.js';
import { responseDraftsResolvers } from './resolvers/responseDrafts.js';
import { myResponseResolvers } from './resolvers/myResponse.js';
import { aiResolvers } from './resolvers/ai.js';
import { aiChatResolvers } from './resolvers/aiChat.js';
import { GraphQLJSON } from 'graphql-type-json';

const baseResolvers = {
  JSON: GraphQLJSON,
  AutomationBackfillJob: connectionsResolvers.AutomationBackfillJob,
  User: {
    ...betterAuthResolvers.User,
  },
  Organization: {
    ...subscriptionResolvers.Organization,
  },
  FormTemplate: {
    ...templatesResolvers.FormTemplate,
    createdAt: (parent: { createdAt: Date | string }) =>
      parent.createdAt instanceof Date ? parent.createdAt.toISOString() : parent.createdAt,
    updatedAt: (parent: { updatedAt: Date | string }) =>
      parent.updatedAt instanceof Date ? parent.updatedAt.toISOString() : parent.updatedAt,
  },
  Query: {
    ...instanceResolvers.Query,
    ...aiChatResolvers.Query,
    ...aiResolvers.Query,
    ...betterAuthResolvers.Query,
    ...formsResolvers.Query,
    ...extendedResponsesResolvers.Query,
    ...templatesResolvers.Query,
    ...fileUploadResolvers.Query,
    ...formFileResolvers.Query,
    ...adminResolvers.Query,
    ...analyticsResolvers.Query,
    ...fieldAnalyticsResolvers.Query,
    ...insightsResolvers.Query,
    ...invitationResolvers.Query,
    ...formSharingResolvers.Query,
    ...pluginsResolvers.Query,
    ...automationsResolvers.Query,
    ...connectionsResolvers.Query,
    ...pdfTemplatesResolvers.Query,
    ...pdfGeneratorsResolvers.Query,
    ...responseFilesResolvers.Query,
    ...subscriptionResolvers.Query,
    ...tagResolvers.Query,
    ...brandKitResolvers.Query,
  },
  Mutation: {
    ...botProtectionResolvers.Mutation,
    ...aiChatResolvers.Mutation,
    ...aiResolvers.Mutation,
    ...betterAuthResolvers.Mutation,
    ...formsResolvers.Mutation,
    ...extendedResponsesResolvers.Mutation,
    ...templatesResolvers.Mutation,
    ...fileUploadResolvers.Mutation,
    ...unifiedExportResolvers.Mutation,
    ...analyticsResolvers.Mutation,
    ...fieldAnalyticsResolvers.Mutation,
    ...insightsResolvers.Mutation,
    ...formSharingResolvers.Mutation,
    ...pluginsResolvers.Mutation,
    ...automationsResolvers.Mutation,
    ...connectionsResolvers.Mutation,
    ...pdfTemplatesResolvers.Mutation,
    ...pdfGeneratorsResolvers.Mutation,
    ...responseFilesResolvers.Mutation,
    ...subscriptionResolvers.Mutation,
    ...tagResolvers.Mutation,
    ...brandKitResolvers.Mutation,
    ...responseDraftsResolvers.Mutation,
    ...myResponseResolvers.Mutation,
    ...adminResolvers.Mutation,
  },
  Subscription: insightsResolvers.Subscription,
  PublicTemplate: templatesResolvers.PublicTemplate,
  OrganizationBrandKit: brandKitResolvers.OrganizationBrandKit,
  Form: {
    ...formsResolvers.Form,
    ...formSharingResolvers.Form,
    ...responseDraftsResolvers.Form,
    ...myResponseResolvers.Form,
  },
  FormResponse: {
    ...extendedResponsesResolvers.FormResponse,
    ...tagResolvers.FormResponse,
  },
  FormPermission: {
    ...formSharingResolvers.FormPermission,
  },
  FormPlugin: {
    ...pluginsResolvers.FormPlugin,
  },
  Automation: {
    ...automationsResolvers.Automation,
  },
  AutomationRun: {
    ...automationsResolvers.AutomationRun,
  },
  AutomationStepRun: {
    ...automationsResolvers.AutomationStepRun,
  },
  PdfTemplate: {
    ...pdfTemplatesResolvers.PdfTemplate,
  },
  PdfGenerator: {
    ...pdfGeneratorsResolvers.PdfGenerator,
  },
  PdfGenerationResult: {
    ...pdfGeneratorsResolvers.PdfGenerationResult,
  },
  PluginDelivery: {
    ...pluginsResolvers.PluginDelivery,
  },
  PlanSubscription: {
    ...subscriptionResolvers.Subscription,
  },
};

// Billing operations are refused (or return empty catalogs) on a self-hosted instance.
export const resolvers = {
  ...baseResolvers,
  ...guardBillingResolvers(baseResolvers.Query, baseResolvers.Mutation),
};
