#!/bin/sh
# Writes each web app's /config.js (window.__APP_CONFIG__) from the container
# environment, then starts Caddy. Same mechanism the cloud deploy uses.
set -eu

: "${API_URL:?API_URL is required}"
: "${VIEWER_URL:?VIEWER_URL is required}"
: "${STORAGE_URL:?STORAGE_URL is required}"

# JSON-escape a value for a double-quoted string.
json_string() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

api=$(json_string "$API_URL")
viewer=$(json_string "$VIEWER_URL")
cdn=$(json_string "${PUBLIC_S3_CDN_URL:-$STORAGE_URL/dculus-public}")

# "true" when the feature has its keys in .env, otherwise "false" (the apps then hide it).
feature() {
  if [ "${1:-}" = "true" ]; then printf 'true'; else printf 'false'; fi
}

cat > /srv/form-app/config.js <<EOF
window.__APP_CONFIG__ = {
  "VITE_DCULUS_EDITION": "selfhosted",
  "VITE_API_URL": "$api",
  "VITE_GRAPHQL_URL": "$api/graphql",
  "VITE_FORM_VIEWER_URL": "$viewer",
  "VITE_CDN_ENDPOINT": "$cdn",
  "VITE_ENABLE_CARD_FORMS": "true",
  "VITE_ENABLE_GRID_LAYOUT": "true",
  "VITE_FEATURE_AI": "$(feature "${FEATURE_AI:-}")",
  "VITE_FEATURE_GOOGLE_SIGN_IN": "$(feature "${FEATURE_GOOGLE:-}")",
  "VITE_FEATURE_GOOGLE_SHEETS": "$(feature "${FEATURE_GOOGLE:-}")",
  "VITE_FEATURE_MICROSOFT": "$(feature "${FEATURE_MICROSOFT:-}")",
  "VITE_FEATURE_PEXELS": "$(feature "${FEATURE_PEXELS:-}")",
  "VITE_FEATURE_PIXABAY": "$(feature "${FEATURE_PIXABAY:-}")",
  "VITE_FEATURE_BOT_PROTECTION": "$(feature "${FEATURE_BOT_PROTECTION:-}")",
  "VITE_GOOGLE_PICKER_API_KEY": "$(json_string "${GOOGLE_PICKER_API_KEY:-}")",
  "VITE_GOOGLE_APP_ID": "$(json_string "${GOOGLE_APP_ID:-}")",
  "VITE_MICROSOFT_CLIENT_ID": "$(json_string "${MICROSOFT_CLIENT_ID:-}")"
};
EOF

cat > /srv/form-viewer/config.js <<EOF
window.__APP_CONFIG__ = {
  "VITE_DCULUS_EDITION": "selfhosted",
  "VITE_API_URL": "$api",
  "VITE_GRAPHQL_URL": "$api/graphql",
  "VITE_CDN_ENDPOINT": "$cdn",
  "VITE_FEATURE_GOOGLE_SIGN_IN": "$(feature "${FEATURE_GOOGLE:-}")",
  "VITE_TURNSTILE_SITE_KEY": "$(json_string "${TURNSTILE_SITE_KEY:-}")"
};
EOF

exec "$@"
