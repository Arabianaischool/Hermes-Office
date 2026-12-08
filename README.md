# Hermes Office

A self-hosted 3D office for an **existing** Hermes Agent installation. Hermes remains the agent runtime. The office reads its profiles, uses its authenticated API for direct chats, and uses its native TUI gateway group protocol for meetings when that gateway is available. It does not replace Hermes or merge Telegram chats into office conversations.

## Features

- 3D office, overhead, meeting room, lounge, employee, and free camera views; self-hosted models; English and Arabic RTL.
- Profile discovery and visual customization, independent direct conversations, history, and API SSE streaming. A local Hermes CLI fallback remains available.
- Native group meetings through `groups.create`, `groups.send`, `groups.log`, and `groups.disband`: select profiles, discuss a topic, mention a member, and end the room.
- Recent persisted session activity from the Hermes API, labeled by source. Live worker animations are limited to office requests and meeting members; recent sessions are **not** presented as live runs.
- An authenticated Node adapter. The browser never receives the Hermes API or gateway credentials.

Hermes 0.21.2 was tested locally with Broll and Script. See [Verification](#verification-and-limits).

## Fast Hostinger installation

Use **host SSH** for a Hostinger Managed Apps APP 2 microVM. The Hostinger Web Console starts inside the managed app container; `exit` reaches the host shell. The installer uses the host Docker daemon and mounts the existing Hermes data read only. It leaves Hermes, the managed app, ports 80/443, reverse proxy, and firewall untouched. Hostinger describes APP 2 as 2 vCPU, 6 GB RAM, and 80 GB storage and warns that changing the managed app erases the server; do not use “Change app” to install this office. [Managed Apps overview](https://www.hostinger.com/support/hostinger-managed-apps-what-it-is-and-how-to-get-started/), [Hermes setup](https://www.hostinger.com/support/hostinger-managed-apps-how-to-set-up-and-manage-hermes/), [SSH access](https://www.hostinger.com/support/hostinger-managed-apps-how-to-add-and-manage-ssh-keys/).

Once a public repository URL exists:

```bash
git clone https://github.com/OWNER/hermes-office.git
cd hermes-office
./doctor.sh
./install.sh
```

Until then, copy this project to the server and run the same scripts from its directory. For an agent-led installation, use the [dedicated Hermes prompt](INSTALL_WITH_HERMES.md). The installer detects a native Hermes home or a running Hermes container, its Docker network and `/opt/data` mount, the API endpoint and key, profiles, gateway configuration supplied to it, port occupancy, and an existing proxy. If discovery is ambiguous, specify `--hermes-home`, `--hermes-container`, `--docker-network`, or `--api-url`. Run `./doctor.sh --help` for options. `./install.sh --dry-run` changes nothing.

The office binds to host loopback. The installer prints the SSH tunnel command and local URL. Its generated token is in `~/.local/share/hermes-office/.env` (`OFFICE_TOKEN`, mode 600). Enter it on the office login screen. The deployment directory also holds generated Compose config; the named Docker volume holds office preferences and office session references.

```bash
./update.sh      # rebuild and restart only Hermes Office; preserve office data
./uninstall.sh   # stop Hermes Office; retain its data volume and config
```

The installer requires an already enabled, authenticated Hermes API. Multi-profile routing must be enabled in Hermes (`gateway.multiplex_profiles`), and every secondary profile needs its own `API_SERVER_KEY`. The install check calls the real session route for **every discovered profile** without creating a conversation. For meetings, pass the already running TUI gateway endpoint and token, for example `./install.sh --gateway-url http://127.0.0.1:18643 --gateway-token VALUE`; if no authenticated gateway is available, direct chat still works and meetings show an honest unavailable state. Hermes configurations vary; the installer never enables or changes these services itself.

### HTTPS and Hostinger domains

With `--domain office.example.com`, the installer writes `proxy-caddy.example` and `proxy-nginx.example` in the deployment directory. Add the appropriate route to an existing HTTPS reverse proxy after review, then connect your domain and certificate. The office stays on loopback; the proxy forwards to `127.0.0.1:8787` (or your chosen port). The installer never claims ports 80/443. Hostinger currently says **custom domains are not supported for Managed Apps**; a custom office domain therefore needs a separately configured proxy/DNS arrangement. The SSH tunnel is the working secure access method without one. [Hostinger Managed Apps overview](https://www.hostinger.com/support/hostinger-managed-apps-what-it-is-and-how-to-get-started/).

### Manual SSH / Web Console fallback

1. SSH to the host with a Hostinger-managed key, or open Web Console and `exit` from the managed Hermes container to the host.
2. Run `docker ps`, `docker network ls`, and `docker inspect <hermes-container>` to find the actual Hermes data mount and network. `./doctor.sh` reports its detection without modifying anything.
3. If necessary, pass explicit paths and addresses: `./install.sh --hermes-container NAME --hermes-home /actual/data/path --docker-network NAME --api-url http://NAME:PORT`. The API must be reachable from the office's network and bound for that network; a listener bound only to the Hermes container's own loopback will fail the post-build check. Use the existing Hermes configuration procedure to enable network access privately.
4. If Docker is unavailable, `doctor.sh` stops. For native Hermes it also checks API authentication; for Docker Hermes, the installer checks the API after joining its network. An unreachable API stops installation with a specific error. Do not install inside the managed app container outside its persistent data directory; Hostinger removes such changes on app updates.

## Windows local start

Install Node 22 and a working Hermes Agent first. In PowerShell:

```powershell
cd C:\path\to\hermes-office
npm ci
npm run build
$env:HERMES_HOME = "$env:LOCALAPPDATA\hermes"
npm run server
```

Open <http://127.0.0.1:8787/>. The adapter detects the normal Windows Hermes home if `HERMES_HOME` is omitted. For CLI mode, set `HERMES_BIN` to a working Hermes executable, or `HERMES_PYTHON`, `HERMES_SOURCE`, and `HERMES_PACKAGES` for a source install. For API mode, set `HERMES_API_URL` and optionally `HERMES_API_KEY` for the default profile. The adapter reads secondary keys from the profiles' `.env` files. Run under the Hermes owner's OS account; the CLI may write Hermes' normal session files. `npm run dev` starts Vite separately with an API proxy to port 8787.

## Linux manual Compose

The checked-in [compose.yaml](compose.yaml) is a conservative starting point for a **native** Hermes API reachable on host loopback. Copy `.env.example` to `.env`, set the real Hermes home and API URL, and generate a random `OFFICE_TOKEN`. Then run `docker compose up -d --build`. It uses host networking, keeps the office on loopback, mounts Hermes data read only, and keeps office data in a named volume. For containerized Hermes, use `./install.sh`; it generates a separate Compose file on the actual Hermes Docker network and binds the published office port to host loopback. Never expose the Hermes API or gateway directly to the Internet.

## Verification and limits

- Tested locally: production build, server syntax, CLI chats, authenticated API chat with Broll and Script, same-session continuation and history, SSE deltas, native group creation/replies/mentions/disband, browser meeting UI, Arabic RTL, and desktop layout.
- Activity: Hermes' gateway emits `sessions.changed` and its API lists persisted sessions with `source` and `last_active`. These support recent activity, not precise live Telegram or cron status. Such work stays in separate Hermes sessions. The `working` animation is only used for office-started direct requests.
- The group gateway client uses the authenticated `/api/ws` token protocol available in the tested Hermes version. A managed installation that requires a different WebSocket ticket/auth flow needs an adapter update; the office reports meetings unavailable.
- Hostinger APP 2 has **not** been tested from this workspace. Its actual container, API bind, network, gateway auth, proxy, DNS, and permissions require a real microVM preflight and install check.
- Tasks and approvals are still managed through Hermes. This office does not claim an external feed for them.

The eight GLB assets are individually sourced and licensed in [ASSETS.md](ASSETS.md). Project code is [MIT licensed](LICENSE); dependency and model licenses remain their own.
