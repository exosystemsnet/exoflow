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

1. **Best-of-Breed Per-Key Live Catalog Discovery (`Excalidraw-rs` + `exonovel` Synthesis)**:
   * **OpenCode Per-Key Probe (`Excalidraw-rs` pattern + per-key isolation)**: For each configured OpenCode key slot (`opencode_1` -> `OPENCODE_API_KEY`, `opencode_2` -> `OPENCODE_API_KEY_2`, plus Profile keys), ExoFlow probes `opencode models` inside an isolated empty `XDG_CONFIG_HOME` (`/tmp/oc-live-probe-<slot>`) so hardcoded whitelists never mask newly released free models.
   * **Zero-Cost Authoritative Intersection**: Results intersect with live `https://models.dev/api.json` (`cost.input === 0 && cost.output === 0 && status !== 'deprecated'`), ensuring valid zero-cost models without `-free` in their slug (such as `opencode/big-pickle`) are retained alongside `opencode/deepseek-v4.1-flash-free`, `opencode/nemotron-3.5-lightning-free`, `opencode/hy4-flash-free`, `opencode/mimo-v2.6-flash-free`, etc., while unprefixed model IDs stay synced in runtime `opencode.jsonc` (`whitelist`).
   * **NVIDIA NIM Chat Filtering (`exonovel` pattern)**: Queries `https://integrate.api.nvidia.com/v1/models` per NVIDIA key slot and filters out non-chat/embedding/guardrail/video-detector endpoints (`embed-*`, `nvclip`, `safety-guard`, `content-safety`, `topic-control`, `gliner2-pii`, `synthetic-video-detector`, `riva-translate`), ranking conversational reasoning models (`nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nemotron-3.5-super-vl-120b-a12b`, `moonshotai/kimi-k3.1-pro`, `mistralai/mistral-large-4-1t-a52b`, `minimaxai/minimax-m3.1-flash`, `z-ai/glm-5.3-flash`).
   * **Explicit Config Propagation**: Every spawned `opencode` process explicitly inherits `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, and `OPENCODE_CONFIG` so attached MCP servers (`LadybugDB`, `codebase-memory-mcp`, `decision-model`) remain consistently available.
2. **Optional Lazy-Loaded System-1 Decision Tier (`Julia-1-ONNX`)**:
   * For high-frequency binary, multi-choice, or rubric classification gates (e.g., ADR triage, escalation routing) that do not require generative LLMs, ExoFlow optionally hosts `SupersonicLabs/Julia-1-ONNX` (`144.3M` params, `onnxruntime` CPU MCP server) with `DECISION_LAZY_LOAD=1` and `DECISION_IDLE_UNLOAD_SEC=300` (~35 MB idle RSS on the `2 GB` host).
3. **Per-Key `(provider, key_slot, model_id)` Health State, Rotation Matrix & Cooldowns**:
   * **Multi-Account Key Collector**: Automatically discovers primary and numbered environment variables (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`..., `NVIDIA_API_KEY`, `NVIDIA_API_KEY_2`...) plus encrypted Profile keys, assigning non-secret slot identifiers (`opencode_1`, `opencode_2`, `nvidia_1`, ...) and SHA-256 fingerprints.
   * **Database Registry (`provider_key_models`)**: Extends `exonovel`'s `provider_models` schema with `key_slot` (`PRIMARY KEY (provider, key_slot, model_id)`), tracking `is_free`, `context_window`, `supports_tools`, `is_active`, `cooldown_until`, `deprecated_at`, `fail_count`, `avg_latency_ms`, and `last_verified_at`.
   * **Automatic Mitigation & Failover Order**:
     * **`404` / `410` / `model_not_found`**: Marks `(provider, key_slot, model_id)` deprecated (`deprecated_at = NOW()`, `is_active = FALSE`) and triggers live catalog refresh.
     * **`429` / Rate-Limit / Quota**: Applies timed cooldown (`cooldown_until`, default 5 minutes) to that `(provider, key_slot, model_id)` and immediately tries the next independent key slot (`opencode_2`) or equally ranked peer provider (`nvidia_1`) without hardcoding static bias for one provider over another.
     * **`401` / `403` Auth Error**: Marks `(provider, key_slot, '*')` cooled down (15 minutes) and escalates alert telemetry cleanly without exposing the secret.
     * **Organic Timeout / `5xx`**: Imposes **zero synthetic client timeouts** (`ADR-010`) so true model completion latencies or genuine upstream timeouts are measured organically; applies a short circuit-breaker cooldown (3 minutes) and adjusts telemetry latency scores dynamically.
   * **Equal Telemetry-Ranked Peer Selection (`L` / `M` / `S`)**: OpenCode, NVIDIA NIM, and future keyed providers participate on equal footing, scored continuously by empirical success rate, organic `p50`/`mean` latency, tool-calling capability, context window fit, and active cooldown state across healthy key slots (falling back gracefully to soonest-to-expire slots only if all candidates are simultaneously cooling).
4. **Durable Failure & Orchestration Telemetry (`ADR-008`, `ADR-009`, `ADR-010`)**:
   * Every single dispatch attempt records `provider`, `key_slot` (never the secret value), `model`, `attempt_index`, organic `duration_ms`, `exit_code`, `failure_kind`, `cooldown_applied`, and `outcome` into DBOS/telemetry (`GET /internal/opencode/telemetry` locally in the container bridge, Neon `provider_key_models` + DBOS in production).

### Consequences

* Good, because two+ independent OpenCode accounts (`OPENCODE_API_KEY` + `OPENCODE_API_KEY_2`) and NVIDIA NIM keys share load as equal telemetry-ranked peers, maximizing throughput and resilience.
* Good, because eliminating synthetic client timeouts captures true model latency and prevents false timeout classifications (`Hy4`, reasoning models, etc.).
* Bad, because switching models mid-task across keys or providers can alter reasoning style or context limits if the fallback model has a smaller window, requiring fallback ordering by capability tier.

### Confirmation

* Verified by live `GET /internal/opencode/models?refresh=1` reporting per-key catalogs for `opencode_1`, `opencode_2`, and NVIDIA chat models (`models.dev/api.json` intersected, non-chat NIM filtered), telemetry-ranked equal-peer routing with zero synthetic timeouts in `/internal/opencode/telemetry`, and successful dispatches across both OpenCode free models and NVIDIA NIM without exposing secret values.

## Pros and Cons of the Options

### Option 1: Static model allowlist + single API key per provider
* Good, because configuration is trivial.
* Bad, because OpenCode free-model rotations and single-key rate limits break running droids immediately.

### Option 2: Live Catalog Sync + Automated Key Pool & Cross-Model Fallback
* Good, because catalog updates and automated failover keep multi-droid orchestration continuous at zero inference cost.
* Bad, because model capability ordering must be maintained so fallbacks respect tool-calling and context requirements.
