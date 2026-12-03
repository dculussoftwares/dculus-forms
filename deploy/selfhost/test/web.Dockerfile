# Test-only web image: the real Caddyfile and entrypoint, with frontend builds
# from this checkout (copied into test/srv by CI) instead of a release download.
# Build context: deploy/selfhost.
FROM caddy:2.10-alpine
COPY test/srv /srv
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY web/entrypoint.sh /usr/local/bin/dculus-entrypoint
RUN chmod +x /usr/local/bin/dculus-entrypoint
ENTRYPOINT ["/usr/local/bin/dculus-entrypoint"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
