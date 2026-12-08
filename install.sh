#!/usr/bin/env bash
# Install only the office. Existing Hermes, ports 80/443, and proxy config are untouched.
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/deploy-common.sh"
office_parse_args "$@"
office_discover
office_report
if [[ "$OFFICE_MODE" == native ]]; then
  api_key="${HERMES_API_KEY:-$(office_env_value "$HERMES_HOME_PATH/.env" API_SERVER_KEY || true)}"
  api_code="$(curl --max-time 5 -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $api_key" "${HERMES_API_URL%/}/api/sessions?limit=1" || true)"
  [[ "$api_code" == 200 ]] || office_die "Hermes API authentication failed (HTTP $api_code); no office files were changed."
fi
if [[ "${OFFICE_DRY_RUN:-0}" == 1 ]]; then
  office_note 'Dry run: no files or containers changed.'
  exit 0
fi
if [[ -f "$OFFICE_INSTALL_DIR/compose.yaml" ]]; then
  office_note "Existing office deployment found at $OFFICE_INSTALL_DIR; updating it."
  exec "$OFFICE_ROOT/update.sh" --install-dir "$OFFICE_INSTALL_DIR"
fi
[[ ! -e "$OFFICE_INSTALL_DIR" || -d "$OFFICE_INSTALL_DIR" ]] || office_die 'Install directory is not a directory.'
[[ "$OFFICE_INSTALL_DIR" != *$'\n'* && "$OFFICE_ROOT" != *$'\n'* ]] || office_die 'Newlines in paths are unsupported.'
[[ "$HERMES_HOME_PATH" != *[:$'\n'$'\r']* ]] || office_die 'Hermes path contains unsupported characters.'
[[ -z "$HERMES_DOCKER_NETWORK" || "$HERMES_DOCKER_NETWORK" =~ ^[A-Za-z0-9_.-]+$ ]] || office_die 'Invalid Docker network name.'
[[ -z "$HERMES_GATEWAY_TOKEN" || "$HERMES_GATEWAY_TOKEN" =~ ^[A-Za-z0-9_.-]+$ ]] || office_die 'Gateway token contains unsupported characters.'
umask 077
mkdir -p -- "$OFFICE_INSTALL_DIR"
token="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
[[ ${#token} -ge 64 ]] || office_die 'Could not generate an office token.'
{
  printf 'OFFICE_PORT=%s\n' "$OFFICE_PORT"
  printf 'OFFICE_TOKEN=%s\n' "$token"
  printf 'HERMES_HOME_PATH=%s\n' "$HERMES_HOME_PATH"
  printf 'HERMES_API_URL=%s\n' "$HERMES_API_URL"
  printf 'HERMES_API_KEY=%s\n' "${HERMES_API_KEY:-}"
  printf 'HERMES_GATEWAY_URL=%s\n' "$HERMES_GATEWAY_URL"
  printf 'HERMES_GATEWAY_TOKEN=%s\n' "$HERMES_GATEWAY_TOKEN"
  printf 'OFFICE_DOMAIN=%s\n' "$OFFICE_DOMAIN"
} > "$OFFICE_INSTALL_DIR/.env"
chmod 600 "$OFFICE_INSTALL_DIR/.env"
if [[ "$OFFICE_MODE" == native ]]; then
  cp -- "$OFFICE_ROOT/compose.yaml" "$OFFICE_INSTALL_DIR/compose.yaml"
  # The copy lives outside the repo, so use an absolute build context.
  sed -i "s|build: \.|build: '$OFFICE_ROOT'|" "$OFFICE_INSTALL_DIR/compose.yaml"
else
  cat > "$OFFICE_INSTALL_DIR/compose.yaml" <<EOF
services:
  office:
    build: '$OFFICE_ROOT'
    container_name: hermes-office
    restart: unless-stopped
    ports: ['127.0.0.1:\${OFFICE_PORT}:8787']
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    tmpfs: [/tmp]
    environment:
      OFFICE_HOST: 0.0.0.0
      OFFICE_PORT: 8787
      OFFICE_TOKEN: \${OFFICE_TOKEN}
      OFFICE_DATA_DIR: /data
      HERMES_HOME: /hermes
      HERMES_API_URL: \${HERMES_API_URL}
      HERMES_API_KEY: \${HERMES_API_KEY}
      HERMES_GATEWAY_URL: \${HERMES_GATEWAY_URL}
      HERMES_GATEWAY_TOKEN: \${HERMES_GATEWAY_TOKEN}
    volumes:
      - \${HERMES_HOME_PATH}:/hermes:ro
      - office_data:/data
    networks: [hermes_existing]
    user: '0:0'
networks:
  hermes_existing:
    external: true
    name: '$HERMES_DOCKER_NETWORK'
volumes:
  office_data:
EOF
fi
if [[ -n "$OFFICE_DOMAIN" ]]; then
  cat > "$OFFICE_INSTALL_DIR/proxy-caddy.example" <<EOF
# Add this route to an existing Caddy instance only after checking its config.
$OFFICE_DOMAIN {
  reverse_proxy 127.0.0.1:$OFFICE_PORT
}
EOF
  cat > "$OFFICE_INSTALL_DIR/proxy-nginx.example" <<EOF
# Put this location inside an existing HTTPS server block for $OFFICE_DOMAIN.
# Keep that block's existing certificate, redirect, and security settings.
location / {
  proxy_pass http://127.0.0.1:$OFFICE_PORT;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-Proto \$scheme;
  proxy_buffering off;
}
EOF
fi
"$OFFICE_ROOT/update.sh" --install-dir "$OFFICE_INSTALL_DIR"
