import { gql, type TypedDocumentNode } from '@apollo/client';

export interface InstanceConfigData {
  instanceConfig: {
    edition: string;
    billingEnabled: boolean;
    canCreateOrganization: boolean;
  };
}

export const INSTANCE_CONFIG: TypedDocumentNode<InstanceConfigData> = gql`
  query InstanceConfig {
    instanceConfig {
      edition
      billingEnabled
      canCreateOrganization
    }
  }
`;
