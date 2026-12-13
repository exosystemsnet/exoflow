---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - dbos
  - session-timeline
  - compaction-recovery
  - neon
  - sqlite-fts5
  - ui
---

# 008. Local DBOS Session Timeline, Context Recovery & Read-Only SQL Workbench

## Context and Problem Statement

While ExoFlow's production Rust/Leptos application (`exoflow.exosystems.net`) is still being designed and approved via ADRs, the AI Studio orchestration environment faces context compaction and Cloud Run container sleeps. Markdown logs (`docs/session.md`) preserve human-readable snapshots in Git, yet cannot provide structured full-text search, per-turn compaction recovery (`Prompt`, `Decisions`, `Open Questions`, `Files Changed`), or durable workflow checkpointing across sessions. We compared the existing Session Timeline architectures in `exonomyapp/exonovel` and `adamosophy/Excalidraw-rs` to design ExoFlow's immediate local DBOS Session Timeline inside the AI Studio container bridge (`server.js`) and its seamless continuation inside ExoFlow.

## Decision Drivers

* Eliminate context loss across AI Studio compactions and container wipes by persisting blow-by-blow `chat-turn`, `decision`, `discussion`, `work`, `doc-edit`, `git-push`, and `opencode-run` events into an isolated **`exoflow`** Neon PostgreSQL database (`NEON_API_KEY` / explicit `EXOFLOW_DATABASE_URL`, strictly isolated from `exonovel` and `exofactory` databases) with local SQLite WAL + FTS5 fallback.
* Adopt `adamosophy/Excalidraw-rs`'s **Session Timeline & Full-Text Search** UI structure (which is cleaner and richer than `ExoNovel`'s expandable table rows) while retaining `ExoNovel`'s **Read-Only SQL Workbench** ergonomics and adding interactive triage/ADR conversion features.
* Keep resource overhead minimal inside both the ephemeral AI Studio container and the shared `2 GB` production host.
* Enforce strict MADR 4 boundaries: allow drafting an ADR directly from a captured discussion or open question without bypassing the `ADR-000` human approval gate.

## Considered Options

* **Option 1: Port `ExoNovel`'s `sessionDbos.ts` (`@dbos-inc/dbos-sdk` TypeScript) directly** — Use TypeScript DBOS SDK against shared `DATABASE_URL` without repo/visibility isolation, ranked FTS, or SQLite DBOS fallback.
* **Option 2: Markdown-only `docs/session.md`** — Append session notes manually to Markdown without DBOS or searchable SQL/UI timeline.
* **Option 3: Isolated Dual-Engine DBOS Session Stream + `Excalidraw-rs`-Style Timeline UI & Enhanced Triage** — Combine `Excalidraw-rs`'s multi-repo/visibility isolation, ranked metadata-aware FTS (`TSVECTOR` + `FTS5`), and automatic `opencode-run` DBOS capture with `ExoNovel`'s Read-Only SQL Workbench and interactive `Open Questions` / `Draft ADR` actions inside the container bridge.

## Decision Outcome

Chosen option: **Option 3 (Isolated Dual-Engine DBOS Session Stream + `Excalidraw-rs`-Style Timeline UI & Enhanced Triage)**, because it solves `ExoNovel`'s isolation and search gaps, prevents container-sleep memory loss via an isolated `exoflow` Neon database, and gives operators maximal utility over captured session knowledge.

### Architectural Comparison (`ExoNovel` vs. `Excalidraw-rs` vs. ExoFlow)

| Dimension | `ExoNovel` (`sessionDbos.ts`) | `Excalidraw-rs` (`session_dbos.py`) | ExoFlow Design (`ADR-008`) |
| :--- | :--- | :--- | :--- |
| **DBOS Runtime** | Node/TS `@dbos-inc/dbos-sdk` | Python `dbos` inside `ladybug-venv` (`127.0.0.1:3177`) | Python `dbos` (`dbos` + `psycopg` + `sqlite3`) invoked cleanly from `server.js` / CLI, matching `2 GB` production host budget and container runtime |
| **Neon Isolation** | Uses default `DATABASE_URL` directly | Resolves `NEON_API_KEY` to isolated `exofactory` DB | Resolves `NEON_API_KEY` to dedicated **`exoflow`** database (never reading/writing `exonovel` or `exofactory`) |
| **Offline Durability** | Postgres-only (no SQLite DBOS checkpointing) | Dual-engine: Postgres OR local SQLite WAL + FTS5 | Dual-engine: Isolated `exoflow` Neon Postgres primary + local SQLite WAL + FTS5 fallback (`/tmp/exoflow-dbos/`) |
| **Scoping** | `author_email` + `session_id` only | `repo_id`, `branch`, `visibility` (`shared` \| `personal`), `author_email`, `github_login` | Full `repo_id`, `branch`, `visibility` (`shared` \| `personal`), `author_email`, and optional `adr_id` / `droid_id` linkage |
| **Search** | Unindexed `metadata::text ILIKE` | Ranked Postgres `TSVECTOR` (`ts_rank`) + SQLite `FTS5` (`bm25`) over title, summary, files, and metadata | Ranked `TSVECTOR` / `FTS5` covering `userPrompt`, `decisions`, `openQuestions`, `assistantSummary`, `filesChanged`, and `adr_id` |
| **Worker Capture** | Manual `mem.py` CLI calls + git sync hooks | `opencode-run` auto-captures output & changed files into DBOS even if worker omits `session_record` | `/internal/opencode/run` and `/internal/git/sync` in `server.js` automatically record DBOS events + `docs/session.md` compaction snapshots |
| **Timeline UI** | Tabbed log inside `MemoryToolingPanel.tsx` | `MemoryExplorer.tsx` **Session Stream** (`Recover Context`, `Record Event`, Timeline cards with `Prompt`/`Decisions`/`Open Questions` & file pills, collapsible SQL Workbench) | `Excalidraw-rs` **Session Stream** layout hosted on a local `/console` route in `server.js` (until `exoflow.exosystems.net` takes over), upgraded for maximal utility |

### Enhancements for Maximal Utility Over `Excalidraw-rs`

1. **Interactive `Open Questions` Triage**: Each open question surfaced in **Recover Context** or a timeline card includes **Resolve**, **Carry Forward**, and **Promote to Draft ADR** actions (creating a `proposed` MADR 4 file in `docs/adr/` rather than letting questions sit passively as plain text).
2. **One-Click `Export / Sync to docs/session.md`**: Generates/updates deterministic compaction-recovery summaries in `docs/session.md` directly from DBOS events so Git and DBOS never drift.
3. **Clickable `Files Changed` & `ADR` Chips**: Clicking an ADR path or file chip opens a clean side-by-side MADR 4 reader/diff drawer directly inside `/console` so docs can be read and approved without scrolling through chat.
4. **Full `ExoNovel`-Parity Read-Only SQL Workbench**: Preserves manual SQL presets (`Recent Session Events`, `Chat & Decisions`, `Open Questions`, `DBOS Workflows`, `OpenCode Model & Fallback Telemetry`), strict `SELECT`/`WITH` validation (`BEGIN READ ONLY` + `3000ms` timeout / SQLite `mode=ro`), 200-row pagination, and dynamic column-aware categorical `<select>` filters.
5. **Compaction Recovery Endpoint (`GET /internal/session/context`)**: Single call returning recent turns, active decisions, unresolved open questions, and current `docs/adr/` approval statuses for instant agent rehydration after context compaction.
6. **Cross-ADR Engine Alignment & Persisted `/console` UI Preferences**:
   * **Unified Python `dbos` Continuum (`ADR-003` & `ADR-007`)**: The container `/console` worker and production `exoflow-dbos.service` share the exact same Python `dbos` + `psycopg[binary]` + `sqlite3` WAL schema and isolated `exoflow` Neon PostgreSQL database—so timelines captured during pre-deployment ADR work migrate cleanly into `exoflow.exosystems.net` with zero schema translation.
   * **Persisted `/console` Preferences (`ADR-006`)**: Active filters (`Shared + My Personal`, author, event type, sort order), expanded panel states (SQL Workbench, Timeline cards, ADR reader drawer), and last viewed ADR persist in the isolated `exoflow` database keyed by loopbacked operator/user profile—preventing layout resets across container restarts without exposing unauthenticated pre-auth state.

### Consequences

* Good, because context compaction or container sleep can no longer erase non-ADR architectural discussions, open questions, or `opencode` execution telemetry.
* Good, because resolving `exoflow` cleanly via `NEON_API_KEY` guarantees zero accidental collisions with `exonovel` or `exofactory` tables.
* Good, because `/console` gives an immediate, pleasant doc-reading and Session Timeline UI inside the AI Studio container before `exoflow.exosystems.net` is deployed.
* Bad, because installing Python `dbos` + `psycopg[binary]` in the ephemeral AI Studio container adds a one-time startup bootstrap step (~15–20 seconds after cold start) unless cached.

### Confirmation

* Verified by confirming `NEON_API_KEY` provisions/connects strictly to an isolated `exoflow` Neon database (leaving `exonovel` and `exofactory` untouched), `session_dbos.py` passes `py_compile` and read-only SQL injection tests, `/internal/opencode/run` and `/internal/git/sync` automatically append DBOS events, and `/console` renders the `Excalidraw-rs`-style Session Timeline + ADR reader + SQL Workbench cleanly.

## Pros and Cons of the Options

### Option 1: Port `ExoNovel`'s `sessionDbos.ts` directly
* Good, because it runs natively inside Node without Python.
* Bad, because it lacks multi-repo/visibility isolation, ranked FTS, and SQLite DBOS durability, and defaults to `DATABASE_URL` without `exoflow` DB isolation.

### Option 2: Markdown-only `docs/session.md`
* Good, because zero runtime dependencies are needed.
* Bad, because manual Markdown files lack structured compaction-recovery queries, ranked search, and automatic `opencode`/Git event capture.

### Option 3: Isolated Dual-Engine DBOS Session Stream + `Excalidraw-rs`-Style Timeline UI & Enhanced Triage
* Good, because it combines `Excalidraw-rs`'s superior UI and dual-engine durability with `ExoNovel`'s SQL Workbench and interactive ADR/question triage.
* Bad, because startup bootstrapping in the ephemeral AI Studio container must install/cache `dbos` and `psycopg[binary]` cleanly outside `/app/applet`.
