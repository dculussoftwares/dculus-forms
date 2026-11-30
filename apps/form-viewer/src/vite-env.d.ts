/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string
  readonly VITE_GRAPHQL_URL: string
  readonly VITE_OPENPANEL_CLIENT_ID?: string
  readonly VITE_OPENPANEL_API_URL?: string
  readonly VITE_CDN_ENDPOINT: string
  readonly VITE_TURNSTILE_SITE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
