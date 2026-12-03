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
cdn=$(json_string "$STORAGE_URL/dculus-public")

cat > /srv/form-app/config.js <<EOF
window.__APP_CONFIG__ = {
  "VITE_DCULUS_EDITION": "selfhosted",
  "VITE_API_URL": "$api",
  "VITE_GRAPHQL_URL": "$api/graphql",
  "VITE_FORM_VIEWER_URL": "$viewer",
  "VITE_CDN_ENDPOINT": "$cdn"
};
EOF

cat > /srv/form-viewer/config.js <<EOF
window.__APP_CONFIG__ = {
  "VITE_DCULUS_EDITION": "selfhosted",
  "VITE_API_URL": "$api",
  "VITE_GRAPHQL_URL": "$api/graphql",
  "VITE_CDN_ENDPOINT": "$cdn"
};
EOF

exec "$@"
