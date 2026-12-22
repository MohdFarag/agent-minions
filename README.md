# Agent Minions

A 2D pixel-art virtual office and real-time delegation monitor for multi-AI coding fleets (`Claude Code`, `Codex CLI`, `Antigravity`, `OpenCode`, `Kiro CLI`, `Copilot CLI`, and custom agents).

See at a glance **who is working**, **who delegated what task to whom**, **which lane/model is running**, and **what failed or timed out** — without modifying your existing CLI tools or delegation skills.

---

## Features

- **Zero-Config Local Discovery:** Automatically probes installed AI CLIs, versions, auth status, and reads `~/.config/delegate-skills/config.json` fleet lanes (read-only).
- **Cross-AI Delegation Tracking:** Watches running `*-delegate/scripts/relay.mjs` processes and walks parent PIDs up the Linux process tree to map exact `Orchestrator → Worker` handoffs (e.g. `Antigravity → Codex [feature]`, `Claude → OpenCode [tests]`).
- **Non-Invasive Artifact Watcher:** Tails relay temp directories (`delegate-relay/*`, `kiro-delegate-*`) for live briefs, `events.jsonl` tool activity (`reading`, `typing`, `shell`), touched files, exit codes, and failure diagnostics (`failed`, `timeout`, `stalled`).
- **2D Pixel-Art Virtual Office:**
  - Select a robot at its laptop or use the fleet buttons to inspect runs, quotas and progression. Idle robots stay at their stations. The lounge cat naps through the night shift.
  - Animated envelopes follow active handoffs. The studio respects the browser’s reduced motion setting.
  - Open **Agent settings** with the gear to show or hide built-in CLI tools across the studio, graph and history. Preferences stay in this browser. Hiding an agent leaves monitoring, alerts and saved history intact.
  - Switch between light and dark themes with the sun or moon. Collapse the inspector for more floor space. Select **Overview**, **Run** or **Activity** for agent details, transcripts or fleet events.
  - **Alerts** controls in-app notifications, chimes and browser popups. Only reported outcomes trigger run alerts, even when watching an agent. Unconfirmed process exits appear in Activity after a ten-second grace period. Remember’s isolated Claude summarizers are ignored.
  - Standalone CLI sessions show the requested model when a model flag is visible. Process snapshots are sampled every 1.5 seconds. Very short commands may be missed and process disappearance alone cannot establish the exit status. Use the event API or relay artifacts for durable results.
- **Delegation Graph & Run History:** Interactive SVG node-edge graph + searchable/filterable run history table with persistent local history (`~/.local/share/agent-minions/history.jsonl`).
- **Star-Office-Compatible Push API + Demo Mode:** Includes `POST /api/status` (compatible with Star Office UI clients), `POST /api/events` for structured delegation hooks, and a built-in Demo Mode simulator.

---

## Architecture

```mermaid
flowchart LR
  subgraph Local["Local Machine (Read-Only Watchers)"]
    CLIs["Installed CLIs + delegate-skills config"]
    PS["Process Tree Scanner (ps / /proc)"]
    TMP["Relay Artifacts (/tmp/delegate-relay, kiro-delegate-*)"]
  end

  subgraph Server["Agent Minions Server (Node + WS :4747)"]
    FD["fleetDiscovery.ts"]
    MSC["MonitorStore + history.jsonl"]
    API["REST + WebSocket (/api/*, /ws)"]
  end

  subgraph UI["React + Canvas 2D Frontend"]
    OFF["2D Pixel Office"]
    GRP["Delegation Graph"]
    HIS["Run History & Error Inspector"]
  end

  CLIs --> FD --> MSC
  PS --> MSC
  TMP --> MSC
  API --> MSC
  MSC --> API --> OFF & GRP & HIS
```

---

## Quick Start

Requires **Node.js 18+**.

```bash
git clone https://github.com/MohdFarag/agent-minions.git
cd agent-minions
npm install
npm run build
npm start
```

Open **http://127.0.0.1:4747** in your browser.

### Development Mode (Hot Reload)

```bash
npm run dev
```

- Backend runs on `http://127.0.0.1:4747`
- Vite frontend runs on `http://127.0.0.1:5173` (proxying `/api` and `/ws`)

### CLI Options

```bash
npm start -- --port 4747 --host 127.0.0.1 --demo
```

- `--port <number>`: Port to listen on (default: `4747`, or `PORT` env var)
- `--host <addr>`: Host to bind (default: `127.0.0.1`)
- `--demo`: Start with Demo Mode enabled to preview simulated multi-AI delegations
- `AGENT_MINIONS_ALLOWED_HOSTS` (env var): Extra host names the dashboard may be opened with, comma-separated. `localhost` and IP addresses always work; other names are refused to block DNS rebinding.
- `--data-dir <path>`: Custom directory for `history.jsonl` (default: `~/.local/share/agent-minions`)

---

## Always-On Docker Service

Run Agent Minions continuously in the background (with `restart: unless-stopped`, surviving terminal closes and reboots) while monitoring your host AI CLIs, running processes, and workspace relay artifacts:

```bash
cp .env.example .env
# Edit .env so HOST_HOME / HOST_UID / HOST_GID / HOST_WORK_ROOT match your user (`id` & `$HOME`)
docker compose up -d --build
```

Helper npm scripts:

```bash
npm run docker:up       # Build and start detached container
npm run docker:logs     # Tail container logs
npm run docker:restart  # Restart service
npm run docker:down     # Stop and remove container
```

### How Host Monitoring Works Inside Docker

- **`pid: host`**: Shares the host PID namespace so `ps` and `/proc/<pid>/cwd` see live host `claude`, `codex`, `agy`, `opencode`, `kiro-cli`, `copilot`, and `*-delegate/scripts/relay.mjs` trees.
- **Read-only mounts (`:ro`)**: Mounts `${HOST_HOME}`, `${HOST_WORK_ROOT:-/mnt}`, `/tmp`, `/usr/bin`, and `/usr/local/bin` read-only so the container can inspect fleet binaries, `~/.config/delegate-skills/config.json`, temp artifacts, and `.agents/tasks` folders without modifying host files. Persistent `history.jsonl` is stored in the named `agent-minions-data` volume at `/data`.
- **SELinux (`security_opt: [label=disable]`)**: Allows read-only inspection of host paths on SELinux-enforcing distributions (such as Fedora) without relabeling your home or work directories.
- **Localhost binding**: Port `4747` is bound strictly to `127.0.0.1:4747`.

---

## Optional Push API & Hook Integration

Agent Minions works automatically for `delegate-skills` relays and local CLI processes. You can also push custom states from any script or hook:

### 1. Star-Office-Compatible Status Endpoint (`POST /api/status`)

```bash
curl -X POST http://127.0.0.1:4747/api/status \
  -H 'Content-Type: application/json' \
  -d '{"agent":"claude","state":"writing","detail":"Refactoring auth middleware"}'
```

Supported states: `idle`, `writing`, `working`, `researching`, `reading`, `executing`, `delegating`, `syncing`, `waiting_input`, `error`.

### 2. Structured Delegation Events (`POST /api/events`)

```bash
node integrations/send-event.mjs \
  --type dispatch_start \
  --from agy \
  --agent codex \
  --lane feature \
  --brief "Implement webhook verification"
```

### 3. Claude Code Hook Example (`integrations/claude-hook.mjs`)

Add to `~/.claude/settings.json` (fire-and-forget with 250ms timeout, never blocks Claude):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "hooks": [{ "type": "command", "command": "node /path/to/agent-minions/integrations/claude-hook.mjs" }]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "node /path/to/agent-minions/integrations/claude-hook.mjs" }]
      }
    ]
  }
}
```

---

## Open-Source Inspiration

This project was inspired by the awesome open-source 2D AI office dashboards:

- **[Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)** — pioneered turning AI coding agent transcripts into animated pixel characters at office desks.
- **[Star Office UI](https://github.com/ringhyacinth/Star-Office-UI)** — popularized lightweight state-driven pixel office dashboards (`POST /api/status` compatibility).

Agent Minions extends those ideas specifically for **multi-CLI fleets** and **cross-AI delegation debugging**.

---

## License

MIT © 2026 [MohdFarag](https://github.com/MohdFarag)
