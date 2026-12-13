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
  - exodroid
  - archon
  - stack-cards
  - human-near-the-loop
---

# 006. Tab-Driven ExoFlow/ExoDroid UI, Human-Near-the-Loop Controls & Tech Stack Baseball Cards

## Context and Problem Statement

Cole Medin's Archon orchestrator demonstrates a multi-tab factory command center where operators oversee parallel runs, intervene when a workflow needs human judgment (`NeedsYou`), inspect telemetry, and manage declarative workflows. ExoFlow adapts that philosophy into an idiomatic, high-craft Leptos (Rust) interface while adding MADR 4 ADR governance, Cole Medin upstream release tracking, and interactive Tech Stack Baseball Cards inspired by `exonomyapp/exonovel`'s multi-ecosystem release scanner (`005-003`, `005-005`, `006-001`).

## Decision Drivers

* Tab-driven primary workspace: Tab 1 is always the top-level **ExoFlow** orchestrator overview showing all engaged droids (`1 workflow = 1 droid`); additional tabs correspond 1:1 to simultaneously active **ExoDroids**.
* Every droid tab gives a Human Near the Loop direct visibility into workflow progress, achieved results, problems encountered, DBOS blow-by-blow action/model telemetry, and live management controls.
* Tech stack governance renders interactive **Baseball Cards** showing official component logos (or Avatar-style name badges when no official logo exists), version stats, pre-approval pros/cons, owner ADR comments, and post-execution droid follow-up notes & error logs.
* Track `coleam00/Archon` and `coleam00/cole-medin-knowledge-base` (plus YouTube transcript updates such as `IsWEWB-Ownk`) automatically in the upgrade ADR queue so beneficial Archon patterns can be reviewed and adopted cleanly via ADR approval.
* Strictly idiomatic Rust + Leptos code—zero hacks, placeholders, sample code, or dummy data.
* Persist UI preferences (tab layout, collapsed panels, filter selections, and Baseball Card drawers) in Neon PostgreSQL with per-user SSE projection and zero pre-auth UI flash of workspace state.
* Verify every droid PR/completion via an independent verifier pass on a clean worktree checkout (`PASS` | `ESCALATE_TIER` | `BLOCK_AND_ESCALATE`).

## Considered Options

* **Option 1: Static table-based admin page + single linear log view** — Display stack tools in plain HTML tables and combine all droid outputs into one shared log stream.
* **Option 2: Tab-Driven ExoFlow/ExoDroid Console + Interactive Tech Stack Baseball Cards** — Render Tab 1 ExoFlow fleet overview + per-droid live tabs (`1 workflow = 1 droid`) alongside rich Baseball Cards tied to the MADR 4 ADR approval and upgrade-execution pipeline.

## Decision Outcome

Chosen option: **Option 2 (Tab-Driven ExoFlow/ExoDroid Console + Interactive Tech Stack Baseball Cards)**, because parallel multi-droid orchestration requires dedicated per-droid focus tabs and visual stack cards make version health, approvals, and failure histories immediately scannable.

### Architectural Design

1. **Tab-Driven Leptos Workspace & DB-Persisted Preferences**:
   * **Tab 1 — ExoFlow Overview (Fixed)**:
     * Displays all currently active projects and engaged droids (`1 workflow = 1 droid`), collective team brain selector (`EndoNous` vs. `ExoNous`), 2+ user collaboration chat & assignment, performance telemetry summary, MADR 4 ADR queue, and the **Tech Stack Baseball Cards** panel.
   * **Additional Tabs — Individual ExoDroid Tabs (`1 tab per active droid`)**:
     * Displays live step-by-step workflow state (backed by DBOS + per-user SSE projection), achieved outputs/diffs/PRs, active model & key slot (plus fallback history), MCP context usage (`LadybugDB` / `codebase-memory-mcp`), and encountered errors or questions.
     * **Human Near the Loop Controls**: Pause/resume/cancel run, steer prompt/instructions mid-flight, override active `EndoNous`/`ExoNous` target, force model/key selection, approve/reject pending tool steps or ADRs, and reassign human oversight.
   * **Persisted Preferences & Auth-Gated Hydration**: Panel open/closed states, filter selections, sort order, and active workspace layouts persist in Neon PostgreSQL keyed by `did:peer:4` and workspace scope. SSR and initial WASM hydration render a clean auth shell until identity verification completes—guaranteeing zero pre-auth flash of private project tabs or cached workspace chrome.
2. **Independent-Verifier Clean-Checkout Pass**:
   * Before any workflow marks implementation complete or promotes changes, a clean temporary git worktree checkout is created independently of the coding droid's working context.
   * An independent verifier droid (distinct from the implementing model/agent) runs build, test, lint, and ADR conformance checks inside that clean checkout and emits one calibrated verdict: **`PASS`** (eligible for merge/completion), **`ESCALATE_TIER`** (retry or promote to a higher reasoning tier via `ADR-004`), or **`BLOCK_AND_ESCALATE`** (halt workflow and surface `NeedsYou` intervention in the droid tab).
3. **Tech Stack Baseball Cards & Automated Upgrade Queue**:
   * **Watched Ecosystems**:
     * Rust crates (`crates.io`: `leptos`, `axum`, `sqlx`, `iroh`, `willow25`, `did-peer` tooling)
     * Python/MCP servers (PyPI & GitHub Releases: `LadybugDB`, `codebase-memory-mcp`)
     * Standalone CLIs & Inference (`anomalyco/opencode`, `opencode models`, NVIDIA NIM `/v1/models`)
     * Python/DBOS (`dbos`) & GitHub Actions workflows
     * Upstream Architecture Inspiration (`coleam00/Archon`, `coleam00/cole-medin-knowledge-base`, and YouTube transcript ingestion)
   * **Card Anatomy**:
     * **Front**: Official component logo SVG/PNG (or deterministic **Avatar-style monogram/name badge** when no official logo exists), component name, ecosystem, installed vs. latest version, and card status (`Current` | `Upgrade Queued` | `ADR Approved` | `Upgrading` | `Failed` | `Pinned`).
     * **Stats**: Upgrade pass/fail record, total upgrades executed, mean CI verification time, failure/rollback count, linked ADR count, and last verified commit SHA.
     * **History & Notes Drawer/Back**: Pre-trigger upgrade pros/cons & breaking-change analysis, owner's ADR approval comments, and the assigned upgrade droid's post-execution follow-up notes + full CI/error logs (whether the upgrade passed or failed).
   * **Execution Flow**: Polling only proposes an upgrade ADR (`status: "proposed"`). When the owner adds comments and clicks **Approve**, ExoFlow enforces the `ADR-000` gate, dispatches an upgrade droid with the owner's approval notes, runs the Independent-Verifier clean-checkout check and GitHub Actions CI, and attaches the pass/fail follow-up note and logs permanently to the card's history in DBOS.

### Consequences

* Good, because operators manage multiple concurrent droids without losing context across tabs and can step into any droid's loop immediately.
* Good, because every stack upgrade (including upstream Archon features) carries complete pre-decision pros/cons, human rationale, and post-execution diagnostics on its Baseball Card.
* Good, because clean-checkout independent verification catches dirty-tree assumptions and unverified model claims before code reaches `main`.
* Good, because DB-persisted preferences and auth-gated hydration keep multi-device workspace layouts consistent without leaking pre-auth UI fragments.

### Confirmation

* Verified by Leptos SSR + WASM build passing without warnings, Tab 1 + dynamic per-droid tab switching backed by live per-user SSE updates, DB-persisted UI preferences surviving browser resets with zero pre-auth UI flash, Independent-Verifier clean-checkout emitting calibrated `PASS | ESCALATE_TIER | BLOCK_AND_ESCALATE` verdicts, and Baseball Card rendering with persisted pre/post ADR notes.

## Pros and Cons of the Options

### Option 1: Static table-based admin page + single linear log view
* Good, because fewer UI components are needed.
* Bad, because interleaved droid logs break operator situational awareness and plain tables hide upgrade history and diagnostics.

### Option 2: Tab-Driven ExoFlow/ExoDroid Console + Interactive Tech Stack Baseball Cards
* Good, because it preserves Cole Medin's multi-tab orchestrator clarity while elevating stack governance to auditable, interactive cards.
* Neutral, because dedicated reactive Leptos state scoping per droid tab (`OwnerScope`) is required to prevent cross-tab signal leaks when tabs open and close.
