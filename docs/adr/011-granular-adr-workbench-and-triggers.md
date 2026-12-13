---
status: "accepted"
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

# 011. Docs & ADR Studio Workbench, Clause-Granular Tables & Reactive Workflow Triggers

## Context and Problem Statement

Previously, the container root endpoint (`/` served by `server.js`) rendered a passive readiness notice while ADRs lived strictly as coarse multi-page Markdown files in `docs/adr/*.md`. Although `adamosophy/Excalidraw-rs` (`MemoryExplorer.tsx` `Indexed Docs` + `Session Stream`) and `exonomyapp/exonovel` (`005-003` MADR CMS + `MarkdownViewer` + `LineDiffViewer`) provide clean split-pane reading, diffing, and form-based editing patterns, coarse document files still force an all-or-nothing review cycle: changing one timeout threshold, OAuth callback, or DB column in an 80-line ADR risks reverting and re-running work for the entire document. ExoFlow requires an interactive **Docs & ADR Studio Workbench** at `/`—backed by **clause-granular PostgreSQL tables and database triggers** synchronized bidirectionally with Git Markdown.

## Decision Drivers

* Serve an interactive **ExoFlow Docs, ADR Workbench & Session Timeline** at `/` (unifying `ADR-008`'s Session Timeline into a multi-tab workspace until `exoflow.exosystems.net` takes over via `EXOFLOW_PROXY_ENABLED=1`).
* Allow operators to inspect, edit, diff, revert-to-proposal, approve, and sync docs directly inside the Workbench UI.
* Replace coarse whole-file ADR re-runs with **clause-granular rows + PostgreSQL triggers** (`adr_documents` + `adr_clauses`), preserving `docs/adr/*.md` as clean human-readable Git artifacts synced cleanly in both directions.
* Unlock surgical triggers when an individual clause changes or becomes `accepted`: scoping droid execution solely to bound symbols/files, running pre-approval cross-ADR conflict checks, auto-updating verification tests, propagating runtime config bounds, and tracking exact blast radius before execution begins.

## Considered Options

* **Option 1: Raw Markdown file editor only** — Serve plain `.md` text editing in `/` where any edit reverts the entire document to `proposed` and re-triggers whole-ADR workflows.
* **Option 2: Docs & ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror** — Store ADRs as normalized clause rows (`adr_documents`, `adr_clauses`, `adr_clause_links`, `adr_trigger_events`) in the isolated `exoflow` Neon DB (with SQLite fallback), project deterministically to/from `docs/adr/*.md`, fire surgical PostgreSQL triggers per clause transition, and host the interactive Workbench at `/`.

## Decision Outcome

Chosen option: **Option 2 (Docs & ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror)**, because it delivers an immediate, high-utility Workbench at `/` while turning every architectural requirement into an independently auditable, conflict-checked, and surgically triggerable unit.

### Architectural Design

1. **Workbench Home Shell (`/` in `server.js`)**:
   * **Default Tab — `ADRs & Docs`**:
     * **Navigation Sidebar**: Filterable tree grouping parent ADRs (`000`–`011`), child ADRs (`010-001`), and `docs/session.md` by status (`accepted` | `proposed` | `amended` | `superseded`) and keyword search.
     * **Multi-Mode Reader & Clause Studio**:
       * **Clause View**: Renders each MADR 4 section and requirement/rule with formatted Markdown effects (prose, lists, inline code, tables), `clause_id`, `section_kind`, status indicator, `bound_targets` chips, and pre-approval conflict/blast-radius alerts alongside inline edit and **Approve Clause** controls.
       * **Rendered Markdown / Raw Editor / Line Diff**: Full Markdown editing for whole-doc authoring paired with an instant unified diff before saving.
     * **Editorial Lifecycle Guard**: Editing any `accepted` clause (or Markdown section) automatically reverts **only the modified clause(s)** to `proposed` (marking the parent ADR `amended` rather than wiping unaffected accepted clauses), computes its **Blast Radius**, and prompts for explicit approval before dispatching implementation work.
   * **Companion Tabs**:
     * **`Session Timeline` (`ADR-008`)**: **Session Timeline & Full-Text Search**, interactive `Open Questions` triage (**Resolve** / **Promote to Draft ADR**), and Read-Only SQL Workbench.
     * **`Model Telemetry` (`ADR-004` / `ADR-010`)**: Live per-key OpenCode (`opencode_1`, `opencode_2`) and NVIDIA NIM (`nvidia_1`) catalogs, measured latency distributions, cooldowns, and recent runs.
2. **Clause-Granular Database Schema (`exoflow` Neon PostgreSQL + SQLite Fallback)**:
   * `adr_documents (adr_id PK, slug, parent_adr_id, title, status, version, git_sha, updated_at)`
   * `adr_clauses (clause_id PK, adr_id FK, section_kind, sort_order, title, body_md, status, bound_targets_json, required_modalities_json, content_sha256, approved_by, approved_at, version)`
     * Stable deterministic `clause_id` anchors embedded via HTML comments (`<!-- exoflow:clause id="..." status="..." -->`) when mixed clause statuses exist, or deterministic structural parsing when importing `docs/adr/*.md`.
   * `adr_clause_links (from_clause_id, to_clause_id, rel_type CHECK IN ('DEPENDS_ON','CONFLICTS_WITH','VERIFIES','SUPERSEDES'))`
   * `adr_trigger_events (event_id PK, clause_id, adr_id, old_status, new_status, old_sha, new_sha, trigger_kind, payload_json, dbos_workflow_id, status, created_at)`
3. **PostgreSQL Triggers & Granular DBOS Reactions (`AFTER INSERT OR UPDATE ON adr_clauses`)**:
   * **Trigger Mechanism**: An atomic `AFTER INSERT OR UPDATE` PL/pgSQL trigger writes to `adr_trigger_events` and emits `pg_notify('adr_clause_events', ...)` whenever `status` or `content_sha256` changes, picked up by Python `dbos` (`ADR-003` / `ADR-008`).
   * **Granular Automated Reactions Enabled by Clause-Level Triggers**:
     1. **Revert-to-Proposal & Lock Enforcement**: Updating `body_md` on an `accepted` clause automatically transitions `status = 'proposed'`, clears `approved_at`, pauses stale queued workflows, and logs a `doc-edit` event in the Session Timeline.
     2. **Pre-Approval Conflict & Blast-Radius Sweep (`-> proposed`)**: Computes overlapping `bound_targets` across sibling clauses and attaches a **Blast Radius & Conflict Report** directly onto the proposed clause card before approval.
     3. **Surgical Execution Dispatch (`-> accepted`, code/implementation clauses)**: Spawns a single focused DBOS workflow restricted strictly to that clause's `bound_targets` and required modalities (`ADR-010-001`).
     4. **Executable Confirmation Test Synthesis (`-> accepted`, `section_kind = 'confirmation'`)**: Targets verification suites covering the updated acceptance criteria.
     5. **Runtime Config Binding (`-> accepted`, `section_kind = 'policy_config'`)**: Propagates declarative runtime thresholds cleanly without refactoring core modules.
     6. **Stack Card & Team Notification Coupling (`ADR-005` / `ADR-006`)**: Links updated tooling requirements to their Tech Stack Card and dispatches configured notifications.
4. **Bi-Directional Deterministic Git Synchronization (`docs/adr/*.md`)**:
   * Approving or saving from the Workbench regenerates canonical MADR 4.0.0 Markdown cleanly and pushes via `POST /internal/git/sync`.
   * Git pushes or CLI-created ADR drafts run through the deterministic MADR 4 parser into `adr_documents` / `adr_clauses`, preserving GitHub (`exosystemsnet/exoflow`) and Postgres as exact lossless mirrors.

### Consequences

* Good, because the landing view immediately provides a functional workspace where docs are read, diffed, edited, conflict-checked, approved, and converted into scoped workflows in one place.
* Good, because clause-level Postgres triggers give surgical precision—spawning targeted droids, conflict alerts, and test runs for one changed requirement rather than invalidating an entire 80-line document.
* Bad, because maintaining lossless bidirectional synchronization between human-edited Markdown in Git and normalized `adr_clauses` rows in PostgreSQL requires deterministic clause-ID anchoring and merge-conflict detection when both sides change concurrently.

### Approval Notes

* **Approved (2026-12-12):** Authorized the Docs & ADR Studio Workbench at `/` backed by clause-granular PostgreSQL/SQLite tables, reactive triggers, and DBOS execution.

### Confirmation

* Verified by rendering the ADR & Docs Workbench at `/`, testing that editing an `accepted` clause reverts solely that clause (not untouched accepted clauses) to `proposed`, firing a live `adr_trigger_events` DB notification that computes Blast Radius and queues a scoped workflow upon approval, and verifying clean bidirectional parity between `adr_clauses` rows and `docs/adr/*.md` commits pushed to `exosystemsnet/exoflow`.

## Pros and Cons of the Options

### Option 1: Raw Markdown file editor only
* Good, because zero database schema or parser logic is needed.
* Bad, because any minor tweak reverts and re-triggers an entire document, cannot attach per-clause conflict checks or blast-radius telemetry, and provides no SQL/DB trigger granularity.

### Option 2: Docs & ADR Workbench + Clause-Granular Postgres Table & Reactive Triggers + Bi-Directional Git MADR 4 Mirror
* Good, because it preserves readable MADR 4.0.0 files in Git while unlocking atomic clause-level approvals, revert-to-proposal isolation, blast-radius previews, and DBOS-triggered surgical execution.
* Bad, because parser round-tripping and outbox trigger idempotency (`old_sha != new_sha`) must be guarded thoroughly against edit loops.
