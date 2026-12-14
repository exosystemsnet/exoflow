---
status: "proposed"
date: 2026-12-14
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - ui
  - multi-tab-workspace
  - exodroid
  - stack-cards
  - independent-verification
---

# 006. Tab-Driven Command UI, Live ExoDroid Oversight & Tech Stack Cards

## Context and Problem Statement

ExoFlow orchestrates concurrent agentic workflows (**ExoDroids**) derived directly from accepted ADRs, while also maintaining architecture governance, session history, and model telemetry. Placing support utilities permanently across the primary navigation bar crowds out active workflow tabs and separates dependency health from the running workflows that rely on those dependencies. ExoFlow requires a unified command workspace centered on the **ExoFlow** launch and fleet dashboard, dynamic per-workflow **ExoDroid** tabs, an **Admin** parent tab housing support views, and auditable **Tech Stack Cards**.

## Decision Drivers

* Dedicate **Tab 1 (`ExoFlow`)** to launching ADR-derived agentic workflows (`1 workflow = 1 ExoDroid`) and observing/managing all active **ExoDroids** and ecosystem dependencies at a glance.
* Spawn one dedicated, distinctly named **ExoDroid** tab immediately to the right of `ExoFlow` for each running workflow so operators exercise live per-worker oversight without interleaved logs.
* Group operational support panels (**ADRs & Docs**, **Session Stream**, and **Model Telemetry**) as sub-tabs beneath a single sibling **Admin** parent tab, keeping the top bar clean for dynamic **ExoDroid** tabs.
* Connect dependency governance directly to execution via interactive **Tech Stack Cards** combining component identity, version deltas, pre-approval ADR rationale, and real execution/upgrade outcomes.
* Enforce an independent clean-checkout verifier pass before any **ExoDroid** workflow marks complete, persisting layout preferences cleanly per identity without pre-auth flash.

## Considered Options

* **Option 1: Top-level admin tabs + interleaved single worker log** — Keep documentation, timeline, and telemetry permanently on the primary tab bar while merging active worker streams together.
* **Option 2: ExoFlow Command Dashboard + Dynamic ExoDroid Tabs + Admin Sub-Tabs & Tech Stack Cards** — Center the primary tab bar on `ExoFlow`, dynamic per-workflow `ExoDroid` tabs, and a consolidated `Admin` support tab integrated with auditable **Tech Stack Cards**.

## Decision Outcome

Chosen option: **Option 2 (ExoFlow Command Dashboard + Dynamic ExoDroid Tabs + Admin Sub-Tabs & Tech Stack Cards)**.

### Architectural Design

1. **Workspace Navigation & Unified Control Loop**:
   * **Tab 1 — `ExoFlow` (Primary Command Dashboard)**: Launches **ExoDroid** workflows derived from accepted ADRs, monitors fleet status across all running **ExoDroids**, switches active memory targets (**Personal Memory Store** vs. **Shared Memory Store**), and surfaces **Tech Stack Cards** summarizing the live software stack powering those workflows.
   * **Dynamic `ExoDroid` Tabs (`ExoFlow` -> `ExoDroid [Task/ADR]` ...)**: Selecting or launching an agentic workflow creates a dedicated tab to the right of `ExoFlow` delivering **live per-worker oversight**—streaming durable workflow steps, active diffs, assigned **Service Credential Account** and model selection, memory hits, and human-near-the-loop controls (pause, resume, cancel, mid-flight steering, approval gate, reassignment).
   * **Sibling `Admin` Tab (Support Sub-Tabs)**: Consolidates **ADRs & Docs** (`ADR-011`), **Session Stream** (`ADR-008`), and **Model Telemetry** (`ADR-004`, `ADR-013`) cleanly as sub-tabs inside `Admin`, keeping primary workspace navigation uncluttered.
   * **Persisted Preferences & Auth Gate**: Info-panel collapse states and explicitly requested layout widths persist per user identity in the **Primary Relational Store** behind the authentication gate (`ADR-005`) with zero pre-auth content flash.
2. **How Workspace Tabs, Per-Worker Oversight & Tech Stack Cards Work Together**:
   * **ADR-Driven Launch (`Admin / ADRs & Docs` -> `ExoFlow`)**: Accepted ADRs define features or tasks; the `ExoFlow` dashboard turns an accepted ADR into one or more named **ExoDroid** workflows.
   * **Live Oversight (`ExoDroid` Tabs)**: Each workflow owns its own `ExoDroid` tab where operators inspect real-time progress and intervene mid-flight without affecting sibling runs.
   * **Auditable Dependency Loop (`Tech Stack Cards` <-> `Admin / ADRs & Docs`)**: Every runtime, database, framework, and library supporting those **ExoDroids** is tracked as a **Tech Stack Card** linking current vs. latest versions, `ADR-000` upgrade proposals inside `ADRs & Docs`, owner approval notes, and post-execution diagnostics captured when **ExoDroids** apply upgrades or run checks.
3. **Independent Clean-Checkout Verification Gate**:
   * Before marking any **ExoDroid** task complete, an isolated clean workspace checkout runs build, test, lint, and ADR conformance checks using a model distinct from the implementing worker, emitting a verified pass/fail/escalation verdict.

### Consequences

* Good, because the primary tab bar scales dynamically to concurrent **ExoDroid** workflows while `Admin` keeps architecture governance, session logs, and telemetry one click away.
* Good, because `ExoFlow` fleet launch, isolated per-worker intervention, and dependency upgrade auditing share one traceable lifecycle tied to `ADR-000`.
* Bad, because dynamic creation and closing of **ExoDroid** tabs requires deterministic frontend state cleanup so streaming subscriptions and per-tab inputs never leak across workflows.

### Confirmation

* Verified upon owner approval by clean compilation of the tab-driven interface (`ExoFlow` dashboard, dynamic `ExoDroid` tabs to its right, and `Admin` housing `ADRs & Docs`, `Session Stream`, and `Model Telemetry`), live streaming per-worker steering, zero pre-auth UI flash, clean-checkout verifier verdicts, and **Tech Stack Card** round-trip diagnostics.

## Pros and Cons of the Options

### Option 1: Top-level admin tabs + interleaved single worker log
* Good, because no nested sub-tab navigation structure is needed.
* Bad, because static support tabs crowd out workflow tabs, mixed logs hide worker state, and dependency upgrades lack execution context.

### Option 2: ExoFlow Command Dashboard + Dynamic ExoDroid Tabs + Admin Sub-Tabs & Tech Stack Cards
* Good, because fleet orchestration, isolated per-worker oversight, support administration, and dependency governance reinforce one another inside one coherent workspace.
* Neutral, because per-tab SSE subscription lifecycle management must accompany dynamic workflow tab mounting and dismissal.
