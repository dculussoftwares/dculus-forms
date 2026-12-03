import { getEdition, isBillingEnabled } from '../../lib/edition.js';
import { mayCreateOrganization } from '../../lib/selfHostedOrganization.js';

export const instanceResolvers = {
  Query: {
    // Public and cheap: the cloud edition answers without touching the database.
    instanceConfig: async () => ({
      edition: getEdition(),
      billingEnabled: isBillingEnabled(),
      canCreateOrganization: await mayCreateOrganization(),
    }),
  },
};
