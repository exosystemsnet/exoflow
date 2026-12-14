---
status: "accepted"
date: 2026-12-14
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - adr-workbench
  - ui-density
  - query-workbench
  - key-first-identity
  - context-recovery
  - cross-agent-review
---

# 011-001. Dense Single-Line UI, Key-First Editable Credentials & Context/Audit Governance

## Context and Problem Statement

Inspection of the [ADR-011](../011-granular-adr-workbench-and-triggers.md) Workbench and an independent peer review surfaced five structural usability and operational gaps:

1. Collapsed ADR clause rows stack status and version metadata onto a second vertical line despite wide unused horizontal space, while compact table columns wrap short transitions across multiple lines and leak raw mechanical identifiers and storage engine branding.
2. Diagnostic query preset controls lose active selection state after execution and surface internal storage engine labels instead of the selected preset name.
3. The Model Catalog duplicates a redundant vendor column instead of surfacing ExoFlow's key-first service model—tracking each **Service Credential Account** primarily by key identity and secondarily by upstream adapter—while stale snapshot caching masks newly configured keys, unkeyed anonymous execution bypasses key tracking, and credential rows lack inline editing.
4. Orchestrator sessions and post-compaction resumes require enforced turn-start context hydration, structured per-turn session capture, and independent cross-agent review gates where implementer and verifier models remain distinct.

## Decision Drivers

* Eliminate unnecessary vertical scrolling through dense single-line collapsed rows and non-wrapping compact table cells using full horizontal width.
* Remove all internal storage engine branding and raw mechanical identifiers or slugs from every UI surface and exported summary.
* Preserve active selection state on diagnostic query preset controls alongside the active preset title.
* Enforce **key-first, adapter-second** identity across credential management and model routing: eliminate anonymous unkeyed execution, invalidate cached catalogs whenever credential pool fingerprints change, and allow inline credential editing.
* Guarantee memory continuity and verification rigor through mandatory turn-start context recovery, structured per-turn capture via the **Durable Workflow Engine**, and independent peer cross-review.

## Considered Options

* **Option 1: Keep stacked clause layouts, passive snapshot caching, unkeyed fallback, and ad-hoc verification** — Retain existing spacing, time-only cache invalidation, anonymous execution fallback, and optional session context calls.
* **Option 2: Enforce Single-Line Dense UI, Key-First Live Editable Pool & Mandatory Context/Audit Protocol** — Tighten collapsed rows and tables to single horizontal lines, track active query presets cleanly, enforce key-first live catalog invalidation and inline credential editing without anonymous execution, and require turn-start memory hydration plus independent peer verification.

## Decision Outcome

Chosen option: **Option 2 (Enforce Single-Line Dense UI, Key-First Live Editable Pool & Mandatory Context/Audit Protocol)**.

### Architectural Design

1. **Human-Oriented Space-Efficient UI & Clean Labels**:
   * **Single-Line Collapsed Rows**: Collapsed ADR clause cards display title, inline metadata (status, section, version), and right-aligned action buttons on one horizontal row, utilizing available horizontal width rather than stacking metadata underneath.
   * **Non-Wrapping Compact Cells**: Short status, transition, and timestamp cells stay on a single line and render human-readable headings and action labels free of raw slugs or mechanical identifiers.
   * **Zero Internal Engine Branding**: Query results, Markdown exports, kickers, and badges never expose internal database engines or storage brands.
2. **Query Workbench Active Presets & Model Catalog Refinement**:
   * **Active Preset Selection**: Selecting a diagnostic query preset visibly retains active button styling until query text changes manually and displays the active preset name alongside returned row counts.
   * **Key-First Model Catalog**: Remove redundant vendor and duplicated key-label columns so each row focuses clearly on Model, capabilities, context limits, and empirical telemetry filtered by the selected **Service Credential Account**.
3. **Key-First Service Pool, Cache Integrity & Editable Credentials**:
   * **Distinct Keyed Service Identity**: Distinct credentials backed by the same upstream vendor share protocol adapter behavior while registering first as separate **Service Credential Accounts** with independent quotas, cooldowns, telemetry, and labels; upstream provider acts strictly as a secondary attribute.
   * **Mandatory Keyed Execution**: Inference calls MUST never execute anonymously without an enabled key; missing-key states fail explicitly with a configuration error.
   * **Fingerprint-Driven Cache Invalidation & Stable Identities**: Credential discovery anchors stored overrides and cooldowns to stable key identities rather than positional array sequence, and catalog caches invalidate immediately whenever the active credential-pool fingerprint changes.
   * **Inline Credential Editing**: Every credential row supports inline label editing and, for managed keys, secret rotation persisted durably across restarts.
4. **Durable Workflow Engine Memory Recovery & Cross-Agent Verification Gate**:
   * **Turn-Start Context Recovery**: Orchestrator runs and post-compaction resumes MUST query recent session context, active decisions, operator rules, and open questions from the **Durable Workflow Engine** before planning or modifying files.
   * **Full-Detail Session Capture**: Every substantive turn records prompts, corrections, rules, decisions, changed files, and exact executing/verifying model attributions.
   * **Independent Cross-Review**: Completed changes from approved ADRs undergo an independent audit executed by a model distinct from the implementer, with exact attribution recorded.

### Consequences

* Good, because dense single-line rows minimize vertical scrolling, key-first tracking isolates rate limits and telemetry accurately across accounts sharing a vendor, and stale caches can no longer hide valid credentials.
* Bad, because prohibiting anonymous unkeyed execution causes explicit errors whenever no valid key is enabled, and shifting key identity from positional index to stable fingerprints requires seamless migration of legacy overrides.

### Approval Notes

* **Approved (2026-12-14):** Owner approved dense single-line UI layout, active query preset retention, key-first live catalog invalidation and inline credential editing without anonymous fallback, turn-start context recovery, and multi-account redundant verification.

### Confirmation

* Verified after approval via end-to-end verification confirming single-line collapsed clauses, non-wrapping transitions, zero engine branding or redundant vendor columns, active preset styling, full live key-pool visibility with working inline editing and strict keyed failure behavior, active context recovery endpoints, and multi-account peer audits distinct from the implementing model.

## Pros and Cons of the Options

### Option 1: Keep stacked clause layouts, passive snapshot caching, unkeyed fallback, and ad-hoc verification
* Good, because no layout, cache, or key-lifecycle refactoring is needed.
* Bad, because operators continue suffering wasted scrolling, engine/slug leaks, hidden API keys, untracked anonymous runs, and context drift.

### Option 2: Enforce Single-Line Dense UI, Key-First Live Editable Pool & Mandatory Context/Audit Protocol
* Good, because layout density, clean labels, accurate key-first routing, durable memory recovery, and dual-agent verification align cleanly under `ADR-011` and `ADR-012`.
* Bad, because migrating legacy positional cooldown records to fingerprint-anchored keys must preserve existing health state cleanly.
