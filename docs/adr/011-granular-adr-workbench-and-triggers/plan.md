---
status: "active"
date: 2026-12-14
type: "plan"
parent-adr: "011"
references:
  - "../011-granular-adr-workbench-and-triggers.md"
  - "./001-dense-ui-editable-keys-and-memory-protocol.md"
  - "./spec.md"
  - "../012-documentation-standards-and-glossary.md"
  - "../../glossary.md"
tags:
  - plan
  - adr-011-001
  - adr-012
  - peer-delegation
---

# 011 Plan: UI Density, Key-First Editable Pool, Context Recovery & Folder Parser

Approved execution plan under **[ADR-011-001](./001-dense-ui-editable-keys-and-memory-protocol.md)** and **[ADR-012](../012-documentation-standards-and-glossary.md)**.

## 1. Backend & Worker Changes (`server.js`, `scripts/dbos_worker.py`, `scripts/madr_parser.py`)

1. **Ban Anonymous Unkeyed Inference & Fix Pool Fingerprint Cache (`server.js`)**:
   * Remove `opencode_anon` (`NONE`) fallback in both `listOpenCodeModels` and `dispatchOpenCodeRun`; return a crisp structured error indicating no enabled key account exists when empty.
   * Anchor env credential slot IDs on stable `envName` / key fingerprint identities (`opencode_env_<hash>` / `nvidia_env_<hash>`) while preserving seamless override matching for legacy `opencode_1`/`opencode_2`/`nvidia_1` records (`slot_label` and `enabled`).
   * Compute a pool signature SHA-256 over `resolveCombinedKeyPool()` entries (`slot`, `fingerprint`, `enabled`) and store it inside `/tmp/exoflow-telemetry/catalog.json`, bypassing the 24h TTL whenever the live signature changes.
   * Merge `ov.slot_label` in `resolveCombinedKeyPool()` and support optional targeted `keySlot` filtering in `dispatchOpenCodeRun`.
2. **Persist Editable Key Labels & Secrets (`scripts/dbos_worker.py`, `server.js`)**:
   * Update `set_provider_key_enabled` and `PATCH /api/workbench/keys/:slot` to support updating `slot_label`, optional `enabled` state (only toggled when supplied), and encrypted `api_key` rotation for `managed` keys (`sealApiKey`, `maskApiKey`, `fingerprint`).
   * Remove raw `**Engine:** {DB_ENGINE}` lines from `export_session_markdown`, add `docs/glossary.md` to `_discover_doc_files()`, and ensure clause heading lookups are human-friendly in trigger responses.
3. **Internal Context Hydration & MADR Companion Doc Parsing (`server.js`, `scripts/madr_parser.py`)**:
   * Expose `GET /internal/session/context` in `server.js` (loopback-gated, proxying `dbosClient` `/session/context`) for turn-start and post-compaction orchestrator memory recovery.
   * Update `scripts/madr_parser.py` (`_derive_adr_identity`) per `ADR-012` so `docs/glossary.md` (`glossary`) and per-parent companion `docs/adr/NNN-slug/spec.md` (`NNN-spec`, `parent_adr_id = NNN`) + `plan.md` (`NNN-plan`, `parent_adr_id = NNN`) index cleanly into `adr_documents`.

## 2. Workbench Frontend Fixes (`public/workbench/index.html`, `public/workbench/app.js`, `public/workbench/styles.css`)

1. **Fix Brand Wordmark Tab Bounce (`index.html`, `app.js`)**:
   * Attach a click listener to `.brand-wordmark` (`e.preventDefault(); setActiveTab('adrs')`) and guard `hydrateWorkspace()` with `userSelectedTab` so slow preference loads never snap the user back to an unintended tab.
2. **Single-Line Collapsed ADR Clauses (`app.js`, `styles.css`)**:
   * Make `.clause-top` a single horizontal flex row combining `.clause-top-left` (`heading` truncated if needed + inline `status · Section · vN` at `flex-shrink: 0`) and `.clause-actions` on one line on desktop viewports.
3. **Compact Clause Trigger Audit Trail & Humanized Labels (`app.js`, `styles.css`)**:
   * Apply `white-space: nowrap` on `Status`, `Transition`, and `Timestamp` cells.
   * Map `clause_id` to readable section/clause headings and humanize raw trigger/event slugs (`Clause Approved`, `Clause Edited`, `Doc Edit`, `Model Run`, `Architecture`, etc.).
4. **Query Workbench Active Preset State & Engine-Free Status (`app.js`, `styles.css`)**:
   * Toggle `.is-active` styling on the selected SQL preset button (`data-sql-preset`), display `<Active Preset Name> · <N> row(s)` instead of `on ${res.engine}`, and clear `.is-active` to `Custom SQL Query` on manual SQL input edits.
5. **Model Catalog Cleanup, Editable API Keys & Open Question Triage (`app.js`, `styles.css`)**:
   * Remove both `Provider` and superfluous `API Key` (`key_label`) columns from **Model Catalog & Capabilities**, displaying `['model', 'modalities', 'context', 'runs', 'success_rate', 'avg_latency_ms']` filtered cleanly by `#catalog-key-filter`.
   * Add inline **Edit** action per row in the **API Keys** table (updating account label for all keys and secret rotation for managed keys) with automatic reload after save.
   * Add the **Carry Forward** button alongside **Resolve** and **Promote to Draft ADR** in Open Questions triage, and render `spec` / `plan` / `glossary` tree titles cleanly.

## 3. Execution, Redundant Cross-Account Audits & Browser Verification

1. **Delegated Implementation (`ADR-010`)**:
   * Dispatch bounded worker runs for backend/worker/parser (`server.js`, `dbos_worker.py`, `madr_parser.py`) and frontend (`public/workbench/*`), verifying every line diff locally.
2. **Build & Server Health Verification**:
   * Run `compile_applet` + `lint_applet` together, restart server cleanly, and verify `/healthz`, `/internal/session/context`, and live key pools (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`).
3. **Headless Browser & Multi-Account Cross-Audit**:
   * Inspect live Workbench via Playwright across all 3 tabs (tab bounce fix, 1-line clauses, active SQL preset, Model Catalog columns, 3 visible keys + inline edit, 1-line trigger transitions).
   * Execute redundant audits across all three credential accounts (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`) targeting newest DeepSeek, Hy4, and NVIDIA reasoning checkpoints, record deltas and attributions in DBOS `session_events`, update `docs/session.md`, and sync to GitHub.
