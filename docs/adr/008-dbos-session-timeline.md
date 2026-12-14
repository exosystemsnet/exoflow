---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - session-timeline
  - workflow-engine
  - context-continuity
  - query-workbench
  - ui
---

# 008. Session Timeline, Context Continuity & Read-Only Query Workbench

## Context and Problem Statement

Development workflows require durable event persistence across runtime restarts and team handoffs. Static Markdown session summaries preserve readable snapshots in Git, but cannot supply ranked full-text search, structured turn metadata (prompts, decisions, open questions, changed files), interactive question triage, or workflow checkpointing. ExoFlow requires a unified **Session Timeline** and **Read-Only Query Workbench** backed by the **Durable Workflow Engine**.

## Decision Drivers

* Persist structured development events (`chat`, `decision`, `discussion`, `work`, `doc-edit`, `git-push`, `model-run`) into an isolated **Primary Relational Store** with seamless fallback to an **Embedded Local Store** supporting full-text search.
* Combine ranked full-text **Session Timeline** filtering and cards with a **Read-Only Query Workbench** and interactive question triage.
* Allow operators to promote captured discussions or open questions into draft MADR 4.0.0 ADRs while preserving the `ADR-000` approval gate.

## Considered Options

* **Option 1: Markdown-only session log** — Maintain session notes manually in Markdown without structured search or workflow checkpointing.
* **Option 2: Isolated Dual-Engine Session Stream + Full-Text Timeline & Interactive Triage** — Persist multi-scoped structured session events in the unified **Durable Workflow Engine**, expose ranked search and read-only SQL diagnostics, and wire open-question triage into ADR drafting.

## Decision Outcome

Chosen option: **Option 2 (Isolated Dual-Engine Session Stream + Full-Text Timeline & Interactive Triage)**.

### Architectural Design

1. **Isolated Dual-Engine Persistence**:
   * **Durable Workflow Engine** runs identically across the isolated **Primary Relational Store** and local **Embedded Local Store** with ranked full-text indexing across prompts, decisions, open questions, summaries, changed files, and ADR references.
   * Events scope cleanly by repository, branch, visibility (`shared` or `personal`), author identity, and optional ADR/worker links.
   * Model runs and repository sync actions emit durable session events automatically alongside manual notes.
2. **Session Timeline & Question Triage**:
   * Timeline cards display rendered Markdown summaries, expandable metadata sections, and clickable ADR/file badges opening directly in the document reader.
   * Surfaced open questions provide **Resolve**, **Carry Forward**, and **Promote to Draft ADR** actions (creating only `proposed` ADR drafts).
3. **Deterministic Session Log Sync**:
   * Summary snapshots can synchronize cleanly between durable session history and tracked Markdown documentation.
4. **Read-Only Query Workbench**:
   * Enforces strict read-only query validation (`SELECT`/`WITH`), bounded execution timeouts, pagination, preset diagnostic queries, and human-friendly column filters.
5. **Context Hydration & Shared UI State**:
   * Context endpoints return recent turns, active decisions, open questions, and ADR approval status for workflow hydration.
   * Active timeline filters and workspace preferences persist cleanly per user without pre-auth UI flash (`ADR-006`).

### Consequences

* Good, because discussions, open questions, and telemetry stay durably searchable across restarts and strictly isolated from unrelated projects.
* Bad, because ephemeral environments bootstrapping the workflow engine runtime require an initial startup dependency install unless cached.

### Approval Notes

* **Approved (2026-12-12):** Authorized the unified Session Timeline, Read-Only Query Workbench, and Durable Workflow Engine integration.

### Confirmation

* Verified by isolated database initialization, read-only SQL guard rejection of mutating queries, automatic session capture on model and Git operations, and live Session Timeline and Query Workbench rendering.

## Pros and Cons of the Options

### Option 1: Markdown-only session log
* Good, because no database runtime is required.
* Bad, because flat Markdown files lack ranked querying, structured triage, and automatic execution capture.

### Option 2: Isolated Dual-Engine Session Stream + Full-Text Timeline & Interactive Triage
* Good, because ranked search, offline fallback, interactive question promotion, and read-only diagnostics operate cleanly inside one schema.
* Bad, because startup runtime dependencies must be cached outside tracked source directories.
