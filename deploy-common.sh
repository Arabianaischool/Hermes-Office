#!/usr/bin/env bash
# Shared, read-only discovery for the installer and doctor.
set -euo pipefail

OFFICE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
OFFICE_INSTALL_DIR="${OFFICE_INSTALL_DIR:-${HOME}/.local/share/hermes-office}"
HERMES_HOME_PATH="${HERMES_HOME_PATH:-}"
HERMES_CONTAINER="${HERMES_CONTAINER:-}"
HERMES_DOCKER_NETWORK="${HERMES_DOCKER_NETWORK:-}"
HERMES_API_URL="${HERMES_API_URL:-}"
HERMES_GATEWAY_URL="${HERMES_GATEWAY_URL:-}"
HERMES_GATEWAY_TOKEN="${HERMES_GATEWAY_TOKEN:-}"
OFFICE_DOMAIN="${OFFICE_DOMAIN:-}"
OFFICE_PORT="${OFFICE_PORT:-8787}"
OFFICE_MODE=''

office_die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
office_note() { printf '%s\n' "$*"; }
office_env_value() {
  local file="$1" key="$2" value
  [[ -r "$file" ]] || return 1
  value="$(sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" | tail -n 1)"
  value="${value%$'\r'}"
  value="${value%\"}"; value="${value#\"}"
  value="${value%\'}"; value="${value#\'}"
  [[ -n "$value" ]] || return 1
  printf '%s' "$value"
}
office_parse_args() {
  while (($#)); do
    case "$1" in
      --hermes-home|--hermes-container|--docker-network|--api-url|--gateway-url|--gateway-token|--domain|--port|--install-dir)
        (($# >= 2)) || office_die "$1 needs a value"
        case "$1" in
          --hermes-home) HERMES_HOME_PATH="$2";;
          --hermes-container) HERMES_CONTAINER="$2";;
          --docker-network) HERMES_DOCKER_NETWORK="$2";;
          --api-url) HERMES_API_URL="$2";;
          --gateway-url) HERMES_GATEWAY_URL="$2";;
          --gateway-token) HERMES_GATEWAY_TOKEN="$2";;
          --domain) OFFICE_DOMAIN="$2";;
          --port) OFFICE_PORT="$2";;
          --install-dir) OFFICE_INSTALL_DIR="$2";;
        esac
        shift 2;;
      --dry-run) OFFICE_DRY_RUN=1; shift;;
      -h|--help) office_usage; exit 0;;
      *) office_die "Unknown option: $1";;
    esac
  done
}
office_usage() {
  cat <<'EOF'
Options: --hermes-home PATH --hermes-container NAME --docker-network NAME
         --api-url URL --gateway-url URL --gateway-token TOKEN
         --domain FQDN --port PORT --install-dir PATH --dry-run
Run ./doctor.sh for read-only discovery. Explicit options resolve ambiguity.
EOF
}
office_discover() {
  command -v docker >/dev/null || office_die 'Docker is required on the host. Run this through host SSH, not inside the managed app container.'
  docker info >/dev/null 2>&1 || office_die 'Docker daemon is unavailable. Use host SSH or leave the Web Console container with exit.'
  docker compose version >/dev/null 2>&1 || office_die 'Docker Compose v2 is required on the host.'
  command -v curl >/dev/null || office_die 'curl is required for preflight checks.'
  [[ "$OFFICE_PORT" =~ ^[0-9]+$ ]] && ((OFFICE_PORT >= 1024 && OFFICE_PORT <= 65535)) || office_die 'Office port must be between 1024 and 65535.'
  [[ -z "$OFFICE_DOMAIN" || "$OFFICE_DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || office_die 'Invalid domain.'
  [[ -z "$HERMES_GATEWAY_URL" && -z "$HERMES_GATEWAY_TOKEN" || -n "$HERMES_GATEWAY_URL" && -n "$HERMES_GATEWAY_TOKEN" ]] || office_die 'Gateway URL and token must be supplied together.'
  if [[ -z "$HERMES_CONTAINER" ]]; then
    local candidates=() id name image source dest
    while read -r id name image; do
      [[ -n "${id:-}" && "$name" != hermes-office ]] || continue
      if [[ "$name $image" == *[Hh]ermes* ]]; then candidates+=("$id"); continue; fi
      while read -r source dest; do
        if [[ "$dest" == /opt/data && -f "$source/config.yaml" ]]; then candidates+=("$id"); break; fi
      done < <(docker inspect -f '{{range .Mounts}}{{println .Source .Destination}}{{end}}' "$id")
    done < <(docker ps --format '{{.ID}} {{.Names}} {{.Image}}')
    if ((${#candidates[@]} == 1)); then HERMES_CONTAINER="${candidates[0]}"; fi
    if ((${#candidates[@]} > 1)); then office_die 'Multiple Hermes containers found. Select one with --hermes-container.'; fi
  fi
  if [[ -n "$HERMES_CONTAINER" ]]; then
    docker inspect "$HERMES_CONTAINER" >/dev/null 2>&1 || office_die 'Specified Hermes container was not found.'
    OFFICE_MODE=docker
    if [[ -z "$HERMES_HOME_PATH" ]]; then
      HERMES_HOME_PATH="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/opt/data"}}{{.Source}}{{end}}{{end}}' "$HERMES_CONTAINER")"
    fi
    if [[ -z "$HERMES_DOCKER_NETWORK" ]]; then
      local networks
      networks="$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$HERMES_CONTAINER" | sed '/^$/d')"
      [[ "$(printf '%s\n' "$networks" | wc -l)" -eq 1 ]] || office_die 'Hermes has multiple Docker networks. Specify --docker-network.'
      HERMES_DOCKER_NETWORK="$networks"
    fi
    docker network inspect "$HERMES_DOCKER_NETWORK" >/dev/null 2>&1 || office_die 'Hermes Docker network not found.'
    if [[ "$HERMES_DOCKER_NETWORK" == host ]]; then OFFICE_MODE=native; fi
  else
    OFFICE_MODE=native
    if [[ -z "$HERMES_HOME_PATH" ]]; then
      local candidate
      for candidate in "${HERMES_HOME:-}" /opt/data "$HOME/.hermes" /root/.hermes; do
        if [[ -n "$candidate" && -f "$candidate/config.yaml" ]]; then HERMES_HOME_PATH="$candidate"; break; fi
      done
    fi
  fi
  [[ -n "$HERMES_HOME_PATH" && -f "$HERMES_HOME_PATH/config.yaml" ]] || office_die 'Hermes config.yaml not found. Use --hermes-home with its actual host path.'
  HERMES_HOME_PATH="$(cd -- "$HERMES_HOME_PATH" && pwd -P)"
  [[ "$HERMES_HOME_PATH" != "$OFFICE_ROOT"* ]] || office_die 'Hermes home must be separate from this project.'
  if [[ -z "$(office_env_value "$HERMES_HOME_PATH/.env" API_SERVER_KEY || true)" && -z "${HERMES_API_KEY:-}" && -n "$HERMES_CONTAINER" ]]; then
    HERMES_API_KEY="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$HERMES_CONTAINER" | sed -n 's/^API_SERVER_KEY=//p' | tail -n 1)"
  fi
  [[ -n "$(office_env_value "$HERMES_HOME_PATH/.env" API_SERVER_KEY || true)" || -n "${HERMES_API_KEY:-}" ]] || office_die 'Default Hermes API key not found. Enable the authenticated Hermes API or pass HERMES_API_KEY in the environment.'
  if [[ -z "$HERMES_API_URL" ]]; then
    local api_port
    api_port="$(awk '/^[[:space:]]+api_server:/{flag=1;next} flag && /^[[:space:]]{2}[A-Za-z_]+:/{flag=0} flag && /^[[:space:]]+port:/{print $2;exit}' "$HERMES_HOME_PATH/config.yaml")"
    [[ "$api_port" =~ ^[0-9]+$ ]] || api_port=8642
    if [[ "$OFFICE_MODE" == docker ]]; then
      local cname
      cname="$(docker inspect -f '{{.Name}}' "$HERMES_CONTAINER")"; cname="${cname#/}"
      HERMES_API_URL="http://${cname}:${api_port}"
    else HERMES_API_URL="http://127.0.0.1:${api_port}"; fi
  fi
  [[ "$HERMES_API_URL" =~ ^https?://[A-Za-z0-9._:-]+/?$ ]] || office_die 'API URL must be a private http(s) host and port, without credentials or path.'
  [[ -z "$HERMES_GATEWAY_URL" || "$HERMES_GATEWAY_URL" =~ ^(ws|wss|http|https)://[A-Za-z0-9._:-]+/?$ ]] || office_die 'Gateway URL must be a private host and port, without credentials or path.'
  if command -v ss >/dev/null; then
    if ss -ltn "( sport = :${OFFICE_PORT} )" | tail -n +2 | grep -q .; then
      [[ -f "$OFFICE_INSTALL_DIR/.env" ]] || office_die "Port $OFFICE_PORT is occupied. Choose --port without modifying the existing service."
    fi
  fi
}
office_report() {
  office_note "Hermes mode: $OFFICE_MODE"
  office_note "Hermes home: $HERMES_HOME_PATH"
  office_note "Hermes profiles: $(find "$HERMES_HOME_PATH/profiles" -mindepth 1 -maxdepth 1 -type d -printf '%f ' 2>/dev/null || true)"
  office_note "API URL: $HERMES_API_URL"
  office_note "Docker network: ${HERMES_DOCKER_NETWORK:-host}"
  office_note "Gateway: $([[ -n "$HERMES_GATEWAY_URL" ]] && printf configured || printf unavailable)"
  office_note "Office port: $OFFICE_PORT"
  if command -v ss >/dev/null; then
    office_note "Ports 80/443: $(ss -ltn '( sport = :80 or sport = :443 )' | tail -n +2 | wc -l | tr -d ' ') listener(s); installer will not change them"
  fi
  local proxy='none detected'
  for service in caddy nginx traefik apache2; do
    if pgrep -x "$service" >/dev/null 2>&1 || docker ps --format '{{.Names}} {{.Image}}' | grep -qi "$service"; then proxy="$service"; break; fi
  done
  office_note "Reverse proxy: $proxy (read-only detection)"
}
