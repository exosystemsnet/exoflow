# ExoFlow Canonical Documentation Glossary

This glossary bridges ExoFlow's timeless, outcome-focused ADRs (`docs/adr/`) with the repository's current concrete technologies, environment variables, database schemas, and runtime file topology. ADRs use the **Canonical Terms** below so architectural commitments remain valid across tool, vendor, and model changes.

## 1. Canonical Architecture & Infrastructure Terms

| Canonical Term (Used in ADRs) | Definition | Current Concrete Implementation |
| :--- | :--- | :--- |
| **Durable Workflow Engine** | Checkpointed execution runtime persisting workflow runs, steps, trigger reactions, and session history across restarts. | Python `dbos==3.7.0` worker (`scripts/dbos_worker.py`, `exoflow-dbos.service` in production) with `DBOS` workflows/steps (`psycopg[binary]` + `sqlite3`). |
| **Primary Relational Store** | Durable remote SQL database storing application tables, workflow state, ADR clauses, telemetry, and encrypted credentials. | Isolated **`exoflow`** database on **Neon PostgreSQL** provisioned/resolved via `NEON_API_KEY` or `EXOFLOW_DATABASE_URL` (`DATABASE_URL_UNPOOLED` for `LISTEN`/`NOTIFY`). |
| **Embedded Local Store** | Offline-capable embedded transactional and full-text store providing local continuity when offline or unprovisioned. | Local **SQLite WAL + FTS5** database (`/tmp/exoflow-dbos/` in container; local checkpoint queue in workstation CLI). |
| **Personal Memory Store** (`EndoNous`) | Private developer knowledge store owned locally and synced via encrypted capability-scoped slices. | `endonous.db` backed by `willow25` + `meadowcap` capabilities, synced over `iroh` (`OPFS`/`IndexedDB` in browser WASM). |
| **Shared Memory Store** (`ExoNous`) | Shared project/team collective knowledge base indexed for multi-developer retrieval. | `exonous.db` hosted on `exoflow.exosystems.net` as an always-on `willow25` hub peer. |
| **Knowledge Graph Service** | External graph memory service storing architecture DAGs, ADR-to-module links, and learned guardrails. | **`LadybugDB`** external MCP process with isolated per-project directories (`/var/lib/exoflow/indexes/<project_id>/`) and LRU eviction (`LADYBUG_MAX_OPEN_DBS=3`, `LADYBUG_IDLE_UNLOAD_SEC=900`). |
| **Codebase Structural Index** | External semantic/AST index tracking modules, structs, traits, and call graphs per repository. | **`codebase-memory-mcp`** external MCP process with per-project index directories. |
| **System-1 Decision Classifier** | Optional low-footprint local classification tier for repetitive binary/rubric triage gates. | Lazy-loaded ONNX classifier MCP (`DECISION_LAZY_LOAD=1`, `DECISION_IDLE_UNLOAD_SEC=300`, `Julia-1-ONNX`). |
| **Service Credential Account** | Primary addressable API credential in ExoFlow—tracked **first by API key identity** and **secondarily by upstream vendor adapter**, because separate keys for the same vendor provide distinct accounts and rate-limit pools. | Resolved from environment secrets (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`, etc.) plus DB-persisted `provider_key_slots` (encrypted secrets & editable labels). |
| **Model Execution Adapter** | Runtime CLI or API adapter dispatching bounded tasks across keyed inference accounts without hardcoded model IDs or synthetic client timeouts. | **`OpenCode` `v2.5.1`** (`/tmp/exoflow-bin/opencode` CLI in `server.js` using isolated `XDG_CONFIG_HOME` / `OPENCODE_CONFIG_DIR` / `OPENCODE_CONFIG`) and direct OpenAI-compatible remote endpoints (`https://integrate.api.nvidia.com/v1`, NVIDIA NIM). |
| **Model Capability Registry** | Live metadata index supplying model modalities (`text`, `image`, `video`, `audio`, `pdf`), tool-calling support, pricing, and deprecation status per credential account. | Live probe combining `opencode models`, remote `/v1/models` (filtered for chat endpoints), and `https://models.dev/api.json` cached in DBOS / invalidated by key-pool fingerprint. |
| **Browser Automation Engine** | Headless and workstation-interactive browser control protocol for visual inspection, E2E journeys, and authenticated browser workflows. | `@playwright/mcp` (`--isolated` headless Chromium in `/root/.cache/ms-playwright`) and developer-side OpenCode Browse browser extension. |
| **Read-Only Query Workbench** | Safe read-only diagnostic SQL runner and preset explorer inside the Workbench UI (no internal storage brand names surfaced to users). | `scripts/sql_guard.py` (`SELECT`/`WITH` validation, PostgreSQL `BEGIN READ ONLY` + `3000ms` timeout / SQLite `mode=ro`, 200-row pagination). |
| **Workbench Application** | Interactive MADR 4 ADR studio, Session Timeline, Query Workbench, and Model/Key Telemetry control plane. | Served by `server.js` at `/` in AI Studio (`public/workbench/index.html`, `app.js`, `styles.css`), proxying production `https://exoflow.exosystems.net` when `EXOFLOW_PROXY_ENABLED=1`. |
| **Production Compute Host** | Primary Linux VM hosting production ExoFlow alongside permanent co-tenant `exonovel` (`127.0.0.1:3001`), built via immutable CI artifacts. | Tencent Cloud Lighthouse (`43.157.89.31`, `2 GB` RAM, `systemd` cgroup caps + `zram`, `exoflow-server.service`, `exoflow-dbos.service`, `exoflow-iroh-relay.service`, `/opt/exoflow/`, `/var/lib/exoflow/`). |
| **Authoritative DNS & Cloud Control** | Domain DNS registrar/API and cloud firewall automation providers. | Hostinger DNS (`ns1.dns-parking.com`, `ns2.dns-parking.com`, `HOSTINGER_API_TOKEN`) + Tencent Cloud `oc-worker` (`TENCENTCLOUD_SECRET_ID`, `TENCENTCLOUD_SECRET_KEY`). |
| **Collaboration Notification Channels** | Delivery transports linking workflow events to operators across UI, email, and Git hosting. | PostgreSQL `NOTIFY` (`PgListener`) → SSE in-app alerts, Brevo transactional/digest email (`BREVO_API_KEY`), and GitHub Issue/PR notifications. |

## 2. Repository & Runtime Topology Map

* **Rust Workspace (CI-Built Only):** `crates/app`, `crates/frontend` (Leptos WASM + SSR), `crates/server` (Axum SSR/API on `127.0.0.1:3002`), `crates/cli` (workstation CLI). Built in GitHub Actions (`.github/workflows/deploy.yml`) and deployed over SSH (`DEPLOY_HOST`, `DEPLOY_KEY`, `DEPLOY_USER`).
* **AI Studio Preview & Bridge:** `server.js` (HTTP + internal `/internal/*` loopback endpoints + `lib/auth.js` + `lib/dbosClient.js`), `scripts/dbos_worker.py` (DBOS sidecar), `scripts/madr_parser.py` (MADR 4 parser/serializer), `scripts/sql_guard.py`, `public/workbench/*` (Workbench frontend).
* **Documentation & Governance Layout (`ADR-012`):**
  * `AGENTS.md` — Active agent engineering and UI charter.
  * `docs/glossary.md` — This canonical bridge between ADRs and live concrete implementation.
  * `docs/session.md` — Synced human-readable milestone narrative backed by Durable Workflow Engine session history.
  * `docs/adr/NNN-slug.md` — Standalone ADRs (no child subADRs yet).
  * `docs/adr/NNN-slug/` — Parent ADR folder opened when an ADR births child subADRs (`NNN-subslug.md`), containing the parent ADR's companion `functional-spec.md` and `implementation-plan.md` documents.
