---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - dbos
  - session-timeline
  - context-continuity
  - neon
  - sqlite-fts5
  - ui
---

# 008. DBOS Session Timeline, Context Continuity & Read-Only SQL Workbench

## Context and Problem Statement

While ExoFlow's production Rust/Leptos application (`exoflow.exosystems.net`) is staged through architectural approvals, development workflows need durable event persistence across runtime restarts and collaborator handoffs. Markdown logs (`docs/session.md`) preserve human-readable snapshots in Git, yet cannot provide structured full-text search, per-turn metadata (`Prompt`, `Decisions`, `Open Questions`, `Files Changed`), or durable workflow checkpointing. Comparing the Session Timeline architectures in `exonomyapp/exonovel` and `adamosophy/Excalidraw-rs` establishes ExoFlow's DBOS Session Timeline implementation.

## Decision Drivers

* Persist structured `chat-turn`, `decision`, `discussion`, `work`, `doc-edit`, `git-push`, and `model-run` events into an isolated **`exoflow`** Neon PostgreSQL database (`NEON_API_KEY` / explicit `EXOFLOW_DATABASE_URL`, strictly isolated from `exonovel` and `exofactory` databases) with local SQLite WAL + FTS5 fallback.
* Adopt `adamosophy/Excalidraw-rs`'s **Session Timeline & Full-Text Search** structure alongside `ExoNovel`'s **Read-Only SQL Workbench** ergonomics and interactive question triage.
* Keep resource overhead minimal inside both local runtime environments and the shared `2 GB` production host.
* Enforce strict MADR 4 boundaries: allow drafting an ADR directly from a captured discussion or open question without bypassing the `ADR-000` approval gate.

## Considered Options

* **Option 1: Port `ExoNovel`'s `sessionDbos.ts` (`@dbos-inc/dbos-sdk` TypeScript) directly** — Use TypeScript DBOS SDK against shared `DATABASE_URL` without repo/visibility isolation, ranked FTS, or SQLite DBOS fallback.
* **Option 2: Markdown-only `docs/session.md`** — Append session notes manually to Markdown without DBOS or searchable SQL/UI timeline.
* **Option 3: Isolated Dual-Engine DBOS Session Stream + Full-Text Timeline UI & Enhanced Triage** — Combine multi-repo/visibility isolation, ranked metadata-aware FTS (`TSVECTOR` + `FTS5`), and automatic execution capture with a Read-Only SQL Workbench and interactive `Open Questions` / `Draft ADR` actions.

## Decision Outcome

Chosen option: **Option 3 (Isolated Dual-Engine DBOS Session Stream + Full-Text Timeline UI & Enhanced Triage)**, because it delivers full search isolation, cross-restart durability via an isolated `exoflow` Neon database, and actionable triage over captured development history.

### Architectural Comparison (`ExoNovel` vs. `Excalidraw-rs` vs. ExoFlow)

| Dimension | `ExoNovel` (`sessionDbos.ts`) | `Excalidraw-rs` (`session_dbos.py`) | ExoFlow Design (`ADR-008`) |
| :--- | :--- | :--- | :--- |
| **DBOS Runtime** | Node/TS `@dbos-inc/dbos-sdk` | Python `dbos` (`127.0.0.1:3177`) | Python `dbos` (`dbos` + `psycopg` + `sqlite3`) matching `2 GB` production host budget |
| **Neon Isolation** | Uses default `DATABASE_URL` directly | Resolves `NEON_API_KEY` to isolated `exofactory` DB | Resolves `NEON_API_KEY` to dedicated **`exoflow`** database (never reading/writing `exonovel` or `exofactory`) |
| **Offline Durability** | Postgres-only (no SQLite DBOS checkpointing) | Dual-engine: Postgres OR local SQLite WAL + FTS5 | Dual-engine: Isolated `exoflow` Neon Postgres primary + local SQLite WAL + FTS5 fallback (`/tmp/exoflow-dbos/`) |
| **Scoping** | `author_email` + `session_id` only | `repo_id`, `branch`, `visibility` (`shared` \| `personal`), `author_email`, `github_login` | Full `repo_id`, `branch`, `visibility` (`shared` \| `personal`), `author_email`, and optional `adr_id` / `droid_id` linkage |
| **Search** | Unindexed `metadata::text ILIKE` | Ranked Postgres `TSVECTOR` (`ts_rank`) + SQLite `FTS5` (`bm25`) | Ranked `TSVECTOR` / `FTS5` covering `userPrompt`, `decisions`, `openQuestions`, `assistantSummary`, `filesChanged`, and `adr_id` |
| **Worker Capture** | Manual CLI calls + git sync hooks | Automatic model-run & file-change DBOS capture | `/internal/opencode/run` and `/internal/git/sync` automatically record DBOS events |
| **Timeline UI** | Tabbed log inside `MemoryToolingPanel.tsx` | **Session Stream** (`Session Timeline & Full-Text Search`, timeline cards with `Prompt`/`Decisions`/`Open Questions` & file chips, collapsible SQL Workbench) | **Session Timeline & Full-Text Search** hosted in the ExoFlow Workbench UI with SQL Workbench and triage controls |

### Functional Capabilities

1. **Interactive `Open Questions` Triage**: Each open question surfaced in a timeline card includes **Resolve**, **Carry Forward**, and **Promote to Draft ADR** actions (creating a `proposed` MADR 4 file in `docs/adr/`).
2. **One-Click `Export / Sync to docs/session.md`**: Generates/updates deterministic summary snapshots in `docs/session.md` directly from DBOS events so Git and DBOS remain synchronized.
3. **Clickable `Files Changed` & `ADR` Chips**: Clicking an ADR path or file chip opens the MADR 4 document directly inside the Workbench reader/diff views.
4. **Read-Only SQL Workbench**: Preserves manual SQL presets (`Recent Session Events`, `ADR Documents & Status`, `Proposed & Amended Clauses`, `Trigger Outbox`), strict `SELECT`/`WITH` validation (`BEGIN READ ONLY` + `3000ms` timeout / SQLite `mode=ro`), 200-row pagination, and dynamic column-aware categorical `<select>` filters.
5. **Session Context API (`GET /api/workbench/session/context`)**: Returns recent turns, active decisions, unresolved open questions, and current `docs/adr/` approval counts for workspace hydration.
6. **Cross-ADR Engine Alignment & Persisted UI Preferences**:
   * **Unified Python `dbos` Continuum (`ADR-003` & `ADR-007`)**: Both the Workbench worker and production `exoflow-dbos.service` share the exact same Python `dbos` + `psycopg[binary]` + `sqlite3` WAL schema and isolated `exoflow` Neon PostgreSQL database.
   * **Persisted UI Preferences (`ADR-006`)**: Active filters (`Shared + My Personal`, author, event type, sort order), expanded panel states, and active document selection persist in the `exoflow` database without unauthenticated pre-auth UI flash.

### Consequences

* Good, because engineering discussions, open questions, and workflow telemetry remain durably searchable across restarts and team handoffs.
* Good, because resolving `exoflow` strictly via `NEON_API_KEY` guarantees database isolation from co-tenant projects.
* Bad, because installing Python `dbos` + `psycopg[binary]` in ephemeral runtime environments adds an initial startup bootstrap step unless cached.

### Approval Notes

* **Approved (2026-12-12):** Authorized the unified Session Timeline & DBOS engine with the Docs & ADR Workbench.

### Confirmation

* Verified by confirming `NEON_API_KEY` provisions/connects strictly to an isolated `exoflow` Neon database, read-only SQL injection tests reject non-`SELECT` statements, model/Git runs record DBOS events automatically, and the Workbench renders the Session Timeline, ADR reader, and SQL Workbench cleanly.

## Pros and Cons of the Options

### Option 1: Port `ExoNovel`'s `sessionDbos.ts` directly
* Good, because it runs natively inside Node without Python.
* Bad, because it lacks multi-repo/visibility isolation, ranked FTS, and SQLite DBOS durability, and defaults to `DATABASE_URL` without `exoflow` DB isolation.

### Option 2: Markdown-only `docs/session.md`
* Good, because zero runtime dependencies are needed.
* Bad, because manual Markdown files lack structured timeline queries, ranked search, and automatic `opencode`/Git event capture.

### Option 3: Isolated Dual-Engine DBOS Session Stream + `Excalidraw-rs`-Style Timeline UI & Enhanced Triage
* Good, because it combines `Excalidraw-rs`'s superior UI and dual-engine durability with `ExoNovel`'s SQL Workbench and interactive ADR/question triage.
* Bad, because startup bootstrapping in the ephemeral AI Studio container must install/cache `dbos` and `psycopg[binary]` cleanly outside `/app/applet`.
