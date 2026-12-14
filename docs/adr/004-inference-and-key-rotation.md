---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - inference
  - key-first-routing
  - cooldowns
  - telemetry
---

# 004. Live Model Catalog Sync, Key-First Service Pool & Automated Failover

## Context and Problem Statement

Automated workers invoke zero-cost CLI and remote inference endpoints whose active rosters rotate frequently and whose individual API credentials experience independent rate limits, deprecations, and transient failures. Pinning static model lists or treating multiple keys for the same vendor as a single indistinguishable provider stalls execution and obscures per-account health. ExoFlow requires live capability synchronization paired with key-first service tracking and automated cross-key, cross-provider failover.

## Decision Drivers

* Restrict default automated worker execution to active zero-cost generative chat tiers while filtering out non-conversational endpoints (embeddings, guardrails, detectors).
* Track each configured credential as a distinct **Service Credential Account** first—retaining shared vendor adapter behavior while isolating account quotas, rate limits, labels, and telemetry per key—and treat the upstream vendor protocol secondarily.
* Intersect live adapter probes with the authoritative **Model Capability Registry** inside isolated runtime configs so deprecations and new releases surface automatically.
* Rotate seamlessly across healthy keys and alternate adapters on quota exhaustion, auth failure, or upstream deprecation while persisting full telemetry in the **Durable Workflow Engine**.
* Allow developers in Local Execution mode to apply personal profile keys while hosted workflows default to server-configured keys.

## Considered Options

* **Option 1: Static model allowlist + shared provider-level pooling** — Hardcode fixed model rosters and track health only by vendor name without per-key service isolation.
* **Option 2: Live Capability Catalog + Key-First Pool & Empirical Telemetry Failover** — Synchronize active zero-cost chat models per **Service Credential Account**, track health and cooldowns by key-model tuple, and select candidates dynamically by empirical telemetry.

## Decision Outcome

Chosen option: **Option 2 (Live Capability Catalog + Key-First Pool & Empirical Telemetry Failover)**.

### Architectural Design

1. **Dynamic Per-Key Catalog Synchronization**:
   * Each active **Service Credential Account** probes its **Model Execution Adapter** inside an isolated configuration environment and intersects results against the **Model Capability Registry** for zero-cost, non-deprecated conversational endpoints.
   * Non-chat utility endpoints are filtered out automatically, and spawned worker environments receive explicit configuration and tool-server bindings.
   * Cached catalogs invalidate automatically whenever the resolved credential pool fingerprint changes so newly added or rotated keys appear immediately.
2. **Optional Lazy-Loaded System-1 Decision Tier**:
   * High-frequency binary, choice, or rubric triage gates that do not require generative reasoning may invoke an optional CPU-resident **System-1 Decision Classifier** configured with lazy loading and idle eviction.
3. **Key-First Health State, Rotation Matrix & Automated Mitigation**:
   * **Key-First Pool Indexing**: Credential collectors discover server-managed and user-profile credentials using stable non-secret key identities rather than volatile array offsets.
   * **Automated Failure Handling**:
     * *Missing or Deprecated Endpoint*: Marks the specific `(key, model)` entry inactive and refreshes the live catalog.
     * *Rate-Limit or Quota Exhaustion*: Places the affected `(key, model)` entry into a timed cooldown and advances immediately to alternate **Service Credential Accounts** or healthy models.
     * *Authentication Failure*: Cools down the failing credential key across models and alerts operators without logging secrets.
     * *Upstream Execution Failures*: Omits artificial client cutoffs (`ADR-010`), applies brief backoff cooldowns on upstream errors, and updates empirical rankings.
   * **Telemetry-Ranked Selection**: Healthy `(key, model)` pairs rank dynamically by success rate, observed latency, capability tier, tool-calling suitability, and cooldown state.

### Consequences

* Good, because independent **Service Credential Accounts** backed by the same or different vendors multiply available rate-limit headroom and keep routing resilient as rosters shift.
* Bad, because failing over mid-workflow across disparate models can alter reasoning characteristics unless candidates are capability-matched.

### Approval Notes

* **Approved (2026-12-12):** Owner authorized live per-key catalog sync, multi-key rotation, cooldown mitigation, and durable telemetry.

### Confirmation

* Verified by live key-scoped catalog sync surfacing active zero-cost conversational models across all active credentials, empirical telemetry updates, and automatic failover across accounts on simulated rate limits.

## Pros and Cons of the Options

### Option 1: Static model allowlist + shared provider-level pooling
* Good, because configuration requires no background discovery.
* Bad, because free-tier roster churn and single-account rate limits halt running workers immediately.

### Option 2: Live Capability Catalog + Key-First Pool & Empirical Telemetry Failover
* Good, because automated catalog sync and per-key failover keep orchestration resilient across rotating free tiers.
* Bad, because capability filtering must guard fallback order across heterogeneous adapters.
