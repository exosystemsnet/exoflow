---
status: "proposed"
date: 2026-12-14
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - adr-workbench
  - ui-density
  - sql-workbench
  - key-management
  - dbos-memory
  - cross-agent-review
---

# 011-001. Space-Efficient Single-Line UI, Editable Key Management, Mandatory Keyed Telemetry & DBOS Memory Protocol

## Context and Problem Statement

An independent cross-agent audit (`opencode/deepseek-v4.1-flash-free` and `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`) and direct UI inspection of the [ADR-011](../011-granular-adr-workbench-and-triggers.md) Workbench identified several operational and ergonomic defects:

1. Collapsed ADR clause rows wrap section metadata (`status`, `section`, `version`) onto a second stacked row despite abundant unused horizontal space beside each clause title, while short table transitions (`accepted -> accepted`) wrap vertically across three lines and raw identifiers (`010.confirmation`, `clause_approved`, `postgres`, `sqlite`) leak into UI headers and status lines.
2. SQL Workbench preset buttons lose active selection state after execution and display internal database engine branding instead of the active preset query name.
3. The Model Catalog repeats a redundant `Provider` column alongside model IDs and API key labels.
4. A 24-hour catalog cache file (`/tmp/exoflow-telemetry/catalog.json`) fails to invalidate when environment or managed key pools change—hiding configured keys (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`) behind stale snapshots—while anonymous unkeyed OpenCode execution (`opencode_anon`) bypasses per-account tracking and the API Keys table lacks inline editing controls.
5. Session context recovery (`/internal/session/context`) and structured turn-start/turn-end DBOS capture with model attribution (`Excalidraw-rs` Rule 26 pattern) are not yet wired into orchestrator workflows or paired with an independent cross-agent verification gate.

## Decision Drivers

* **Human-Oriented Space Efficiency**: Eliminate gratuitous multi-line wrapping in collapsed ADR clause cards and compact table columns (`Transition`, `Status`, timestamps) by utilizing full horizontal row width so users scan more records without unnecessary vertical scrolling.
* **Zero Internal Engine Branding or Raw Slugs**: Remove internal database engine names (`postgres`, `sqlite`) and raw `snake_case`/dotted mechanical identifiers from every UI status line, table cell, dropdown option, and exported summary.
* **SQL Workbench Clarity**: Keep the clicked preset query visually active until manually modified and display its human-friendly name to the left of the returned row count.
* **Mandatory Keyed Execution & Live Editable Key Pool**: Never execute OpenCode or any provider model without an active API key; automatically invalidate catalog caches whenever resolved key fingerprints change; expose inline **Edit** actions for key labels and managed key secrets; remove the redundant `Provider` column from Model Catalog.
* **Mandatory DBOS Memory Recovery, Detailed Turn Capture & Cross-Agent Verification**: Require pre-turn `/internal/session/context` retrieval, per-turn structured DBOS `session_events` persistence (including user prompts, corrections, rules, decisions, changed files, and model attribution), and independent model cross-review (`implementer != reviewer`).

## Considered Options

* **Option 1: Keep multi-line clause rows, stale TTL caching, and unattributed orchestration** — Leave existing Workbench layout, passive 24-hour file cache, anonymous key fallback, and manual turn logging in place.
* **Option 2: Enforce Single-Line Human-Oriented UI, Live Key-Fingerprinted Editable Pool, Mandatory Keyed Execution & Dual-Agent DBOS Memory Protocol** — Tighten layout density across clauses and tables, maintain active SQL preset selection cleanly, enforce live key-pool validation and inline editing without unkeyed fallbacks, and formalize DBOS memory recovery and cross-agent review attribution.

## Decision Outcome

Chosen option: **Option 2 (Enforce Single-Line Human-Oriented UI, Live Key-Fingerprinted Editable Pool, Mandatory Keyed Execution & Dual-Agent DBOS Memory Protocol)**, because it eliminates avoidable vertical scrolling, removes internal implementation leaks, ensures every model invocation tracks cleanly to an account key, and guarantees durable memory and independent review continuity.

### Architectural Design

1. **Human-Oriented Space-Efficient Layout (`public/workbench/`)**:
   * **Single-Line Collapsed ADR Clause Cards**: When collapsed, `.clause-top` arranges the clause title, inline metadata (`status · Section · vN` on the same horizontal row using available space), and right-aligned action buttons on one horizontal line (`flex-wrap: nowrap` on desktop) rather than stacking metadata beneath the heading.
   * **Single-Line Table Transitions & Humanized Trigger Cells**: `Clause Trigger Audit Trail` renders human-readable clause headings (`Confirmation`, `Consequences`, etc.) and trigger labels (`Clause Approved`, `Clause Edited`) with `white-space: nowrap` on `transition` and `status` cells so short status transitions never wrap across multiple rows.
   * **Zero Raw Identifiers & Zero Engine Branding**: Replace raw `type: architecture` kickers, raw lowercase/hyphenated timeline type tags (`doc-edit`, `chat-turn`, `opencode-run`), and `on postgres` / `on sqlite` SQL status strings and Markdown `**Engine:**` lines with clean domain terminology.
2. **SQL Workbench Selection & Model Catalog Cleanup (`public/workbench/index.html`, `public/workbench/app.js`, `public/workbench/styles.css`)**:
   * Clicking any SQL preset button applies `.is-active` styling to that preset button until the SQL textarea diverges manually, and renders `<Active Preset Title> · <N> row(s)` (or `Custom SQL Query · <N> row(s)`) in the status bar without any database engine label.
   * Remove the redundant `Provider` column from **Model Catalog & Capabilities**, displaying `Model`, `API Key`, `Modalities`, `Context Window`, `Runs`, `Success Rate`, and `Avg Latency`.
3. **Mandatory Keyed Pool, Cache Integrity & Editable API Keys (`server.js`, `scripts/dbos_worker.py`, `public/workbench/`)**:
   * **No Unkeyed Execution**: Remove `opencode_anon` (`NONE`) from both `listOpenCodeModels` and `dispatchOpenCodeRun`; if no enabled key exists for a provider, surface a configuration error rather than dispatching unkeyed traffic.
   * **Fingerprint-Checked Catalog Cache & Stable Env Key IDs**: Compute a deterministic pool fingerprint over all resolved environment and managed keys (`slot_id`, `fingerprint`, `enabled`) and re-probe live whenever the pool signature differs from cached metadata, ensuring configured secrets (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`) always appear immediately. Anchor stored key overrides and cooldowns on stable `envName`/`fingerprint` identities rather than positional array sequence.
   * **Inline Key Editing**: Add an **Edit** control on every row in the **API Keys** table (updating `slot_label` in `provider_key_slots` for both environment overrides and managed keys, and optionally rotating the encrypted secret for managed keys) and fix `set_provider_key_state` so label edits persist cleanly in DBOS.
4. **DBOS Memory Recovery, Detailed Turn Capture & Cross-Agent Attribution (`AGENTS.md`, `server.js`, `scripts/dbos_worker.py`)**:
   * **Turn-Start Memory Recovery (`GET /internal/session/context`)**: Expose read-only context hydration on `/internal/session/context` returning recent events, active decisions, operator corrections/rules, and unresolved open questions so every orchestrator session and post-compaction resume queries memory before planning or modifying files.
   * **Full-Detail Per-Turn Capture**: Record structured `chat-turn`, `discussion`, `decision`, and `opencode-run` records capturing `userPrompt`, `decisions`, `corrections`, `files_changed`, `implementingModel`, and `reviewingModel` into DBOS `session_events`.
   * **Independent Model Delegation & Cross-Review Gate**: Implement UI/backend changes via telemetry-ranked OpenCode and NVIDIA NIM worker models (`dispatchOpenCodeRun`), verify completed outputs with a distinct reviewer model (`implementer != verifier`), and display exact model attribution per completed task.

### Consequences

* Good, because collapsed ADR clauses, trigger audit rows, SQL results, and Model Catalog tables stay compact, scannable, and free of internal database or mechanical jargon.
* Good, because key-pool fingerprinting prevents stale container caches from hiding configured secrets (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`), and inline key editing keeps labels and rotated credentials maintainable in the Workbench.
* Good, because strict keyed execution and dual-model review attribution eliminate untracked anonymous calls and single-agent blind spots.
* Bad, because removing the unkeyed fallback means OpenCode inference will fail cleanly with an explicit missing-key error if all OpenCode API keys are removed or disabled.

### Confirmation

* Verified after approval by: (1) inspecting all 3 tabs in headless Chromium (`ADRs & Docs`, `Session Stream`, `Model Telemetry`) confirming single-line collapsed clause headers, single-line trigger transitions, `.is-active` SQL preset selection with engine-free status text, and zero `Provider` column in Model Catalog; (2) confirming all configured secrets (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`) render immediately in **API Keys** with working inline label/secret editing and zero anonymous fallback; (3) verifying `GET /internal/session/context` and structured `session_events` records; and (4) recording an independent post-implementation review run by a distinct peer model from the implementing model.

## Pros and Cons of the Options

### Option 1: Keep multi-line clause rows, stale TTL caching, and unattributed orchestration
* Good, because zero refactoring of existing handlers or stylesheets is required.
* Bad, because operators continue encountering wasted vertical space, raw engine/slug labels, hidden API keys behind stale caches, unattributed anonymous model runs, and unreviewed single-agent edits.

### Option 2: Enforce Single-Line Human-Oriented UI, Live Key-Fingerprinted Editable Pool, Mandatory Keyed Execution & Dual-Agent DBOS Memory Protocol
* Good, because UI density, label hygiene, key accuracy, memory continuity, and cross-agent verification all align cleanly under MADR 4 governance.
* Bad, because changing key-slot identity from positional index to fingerprint requires migrating any legacy cooldown/override entries seamlessly.
