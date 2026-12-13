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

# 010. Orchestrator Boundaries, Equal Telemetry-Driven Model Routing & Organic Inference Timeouts

## Context and Problem Statement

ExoFlow separates a high-level **Primary Orchestrator** (handling human conversation, architecture, planning, and governance) from a fleet of external execution workers (`OpenCode`, `NVIDIA NIM`, and any future keyed providers). Previously, container defaults placed synthetic timeouts (30s/60s client `SIGKILL` timers) on worker invocations, ordered OpenCode ahead of NVIDIA NIM statically rather than treating providers as equal peers, and delegated only narrow code audits—leaving too much research, mapping, drafting, verification, and diagnostic toil on the orchestrator itself. Inspired by Cole Medin's performance telemetry work, ExoFlow needs strict orchestrator-vs-worker boundaries, equal telemetry-ranked routing across all active providers and keys, and strictly organic inference execution with zero artificial client timeouts.

## Decision Drivers

* Keep the Primary Orchestrator strictly focused on **chat, architecture design, planning, and orchestration**, offloading bounded research, codebase mapping, implementation, testing, verification, documentation, telemetry analysis, and triage to peer worker models.
* Treat **OpenCode, NVIDIA NIM, and all keyed providers strictly as equals**—never hardcoding static preference for OpenCode over NVIDIA; rank and select candidates empirically via live performance telemetry (success rate, organic latency, tool support, context window, and key-slot headroom).
* **Zero synthetic client-imposed timeouts**: never abort an active model call with arbitrary 30s/60s cutoffs; allow models to run organically to completion or natural upstream failure so real latency profiles (including slower reasoning checkpoints such as `opencode/hy4-flash-free`) are accurately measured in telemetry.
* Maximize parallel throughput across independent accounts (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`, ...) via continuous failure/cooldown recording and key-slot rotation.

## Considered Options

* **Option 1: Orchestrator performs research/coding inline + static OpenCode-first routing + fixed client timeouts** — Keep most exploration in the main orchestrator, prefer OpenCode statically over NVIDIA, and kill slow runs at fixed client timers.
* **Option 2: Strict Orchestrator Separation + Expanded 10-Category Delegation Catalog + Equal Telemetry-Ranked Peers & Organic Timeouts** — Restrict the main orchestrator to chat/design/planning/orchestration while delegating research, coding, verification, triage, and docs across telemetry-ranked OpenCode & NVIDIA peers running with no synthetic client timeouts.

## Decision Outcome

Chosen option: **Option 2 (Strict Orchestrator Separation + Expanded 10-Category Delegation Catalog + Equal Telemetry-Ranked Peers & Organic Timeouts)**, because isolating planning from execution protects orchestrator token/context budget, equal telemetry routing optimizes real-world quality and throughput, and organic completion produces honest model benchmarks.

### Architectural Design

1. **Primary Orchestrator Responsibilities (Strictly Retained)**:
   * Direct interactive chat, intent clarification, and trade-off alignment with the owner.
   * System architecture, MADR 4.0.0 ADR authoring/approval gating, and task DAG planning.
   * Orchestrating peer worker dispatches, synthesizing multi-worker outputs, and enforcing security & Prime Directive compliance.
2. **Expanded Worker Delegation Catalog (Offloaded Equally Across OpenCode & NVIDIA Peers)**:
   * **Category 1 — Upstream Reconnaissance & Research**: Summarizing external GitHub repositories, upstream `coleam00/Archon` patterns, library changelogs, API specifications, and video transcripts.
   * **Category 2 — Codebase Mapping & Pre-Change Impact Analysis**: Running AST/symbol graph searches (`codebase-memory-mcp`), crate/file dependency briefs, and dead-code scans prior to planning edits.
   * **Category 3 — Scaffolding & Feature Implementation**: Implementing Rust crates, Leptos SSR/WASM views, SQL migrations, Python DBOS workers, CLI subcommands, and bridge endpoints from approved ADRs.
   * **Category 4 — Refactoring & Cross-Target Parity**: Applying multi-file refactors, `ssr`/`hydrate` feature parity cleanups, schema updates, and dead-branch removals.
   * **Category 5 — Test Authoring & Security Negative Suites**: Generating unit tests, integration suites, SQL read-only/injection tests, and auth/scope boundary assertions.
   * **Category 6 — Independent Clean-Checkout Verification**: Auditing diffs in clean worktrees against MADR 4 ADRs, compiler checks, lints, and security invariants (`PASS | ESCALATE_TIER | BLOCK_AND_ESCALATE`).
   * **Category 7 — CI, Build & Runtime Failure Triage**: Fetching GitHub Check Run logs, Rust compiler diagnostics, and `systemd` errors, isolating root causes, and drafting minimal remediation patches.
   * **Category 8 — Documentation, Schema & Session Drafting**: Drafting OpenAPI/SQL references, changelog entries, Tech Stack Baseball Card pros/cons notes, `docs/session.md` compaction digests, and first-draft upgrade ADRs (`status: "proposed"`).
   * **Category 9 — Telemetry & Benchmark Analytics**: Analyzing DBOS run telemetry (`latency_ms`, error kinds, first-pass verifier rates, memory hit ROI) to recommend routing weight adjustments.
   * **Category 10 — Release & Dependency Compatibility Screening**: Parsing `crates.io`, PyPI, `models.dev`, and OpenCode catalog deltas for breaking changes before surfacing them to human review.
3. **Equal Telemetry-Driven Provider & Key-Slot Routing**:
   * **No Hardcoded Provider Hierarchy**: OpenCode models (`opencode_1`, `opencode_2`, ...), NVIDIA NIM chat models (`nvidia_1`, ...), and any future keyed providers enter a unified equal peer pool.
   * **Empirical Scoring Function**: Candidates are ranked dynamically from recorded DBOS/telemetry metrics combining recent success rate, organic `p50`/`mean` latency, cooldown state, capability tier (`L` / `M` / `S`), `tool_call` suitability, and per-key headroom—interleaving providers cleanly by score instead of always exhausting one vendor before considering another.
   * **Caller Overrides Remain Supported**: Workflows or human Near-the-Loop controls can still constrain `model`, `models`, or `providers` explicitly when diagnosing a specific endpoint.
4. **Zero Synthetic Timeouts Policy (Organic Completion)**:
   * Neither the AI Studio container bridge (`server.js`) nor ExoFlow's production worker spawns model calls with arbitrary default client kill timers (no 30s/60s cutoff).
   * Every model runs organically until completion or genuine upstream timeout/error; the exact organic `durationMs` and exit/HTTP reason are persisted in telemetry (`GET /internal/opencode/telemetry` locally, DBOS `provider_key_models` + run logs in production).

### Consequences

* Good, because the primary orchestrator preserves its context window and focus strictly for chat, architecture, planning, and human governance while delegating execution at scale.
* Good, because treating OpenCode and NVIDIA NIM equally under empirical telemetry stops fast healthy models from being sidelined by static provider ordering.
* Good, because organic latency measurement yields uncorrupted telemetry—revealing whether a model like `opencode/hy4-flash-free` simply thinks longer (`40s+`) or actually stalls upstream.
* Bad, because long-running organic reasoning calls hold worker slots longer until the upstream provider settles, requiring asynchronous dispatch tracking and concurrency limits per worker queue.

### Approval Notes

* **Approved (2026-12-12):** Owner approved ADR-010 immediately and requested a companion proposal expanding browser automation and multimedia task delegation (`010-001`).

### Confirmation

* Verified by inspecting `/server.js` (`dispatchOpenCodeRun` and `runOpenCodeAttempt`) confirming `timeoutMs` defaults to `null` (no forced timer) and balanced telemetry-ranked peer ordering across OpenCode and NVIDIA key slots, by observing live telemetry (`modelStats` with organic `avgDurationMs`, `maxDurationMs`, `successRate`), and by delegating items across Categories 1–10 cleanly to peer workers under `status: "accepted"`.

## Pros and Cons of the Options

### Option 1: Orchestrator performs research/coding inline + static OpenCode-first routing + fixed client timeouts
* Good, because direct inline execution needs no worker handoffs.
* Bad, because it wastes orchestrator context on repetitive implementation/research, starves healthy NVIDIA endpoints behind failing OpenCode lists, and pollutes telemetry with synthetic client timeout kills.

### Option 2: Strict Orchestrator Separation + Expanded 10-Category Delegation Catalog + Equal Telemetry-Ranked Peers & Organic Timeouts
* Good, because it minimizes orchestrator load, gives OpenCode and NVIDIA NIM equal empirical footing, and captures honest organic model behavior.
* Bad, because asynchronous task monitoring and per-worker concurrency bounds must track genuinely slow upstream calls cleanly.
