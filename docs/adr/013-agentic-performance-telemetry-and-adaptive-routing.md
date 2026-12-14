---
status: "proposed"
date: 2026-12-14
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - telemetry
  - opentelemetry
  - contextual-bandits
  - model-routing
  - evaluation
  - observability
---

# 013. Agentic Performance Telemetry, Outcome Attribution & Adaptive Orchestration Routing

## Context and Problem Statement

Binary success/failure counts and coarse mean latency fail to capture agentic failure modes—such as excessive token burn, stalled reasoning or tool-call loops, delayed time-to-first-token, and silent functional failures where an endpoint returns cleanly yet produces invalid edits or fails verification. Simultaneously, static routing heuristics cannot adapt as zero-cost model capabilities evolve across task categories. ExoFlow requires fine-grained, open-standard agentic telemetry coupled with closed-loop adaptive orchestration across all configured **Service Credential Accounts**.

## Decision Drivers

* Measure end-to-end agentic execution granularity—separating prompt ingestion, first-token latency, reasoning overhead, tool loops, and final verification outcome—without synthetic client timeouts (`ADR-010`).
* Distinguish transport/quota faults from silent functional, schema, and regression failures via asynchronous post-execution outcome attribution.
* Dynamically learn which model and **Service Credential Account** pairs perform best per task category, modality, and context scale while dedicating bounded exploration to newly synced tiers.
* Keep telemetry storage vendor-neutral across both the **Primary Relational Store** and **Embedded Local Store** while maintaining key-first credential isolation (`ADR-004`).

## Considered Options

* **Option 1: Coarse aggregate counters with static telemetry ordering** — Continue scoring models solely by cumulative request pass rate and raw average wall-clock duration.
* **Option 2: OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Scoring & Contextual Bandit Routing** — Instrument nested agent/model/tool spans, attach delayed verifier and operator outcome feedback, and route requests via a Filter–Scorer–Picker contextual bandit and pairwise preference pipeline.

## Decision Outcome

Chosen option: **Option 2 (OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Scoring & Contextual Bandit Routing)**.

### Architectural Design

1. **Hierarchical OpenTelemetry GenAI Trace Model**:
   * Represent every delegated dispatch as a hierarchical span tree aligned with OpenTelemetry generative AI semantic conventions (parent agent task span, child model inference spans, child tool or browser verification spans).
   * Capture **task category**, required modalities, prompt complexity tier, time-to-first-token, total completion duration, token breakdowns (input, output, reasoning, cached), finish/stop reason, and key-first **Service Credential Account** attribution.
2. **Normalized Failure & Functional Quality Taxonomy**:
   * Classify every recorded outcome beyond binary pass/fail into distinct dimensions: transport/connection errors, upstream rate limits or quota exhaustion, credential auth errors, output truncation or schema violations, stalled repetitive loops, and independent verifier/audit rejections.
   * Store raw span attributes and normalized outcome metrics inside the **Telemetry & Span Store** managed by the **Durable Workflow Engine** so query presets and analytics surface silent regressions clearly.
3. **Asynchronous Closed-Loop Outcome Attribution**:
   * Pair initial inference traces with delayed downstream quality signals via correlation identifiers, incorporating compiler/lint checks, clean-checkout verifier verdicts, cross-model peer audit disagreement deltas, and subsequent operator edits or reverts.
   * Compute composite reward scores balancing task pass rate, verification fidelity, latency SLA conformance, and token efficiency per task category.
4. **Contextual Filter–Scorer–Picker Routing Pipeline**:
   * **Filter Stage**: Exclude candidates lacking required modalities, structured-output guarantees, sufficient context headroom, enabled **Service Credential Accounts**, or healthy non-cooling status (`ADR-004`, `ADR-010-001`).
   * **Scorer Stage**: Evaluate surviving `(account, model)` candidates using **Adaptive Contextual Scoring** (contextual multi-armed bandits such as Upper Confidence Bound or Thompson Sampling combined with rolling pairwise preference scoring over exponentially decayed recent windows) so stale benchmarks never lock out newer models.
   * **Picker Stage**: Select the top-scoring candidate for exploitation lanes while reserving a bounded exploration budget for newly released or under-sampled zero-cost models in **Model Capability Registry** updates.
5. **High-Assurance Multi-Account Audit Guardrail**:
   * Critical governance and verification dispatches remain eligible for redundant cross-account evaluation across distinct models and independent **Service Credential Accounts**, feeding comparative audit deltas directly back into the bandit reward store.

### Consequences

* Good, because orchestration routing continuously adapts to silent quality regressions, latency shifts, and newly synced zero-cost models per task category while surfacing root causes across token, tool, and verifier spans.
* Bad, because bounded exploration sends a small controlled fraction of non-critical dispatches to newly discovered or uncertain candidates, requiring explicit guardrail isolation away from release gates until minimum confidence thresholds are met.

### Confirmation

* Verified upon owner approval by checking hierarchical span capture (TTFT, token breakdown, taxonomy classification), correlated downstream verification rewards, contextual bandit score updates across simulated category shifts, and clean **Workbench Application** telemetry visibility free of synthetic client timeouts.

## Pros and Cons of the Options

### Option 1: Coarse aggregate counters with static telemetry ordering
* Good, because minimal metrics collection requires no span correlation or contextual scoring.
* Bad, because fast-failing or silently broken models rank high on speed while newly released capable models starve without exploration.

### Option 2: OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Scoring & Contextual Bandit Routing
* Good, because OpenTelemetry conventions standardize instrumentation, asynchronous verification closes the quality loop, and contextual bandits continuously align task categories to the strongest available credentials.
* Bad, because delayed outcome attribution and decay tuning add scoring complexity that requires transparent visibility inside model telemetry views.
