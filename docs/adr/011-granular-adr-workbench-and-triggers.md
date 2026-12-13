---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - adr-workbench
  - triggers
  - postgres
  - dbos
  - ai-studio-preview
  - madr-4
  - editorial-workflow
---

# 011. AI Studio Preview Doc Workbench, Clause-Granular ADR Tables & Reactive Workflow Triggers

## Context and Problem Statement

Right now, the AI Studio preview pane (`/` served by `server.js`) renders a passive readiness notice while ADRs live strictly as coarse multi-page Markdown files in `docs/adr/*.md`. Although `adamosophy/Excalidraw-rs` (`MemoryExplorer.tsx` `Indexed Docs` + `Session Stream`) and `exonomyapp/exonovel` (`005-003` MADR CMS + `MarkdownViewer` + `LineDiffViewer`) provide clean split-pane reading, diffing, and form-based editing patterns, coarse document files still force an all-or-nothing review cycle: changing one timeout threshold, OAuth callback, or DB column in an 80-line ADR risks reverting and re-running work for the entire document. ExoFlow needs an interactive **Docs & ADR Workbench** as the default landing UI inside the AI Studio preview pane—backed by **clause-granular PostgreSQL tables and database triggers** synced bidirectionally with readable Git Markdown.

## Decision Drivers

* Make the very first UI rendered on `/` in the AI Studio preview pane an interactive **ExoFlow Docs, ADR Workbench & Session Timeline** (absorbing `ADR-008`'s `/console` timeline view into a unified multi-tab home surface until `exoflow.exosystems.net` takes over via `EXOFLOW_PROXY_ENABLED=1`).
* Allow the owner to inspect, edit, diff, revert-to-proposal, approve, and sync docs directly in the UI without scrolling through chat.
* Replace coarse whole-file ADR re-runs with **clause-granular rows + PostgreSQL triggers** (`adr_documents` + `adr_clauses`), preserving `docs/adr/*.md` as clean human-readable Git artifacts synced cleanly in both directions.
* Unlock rich surgical triggers when an individual clause changes or becomes `accepted`: scoping droid execution solely to bound symbols/files, running pre-approval cross-ADR conflict checks, auto-updating verification tests, propagating runtime config bounds, and tracking exact blast radius before execution begins.

## Considered Options

* **Option 1: Raw Markdown file editor only** — Serve plain `.md` text editing in `/` where any edit reverts the entire document to `proposed` and re-triggers whole-ADR workflows.
* **Option 2: AI Studio Docs/ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror** — Store ADRs as normalized clause rows (`adr_documents`, `adr_clauses`, `adr_clause_links`, `adr_trigger_events`) in the isolated `exoflow` Neon DB (with SQLite mirror), project deterministically to/from `docs/adr/*.md`, fire surgical PostgreSQL triggers per clause transition, and host the interactive Workbench at `/` in the AI Studio preview pane.

## Decision Outcome

Chosen option: **Option 2 (AI Studio Docs/ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror)**, because it delivers an immediate, high-utility studio UI on `/` while turning every architectural requirement into an independently auditable, conflict-checked, and surgically triggerable unit.

### Architectural Design

1. **AI Studio Container Preview Landing UI (`/` in `server.js` — Unifies with `ADR-008` `/console`)**:
   * **Default Tab — `ADRs & Docs Workbench`** (inspired by `Excalidraw-rs` `Indexed Docs` + `exonovel` `MarkdownViewer` / `LineDiffViewer` / `005-003` CMS):
     * **Navigation Sidebar**: Filterable tree grouping parent ADRs (`000`–`011`), child ADRs (`010-001`), and `docs/session.md` by status (`accepted` | `proposed` | `amended` | `superseded`) and keyword search.
     * **Multi-Mode Reader & Clause Studio**:
       * **Clause View**: Displays each MADR 4 section and requirement/rule as a structured card (`clause_id`, `section_kind`, status badge, `bound_targets` file/symbol chips, conflict/blast-radius badge) with inline edit, comment, and **Approve Clause** controls.
       * **Rendered Markdown / Raw Editor / Line Diff**: Full Markdown editing for whole-doc authoring paired with an instant unified diff against `HEAD` before saving.
     * **Editorial Lifecycle Guard**: Editing any `accepted` clause (or Markdown section) automatically reverts **only the modified clause(s)** to `proposed` (marking the parent ADR `amended` rather than wiping unaffected accepted clauses), computes its **Blast Radius**, and prompts for explicit approval before dispatching implementation work.
   * **Companion Tabs in the Same Preview Shell**:
     * **`Session Timeline & SQL Workbench` (`ADR-008`)**: Searchable DBOS compaction-recovery stream, interactive `Open Questions` triage (**Resolve** / **Promote to Draft Clause**), and Read-Only SQL Workbench.
     * **`Model & Key Telemetry` (`ADR-004` / `ADR-010`)**: Live per-key OpenCode (`opencode_1`, `opencode_2`) and NVIDIA NIM (`nvidia_1`) catalogs, organic latency distributions, cooldowns, and recent peer runs.
2. **Clause-Granular Database Schema (`exoflow` Neon PostgreSQL + SQLite Mirror)**:
   * `adr_documents (adr_id PK, slug, parent_adr_id, title, status, version, git_sha, updated_at)`
   * `adr_clauses (clause_id PK, adr_id FK, section_kind, sort_order, title, body_md, status, bound_targets TEXT[], required_modalities TEXT[], content_sha256, approved_by, approved_at, version)`
     * Stable deterministic `clause_id` anchors (e.g., `004.rate_limit_429`, `011.clause_trigger_outbox`) embedded seamlessly via subtle HTML comments (`<!-- clause:004.rate_limit_429 -->`) or deterministic structural parsing when importing from `docs/adr/*.md`.
   * `adr_clause_links (from_clause_id, to_clause_id, rel_type CHECK IN ('DEPENDS_ON','CONFLICTS_WITH','VERIFIES','SUPERSEDES'))`
   * `adr_trigger_events (event_id PK, clause_id, old_status, new_status, old_sha, new_sha, trigger_kind, payload JSONB, dbos_workflow_id, status, created_at)`
3. **PostgreSQL Triggers & Granular DBOS Reactions (`AFTER INSERT OR UPDATE ON adr_clauses`)**:
   * **Trigger Mechanism**: An atomic `AFTER INSERT OR UPDATE` PL/pgSQL trigger writes to `adr_trigger_events` and emits `pg_notify('adr_clause_events', ...)` whenever `status` or `content_sha256` changes, picked up immediately by Python `dbos` (`ADR-003` / `ADR-008`) + pushed to UI via SSE (`PgListener`).
   * **Granular Automated Reactions Enabled by Clause-Level Triggers**:
     1. **Revert-to-Proposal & Lock Enforcement**: Updating `body_md` on an `accepted` clause automatically transitions `status = 'proposed'`, clears `approved_at`, pauses any queued workflow targeting that stale `content_sha256`, and logs a `doc-edit` event in DBOS Session Timeline.
     2. **Pre-Approval Conflict & Blast-Radius Sweep (`-> proposed`)**: Dispatches `LadybugDB` (`GOVERNS` edges) + `codebase-memory-mcp` (`bound_targets`) + System-1 `Julia-1-ONNX` to attach a **Blast Radius & Conflict Report** directly onto the proposed clause card (warning, e.g., if an edit in `ADR-004` contradicts an accepted clause in `ADR-010`) before the owner approves.
     3. **Surgical ExoDroid Execution (`-> accepted`, code/implementation clauses)**: Spawns a single focused workflow (`1 approved clause delta = 1 scoped droid run` chained in DBOS) restricted strictly to that clause's `bound_targets` and required modalities (`ADR-010-001`), instead of re-auditing unrelated parts of the ADR.
     4. **Executable Confirmation Test Synthesis (`-> accepted`, `section_kind = 'confirmation'`)**: Editing or approving a Confirmation criterion dispatches a peer test author to update/run only the affected test suite (Playwright E2E, SQL read-only/injection guard, or `cargo test`) and reports pass/fail back to the clause card.
     5. **Zero-Refactor Runtime Config Binding (`-> accepted`, `section_kind = 'policy_config'`)**: Approving threshold or pool parameters (e.g., cooldown durations, `LADYBUG_MAX_OPEN_DBS`, key-pool rules) applies declarative config updates and restarts/reloads affected runtime services cleanly without touching Rust code.
     6. **Stack Card & Team Notification Coupling (`ADR-005` / `ADR-006`)**: Links updated tooling requirements to their Tech Stack Baseball Card and dispatches SSE bell + configured Brevo notifications to impacted assignees.
4. **Bi-Directional Deterministic Git Synchronization (`docs/adr/*.md`)**:
   * Approving or saving from the Workbench regenerates canonical MADR 4.0.0 Markdown cleanly and pushes via `POST /internal/git/sync` (with commit metadata referencing exact `clause_id`s).
   * Git pushes or CLI-created ADR drafts run through a deterministic MADR 4 parser into `adr_documents` / `adr_clauses`, preserving GitHub (`exosystemsnet/exoflow`) and the Postgres trigger table as exact lossless mirrors.

### Consequences

* Good, because the AI Studio preview pane immediately becomes a functional workspace where docs are read, diffed, edited, conflict-checked, approved, and converted into scoped workflows in one place.
* Good, because clause-level Postgres triggers give surgical precision—spawning targeted droids, conflict alerts, and test runs for one changed requirement rather than invalidating an entire 80-line document.
* Bad, because maintaining lossless bidirectional synchronization between human-edited Markdown in Git and normalized `adr_clauses` rows in PostgreSQL requires deterministic clause-ID anchoring and merge-conflict detection when both sides change concurrently.

### Confirmation

* Verified by rendering the interactive ADR & Docs Workbench at `/` in the AI Studio preview pane, testing that editing an `accepted` clause reverts solely that clause (not untouched accepted clauses) to `proposed`, firing a live `adr_trigger_events` DB notification that computes Blast Radius and queues a scoped workflow upon approval, and verifying clean bidirectional parity between `adr_clauses` rows and `docs/adr/*.md` commits pushed to `exosystemsnet/exoflow`.

## Pros and Cons of the Options

### Option 1: Raw Markdown file editor only
* Good, because zero database schema or parser logic is needed.
* Bad, because any minor tweak reverts and re-triggers an entire document, cannot attach per-clause conflict checks or blast-radius telemetry, and provides no SQL/DB trigger granularity.

### Option 2: AI Studio Docs/ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror
* Good, because it preserves readable MADR 4.0.0 files in Git while unlocking atomic clause-level approvals, revert-to-proposal isolation, blast-radius previews, and DBOS-triggered surgical execution right inside AI Studio.
* Bad, because parser round-tripping and outbox trigger idempotency (`old_sha != new_sha`) must be guarded thoroughly against edit loops.
