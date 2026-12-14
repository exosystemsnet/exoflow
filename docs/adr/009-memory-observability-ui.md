---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - observability
  - memory-ui
  - graph-health
  - telemetry
  - leptos
---

# 009. Memory Observability, Graph Health & Development-Flow Telemetry UI

## Context and Problem Statement

Operators governing concurrent development workflows need visibility into whether memory subsystems are actively accelerating execution or introducing index staleness, memory pressure, or failed retries. Simple binary service lights do not diagnose stale structural indexes, missing spec-to-code coverage, memory store sync lag, or capability lease exposure. ExoFlow needs unified observability views connecting memory system health directly to verified engineering outcomes.

## Decision Drivers

* Connect **Knowledge Graph Service**, **Codebase Structural Index**, P2P sync, **Durable Workflow Engine**, and **System-1 Decision Classifier** health directly to flow outcomes.
* Surface interactive architecture DAGs, spec-to-code coverage bars, `EndoNous` vs. `ExoNous` read/write routing, capability lease controls, and LRU handle pressure within host memory limits.
* Track key-first model latency, success rates, cooldowns, context compression ROI, and first-pass verification win rates.
* Persist operator dashboard preferences cleanly per identity without pre-auth UI flash (`ADR-006`).

## Considered Options

* **Option 1: Binary health strip + raw log table** — Display only process up/down indicators and plain text logs.
* **Option 2: Interactive Memory & Flow Telemetry Workspace** — Pair a compact live health strip with Spec-to-Code maps, capability lease inspection, workload LRU telemetry, flow-impact metrics, and key-first model telemetry leaderboards.

## Decision Outcome

Chosen option: **Option 2 (Interactive Memory & Flow Telemetry Workspace)**.

### Architectural Design

1. **Global Memory & Sync Status Strip**:
   * Compact real-time status bar displaying active memory read/write targets (`EndoNous` vs. `ExoNous`), P2P sync parity and active capability lease count, graph handle saturation vs. LRU ceiling, structural index freshness against current HEAD, and active workflow depth.
2. **Spec-to-Code & Architecture Governance Map**:
   * Interactive module dependency graph colored by lifecycle (`Planned`, `Written`, `Verified`) showing ADR governance and guardrail relationships.
   * Dual coverage bars comparing approved ADR specifications against indexed codebase symbols, plus node/edge distribution summaries.
3. **Memory Store & Capability Lease Inspector**:
   * Displays sync timestamps, local replica footprint, blind-index token counts, and an interactive table of active ephemeral capability leases with instant **Revoke Lease** controls (`ADR-002`, `ADR-003`).
4. **Workload Health, Host RAM & Context ROI Metrics**:
   * Per-service rows track live activity, lookup latency percentiles, LRU handle occupancy, and host cgroup memory headroom (`ADR-007`).
   * Flow-impact indicators surface context compression ratio, memory-assisted vs. cold first-pass verifier win rate, System-1 classifier offload ratio, and index lag with one-click re-index triggers.
5. **Key-First Model Telemetry Leaderboard**:
   * Ranks **Service Credential Accounts** and their available models by empirical success rate, latency percentiles, and active cooldown countdowns (`ADR-004`, `ADR-010`).

### Consequences

* Good, because operators identify stale indexes, host memory pressure, spec-to-code gaps, and degraded model credentials before scheduling parallel runs.
* Bad, because computing index staleness diffs and latency percentiles adds lightweight aggregation overhead over telemetry storage.

### Confirmation

* Verified by clean UI compilation, real-time SSE telemetry updates, staleness detection upon repository advances, live capability lease revocation, and persisted layout preferences across reloads.

## Pros and Cons of the Options

### Option 1: Binary health strip + raw log table
* Good, because minimal UI state is needed.
* Bad, because up/down lights conceal stale indexes, lease risks, LRU saturation, and actual impact on verification success.

### Option 2: Interactive Memory & Flow Telemetry Workspace
* Good, because spec coverage, memory leasing, host resource pressure, and key-first model impact unite in one operator view.
* Bad, because telemetry aggregation schemas must remain synchronized across frontend, workflow worker, and external memory services.
