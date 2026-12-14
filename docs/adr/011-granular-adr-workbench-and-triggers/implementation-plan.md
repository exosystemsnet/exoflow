---
status: "proposed"
date: 2026-12-14
type: "implementation-plan"
parent-adr: "011"
references:
  - "../011-granular-adr-workbench-and-triggers.md"
  - "./001-dense-ui-editable-keys-and-memory-protocol.md"
  - "./functional-spec.md"
  - "../012-documentation-standards-and-glossary.md"
  - "../../glossary.md"
tags:
  - implementation-plan
  - adr-011-001
  - adr-012
  - peer-delegation
---

# 011 Implementation Plan: UI Density, Key-First Editable Pool, Context Recovery & Folder Parser

Execution plan gated strictly on owner approval of **[ADR-011-001](./001-dense-ui-editable-keys-and-memory-protocol.md)** and **[ADR-012](../012-documentation-standards-and-glossary.md)**. No source files listed below are modified until owner approval is recorded.

## 1. Backend & Worker Changes (`server.js`, `scripts/dbos_worker.py`, `scripts/madr_parser.py`)

1. **Ban Anonymous Unkeyed Inference & Fix Pool Fingerprint Cache (`server.js`)**:
   * Remove `opencode_anon` (`NONE`) fallback in both `listOpenCodeModels` (`server.js:886-890`) and `dispatchOpenCodeRun` (`server.js:1171-1174`); throw/return a crisp `400`/`502` error indicating no enabled key account exists when empty.
   * Anchor env credential slot IDs on stable `envName` / key fingerprint identities (`opencode_env_<hash>` or deterministic env key ID) rather than volatile sequential indices so persisted `slot_label`, disable flags, and cooldowns remain stable across restarts.
   * Compute a pool signature hash over `resolveCombinedKeyPool()` entries (`envName`, `slotId`, `fingerprint`, `enabled`) and store it alongside catalog cache snapshots (`/tmp/exoflow-telemetry/catalog.json`), triggering live refresh whenever the pool hash differs from the cached snapshot.
   * Update telemetry and model candidate selection to represent **Service Credential Account** (`slot_label` / `envName`) as the primary key identity with `provider` tracked secondarily as adapter protocol metadata.
2. **Persist Editable Key Labels & Secrets (`scripts/dbos_worker.py`, `server.js`)**:
   * Ensure `set_provider_key_enabled` and `upsert_provider_key_slot` cleanly update `slot_label` and optional encrypted secret values for both environment overrides (`source = 'env'`) and DB-managed credentials, and update `PATCH /api/workbench/keys/:slot` + `PUT` handlers in `server.js` accordingly.
   * Remove raw `**Engine:** {DB_ENGINE}` lines from `export_session_markdown` (`scripts/dbos_worker.py:1817`) and map human-readable trigger/clause headings cleanly in API responses.
3. **Internal Context Hydration & MADR Companion Doc Parsing (`server.js`, `scripts/madr_parser.py`, `scripts/dbos_worker.py`)**:
   * Expose `GET /internal/session/context` in `server.js` (loopback-gated, mirroring `/session/context`) for turn-start and post-compaction orchestrator memory recovery.
   * Update `scripts/madr_parser.py` (`_derive_adr_identity`) and `scripts/dbos_worker.py` (`_discover_doc_files`) per `ADR-012` so `docs/glossary.md` (`glossary`) and per-parent companion `docs/adr/NNN-slug/functional-spec.md` (`NNN-spec`, `parent_adr_id = NNN`) + `implementation-plan.md` (`NNN-plan`, `parent_adr_id = NNN`) index cleanly into `adr_documents` without colliding across parent ADR folders, while setting non-ADR doc kinds cleanly in UI badges.

## 2. Workbench Frontend Fixes (`public/workbench/index.html`, `public/workbench/app.js`, `public/workbench/styles.css`)

1. **Single-Line Collapsed ADR Clauses (`app.js`, `styles.css`)**:
   * Keep `.clause-top` as a horizontal single-line grid/flex row combining title (`flex: 1; min-width: 0; truncate`), inline metadata (`status · Section · vN` at `flex-shrink: 0`), and action buttons (`flex-shrink: 0`) without wrapping metadata onto a second row on desktop viewports.
2. **Compact Clause Trigger Audit Trail & Humanized Labels (`app.js`, `styles.css`)**:
   * Apply `white-space: nowrap` on `Status`, `Transition`, and `Timestamp` cells.
   * Humanize raw identifiers (`clause_id` -> section/clause title, `clause_approved` -> `Clause Approved`, `doc-edit`/`chat-turn`/`opencode-run` -> `Doc Edit`/`Chat Turn`/`Model Run`, `type: architecture` -> `Architecture`).
3. **Query Workbench Active Preset State & Engine-Free Status (`index.html`, `app.js`, `styles.css`)**:
   * Toggle `.is-active` styling on the selected SQL preset button (`data-sql-preset`), display `<Active Preset Name> · <N> row(s)` instead of `on ${res.engine}`, and clear `.is-active` to `Custom SQL Query` on manual SQL input edits.
4. **Model Catalog Cleanup, Editable API Keys & Open Question Triage (`app.js`, `styles.css`)**:
   * Remove the redundant `Provider` column from **Model Catalog & Capabilities** and display key-first columns (`Model`, `API Key`, `Modalities`, `Context Window`, `Runs`, `Success Rate`, `Avg Latency`).
   * Add inline **Edit** action per row in the **API Keys** table (updating account label for all keys and secret rotation for managed keys) and trigger automatic UI refresh after save.
   * Expose the missing **Carry Forward** button alongside **Resolve** and **Promote to Draft ADR** in Open Questions triage.

## 3. Execution, Delegation & Independent Verification Plan

1. **Delegated Implementation (`ADR-010`)**:
   * Partition implementation across keyed OpenCode / NVIDIA worker dispatches targeting isolated files (`server.js` + `dbos_worker.py` + `madr_parser.py` in worker A; `public/workbench/*` in worker B).
2. **Static & Build Checks**:
   * Run `compile_applet` and `lint_applet` (`node --check`, `py_compile`) together after changes, followed by `restart_dev_server` cleanly waiting on `/healthz`.
3. **Independent Cross-Agent & Browser Verification**:
   * Run a clean headless Chromium verification (`@playwright/mcp` / Playwright) capturing desktop & mobile checks across all 3 Workbench tabs (`ADRs & Docs`, `Session Stream`, `Model Telemetry`) verifying:
     * Single-line collapsed ADR clauses and single-line `Clause Trigger Audit Trail` transitions.
     * `.is-active` SQL preset buttons and engine-free row count labels.
     * Model Catalog without `Provider` column + all 3 live configured keys (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`) visible in **API Keys** with working inline edit and zero anonymous fallback.
   * Dispatch a distinct verifier model (`implementer != reviewer`) to audit git diff and Playwright inspection results against `ADR-011`, `ADR-011-001`, `ADR-012`, and `AGENTS.md`, record structured attribution in `session_events`, sync `docs/session.md`, and push cleanly to GitHub.
