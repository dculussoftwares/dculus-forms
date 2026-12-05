import { gql } from '@apollo/client';

const BRAND_KIT_FIELDS = gql`
  fragment BrandKitFields on OrganizationBrandKit {
    id
    organizationId
    name
    isDefault
    tokens
    thankYouContent
    emailSenderName
    sourceUrl
    logoUrl
    logoDarkUrl
    markUrl
    linkedFormCount
    updatedAt
  }
`;

export const GET_ORGANIZATION_BRAND_SETTINGS = gql`
  query GetOrganizationBrandSettings($organizationId: ID!) {
    organizationBrandSettings(organizationId: $organizationId) {
      organizationId
      locked
      kits {
        ...BrandKitFields
      }
    }
  }
  ${BRAND_KIT_FIELDS}
`;

export const GET_BRAND_KIT_FORMS = gql`
  query GetBrandKitForms($organizationId: ID!) {
    brandKitForms(organizationId: $organizationId) {
      id
      title
      brandKitId
      isPublished
      updatedAt
    }
  }
`;

export const GET_BRAND_LOGO_PALETTE = gql`
  query GetBrandLogoPalette($organizationId: ID!, $key: String!) {
    brandLogoPalette(organizationId: $organizationId, key: $key) {
      colors
      suggestedPrimary
    }
  }
`;

export const CREATE_ORGANIZATION_BRAND_KIT = gql`
  mutation CreateOrganizationBrandKit($organizationId: ID!, $input: BrandKitInput!, $makeDefault: Boolean) {
    createOrganizationBrandKit(organizationId: $organizationId, input: $input, makeDefault: $makeDefault) {
      ...BrandKitFields
    }
  }
  ${BRAND_KIT_FIELDS}
`;

export const UPDATE_ORGANIZATION_BRAND_KIT = gql`
  mutation UpdateOrganizationBrandKit($id: ID!, $input: BrandKitInput!) {
    updateOrganizationBrandKit(id: $id, input: $input) {
      ...BrandKitFields
    }
  }
  ${BRAND_KIT_FIELDS}
`;

export const DELETE_ORGANIZATION_BRAND_KIT = gql`
  mutation DeleteOrganizationBrandKit($id: ID!) {
    deleteOrganizationBrandKit(id: $id)
  }
`;

export const SET_DEFAULT_BRAND_KIT = gql`
  mutation SetDefaultBrandKit($id: ID!) {
    setDefaultBrandKit(id: $id) {
      id
      isDefault
    }
  }
`;

export const SET_ORGANIZATION_BRAND_LOCK = gql`
  mutation SetOrganizationBrandLock($organizationId: ID!, $locked: Boolean!, $applyToUnlinkedForms: Boolean) {
    setOrganizationBrandLock(organizationId: $organizationId, locked: $locked, applyToUnlinkedForms: $applyToUnlinkedForms)
  }
`;

export const SET_FORM_BRAND_KIT = gql`
  mutation SetFormBrandKit($formId: ID!, $kitId: ID) {
    setFormBrandKit(formId: $formId, kitId: $kitId)
  }
`;

export const APPLY_BRAND_KIT_TO_FORMS = gql`
  mutation ApplyBrandKitToForms($id: ID!, $formIds: [ID!]!) {
    applyBrandKitToForms(id: $id, formIds: $formIds)
  }
`;

export const IMPORT_BRAND_FROM_WEBSITE = gql`
  mutation ImportBrandFromWebsite($organizationId: ID!, $url: String!) {
    importBrandFromWebsite(organizationId: $organizationId, url: $url) {
      sourceUrl
      siteName
      colors {
        hex
        source
      }
      suggestedPrimary
      headingFont
      bodyFont
      logoCandidates
    }
  }
`;

export const IMPORT_BRAND_LOGO = gql`
  mutation ImportBrandLogo($organizationId: ID!, $url: String!) {
    importBrandLogo(organizationId: $organizationId, url: $url) {
      key
      url
      colors
      suggestedPrimary
    }
  }
`;
