---
status: "active"
date: 2026-12-14
type: "functional-spec"
parent-adr: "011"
references:
  - "../011-granular-adr-workbench-and-triggers.md"
  - "./001-dense-ui-editable-keys-and-memory-protocol.md"
  - "../012-documentation-standards-and-glossary.md"
  - "../../glossary.md"
tags:
  - functional-spec
  - adr-workbench
  - ui-density
  - key-first-routing
---

# 011 Functional Spec: Docs & ADR Studio Workbench, Clause Triggers & Key-First Telemetry

This functional specification defines concrete UI behaviors, data contracts, key-first service semantics, and operational rules governed by [ADR-011](../011-granular-adr-workbench-and-triggers.md), [ADR-011-001](./001-dense-ui-editable-keys-and-memory-protocol.md), and [ADR-012](../012-documentation-standards-and-glossary.md).

## 1. Navigation, Layout & UI Uniformity (`public/workbench/`)

1. **Collapsible Info Panels & Non-Persisted Trees**:
   * All collapsible Info Panels expand/collapse exclusively by clicking the panel header bar (no disclosure chevrons `>`, no secondary Hide/Show buttons).
   * Only Info Panel collapsed state and user-resizable ADR sidebar width persist in `ui_preferences` (no arbitrary max-width ceiling below viewport bounds).
   * ADR parent-child navigation trees, ADR clause cards (default collapsed on load), and timeline rows never persist collapsed state across reloads.
2. **Dense Single-Line Collapsed ADR Clauses**:
   * `.clause-top` uses single-row horizontal flex layout (`align-items: center; justify-content: space-between; gap: 12px`) so heading text (`1fr`), inline metadata pills/text (`status · Section Title · vN`), and right-aligned action buttons occupy one horizontal line on desktop widths instead of stacking metadata underneath the title.
3. **Human-Facing Labels, Markdown Effects & Timestamp Formatting**:
   * `Clause Trigger Audit Trail` displays human-readable clause headings (`Confirmation`, `Consequences`, etc.), humanized trigger labels (`Clause Approved`, `Clause Edited`), and `white-space: nowrap` on `Status`, `Transition`, and `Timestamp` cells (`YYYY-MM-DD HH:mm`).
   * Strip internal DB/engine identifiers (`postgres`, `sqlite`, `type: architecture`, raw `doc-edit`/`chat-turn`/`opencode-run` slugs) from headers, filter menus, kickers, SQL status text, and exported summaries (`docs/session.md`).
   * Render Markdown effects (headings, bold/italic prose, links, lists, inline code, tables) across doc readers, clause bodies, and expanded timeline summaries without showing raw `#`, `*`, `**`, or backtick tokens.
4. **Session Stream Capture Form & Open Questions Triage**:
   * Record Note form aligns `Title`, `Event Type`, `Visibility` on the top row, with `Cancel` and submit buttons aligned in the bottom-right corner.
   * Open Question triage rows support **Resolve**, **Carry Forward**, and **Promote to Draft ADR**.
5. **Read-Only Query Workbench**:
   * Clicking any SQL preset button marks that button `.is-active` and stores `activePresetLabel`; manual edits to the SQL textarea clear `.is-active` and revert the active label to `Custom SQL Query`.
   * Result header renders `<Active Preset Name> · <N> row(s)` with zero database engine branding (`on postgres`/`on sqlite` removed).
   * Read-only guard enforces `SELECT`/`WITH` only, statement timeouts (`3000ms` / read-only mode), 200-row pagination, and responsive desktop fit without horizontal scrolling.

## 2. Key-First Service Credential Model, Catalog & Editable Keys

1. **Key-First, Provider-Second Service Identity**:
   * Every configured API credential (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`, and DB-managed keys) acts as a first-class **Service Credential Account** identified primarily by its key identity (`envName` / key fingerprint) and secondarily by upstream adapter protocol (`opencode`, `nvidia`).
   * Distinct accounts backed by the same upstream vendor (`OPENCODE_API_KEY` vs. `OPENCODE_API_KEY_2`) share CLI/API protocol handling while tracking independent rate limits, cooldowns, catalogs, telemetry metrics, and editable human-friendly labels separately.
2. **Model Catalog & Capabilities Table**:
   * Displays columns: `Model`, `API Key`, `Modalities`, `Context Window`, `Runs`, `Success Rate`, and `Avg Latency` (omitting redundant `Provider` column).
   * Filters primarily by **API Key** (`All API Keys` plus one option per distinct active key account) and modality/search filters.
3. **API Keys Panel & Inline Editing**:
   * Top single-row inline **Add Key** form (Adapter selector, Account Label, API Key input, inline `Add Key` submit button).
   * Table rows include **Edit** (opens inline or modal editor to update account label for any key and optionally rotate the encrypted secret for DB-managed keys), **Enable/Disable**, cooldown clear, and **Delete** (for DB-managed keys).
   * Cache invalidation binds `/tmp/exoflow-telemetry/catalog.json` to a SHA-256 fingerprint of all active credentials (`slot_id`, `fingerprint`, `enabled`) so secret additions, rotations, or toggles bypass stale 24h TTLs automatically.
   * Anonymous unkeyed execution (`opencode_anon`) is forbidden; when zero enabled keys exist for a requested adapter, inference fails explicitly with a structured configuration error.

## 3. DBOS Schemas, Context Recovery & Folder Docs Sync

1. **Relational Tables & Triggers (`scripts/dbos_worker.py`)**:
   * `adr_documents`, `adr_clauses`, `adr_clause_links`, `adr_trigger_events` (`AFTER INSERT OR UPDATE` PL/pgSQL trigger emitting `pg_notify('adr_clause_events', ...)`).
   * `session_events` (+ `TSVECTOR` / `FTS5`), `inference_runs`, `inference_cooldowns`, `provider_key_slots`, `ui_preferences`.
2. **Internal Context Hydration & Turn Capture**:
   * `GET /internal/session/context` returns recent turns, active decisions, active charter rules, unresolved open questions, and current ADR/spec approval status for orchestrator turn-start and post-compaction hydration.
   * Turn capture persists structured `userPrompt`, `decisions`, `openQuestions`, `files_changed`, and model attribution (`implementingModel`, `reviewingModel`).
3. **Companion Documentation Parsing (`scripts/madr_parser.py`, governed by `ADR-012`)**:
   * Indexes `docs/glossary.md`, parent ADRs (`NNN-slug.md`), child subADRs (`NNN-slug/NNN-subslug.md`), and folder-scoped `docs/adr/NNN-slug/functional-spec.md` (`011-spec`, parent `011`) and `implementation-plan.md` (`011-plan`, parent `011`) cleanly without `adr_id` collisions.
