---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - opencode
  - nvidia-nim
  - key-rotation
  - free-models
  - telemetry
---

# 004. OpenCode v2.* Free Models, NVIDIA NIM & Automated Key/Model Fallback

## Context and Problem Statement

ExoDroid workers run AI coding and orchestration workflows using `opencode` v2.* CLI and NVIDIA's always-free NIM endpoints. Because OpenCode's roster of free models changes frequently and individual API keys can fail, throttle, or hit rate limits mid-workflow, ExoFlow must dynamically track live available free models and automate key and model failover without stalling droid execution.

## Decision Drivers

* Restrict OpenCode usage strictly to OpenCode's **zero-cost active** model tier and maintain a live catalog **per API key** (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, ..., plus Developer Profile keys) so per-account model access, deprecations, and rate limits are tracked accurately.
* Support **NVIDIA NIM always-free chat models** via `NVIDIA_API_KEY` pools alongside OpenCode keys while filtering out embedding, safety-guard, and non-chat endpoints.
* Combine the best patterns from `adamosophy/Excalidraw-rs` (`models.dev/api.json` zero-cost intersection, isolated `XDG_CONFIG_HOME` probe, unprefixed `opencode.jsonc` whitelist sync, `L`/`M`/`S` capability tiers) and `exonomyapp/exonovel` (`provider_models` Postgres registry, non-chat NVIDIA filtering, `404`/`410` auto-deprecation, `429` cooldown windows).
* Automate multi-key and cross-provider failover: when rate limits (`429`), auth errors (`401`/`403`), or timeouts hit one key/model, rotate seamlessly across remaining independent key slots (e.g., `OPENCODE_API_KEY` -> `OPENCODE_API_KEY_2`) and across active OpenCode and NVIDIA NIM models without stalling droids.
* Allow developers in Local Execution mode to supply their own personal keys in their User Profile while Instance Execution defaults to keys configured on `exoflow.exosystems.net`.
* Record every model selection, error, cooldown, latency, and failover event durably in DBOS telemetry so degraded models are mitigated automatically rather than forgotten.

## Considered Options

* **Option 1: Static model allowlist + single API key per provider** — Pin fixed model IDs in source code and fail the workflow immediately on key errors.
* **Option 2: Live Per-Key Catalog Sync + Multi-Key `(provider, key_slot, model_id)` Pool & Cross-Model Fallback** — Continuously intersect `opencode models` + `models.dev/api.json` + NVIDIA `/v1/models` per key slot, maintain active/cooldown state in PostgreSQL/DBOS, and rotate across independent keys and providers automatically.

## Decision Outcome

Chosen option: **Option 2 (Live Per-Key Catalog Sync + Multi-Key `(provider, key_slot, model_id)` Pool & Cross-Model Fallback)**, because free model rosters rotate continuously, independent account keys multiply rate-limit headroom, and durable failure telemetry prevents repeated timeouts on degraded endpoints.

### Architectural Design

1. **Dynamic Per-Key Catalog Discovery (`Excalidraw-rs` + `exonovel` Synthesis)**:
   * **OpenCode Per-Key Probe**: For each configured OpenCode key slot (`OPENCODE_API_KEY`, numbered overflow keys, plus optional User Profile keys), ExoFlow probes `opencode models` inside an isolated temporary `XDG_CONFIG_HOME` directory so static whitelists never hide newly released zero-cost models.
   * **Zero-Cost Authoritative Intersection**: Discovered OpenCode models intersect live with `models.dev/api.json` (`cost.input === 0 && cost.output === 0 && status !== 'deprecated'`), ensuring valid zero-cost models without a `-free` naming suffix are retained automatically alongside `-free` models while unprefixed IDs sync cleanly into runtime `opencode` whitelists.
   * **NVIDIA NIM Chat Filtering**: Queries NVIDIA NIM's live `/v1/models` endpoint per configured `NVIDIA_API_KEY` slot and filters out non-conversational utility endpoints (embeddings, safety/content guardrails, translation, and detection models) via pattern rules.
   * **Explicit Config & MCP Propagation**: Every spawned CLI process inherits explicit `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, and `OPENCODE_CONFIG` paths so attached MCP servers stay consistently available.
2. **Optional Lazy-Loaded System-1 Decision Tier**:
   * High-frequency binary, choice, or rubric triage gates that do not require generative LLMs may invoke an optional CPU-resident lightweight classification MCP server configured with lazy startup and idle unloading to respect tight host RAM limits (`ADR-007`).
3. **Per-Key `(provider, key_slot, model_id)` Health State, Rotation Matrix & Cooldowns**:
   * **Multi-Account Key Collector**: Automatically discovers primary and numbered environment keys per provider plus encrypted User Profile keys, assigning opaque non-secret slot identifiers and short SHA-256 fingerprints.
   * **Database Registry (`provider_key_models`)**: Extends `exonovel`'s model registry with `key_slot` (`PRIMARY KEY (provider, key_slot, model_id)`), tracking cost tier, context/output limits, tool-call and modality flags (`ADR-010-001`), active state, cooldown timestamps, deprecation state, failure counts, and empirical latency metrics.
   * **Automated Failure Mitigation**:
     * **`404` / `410` / Missing Model**: Marks `(provider, key_slot, model_id)` deprecated (`is_active = FALSE`) and refreshes the live catalog.
     * **`429` / Rate-Limit / Quota**: Places that `(provider, key_slot, model_id)` on a timed cooldown and advances immediately across alternate key slots or healthy models.
     * **`401` / `403` Auth Error**: Marks `(provider, key_slot, '*')` cooled down and surfaces an alert event without logging secret values.
     * **Upstream Execution & `5xx` Latency**: Omits synthetic client kill timers (`ADR-010`) so true execution latency is captured; genuine failures trigger short backoff cooldowns and update empirical latency rankings.
   * **Telemetry-Ranked Provider & Model Selection**: OpenCode, NVIDIA NIM, and additional keyed providers rank dynamically by observed success rate, average latency, capability match (`L` / `M` / `S` tiers), and active cooldown state—falling back to soonest-to-expire slots only when every healthy candidate is simultaneously cooling.
4. **Durable Failure & Orchestration Telemetry (`ADR-008`, `ADR-009`, `ADR-010`)**:
   * Every attempt persists `provider`, opaque `key_slot`, `model`, `duration_ms`, exit status, failure classification, cooldown applied, and final outcome into telemetry (`GET /internal/opencode/telemetry` in the runtime bridge, Neon `provider_key_models` + DBOS in production).

### Consequences

* Good, because independent multi-account OpenCode keys and NVIDIA NIM keys share load via empirical telemetry rankings, multiplying rate-limit headroom.
* Good, because decoupling volatile model rosters and synthetic client timers from static governance keeps ADR docs stable and latency telemetry accurate over time.
* Bad, because switching models mid-task across keys or providers can shift reasoning style or context limits if capabilities diverge, requiring capability-matched candidate filtering.

### Approval Notes

* **Approved (2026-12-12):** Authorized per-key live catalog syncing, multi-key rotation, cooldown mitigation, and telemetry tracking.

### Confirmation

* Verified by live per-key catalog discovery reporting active zero-cost OpenCode models (`models.dev/api.json` intersected) and filtered NVIDIA NIM chat models, telemetry-ranked routing in `/internal/opencode/telemetry`, and cross-key/cross-provider execution without exposing credentials.

## Pros and Cons of the Options

### Option 1: Static model allowlist + single API key per provider
* Good, because configuration is trivial.
* Bad, because OpenCode free-model rotations and single-key rate limits break running droids immediately.

### Option 2: Live Catalog Sync + Automated Key Pool & Cross-Model Fallback
* Good, because catalog updates and automated failover keep multi-droid orchestration continuous at zero inference cost.
* Bad, because model capability ordering must be maintained so fallbacks respect tool-calling and context requirements.
