#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/deploy-common.sh"
office_parse_args "$@"
office_discover
office_report
if [[ "$OFFICE_MODE" == native ]]; then
  key="${HERMES_API_KEY:-$(office_env_value "$HERMES_HOME_PATH/.env" API_SERVER_KEY || true)}"
  code="$(curl --max-time 5 -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $key" "${HERMES_API_URL%/}/api/sessions?limit=1" || true)"
  [[ "$code" == 200 ]] || office_die "Hermes API authentication failed (HTTP $code). Confirm its listener, key, and multiplex_profiles setting."
  office_note 'Default profile API authentication: OK'
else
  office_note 'Docker API authentication: checked after office joins the existing Hermes network.'
fi
office_note 'Preflight passed. No configuration was changed.'
