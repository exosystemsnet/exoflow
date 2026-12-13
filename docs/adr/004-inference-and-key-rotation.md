---
status: "proposed"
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

* Restrict OpenCode usage strictly to OpenCode's **free** model tier and keep the catalog updated automatically via `opencode models`.
* Support **NVIDIA NIM always-free models** via `NVIDIA_API_KEY` pools alongside OpenCode keys.
* Automate failover: when a key does not respond or fails, pull the next key from the pool and, if the current model is unavailable under that key, switch seamlessly to an available model on the new key.
* Allow developers in Local Execution mode to supply their own personal keys in their User Profile while Instance Execution defaults to keys configured on `exoflow.exosystems.net`.
* Record every model selection, failover event, latency, and token/cost metric in DBOS telemetry to inform future orchestration decisions.

## Considered Options

* **Option 1: Static model allowlist + single API key per provider** — Pin fixed model IDs in source code and fail the workflow immediately on key errors.
* **Option 2: Live Catalog Sync + Automated Key Pool & Cross-Model Fallback** — Refresh free catalogs dynamically from `opencode models` and NVIDIA `/v1/models`, route via prioritized key/model pools, and log every routing attempt in DBOS.

## Decision Outcome

Chosen option: **Option 2 (Live Catalog Sync + Automated Key Pool & Cross-Model Fallback)**, because free model catalogs rotate continuously and automated multi-key/multi-model failover keeps simultaneous droid workflows resilient.

### Architectural Design

1. **Dynamic Model Catalog Discovery & Deprecation Filtering**:
   * ExoFlow polls `opencode models` (filtering strictly for active `opencode/*free*` entries), cross-checks against `models.dev/api.json` (`cost.input === 0 && cost.output === 0 && status !== 'deprecated'`), and queries NVIDIA NIM (`https://integrate.api.nvidia.com/v1/models`), storing active availability and capability tags (reasoning, tool calling, context window) in PostgreSQL.
   * Deprecated or removed models are automatically deactivated from dispatch rotation without manual code edits.
   * Every spawned `opencode` process explicitly inherits `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, and `OPENCODE_CONFIG` so attached MCP servers (`LadybugDB`, `codebase-memory-mcp`, `decision-model`) remain consistently available.
2. **Optional Lazy-Loaded System-1 Decision Tier (`Julia-1-ONNX`)**:
   * For high-frequency binary, multi-choice, or rubric classification gates (e.g., ADR triage, escalation routing) that do not require generative LLMs, ExoFlow optionally hosts `SupersonicLabs/Julia-1-ONNX` (`144.3M` params, `onnxruntime` CPU MCP server) with `DECISION_LAZY_LOAD=1` and `DECISION_IDLE_UNLOAD_SEC=300` (~35 MB idle RSS on the `2 GB` host).
3. **Key Pool & Automatic Failover Automation**:
   * **Instance Pool**: Keys provisioned on `exoflow.exosystems.net` (`OPENCODE_API_KEY`, `NVIDIA_API_KEY`, supporting multiple keys per provider) power default instance-executed droids.
   * **Developer Profile Keys**: Users store optional personal OpenCode/NVIDIA keys (encrypted at rest) in their ExoFlow Profile for Local Execution or personal quota isolation.
   * **Rotation Algorithm**: On HTTP 401/403/429/5xx, timeout, or provider error from the active key:
     1. Mark the key temporarily cooled down with failure reason in DBOS telemetry.
     2. Select the next healthy key from the pool for that provider.
     3. Verify whether the target model is supported by the new key; if not (or if all keys for that provider are exhausted), automatically fall back to the highest-ranked available model on the next healthy key/provider (e.g., rotating between OpenCode free models and NVIDIA NIM always-free models).
4. **Telemetry & Orchestration Feedback**:
   * Every dispatch records `provider`, `model`, `key_slot` (never the secret value), `attempt_index`, `latency_ms`, `tokens`, `fallback_reason`, and `outcome` into DBOS so both the UI and future orchestration routing avoid degraded models.

### Consequences

* Good, because droids keep running across OpenCode free-model churn and transient API key throttling without human intervention.
* Good, because telemetry exposes which free models and keys perform reliably across tasks.
* Bad, because switching models mid-task can alter reasoning style or context limits if the fallback model has a smaller window, requiring fallback ordering by capability tier.

### Confirmation

* Verified by unit/integration tests simulating a failing/rate-limited primary key and confirming automatic rotation to a secondary key and fallback model, plus live `opencode v2.5.1` (`opencode/hy4-flash-free`) and NVIDIA NIM (`nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`) execution records in DBOS.

## Pros and Cons of the Options

### Option 1: Static model allowlist + single API key per provider
* Good, because configuration is trivial.
* Bad, because OpenCode free-model rotations and single-key rate limits break running droids immediately.

### Option 2: Live Catalog Sync + Automated Key Pool & Cross-Model Fallback
* Good, because catalog updates and automated failover keep multi-droid orchestration continuous at zero inference cost.
* Bad, because model capability ordering must be maintained so fallbacks respect tool-calling and context requirements.
