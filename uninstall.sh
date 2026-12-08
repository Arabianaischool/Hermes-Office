#!/usr/bin/env bash
set -euo pipefail
INSTALL_DIR="${OFFICE_INSTALL_DIR:-${HOME}/.local/share/hermes-office}"
if [[ "${1:-}" == --install-dir ]]; then INSTALL_DIR="${2:?Missing install directory}"; shift 2; fi
[[ $# -eq 0 ]] || { echo 'Usage: ./uninstall.sh [--install-dir PATH]' >&2; exit 1; }
if [[ ! -f "$INSTALL_DIR/.env" || ! -f "$INSTALL_DIR/compose.yaml" ]]; then
  echo 'No office deployment found; nothing to stop.'
  exit 0
fi
docker compose --project-name hermes-office --env-file "$INSTALL_DIR/.env" -f "$INSTALL_DIR/compose.yaml" down
echo 'Office service stopped. Office data volume and deployment config are retained for reinstall or backup.'
echo 'Hermes and its services were not modified.'
