---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - leptos
  - ui
  - multi-tab-workspace
  - stack-cards
  - independent-verification
---

# 006. Tab-Driven Command UI, Human-Near-the-Loop Controls & Tech Stack Cards

## Context and Problem Statement

Parallel development orchestration requires a command interface where operators monitor active workflows concurrently, step in smoothly when human judgment is needed, verify completions independently before merging, and inspect dependency health and upgrade rationale at a glance. ExoFlow needs an idiomatic Rust/Leptos tab-driven workspace pairing live per-worker oversight with auditable **Tech Stack Baseball Cards**.

## Decision Drivers

* Dedicate Tab 1 to the fleet-wide ExoFlow overview (`1 workflow = 1 worker`) and spawn one focused live tab per active worker.
* Expose human-near-the-loop controls in every worker tab (pause, resume, cancel, mid-flight steering, memory target override, credential/model selection, approval gates, and oversight reassignment).
* Render ecosystem tooling and upstream pattern sources as interactive **Tech Stack Cards** combining logos/badges, version deltas, pre-approval rationale, owner comments, and post-execution diagnostics.
* Build strictly idiomatic Rust and Leptos interfaces without placeholders or dummy data, persisting UI preferences cleanly with zero pre-auth UI flash.
* Require an independent clean-checkout verifier pass before any worker implementation marks complete.

## Considered Options

* **Option 1: Static table admin view + interleaved single log** — Display tools in flat tables and merge all active worker logs together.
* **Option 2: Tab-Driven Command UI + Interactive Tech Stack Cards & Independent Clean-Checkout Verification** — Combine fleet overview and 1:1 per-worker interactive tabs with persisted preferences, auditable stack cards, and an independent verifier gate.

## Decision Outcome

Chosen option: **Option 2 (Tab-Driven Command UI + Interactive Tech Stack Cards & Independent Clean-Checkout Verification)**.

### Architectural Design

1. **Tab-Driven Workspace & Persisted Preferences**:
   * **Tab 1 — Overview**: Shows active projects, engaged workers, active memory target (`EndoNous` vs. `ExoNous`), team chat, telemetry summary, ADR queue, and **Tech Stack Cards**.
   * **Worker Tabs (1 per active worker)**: Streams live durable steps via SSE, code diffs, active credential/model selection, memory service hits, and interactive intervention controls.
   * **Persisted Preferences & Auth Gate**: Info-panel collapse states, filters, and workspace layouts persist per user identity in the **Primary Relational Store**, while initial rendering serves a minimal authentication shell until identity verification completes.
2. **Independent-Verifier Clean-Checkout Pass**:
   * Prior to marking any workflow complete, an isolated clean worktree checkout is created independently of the implementing worker.
   * A distinct verifier model runs build, test, lint, and ADR conformance checks there and emits a calibrated verdict (`PASS`, `ESCALATE_TIER`, or `BLOCK_AND_ESCALATE`).
3. **Tech Stack Cards & Upgrade Queue**:
   * Watches configured language registries, external tool releases, model catalogs, workflow engines, and upstream architectural repositories.
   * Each card displays official logo (or badge), installed vs. latest version, pass/fail upgrade metrics, pre-approval trade-offs, owner ADR notes, and post-execution error/CI logs.
   * Automated polling generates only `proposed` ADRs; execution proceeds solely after owner approval passes the `ADR-000` gate.

### Consequences

* Good, because operators monitor concurrent workers without log interleaving and every stack upgrade preserves full pre-decision and post-execution diagnostics.
* Good, because clean-checkout verification with a distinct reviewer prevents unverified or dirty-tree assumptions from reaching production branches.
* Bad, because reactive per-tab UI state scoping requires explicit cleanup lifecycles when worker tabs open and close dynamically.

### Confirmation

* Verified by clean Rust SSR/WASM compilation, multi-tab SSE updates without state leaks, persisted preferences surviving reloads with zero pre-auth flash, calibrated clean-checkout verdicts, and complete Tech Stack Card upgrade histories.

## Pros and Cons of the Options

### Option 1: Static table admin view + interleaved single log
* Good, because fewer frontend components are required.
* Bad, because mixed worker streams impair operator awareness and plain tables obscure upgrade diagnostics.

### Option 2: Tab-Driven Command UI + Interactive Tech Stack Cards & Independent Clean-Checkout Verification
* Good, because parallel visibility, stack governance, and independent verification integrate cleanly.
* Neutral, because dedicated reactive scope cleanup is part of standard multi-tab frontend state management.
