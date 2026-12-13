---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "infrastructure"
tags:
  - ai-studio
  - opencode
  - nvidia-nim
  - github-sync
  - reverse-proxy
---

# 001. AI Studio Container Bootstrap (`OpenCode v2.5.1` Orchestrator Bridge, Reverse Proxy & `exosystemsnet/exoflow` Sync)

## Context and Problem Statement

ExoFlow is a Rust + Leptos application compiled in GitHub Actions and hosted at `https://exoflow.exosystems.net`, whereas the AI Studio preview container runs Node.js 22 on an ephemeral filesystem and only exposes port `3000`. Furthermore, AI Studio injects Secrets (`OPENCODE_API_KEY`, `NVIDIA_API_KEY`, `GITHUB_PAT`, `DEPLOY_KEY`, `DATABASE_URL`, `BREVO_API_KEY`, `TENCENTCLOUD_*`) strictly into the `npm run dev` Node process rather than interactive agent shell sessions. We need a container entrypoint that survives container wipes, proxies the live hosted UI once deployed, syncs cleanly with `https://github.com/exosystemsnet/exoflow`, and lets the primary agent orchestrate `opencode` `v2.5.1` and NVIDIA models without leaking secrets.

## Decision Drivers

* Zero local Rust compilation inside the 4 GB RAM AI Studio container; builds and deploys run in GitHub Actions.
* Secrets injected into `npm run dev` (`process.env.*`) must never be printed to stdout, committed to Git, or written in plaintext to tracked workspace files.
* Container tools (`opencode` `v2.5.1` + `git`) must automatically recover after Cloud Run container sleep wipes.
* Option 1C preview routing: once `https://exoflow.exosystems.net` is live, port `3000` must proxy directly to the hosted instance while keeping workspace-to-GitHub sync operational.

## Considered Options

* **Option 1: Static placeholder page + manual shell scripts** — Keep `server.js` passive and try invoking `opencode` and `git` from `sh`.
* **Option 2: `npm run dev` Option 1C Bridge (`server.js`)** — Run the Option 1C Node bridge inside `npm run dev` (`0.0.0.0:3000`) to bootstrap `opencode` `v2.5.1`, dispatch `opencode` / NVIDIA NIM tasks with `process.env` keys, sync with `exosystemsnet/exoflow` via `GITHUB_PAT`, and reverse-proxy `https://exoflow.exosystems.net`.

## Decision Outcome

Chosen option: **Option 2 (`npm run dev` Option 1C Bridge)**, because `npm run dev` is the only process receiving AI Studio Secrets and auto-bootstrapping `opencode` `v2.5.1` on startup guarantees survival across container wipes.

### Implementation Design

1. **Auto-Bootstrap `opencode` `v2.5.1`**:
   * On startup (if `/tmp/exoflow-bin/opencode` is missing), `server.js` downloads `opencode-linux-x64.tar.gz` from `anomalyco/opencode` `v2.5.1`, verifies its SHA-256 against `v2.5.1/SHA256SUMS` (`44fb9fb3de611c98ea42a1f5b5fc016952044f69afafd392b86f867b64291def`), and extracts it outside `/app/applet` so no binary artifacts enter Git.
2. **Orchestrator Dispatch & Telemetry Endpoints (Loopback-Gated)**:
   * `GET /internal/opencode/models` (`?refresh=1`) — Probes `opencode models` per key slot (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, ...) using isolated `XDG_CONFIG_HOME` directories, intersects with live `models.dev/api.json` (`cost.input === 0 && cost.output === 0 && status !== 'deprecated'`), and queries live NVIDIA NIM `/v1/models` filtering out non-chat/embedding checkpoints.
   * `GET /internal/opencode/telemetry` — Exposes active `(provider, key_slot, model_id)` cooldowns, organic `modelStats` (`avgDurationMs`, `maxDurationMs`, `successRate`), and recent attempt telemetry logged under `/tmp/exoflow-telemetry/`.
   * `POST /internal/opencode/run` — Executes `opencode run --format json` across configured `OPENCODE_API_KEY*` and `NVIDIA_API_KEY*` pools (`https://integrate.api.nvidia.com/v1`) as equal telemetry-ranked peers with zero synthetic default timeouts (waiting organically for completion or upstream response), recording every attempt/cooldown and rotating across independent key slots and models automatically. Restricted strictly to direct loopback requests (`127.0.0.1` / `::1` without proxy forwarding headers) so public preview visitors cannot invoke it.
3. **Separated Git Sync (`exosystemsnet/exoflow`)**:
   * `POST /internal/git/sync` (loopback-gated) uses a separated bare/mirror Git directory in `/tmp/exoflow-git` (`--git-dir` / `--work-tree` outside `/app/applet`) and ephemeral `GIT_ASKPASS` (`0o700`, deleted in `finally`) populated from `process.env.GITHUB_PAT` with author `exosystemsnet <exosystemsnet@gmail.com>`.
   * Strictly respects `.gitignore` (`public/assets/aistudio/`, `.env*`, `node_modules/`, `target/`).
4. **Option 1C Reverse Proxy**:
   * When `EXOFLOW_UPSTREAM_URL` (defaulting to `https://exoflow.exosystems.net` once deployed and healthy) is enabled, `/` proxies HTTP/SSE/WebSocket traffic directly to `exoflow.exosystems.net`, adjusting `X-Frame-Options` / `frame-ancestors` for the AI Studio iframe; prior to deployment, serves the clean container readiness shell.

### Consequences

* Good, because the primary agent can immediately delegate bounded subtasks to `opencode` `v2.5.1` and NVIDIA NIM models using Secrets in `npm run dev` without exposing keys in shell history or files.
* Good, because `exosystemsnet/exoflow` receives clean commits via `GITHUB_PAT` and the container reconstructs itself automatically after sleeps.
* Bad, because loopback authorization checks on `/internal/*` must be maintained strictly so proxy-forwarded preview traffic cannot invoke internal endpoints.

### Approval Notes

* **Approved (2026-12-12):** Owner approved ADR-001 execution.

### Confirmation

* `node --check server.js` passes; `GET http://127.0.0.1:3000/internal/opencode/models` returns live models; a test dispatch via `POST http://127.0.0.1:3000/internal/opencode/run` succeeds; and `POST http://127.0.0.1:3000/internal/git/sync` pushes `docs/adr/000-madr4.md` and `docs/adr/001-container-bootstrap.md` to `exosystemsnet/exoflow`.

## Pros and Cons of the Options

### Option 1: Static placeholder page + manual shell scripts
* Good, because zero code is added to `server.js`.
* Bad, because `sh` cannot access AI Studio Secrets (`OPENCODE_API_KEY`, `NVIDIA_API_KEY`, `GITHUB_PAT`), making both `opencode` dispatch and `git push` impossible from the container.

### Option 2: `npm run dev` Option 1C Bridge
* Good, because it unlocks `OpenCode v2.5.1`, NVIDIA NIM fallback, `exosystemsnet/exoflow` Git sync, and `exoflow.exosystems.net` proxying inside the single Node process AI Studio runs.
* Bad, because loopback checks on `/internal/*` must be preserved across container updates.
