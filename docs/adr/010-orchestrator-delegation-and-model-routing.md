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
  - model-routing
  - telemetry
  - unbounded-execution
---

# 010. Orchestrator Boundaries, Telemetry-Driven Routing & Unbounded Execution

## Context and Problem Statement

Executing bounded research, codebase mapping, verification, and implementation tasks inline inside the primary orchestrator consumes planning context rapidly, while synthetic client kill timers and static provider orderings distort latency benchmarks and sideline healthy accounts. ExoFlow requires clear separation between planning and worker execution, empirical telemetry-ranked routing across all active **Service Credential Accounts**, and unbounded execution until natural upstream completion or genuine failure.

## Decision Drivers

* Restrict the **Primary Orchestrator** to interactive alignment, architecture, ADR governance, planning, and cross-verification coordination—delegating bounded execution tasks to worker models.
* Track **Service Credential Accounts** first (each key as its own distinct service identity sharing vendor adapter compatibility) and rank candidates across all configured accounts solely by live telemetry.
* Eliminate artificial client-side execution timeouts so every run records genuine completion latency and outcomes.
* Maximize parallel throughput across independent accounts through continuous cooldown and performance recording.

## Considered Options

* **Option 1: Monolithic orchestrator execution + static routing + fixed client timers** — Execute tasks inline, hardcode provider preferences, and kill slow runs at fixed deadlines.
* **Option 2: Strict Orchestrator Separation + Multi-Category Delegation + Key-First Telemetry Routing & Unbounded Execution** — Offload bounded engineering tasks across telemetry-ranked worker models without synthetic timeouts.

## Decision Outcome

Chosen option: **Option 2 (Strict Orchestrator Separation + Multi-Category Delegation + Key-First Telemetry Routing & Unbounded Execution)**.

### Architectural Design

1. **Primary Orchestrator Responsibilities**:
   * Requirement alignment, trade-off analysis, architecture design, ADR authoring/gating, DAG planning, worker dispatch, output synthesis, and independent cross-agent verification coordination.
2. **Worker Delegation Categories**:
   * Covers upstream reconnaissance/research, codebase structural mapping, feature implementation, refactoring/parity, test and negative security suite authoring, independent clean-checkout verification, CI/build/runtime failure triage, documentation/schema drafting, telemetry/benchmark analysis, and release compatibility screening—extended by `ADR-010-001` for browser and multimodal tasks.
3. **Key-First, Telemetry-Driven Routing Pool**:
   * **Unified Account-First Pool**: Every active **Service Credential Account** competes within one unified routing pool, preserving shared adapter logic for accounts sharing a vendor while isolating per-key telemetry, rate limits, and service attribution (`ADR-004`).
   * **Empirical Scoring**: Selection ranks healthy `(key, model)` candidates dynamically by observed success rate, measured latency, cooldown status, capability tier, tool-calling support, and key headroom, while permitting explicit caller overrides.
4. **Unbounded Execution Policy**:
   * Runtime bridges and workers MUST NOT enforce synthetic client kill timers on model calls.
   * Calls run until natural upstream completion or genuine HTTP/process failure, persisting exact durations and outcomes to telemetry.

### Consequences

* Good, because the primary orchestrator preserves planning capacity while workloads automatically favor fast, reliable credential accounts with uncorrupted latency benchmarks.
* Bad, because naturally slow upstream reasoning calls occupy worker concurrency slots longer until settled, requiring asynchronous dispatch tracking and concurrency bounds.

### Approval Notes

* **Approved (2026-12-12):** Authorized strict orchestrator-to-worker delegation, telemetry-ranked routing, unbounded execution, and companion `ADR-010-001`.

### Confirmation

* Verified by confirming unbounded dispatch execution (`no synthetic timeout`), balanced telemetry-ranked ordering across active key accounts, and live duration/success-rate persistence.

## Pros and Cons of the Options

### Option 1: Monolithic orchestrator execution + static routing + fixed client timers
* Good, because inline execution avoids worker dispatch.
* Bad, because inline tasks exhaust planning context, static routing starves healthy accounts, and artificial timers corrupt benchmarks.

### Option 2: Strict Orchestrator Separation + Multi-Category Delegation + Key-First Telemetry Routing & Unbounded Execution
* Good, because planning stays lean, routing adapts empirically per credential account, and measurements reflect true model behavior.
* Bad, because long-running asynchronous calls require active dispatch tracking.
