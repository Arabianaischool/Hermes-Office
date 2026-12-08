#!/usr/bin/env bash
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
real_docker="$(command -v docker || true)"
fixture="$(mktemp -d)"
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/bin" "$fixture/hermes/profiles/broll"
cat > "$fixture/hermes/config.yaml" <<'EOF'
gateway:
  api_server:
    enabled: true
    port: 18642
EOF
printf 'API_SERVER_KEY=test-only-key\n' > "$fixture/hermes/.env"
cat > "$fixture/bin/docker" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  info) exit 0;;
  compose) exit 0;;
  ps) [[ "${TEST_CONTAINER:-0}" == 1 ]] && echo 'abc hermes hermes:latest'; exit 0;;
  inspect)
    if [[ "$2" == -f ]]; then
      case "$3" in
        *NetworkSettings*) echo test_network;;
        *Mounts*) if [[ "$3" == *println* ]]; then echo "${TEST_HERMES_HOME} /opt/data"; else echo "${TEST_HERMES_HOME}"; fi;;
        *Name*) echo /hermes;;
      esac
    fi
    exit 0;;
  network) exit 0;;
esac
exit 1
EOF
cat > "$fixture/bin/curl" <<'EOF'
#!/usr/bin/env bash
printf '%s' "${TEST_HTTP_CODE:-200}"
EOF
chmod +x "$fixture/bin/docker" "$fixture/bin/curl"
export PATH="$fixture/bin:$PATH" TEST_HERMES_HOME="$fixture/hermes"
output="$(bash "$root/doctor.sh" --hermes-home "$fixture/hermes" --api-url http://127.0.0.1:18642)"
[[ "$output" == *'Hermes mode: native'* && "$output" == *'Default profile API authentication: OK'* ]]
output="$(bash "$root/install.sh" --dry-run --hermes-home "$fixture/hermes" --api-url http://127.0.0.1:18642)"
[[ "$output" == *'Dry run: no files or containers changed.'* ]]
[[ ! -e "$fixture/deployment" ]]
bash "$root/install.sh" --install-dir "$fixture/deployment" --hermes-home "$fixture/hermes" --api-url http://127.0.0.1:18642 >/dev/null
[[ -f "$fixture/deployment/.env" && -f "$fixture/deployment/compose.yaml" ]]
token_before="$(sed -n 's/^OFFICE_TOKEN=//p' "$fixture/deployment/.env")"
[[ ${#token_before} -eq 64 ]]
bash "$root/install.sh" --install-dir "$fixture/deployment" --hermes-home "$fixture/hermes" --api-url http://127.0.0.1:18642 >/dev/null
token_after="$(sed -n 's/^OFFICE_TOKEN=//p' "$fixture/deployment/.env")"
[[ "$token_before" == "$token_after" ]]
bash "$root/uninstall.sh" --install-dir "$fixture/deployment" >/dev/null
[[ -f "$fixture/deployment/.env" ]]
export TEST_HTTP_CODE=401
if bash "$root/doctor.sh" --hermes-home "$fixture/hermes" --api-url http://127.0.0.1:18642 >/dev/null 2>&1; then
  echo 'Expected API authentication failure' >&2; exit 1
fi
unset TEST_HTTP_CODE
export TEST_CONTAINER=1
output="$(bash "$root/doctor.sh" --hermes-container abc --api-url http://hermes:18642)"
[[ "$output" == *'Hermes mode: docker'* && "$output" == *'Docker network: test_network'* ]]
bash "$root/install.sh" --install-dir "$fixture/docker-deployment" --hermes-container abc --api-url http://hermes:18642 >/dev/null
[[ "$(cat "$fixture/docker-deployment/compose.yaml")" == *'networks: [hermes_existing]'* ]]
if [[ "${VERIFY_REAL_COMPOSE:-0}" == 1 && -n "$real_docker" ]]; then
  "$real_docker" compose --env-file "$fixture/deployment/.env" -f "$fixture/deployment/compose.yaml" config --quiet
  "$real_docker" compose --env-file "$fixture/docker-deployment/.env" -f "$fixture/docker-deployment/compose.yaml" config --quiet
fi
echo 'Native, Docker, dry-run, idempotence, uninstall, and authentication-failure checks passed.'
