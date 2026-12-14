# ExoFlow Session Log (Non-ADR Operational Context)

> **Purpose:** Preserves important operational context, preferences, environment facts, and working rules agreed during sessions that do not belong inside formal MADR 4 ADRs, ensuring zero context loss across context compaction or container resets. Formal architectural decisions live in [`docs/adr/`](./adr/).

---

## 2026-12-12 — Initial Session, Environment Audit & Governance Rules

### 1. Repository & Accounts
* **Initial Import:** Workspace began as an import of `exonomyapp/ExoFlow` containing only `README.md`.
* **Canonical Repo & Primary Identity:** Switched to `https://github.com/exosystemsnet/exoflow` under primary project email/GitHub account `exosystemsnet@gmail.com`.
* **Reference Repositories Studied:**
  * `exonomyapp/exonovel` — Rust/Leptos SSR+WASM workspace patterns, `did:peer:4`, `iroh`/`willow25` schemas, `Tooling & Releases` scanner, GitHub Actions SSH deploy, and `sync-console` DBOS/SQL Workbench.
  * `coleam00/Archon` & `coleam00/cole-medin-knowledge-base` — Factory/Command Center UI (`Overview`, `Board`, `Runs`, `RunDetail`, `NeedsYou`, `Chat`, `Metrics`, `Builder`), declarative YAML workflows, and YouTube transcript knowledge base (`IsWEWB-Ownk`).
  * `adamosophy/Excalidraw-rs` — Dual-engine DBOS Session Stream (`scripts/factory/session_dbos.py`), `MemoryExplorer.tsx` Session Timeline UI, and `2 GB` host memory envelope constraints on the shared `exosystems.net` host.

### 2. AI Studio Container & Secrets Boundary
* **Process Isolation Discovery:** AI Studio injects Secrets exclusively into the `npm run dev` process (`node server.js`), **not** into interactive agent `sh` subshells.
* **Verified Runtime Secret Names (Values Never Logged):**
  * GitHub & Deploy: `GITHUB_PAT`, `DEPLOY_HOST`, `DEPLOY_KEY`, `DEPLOY_USER`
  * Databases: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_API_KEY`
  * Email: `BREVO_API_KEY`, `BREVO_SMTP_KEY`, `BREVO_SMTP_LOGIN`
  * DNS / Cloud: `TENCENTCLOUD_SECRET_ID`, `TENCENTCLOUD_SECRET_KEY`, `TENCENTCLOUD_SECRET_ID_2`, `TENCENTCLOUD_SECRET_KEY_2`, `HOSTINGER_API_TOKEN`
  * Inference: `OPENCODE_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY`
* **10-Secret Cap & Manual OAuth Provisioning:** AI Studio's UI Secrets panel enforces a 10-slot limit; `DEPLOY_USER` (`root`) does not need a secret slot. `exonovel` on the shared instance holds no reusable OAuth configuration for ExoFlow—Google OAuth and GitHub OAuth clients will be created manually by the owner once redirect URIs (`ADR-005`) are approved.
* **Browser Limitation:** Container has Playwright `chromium_headless_shell-1247`, not an interactive desktop browser; datacenter bot checks and 2FA/passkeys on `exosystemsnet@gmail.com` block automated headless sign-in to GCP/GitHub consoles.
* **Tencent Cloud Credentials (`exoflow.txt` Correction):**
  * `hermes` (`QcloudLighthouseFullAccess`) referred to an old removed deployment on the instance and is **retired/irrelevant**.
  * `oc-worker` (UIN `200053985403`) is the active key pair holding `QcloudLighthouseFullAccess`, `QcloudCOSFullAccess`, and `QcloudDNSPodFullAccess`.
* **Security Hygiene:** `public/assets/aistudio/` (containing uploaded attachments/screenshots/configs) is `.gitignore`-d and explicitly blocked from staging in `server.js` `/internal/git/sync`.
* **Shared Production Host:** `exoflow.exosystems.net` shares the Linux Lighthouse instance (`43.157.89.31`) with `exonovel` (which serves on `127.0.0.1:3001`), operating under a tight host RAM envelope (~2 GB noted in `Excalidraw-rs`), requiring lean process design and strict port/directory isolation (`/opt/exoflow/`).

### 3. Owner Working Rules & Communication Standards
* **Prime Directive (ADRs First):** No implementation or infrastructure work is ever executed without an `accepted` MADR 4.0.0 ADR defining it.
* **Publish ADRs as Docs:** Write proposed ADRs to `docs/adr/` (and push to `exosystemsnet/exoflow`) so the owner reviews them as versioned documents.
* **No Forced ADR Padding:** Never invent trivial `Bad` bullets (such as complaining that writing/approving ADRs takes effort); only include `Bad` consequences when operationally significant.
* **No "v1" or "MVP" Framing:** Architect directly for full production quality; zero hacks, placeholders, sample code, or dummy data.
* **Decision Framing:** When offering options, explain concrete choices and real comparative consequences clearly rather than dropping unexplained alternatives.
* **Orchestrator Delegation:** Primary agent remains the orchestrator, architect, and documentation/review lead while delegating bounded tasks to `OpenCode v2.5.1` free models (`opencode/hy4-flash-free`, etc.) and NVIDIA NIM (`nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, etc.) via `server.js`.
* **Production Output vs. Internal Dialogue Separation:** Keep operator/assistant corrections, dialogue framing, personal-project references, and internal assistant concepts (e.g., compaction recovery) strictly out of user interfaces, official documentation (`docs/adr/`), and source code; publish domain-native production prose only (canonicalized in `AGENTS.md`).
* **Strict ADR Scope & Zero Unsolicited Controls:** Never add unrequested UI buttons, controls, telemetry banners, or side-door features outside accepted ADRs or explicit owner requests; propose additions cleanly in ADRs first and obtain owner approval before coding.
* **100% UI Uniformity & Human-First Standards:** All collapsible containers (Info Panels and ADR clause cards) collapse/expand identically by clicking their header bar (`No >` chevrons, no `"Hide ..."` buttons). Only Info Panels + user-chosen ADR sidebar width persist in `ui_preferences` (ADR trees, timeline cards, and clause cards all default collapsed and never persist state). Creation forms use `Title | Event Type | Visibility` with bottom-right buttons; single-row capture bars like `Add Key` place the submit button inline on the same row. UI tables and filters must NEVER show raw `snake_case` field names, internal jargon (`"slot"`, `"probe"`), raw JSON dumps, multi-line timestamps, or horizontal scrolling on SQL results.
* **Zero Unsolicited Artificial Constraints:** Never add unrequested behavioral limits (such as capping resizable panel widths or imposing synthetic client timeouts) without explicit owner approval.
* **Session Context Capture:** Every substantive user instruction, architectural decision, and milestone must be recorded cleanly into DBOS `session_events` (`ADR-008`) as well as Markdown (`docs/session.md`) before context resets or pushes occur.

### 4. Milestone Timeline
* **`85d4ccee`:** Accepted `ADR-000` & `ADR-001`; implemented `server.js` Option 1C bridge with SHA-256-verified `opencode v2.5.1` auto-bootstrap, NVIDIA NIM key/model fallback, and separated `/internal/git/sync` push to `exosystemsnet/exoflow`.
* **`9d2cfe35`:** Drafted, audited via `opencode/hy4-flash-free`, and pushed proposed foundational ADRs `002`–`007` to `exosystemsnet/exoflow`.
* **`8201b640`:** Added `docs/session.md` and proposed `ADR-008` (DBOS Session Timeline) comparing `ExoNovel` vs. `Excalidraw-rs` ahead of compaction.
* **Pending Owner Review:** Proposed ADRs `002`–`008` (updated with folded improvements) awaiting owner review and approval in `docs/adr/`.

---

## 2026-12-12 (Continued) — Upstream ADR Audit, Host Capacity Clarification & Meadowcap Blind Indexing

### 5. Findings from `exonomyapp/exonovel` & `adamosophy/Excalidraw-rs` ADRs
* **`ExoFactory` Retiring (Permanent Host Load Clarification):** Owner clarified that `ExoFactory` (`Excalidraw-rs`) is a temporary exploratory project that will retire once ExoFlow is operational. Permanent capacity planning for `43.157.89.31` (`2 GB` RAM Lighthouse host) counts **`exonovel` + `exoflow` only**, managed with `zram`/swap and systemd `MemoryHigh`/`MemoryMax` cgroup caps (`ADR-007`).
* **Unified DBOS Stack:** Replaced mixed Node/TS vs. Python DBOS references with one unified **Python `dbos` + `psycopg[binary]` + `sqlite3` WAL** runtime across `ADR-003` (memory), `ADR-007` (`exoflow-dbos.service`), and `ADR-008` (`/console` Session Timeline).
* **Folded Operational Safeguards (Scoped Strictly to ExoFlow's Goals):**
  * `ADR-002`: Added **Option A** offline SQLite checkpoint queue for workstation Local CLI runs + **Meadowcap blind indexing & ephemeral capability leases**.
  * `ADR-003`: Enforced exclusive `EndoNous` OR `ExoNous` target switching (no dual-write, no forced sanitization), `LadybugDB` LRU idle eviction (`LADYBUG_MAX_OPEN_DBS=3`, `LADYBUG_IDLE_UNLOAD_SEC=900`), and per-project isolated `codebase-memory-mcp` index paths.
  * `ADR-004`: Added `models.dev/api.json` deprecation/zero-cost cross-check, explicit `XDG_CONFIG_HOME`/`OPENCODE_CONFIG_DIR`/`OPENCODE_CONFIG` propagation, and optional lazy-loaded System-1 ONNX decision tier (`DECISION_LAZY_LOAD=1`, `DECISION_IDLE_UNLOAD_SEC=300`).
  * `ADR-006`: Added Independent-Verifier clean-checkout pass (`PASS | ESCALATE_TIER | BLOCK_AND_ESCALATE`) and DB-persisted UI preferences with per-user SSE projection and zero pre-auth UI flash.

### 6. Meadowcap Blind Indexing Role
* **What Meadowcap Unlocks Without SQL Decryption:** `willow25` + `meadowcap` lets `exoflow.exosystems.net` match, index, and replicate encrypted `EndoNous` slices using capability-scoped metadata and keyed blind-index path/tag tokens (`namespace`, `subspace`, blinded path prefix, `timestamp_us`, `payload_digest`) without holding plaintext decryption keys—enabling time-bounded, path-scoped **ephemeral capability leases** (e.g., granting a temporary droid or collaborator read/write access solely to `/workflows/<id>/*` until expiry) that plain SQL ACLs cannot enforce end-to-end.
* **Boundary vs. Semantic Indexing:** Rich semantic/AST/graph indexing (`ExoNous`, `LadybugDB`, `codebase-memory-mcp`) still requires plaintext inside an authorized execution context; Meadowcap complements rather than replaces semantic indexing by protecting private/blinded `EndoNous` replication and least-privilege delegation.

### 7. OpenCode Failure Analysis, `OPENCODE_API_KEY_2` & Per-Key Model Catalog Synthesis
* **Root Cause of Prior NVIDIA Fallback & Missing Failure Log:** Pre-compaction `opencode/hy4-flash-free` timed out at `30s` and fell back to `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`; in the immediately following turn, the orchestrator passed `"model": "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b"` explicitly to avoid the `30s` timeout instead of fixing model priority. Furthermore, `server.js` originally only returned `attempts` transiently in HTTP responses without persisting failures/cooldowns, filtered only `-free` slugs (missing `opencode/big-pickle`), and did not read `OPENCODE_API_KEY_2`.
* **Secrets Update:** Owner provisioned **`OPENCODE_API_KEY_2`** (second independent OpenCode account) alongside `OPENCODE_API_KEY` and `NVIDIA_API_KEY`.
* **Best-of-Breed Resolution (`Excalidraw-rs` + `exonovel` + ExoFlow):**
  * From `Excalidraw-rs`: Isolated empty-`XDG_CONFIG_HOME` `opencode models` probes intersected with `models.dev/api.json` (`cost.input === 0 && cost.output === 0 && status !== 'deprecated'`), capturing zero-cost non-`-free` models like `opencode/big-pickle` and syncing unprefixed `whitelist` entries.
  * From `exonovel`: `provider_models` cooldown/deprecation tracking (`404`/`410` auto-deprecate, `429` timed cooldown) and filtering non-chat NVIDIA NIM endpoints (`embed-*`, `nvclip`, `safety-guard`, `topic-control`, `gliner2-pii`).
* ExoFlow extension: Per-key-slot (`opencode_1`, `opencode_2`, `nvidia_1`, ...) catalog tracking, key-first exhaustion across independent OpenCode accounts before failing over across providers, and persistent attempt/cooldown recording (`/tmp/exoflow-telemetry/` in the container bridge via `/internal/opencode/telemetry`, graduating to DBOS/Neon in `ADR-004` + `ADR-008`).

### 8. Memory Observability (`ADR-009`), Delegation Boundaries & Telemetry Routing (`ADR-010`)
* **Unbounded Inference Execution:** Removed synthetic client timeout cutoffs in `server.js` so all model executions complete naturally and record uncorrupted latency telemetry.
* **Telemetry-Ranked Multi-Provider Pool:** OpenCode (`opencode_1`, `opencode_2`, ...) and NVIDIA NIM (`nvidia_1`, ...) models rank dynamically via empirical telemetry (`successRate`, `avgDurationMs`, `maxDurationMs`, cooldown state).
* **Published ADRs:**
  * `ADR-009` — Memory Observability, Graph Health & Development-Flow Telemetry UI (`proposed`).
  * `ADR-010` — Orchestrator Boundaries, Telemetry-Driven Model Routing & Unbounded Execution (`accepted`).
* **Web & Modality Research Findings (`ADR-010-001`, `proposed`):**
  * Verified `models.dev/api.json` live capabilities: OpenCode free (`mimo-v2.6-flash-free`, `muse-ember-1.1-free` 1M, `subq-savant-1.4-free` 4M, `deepseek-v4.1-flash-free`, `hy4-flash-free`, `nemotron-3.5-super-vl-free`) and NVIDIA NIM (`nemotron-3-nano-omni-30b-a3b-reasoning`, `nemotron-3.5-super-vl-120b-a12b`, `kimi-k3.1-pro`, `mistral-large-4-1t-a52b`, `whisper-large-v3`, `magpie-tts-zeroshot`) support **image/screenshot**, **video**, **audio**, and **PDF** tasks alongside CLI `--file` attachments, `--worktree` isolation, **`@playwright/mcp`** headless Chromium, and developer-side **OpenCode Browse**.
  * Captured the free-tier prompt retention/training caveat highlighted in community reports—restricting experimental free endpoints strictly to non-confidential public repos/docs/test captures (`ADR-003` boundary).
* **AI Studio Landing Doc Workbench & Clause-Granular Triggers (`ADR-011`, `proposed`):**
  * Designed the replacement for the passive `/` readiness screen inside AI Studio's preview pane: an interactive **Docs & ADR Studio Workbench** (absorbing `ADR-008`'s `/console` Session Timeline & Telemetry as companion tabs) inspired by `Excalidraw-rs` `Indexed Docs` and `exonovel` `MarkdownViewer` + `LineDiffViewer` + `005-003` MADR CMS.
  * Proposed dual representation: normalized `adr_documents` + `adr_clauses` + `adr_clause_links` + `adr_trigger_events` in Neon PostgreSQL synced bidirectionally with readable `docs/adr/*.md` in Git—so editing an `accepted` clause reverts **only that clause** to `proposed`, computes Blast Radius & cross-ADR conflicts, and fires surgical PostgreSQL triggers -> DBOS workflows upon approval rather than re-running entire documents.

### 10. Accepted ADRs (`002`, `003`, `004`, `008`, `010-001`, `011`) & Hostinger DNS Discovery
* **Approvals Recorded (2026-12-12):** Owner approved `ADR-008`, `ADR-010-001`, `ADR-011`, `ADR-002`, `ADR-003`, and `ADR-004` (leaving `005`, `006`, `007`, and `009` `proposed`).
* **Authoritative DNS Discovery:** Live DNS inspection verified that `exosystems.net` uses **Hostinger DNS** (`ns1.dns-parking.com`, `ns2.dns-parking.com`), NOT Tencent DNSPod, with `exosystems.net` and `exonovel.exosystems.net` resolving to `43.157.89.31` while `exoflow.exosystems.net` is not yet configured (`ENOTFOUND`). Proposed `ADR-007` was updated accordingly ahead of owner approval for host setup.
* **Workbench & DBOS Container Stack Implemented:** Added SHA-256-verified `uv` + Python `dbos==3.7.0` + `psycopg[binary]` isolated against dedicated `exoflow` Neon PostgreSQL (with SQLite WAL + FTS5 fallback), strict read-only SQL Workbench, bidirectional MADR 4 clause parser/triggers (`adr_clauses` / `adr_trigger_events`), modality-filtered multi-key model routing, first-run auth claim/unlock, and the interactive Docs & ADR Studio Workbench served at `/`.

### 11. UI Uniformity, Human-Facing Labels & Durable DBOS Telemetry
* **UI Uniformity & Strict ADR Scope:** Standardized panel and clause collapsing strictly via clickable headers (without chevrons or secondary hide buttons), aligned Record Note inputs (`Title`, `Event Type`, `Visibility`) with bottom-right actions, defaulted ADR clauses to collapsed (non-persisted), removed the artificial `520px` ADR sidebar width ceiling, and removed unapproved controls outside accepted ADRs.
* **Human-Facing Labels & Inline API Key Management:** Replaced raw database field names, internal identifiers, and raw JSON dumps across workbench tables, SQL results, and filters with clean human-readable headers, single-line compact timestamps (`YYYY-MM-DD HH:mm`), and responsive non-scrolling SQL result layouts. Renamed the key management panel to **API Keys** with an inline single-row **Add Key** bar and replaced the catalog provider dropdown with per-API-key filtering (`All API Keys`).
* **Durable DBOS Inference Telemetry:** Migrated model run history and cooldown state from ephemeral `/tmp` files into Neon PostgreSQL / SQLite (`inference_runs`, `inference_cooldowns`) inside `scripts/dbos_worker.py`, enabling durable per-key and aggregate latency/success-rate reporting and diagnostic SQL presets across restarts.
* **Runtime Key & Telemetry State:** `Active Cooldowns & Recent Attempts` remains on standby to diagnose rate-limit failovers and inspect recent execution outcomes. (Note: the initial single-key view observed in earlier diagnostics was traced to a stale 24-hour `/tmp/exoflow-telemetry/catalog.json` cache; forcing `?refresh=1` confirmed all three secrets—`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, and `NVIDIA_API_KEY`—are live in `process.env`.)

### 12. Independent Cross-Agent Audit, Memory Governance & Proposed `ADR-011-001`
* **Verified All 3 Inference Secrets Live:** Refreshing `/internal/opencode/models?refresh=1` confirmed `OPENCODE_API_KEY` (`11` models), `OPENCODE_API_KEY_2` (`11` models), and `NVIDIA_API_KEY` (`18` chat models) are all active in `server.js` runtime secrets; stale 24h file caching in `/tmp/exoflow-telemetry/catalog.json` was identified as the bug masking key pool changes.
* **Independent Peer Audits Executed:**
  * `opencode/deepseek-v4.1-flash-free` (`OPENCODE_API_KEY`, `169.47s`) completed an independent 12-point code/UI audit against `AGENTS.md` and `ADR-004`/`008`/`010`/`011` (flagging `opencode_anon` unkeyed fallback, stale 24h catalog cache, positional env slot IDs, raw `postgres`/`sqlite` engine display, raw mechanical slugs in UI tables/filters, 2-row collapsed ADR clause headers, wrapping `Transition` cells in `Clause Trigger Audit Trail`, missing active SQL preset indicator, redundant `Provider` column in Model Catalog, and missing API key editability).
  * `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` (`NVIDIA_API_KEY`, `101.34s`) cross-referenced `adamosophy/Excalidraw-rs` (`session_dbos.py`, Rule 26) and `exonomyapp/exonovel` (`mem.py`), verifying required turn-start `/internal/session/context` hydration, blow-by-blow `session_events` persistence, model attribution, and dense single-line UI ergonomics.
* **Proposed MADR 4 ADR Authored Ahead of Code Edits (`ADR-011-001`, `proposed`):** Published [`docs/adr/011-granular-adr-workbench-and-triggers/001-dense-ui-editable-keys-and-memory-protocol.md`](./adr/011-granular-adr-workbench-and-triggers/001-dense-ui-editable-keys-and-memory-protocol.md) capturing all UI layout, SQL active preset, Model Catalog, mandatory keyed execution, inline API key editing, DBOS memory recovery, and independent cross-agent review requirements for owner approval before implementation.

### 13. Approved `ADR-011-001` & `ADR-012` Implementation, Multi-Account Audits & Proposed `ADR-013`

* **Approvals & Timeless Documentation Governance (`ADR-011-001`, `ADR-012` Accepted):**
  * Owner approved `ADR-011-001` (Dense Single-Line UI, Key-First Editable Credentials & Context/Audit Governance) and `ADR-012` (Timeless Documentation Standards, Canonical Glossary & Companion Spec Folders).
  * Renamed companion files inside `docs/adr/011-granular-adr-workbench-and-triggers/` to `spec.md` and `plan.md`, deleted retired filenames (`functional-spec.md`, `implementation-plan.md`), updated `AGENTS.md`, `docs/glossary.md`, and `scripts/madr_parser.py`, and pruned stale indexed documents cleanly in `scripts/dbos_worker.py`.
* **Key-First Backend, Parser & Workbench Delivery:**
  * Removed `opencode_anon` anonymous fallback across catalog discovery and inference execution (`server.js`), anchored env key slots to deterministic hash IDs while preserving `legacySlot` override/telemetry mapping, and bound `/tmp/exoflow-telemetry/catalog.json` invalidation to live `poolSignature`.
  * Added inline **Edit** (`Save` / `Cancel`) for API keys across `server.js`, `scripts/dbos_worker.py`, and `public/workbench/app.js`, supporting label edits for all keys and secret rotation for managed keys.
  * Fixed the `ExoFlow` wordmark tab-bounce bug (`#brand-home-link` + `userSelectedTab` + `savePrefsNow`), tightened `.clause-top` to single-line horizontal rows on desktop, removed both `Provider` and `API Key` columns from **Model Catalog & Capabilities** (retaining `#catalog-key-filter`), highlighted active SQL presets without exposing DB engine labels, humanized dropdown/table/trigger labels, and added **Carry Forward** triage to Open Questions.
  * Exposed `GET /internal/session/context` for turn-start/post-compaction DBOS context recovery and updated `AGENTS.md` to codify routine redundant multi-account audits across `OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, and `NVIDIA_API_KEY` preferring newest DeepSeek, Hy4, and NVIDIA reasoning models.
* **Redundant Multi-Account Verification Completed (`2026-12-14`):**
  * **ADR & Glossary Audit (`OPENCODE_API_KEY` / `opencode/deepseek-v4.1-flash-free`, `57.30s`):** Audited all ADRs and companion docs against `ADR-012` & `AGENTS.md`; surfaced remaining CSS/literal-string leaks in `ADR-011-001`, missing `docs/glossary.md` entries for `ADR-013`, and legacy `CATEGORY_LABELS` keys in `public/workbench/app.js`—all remediated immediately.
  * **Backend, Parser & Security Audit (`OPENCODE_API_KEY_2` / `opencode/hy4-flash-free`, `79.21s`):** Verified **PASS (6/6)** across zero `opencode_anon` fallback, deterministic slot IDs with `legacySlot` compatibility, `poolSignature` cache invalidation, `PATCH` key lifecycle/rotation, parameterized SQL + zero secret leakage, and clean `glossary.md`/`spec.md`/`plan.md` indexing + stale doc pruning.
  * **Frontend & UI Uniformity Audit (`NVIDIA_API_KEY` / `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, `118.58s`):** Verified **PASS (7/7)** across `ExoFlow` tab stability, 1-line non-wrapping clause rows and header-click collapsing, Model Catalog column cleanup with key filtering, inline API key editing, active SQL presets with zero engine branding, Open Questions `Carry Forward`, and human-facing XSS-safe DOM bindings.
* **Proposed `ADR-013` Authored (`status: "proposed"`):**
  * Published [`docs/adr/013-agentic-performance-telemetry-and-adaptive-routing.md`](./adr/013-agentic-performance-telemetry-and-adaptive-routing.md) proposing OpenTelemetry-aligned hierarchical GenAI spans (TTFT, latency, token/reasoning/cache breakdowns, normalized failure taxonomy), asynchronous closed-loop outcome attribution (clean-checkout verifier, test/audit deltas, operator edits), and Filter–Scorer–Picker contextual bandit routing (`ADR-012` compliant, awaiting owner approval).

### 14. Accepted `ADR-013` Telemetry & Adaptive Routing, Updated `Proposed ADR-006` Navigation

* **Owner Approval & Refinement (`ADR-013` Accepted):**
  * Stripped unsolicited constraints, synthetic timeout/exploration bounds, prompt complexity tiers, threshold lockouts, and SQL preset enumerations from `docs/adr/013-agentic-performance-telemetry-and-adaptive-routing.md`, marked `status: "accepted"`, and added `### Approval Notes`.
* **Implemented `ADR-013` End-to-End Across `scripts/dbos_worker.py`, `server.js`, and `public/workbench/app.js`:**
  * Extended `inference_runs` (`trace_id`, `parent_span_id`, `span_id`, `task_category`, `ttft_ms`, `input_tokens`, `output_tokens`, `reasoning_tokens`, `cached_tokens`, `tool_steps`, `finish_reason`, `failure_category`, `outcome_score`, `spans_json`) with idempotent PostgreSQL/SQLite migrations and added `inference_outcomes` + `POST /telemetry/outcome` + `POST /internal/opencode/telemetry/outcome`.
  * Extracted OpenTelemetry GenAI step/tool spans, TTFT (`ttftMs`), token/reasoning/cache breakdowns, and normalized failure taxonomy inside `server.js` (`extractOpenTelemetryMetrics()`, `classifyFailure()`), removed synthetic `timeoutMs` SIGKILL timers for strictly unbounded inference execution, and wired automatic outcome attribution (`failover-router` pairwise failover verdicts, `session-audit` outcomes in `record_session_event_wf`, and clause approve/revert hooks).
  * Implemented rolling decayed pairwise **Bradley-Terry** preference scoring (`compute_bradley_terry_scores()`) combined with exponentially decayed UCB1 scoring (`scoreAdaptiveCandidate()`), surfaced human-labeled `ADR-013` fields in `public/workbench/app.js`, and preserved the exact 6-column **Model Catalog & Capabilities** schema.
* **Updated `Proposed ADR-006` Navigation & Connection Clarification (`status: "proposed"`):**
  * Aligned `docs/adr/006-ui-droids-and-stack-cards.md` with the owner's intended workspace structure (`ExoFlow` Launch & Oversight Dashboard as Tab 1 -> dynamic distinctly named `ExoDroid` tabs -> sibling `Admin` parent tab housing `ADRs & Docs`, `Session Stream`, and `Model Telemetry` sub-tabs) and updated `docs/glossary.md` (`ExoDroid`, `Tech Stack Card`, `Telemetry & Span Store`, `Adaptive Contextual Scoring`). No `ADR-006` UI layout code was altered ahead of owner approval (`ADR-000`).
* **Unbounded 3-Account Verification (`2026-12-14`):**
  * **ADR & Glossary Audit (`OPENCODE_API_KEY` / `opencode/deepseek-v4.1-flash-free`, `17.8s`):** **PASS** (`run-e474faac7e9c4895`). Verified updated `Proposed ADR-006` and `docs/glossary.md` compliance with `AGENTS.md` and `ADR-012`.
  * **Backend & `ADR-013` Implementation Audit (`OPENCODE_API_KEY_2` / `opencode/hy4-flash-free`, `45.8s`):** **PASS** (`run-fa3993166cf84b1f`). Verified Bradley-Terry preference integration, outcome attribution hooks, zero `timeoutMs` SIGKILL timers, and parameterized SQL.
  * **Frontend Telemetry & Navigation Audit (`NVIDIA_API_KEY` / `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, `69.7s`):** **PASS** (`run-4985942d456d4c1a`). Verified 6-column Model Catalog, human-facing XSS-safe `ADR-013` labels, and honest `ExoFlow` -> `adrs` routing while `ADR-006` remains `proposed`.

