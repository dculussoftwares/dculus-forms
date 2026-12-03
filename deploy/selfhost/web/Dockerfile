# Caddy serving the released form-app and form-viewer builds, plus the reverse
# proxy for the backend and file storage. The builds are the same archives the
# cloud deploys; /config.js is written at start from the container environment.
FROM caddy:2.10-alpine

ARG DCULUS_VERSION
ARG DCULUS_REPO=dculussoftwares/dculus-forms

RUN apk add --no-cache curl unzip \
 && test -n "$DCULUS_VERSION" || { echo "DCULUS_VERSION build arg is required" >&2; exit 1; } \
 && for app in form-app form-viewer; do \
      curl -fsSL -o /tmp/$app.zip \
        "https://github.com/${DCULUS_REPO}/releases/download/${DCULUS_VERSION}/${app}-build-${DCULUS_VERSION}.zip" \
      && mkdir -p /tmp/$app /srv/$app \
      && unzip -q /tmp/$app.zip -d /tmp/$app \
      && cp -R /tmp/$app/dist/. /srv/$app/ \
      && rm -rf /tmp/$app /tmp/$app.zip \
      || exit 1; \
    done \
 && apk del curl unzip

COPY Caddyfile /etc/caddy/Caddyfile
COPY entrypoint.sh /usr/local/bin/dculus-entrypoint
RUN chmod +x /usr/local/bin/dculus-entrypoint

ENTRYPOINT ["/usr/local/bin/dculus-entrypoint"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
