#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
INSTALL_DIR="${OFFICE_INSTALL_DIR:-${HOME}/.local/share/hermes-office}"
if [[ "${1:-}" == --install-dir ]]; then INSTALL_DIR="${2:?Missing install directory}"; shift 2; fi
[[ $# -eq 0 ]] || { echo 'Usage: ./update.sh [--install-dir PATH]' >&2; exit 1; }
[[ -f "$INSTALL_DIR/.env" && -f "$INSTALL_DIR/compose.yaml" ]] || { echo 'Office is not installed. Run ./install.sh first.' >&2; exit 1; }
command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || { echo 'Docker Compose v2 is required.' >&2; exit 1; }
compose=(docker compose --project-name hermes-office --env-file "$INSTALL_DIR/.env" -f "$INSTALL_DIR/compose.yaml")
"${compose[@]}" config --quiet
"${compose[@]}" up -d --build --no-deps office
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if "${compose[@]}" exec -T office node -e '
  const base = `http://127.0.0.1:${process.env.OFFICE_PORT}`;
  const headers = {Authorization:`Bearer ${process.env.OFFICE_TOKEN}`};
  const check = async () => {
    const health = await fetch(`${base}/api/health`,{headers});
    if (!health.ok) throw Error(`Office/Hermes health failed: HTTP ${health.status}`);
    const response = await fetch(`${base}/api/diagnostics`,{headers});
    const doc = await response.json();
    if (!response.ok || !doc.profiles?.length) throw Error("No Hermes profiles were discovered");
    const failed = doc.profiles.filter(p=>!p.ok);
    if (failed.length) throw Error(`Hermes API routing failed for: ${failed.map(p=>p.id).join(", ")}. Check API bind, multiplex_profiles, and each profile API_SERVER_KEY.`);
    console.log(`Verified ${doc.profiles.length} Hermes profile(s) through authenticated API routing.`);
    const caps = await (await fetch(`${base}/api/capabilities`,{headers})).json();
    console.log(caps.meetings ? "Native group meetings: available" : `Native group meetings: unavailable (${caps.meetingReason})`);
  };
  check().catch(e=>{console.error(e.message);process.exitCode=1});'; then break; fi
  if [[ "$attempt" == 10 ]]; then echo 'Office verification failed; inspect docker compose logs and API/gateway settings.' >&2; exit 1; fi
  sleep 2
done
port="$(sed -n 's/^OFFICE_PORT=//p' "$INSTALL_DIR/.env" | tail -n 1)"
echo "Office is running on host loopback: http://127.0.0.1:$port/"
echo "From your computer: ssh -L $port:127.0.0.1:$port root@YOUR_HOSTINGER_SERVER"
echo "Then open http://127.0.0.1:$port/ and enter the token in $INSTALL_DIR/.env (OFFICE_TOKEN)."
echo 'The installer did not alter Hermes, port 80/443, your reverse proxy, or firewall.'
if [[ -f "$INSTALL_DIR/proxy-caddy.example" ]]; then
  echo "HTTPS route examples are in $INSTALL_DIR/proxy-caddy.example and proxy-nginx.example. Add one to your existing proxy after review."
fi
