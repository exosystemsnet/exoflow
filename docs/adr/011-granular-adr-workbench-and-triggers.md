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
  - clause-granularity
  - triggers
  - editorial-workflow
  - madr-4
---

# 011. Docs & ADR Studio Workbench, Clause-Granular Storage & Reactive Triggers

## Context and Problem Statement

Coarse monolithic ADR files force an all-or-nothing review lifecycle: editing one threshold or sub-requirement inside a multi-section document risks reverting and re-running the entire ADR. Meanwhile, operators need an interactive **Workbench Application** directly inside the preview and production workspace where documentation is browsed, diffed, edited, conflict-checked, approved, and reflected in Git without manual context switching. ExoFlow requires clause-granular relational modeling paired with database triggers and deterministic bidirectional Markdown synchronization.

## Decision Drivers

* Serve an interactive **Docs & ADR Studio Workbench** combining ADR exploration with the **Session Timeline** (`ADR-008`), **Read-Only Query Workbench**, and **Model Telemetry** (`ADR-004`, `ADR-010`).
* Allow operators to inspect, edit, diff, revert-to-proposal, approve, and sync documentation directly from the UI.
* Replace coarse whole-file workflow invalidation with **clause-granular storage and reactive triggers**, preserving human-readable MADR 4.0.0 Markdown in Git as a deterministic mirror.
* Trigger surgical actions on clause changes: bound-target blast-radius calculation, cross-ADR conflict detection, scoped implementation dispatch, targeted verification updates, configuration propagation, and team notifications.

## Considered Options

* **Option 1: Flat Markdown editor with whole-file invalidation** — Edit raw Markdown files where any change reverts and re-triggers the entire document.
* **Option 2: Interactive Workbench + Clause-Granular Relational Schema, Reactive Triggers & Bi-Directional Git Mirror** — Decompose ADRs into tracked clause rows in the **Primary Relational Store** (with **Embedded Local Store** fallback), emit database triggers on clause changes, and synchronize losslessly with Git Markdown.

## Decision Outcome

Chosen option: **Option 2 (Interactive Workbench + Clause-Granular Relational Schema, Reactive Triggers & Bi-Directional Git Mirror)**.

### Architectural Design

1. **Multi-Tab Workbench Application**:
   * **ADRs & Docs**: Filterable navigation tree grouping parent ADRs, child subADRs, companion docs, and session logs; clause view rendering formatted Markdown effects alongside inline editing, line diffing, blast-radius/conflict reports, and clause-level approval controls.
   * **Isolated Editorial Guard**: Editing an accepted clause reverts solely that modified clause to `proposed` (marking the parent document `amended`) without invalidating untouched accepted clauses.
   * **Session Stream & Model Telemetry**: Unifies the **Session Timeline**, interactive question triage, **Read-Only Query Workbench**, key-first credential catalogs, latency benchmarks, and cooldown tracking.
2. **Clause-Granular Modeling & Database Triggers**:
   * Documents, ordered clauses, cross-clause dependency/conflict links, and trigger outbox events persist in the **Primary Relational Store** (with **Embedded Local Store** fallback), anchored by deterministic clause identifiers for lossless round-tripping.
   * Status or content-hash transitions fire atomic database triggers that notify the **Durable Workflow Engine** to:
     * Revert edited accepted clauses to `proposed`, record a session edit event, and pause stale runs.
     * Sweep overlapping targets across sibling clauses to attach pre-approval **Blast Radius & Conflict Reports**.
     * Dispatch scoped workflows restricted strictly to an accepted clause's affected targets and required modalities (`ADR-010-001`), target confirmation test suites, propagate policy bounds, and update Stack Cards/notifications (`ADR-005`, `ADR-006`).
3. **Bi-Directional Git Synchronization**:
   * Saves and approvals in the Workbench serialize clean MADR 4.0.0 Markdown cleanly to the canonical repository, while Git commits parse back deterministically into relational clauses—maintaining exact parity between Git and database state.

### Consequences

* Good, because every architectural requirement becomes an independently conflict-checked, auditable, and surgically triggerable unit while keeping clean MADR 4.0.0 files in Git.
* Bad, because lossless bidirectional Markdown/database synchronization requires deterministic clause-ID anchoring, idempotent trigger hashing, and concurrent edit conflict protection.

### Approval Notes

* **Approved (2026-12-12):** Authorized the Docs & ADR Studio Workbench backed by clause-granular relational storage, reactive triggers, and Durable Workflow Engine integration.

### Confirmation

* Verified by Workbench rendering, confirmed single-clause revert isolation when editing accepted content, live trigger event emission and blast-radius computation upon clause transitions, and lossless repository synchronization parity.

## Pros and Cons of the Options

### Option 1: Flat Markdown editor with whole-file invalidation
* Good, because no clause parser or trigger schema is required.
* Bad, because minor edits invalidate entire ADRs and provide zero per-clause conflict or blast-radius granularity.

### Option 2: Interactive Workbench + Clause-Granular Relational Schema, Reactive Triggers & Bi-Directional Git Mirror
* Good, because readable Git MADR 4.0.0 files coexist with atomic clause approvals, blast-radius alerts, and surgical workflow dispatch.
* Bad, because round-trip parsing and outbox trigger idempotency must stay tightly guarded against edit loops.
