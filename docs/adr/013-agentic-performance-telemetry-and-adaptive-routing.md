---
status: "accepted"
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

Binary request pass counts and raw average durations hide critical agentic failure modes—including excessive token consumption, stalled tool-call loops, delayed first-token response, and silent quality failures where a call returns cleanly yet produces invalid edits or fails verification. Static routing also cannot adapt as zero-cost models evolve across distinct task categories. ExoFlow needs fine-grained, open-standard agentic telemetry coupled with closed-loop adaptive orchestration across all configured **Service Credential Accounts**.

## Decision Drivers

* Measure granular agentic execution telemetry—first-token latency, total completion duration, reasoning and tool-loop overhead, token breakdowns, and finish reasons—without imposing synthetic client timeouts (`ADR-010`).
* Distinguish transport or quota errors from silent functional, formatting, and verification regressions through asynchronous post-execution outcome attribution.
* Dynamically adapt model and **Service Credential Account** selection per task category, required modality, and context scale while naturally evaluating newly synced or under-sampled models without artificial exclusion gates.
* Persist trace metrics across both the **Primary Relational Store** and **Embedded Local Store** while preserving key-first credential isolation (`ADR-004`).

## Considered Options

* **Option 1: Coarse aggregate counters with static telemetry ordering** — Score models solely by cumulative request pass rate and raw mean duration.
* **Option 2: OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Attribution & Adaptive Contextual Routing** — Instrument nested agent, model, and tool spans; correlate delayed verification and operator outcomes; and route dispatches via a Filter–Scorer–Picker contextual bandit pipeline.

## Decision Outcome

Chosen option: **Option 2 (OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Attribution & Adaptive Contextual Routing)**.

### Architectural Design

1. **Hierarchical OpenTelemetry GenAI Trace Model**:
   * Record each delegated dispatch as a hierarchical span structure following OpenTelemetry generative AI semantic conventions (parent agent task span, child model inference spans, and child tool or browser verification spans).
   * Capture task category, required modalities, time-to-first-token, total duration, input/output/reasoning/cached token counts, tool-loop steps, finish reason, and key-first **Service Credential Account** identity.
2. **Normalized Failure & Quality Taxonomy**:
   * Classify every recorded attempt into clear operational dimensions: success, transport fault, upstream rate limit or quota exhaustion, credential auth failure, truncation or structural invalidity, repetitive loop stall, and verifier rejection.
   * Persist span attributes and normalized outcomes inside the **Telemetry & Span Store** managed by the **Durable Workflow Engine**.
3. **Asynchronous Closed-Loop Outcome Attribution**:
   * Link initial execution traces via correlation identifiers to downstream quality signals, including compiler/lint verification, clean-checkout verifier outcomes, cross-account audit deltas, and subsequent operator edits or reverts.
   * Compute composite reward scores reflecting verified functional quality, reliability, latency efficiency, and token economy per task category.
4. **Contextual Filter–Scorer–Picker Routing Pipeline**:
   * **Filter Stage**: Retain candidates supporting required modalities, structured output when needed, context window fit, enabled **Service Credential Accounts**, and non-cooling health (`ADR-004`, `ADR-010-001`).
   * **Scorer Stage**: Rank surviving `(account, model)` candidates using **Adaptive Contextual Scoring** (contextual multi-armed bandits conditioned on task category and payload context paired with rolling decayed pairwise preference weights) so recent verified quality outweighs stale history.
   * **Picker Stage**: Dispatch the highest-scoring candidate while letting uncertainty terms naturally trial newly synced or under-sampled models without artificial confidence lockouts or restricted rollout gates.
5. **Multi-Account Cross-Audit Feedback**:
   * Verification and auditing tasks executed redundantly across multiple models and independent **Service Credential Accounts** feed comparative disagreement and defect-detection deltas back into contextual scoring.

### Consequences

* Good, because routing automatically adapts to silent quality regressions, latency shifts, and newly synced zero-cost models per task category while exposing root causes across token, tool, and verifier spans.
* Good, because eliminating arbitrary threshold lockouts lets newly released capable models enter real evaluation immediately alongside proven peers.
* Neutral, because asynchronous verification correlation adds background join logic between completed dispatches and downstream test or audit verdicts inside telemetry analytics views.

### Approval Notes

* **Approved (2026-12-14):** Owner approved OpenTelemetry-aligned trace spans, failure taxonomy classification, asynchronous outcome attribution, and adaptive contextual bandit routing free of unsolicited constraints or threshold lockouts.

### Confirmation

* Verified by inspecting persisted span attributes (first-token latency, token breakdowns, finish reasons, taxonomy classification), recorded correlation outcome attributions, contextual bandit ranking behavior across task categories, and updated **Workbench Application** telemetry visibility without synthetic client timeouts.

## Pros and Cons of the Options

### Option 1: Coarse aggregate counters with static telemetry ordering
* Good, because simple pass/fail counters require minimal schema design.
* Bad, because fast-failing or silently inaccurate models outrank capable alternatives while newly synced models starve without adaptive sampling.

### Option 2: OpenTelemetry-Aligned Hierarchical Spans, Asynchronous Outcome Attribution & Adaptive Contextual Routing
* Good, because open semantic conventions unify span instrumentation, delayed verification closes the quality feedback loop, and contextual bandits adapt continuously per task category.
* Neutral, because preference decay weighting and async outcome updates require clear surfacing inside model telemetry analytics.
