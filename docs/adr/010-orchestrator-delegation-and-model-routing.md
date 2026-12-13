---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - orchestration
  - delegation
  - opencode
  - nvidia-nim
  - telemetry
  - timeouts
  - archon
---

# 010. Orchestrator Boundaries, Telemetry-Driven Model Routing & Unbounded Execution

## Context and Problem Statement

ExoFlow separates a high-level **Primary Orchestrator** (handling architecture, planning, and governance) from a fleet of external execution workers (`OpenCode`, `NVIDIA NIM`, and any configured keyed providers). Running bounded research, codebase mapping, verification, and implementation inline inside the orchestrator wastes planning context, while artificial client timeout timers (`30s`/`60s` `SIGKILL` cutoffs) and static provider hierarchies corrupt latency measurements and sideline healthy models. ExoFlow requires strict orchestrator-vs-worker boundaries, empirical telemetry-ranked routing across all active providers and keys, and unbounded model execution until genuine completion or upstream response.

## Decision Drivers

* Keep the Primary Orchestrator focused on **interactive coordination, architecture design, planning, and workflow orchestration**, offloading bounded research, codebase mapping, implementation, testing, verification, documentation, telemetry analysis, and triage to worker models.
* Rank **all configured providers and key slots (`OpenCode`, `NVIDIA NIM`, and future providers) solely by live telemetry** (success rate, average latency, tool support, context window, and active cooldown state).
* **Eliminate synthetic client-imposed timeouts**: allow model calls to run to natural upstream completion or genuine HTTP/process failure so latency telemetry reflects actual model performance.
* Maximize parallel throughput across independent accounts (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`, ...) via continuous cooldown recording and key-slot rotation.

## Considered Options

* **Option 1: Monolithic orchestrator execution + static provider order + fixed client timers** — Execute research/coding inline, prioritize one provider statically, and abort slow calls at fixed client deadlines.
* **Option 2: Orchestrator Separation + 10-Category Delegation Catalog + Telemetry-Ranked Routing & Unbounded Execution** — Restrict the primary orchestrator to planning and governance while delegating bounded tasks across telemetry-ranked worker models without synthetic timeouts.

## Decision Outcome

Chosen option: **Option 2 (Orchestrator Separation + 10-Category Delegation Catalog + Telemetry-Ranked Routing & Unbounded Execution)**, because separating planning from execution protects orchestrator context budget, telemetry routing optimizes throughput and reliability, and unbounded runs yield accurate model benchmarks.

### Architectural Design

1. **Primary Orchestrator Responsibilities**:
   * Requirement alignment, trade-off analysis, and governance workflows.
   * System architecture, MADR 4.0.0 ADR authoring/approval gating, and task DAG planning.
   * Dispatching worker tasks, synthesizing multi-worker outputs, and enforcing security and Prime Directive compliance.
2. **10-Category Worker Delegation Catalog**:
   * **Category 1 — Upstream Reconnaissance & Research**: Summarizing external GitHub repositories, upstream patterns, library changelogs, API specifications, and video transcripts.
   * **Category 2 — Codebase Mapping & Pre-Change Impact Analysis**: Running AST/symbol graph searches (`codebase-memory-mcp`), crate/file dependency briefs, and dead-code scans prior to planning edits.
   * **Category 3 — Scaffolding & Feature Implementation**: Implementing Rust crates, Leptos SSR/WASM views, SQL migrations, Python DBOS workers, CLI subcommands, and bridge endpoints from approved ADRs.
   * **Category 4 — Refactoring & Cross-Target Parity**: Applying multi-file refactors, `ssr`/`hydrate` feature parity cleanups, schema updates, and dead-branch removals.
   * **Category 5 — Test Authoring & Security Negative Suites**: Generating unit tests, integration suites, SQL read-only/injection tests, and auth/scope boundary assertions.
   * **Category 6 — Independent Clean-Checkout Verification**: Auditing diffs in clean worktrees against MADR 4 ADRs, compiler checks, lints, and security invariants (`PASS | ESCALATE_TIER | BLOCK_AND_ESCALATE`).
   * **Category 7 — CI, Build & Runtime Failure Triage**: Fetching GitHub Check Run logs, Rust compiler diagnostics, and `systemd` errors, isolating root causes, and drafting minimal remediation patches.
   * **Category 8 — Documentation & Schema Drafting**: Drafting OpenAPI/SQL references, changelog entries, Tech Stack Card pros/cons notes, and proposed upgrade ADRs (`status: "proposed"`).
   * **Category 9 — Telemetry & Benchmark Analytics**: Analyzing DBOS run telemetry (`latency_ms`, error kinds, first-pass verifier rates, memory hit ROI) to recommend routing weight adjustments.
   * **Category 10 — Release & Dependency Compatibility Screening**: Parsing `crates.io`, PyPI, `models.dev`, and catalog deltas for breaking changes before surfacing them to review.
3. **Telemetry-Driven Provider & Key-Slot Routing**:
   * **Unified Provider Pool**: OpenCode models (`opencode_1`, `opencode_2`, ...), NVIDIA NIM chat models (`nvidia_1`, ...), and any additional keyed providers compete in one unified routing pool.
   * **Empirical Scoring Function**: Candidates are ranked dynamically from recorded DBOS/telemetry metrics combining recent success rate, measured `p50`/`mean` latency, cooldown state, capability tier (`L` / `M` / `S`), `tool_call` suitability, and per-key headroom.
   * **Explicit Overrides**: Workflows and operators can still constrain `model`, `models`, or `providers` explicitly when targeting a specific endpoint.
4. **Unbounded Execution Policy**:
   * Neither runtime bridges nor production workers wrap model calls in arbitrary client kill timers.
   * Every model executes until natural upstream completion or failure; the exact `durationMs` and status persist in telemetry (`GET /internal/opencode/telemetry` locally, DBOS `provider_key_models` + run logs in production).

### Consequences

* Good, because the primary orchestrator preserves its context window strictly for architecture, planning, and governance while delegating execution at scale.
* Good, because empirical telemetry ranking routes workloads toward fast, reliable endpoints across all configured keys.
* Good, because measuring full run durations produces accurate latency distributions without artificial timeout truncation.
* Bad, because long-running reasoning calls hold worker slots longer until the upstream provider settles, requiring asynchronous dispatch tracking and concurrency limits per worker queue.

### Approval Notes

* **Approved (2026-12-12):** Authorized strict orchestrator-to-worker delegation, telemetry-ranked routing, and unbounded execution, plus companion proposal `010-001` for browser automation and multimodal tasks.

### Confirmation

* Verified by inspecting `/server.js` (`dispatchOpenCodeRun` and `runOpenCodeAttempt`) confirming `timeoutMs` defaults to `null` and balanced telemetry-ranked ordering across OpenCode and NVIDIA key slots, and by observing live telemetry (`modelStats` with `avgDurationMs`, `maxDurationMs`, `successRate`).

## Pros and Cons of the Options

### Option 1: Monolithic orchestrator execution + static provider order + fixed client timers
* Good, because direct inline execution needs no worker handoffs.
* Bad, because inline work exhausts planning context, static routing starves healthy models, and arbitrary timers corrupt latency telemetry.

### Option 2: Orchestrator Separation + 10-Category Delegation Catalog + Telemetry-Ranked Routing & Unbounded Execution
* Good, because it minimizes orchestrator load, routes across providers by measured reliability, and captures accurate end-to-end benchmarks.
* Bad, because asynchronous task monitoring and per-worker concurrency bounds must track genuinely slow upstream calls cleanly.
