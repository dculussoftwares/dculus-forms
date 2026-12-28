import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';

/** Only the sync buttons of the Responses page still use this; delete it with them. */
export const GET_FORM_PLUGINS : TypedDocumentNode<any, any> = gql`
  query GetFormPlugins($formId: ID!) {
    formPlugins(formId: $formId) {
      id
      type
    }
  }
`;
