# ExoFlow Engineering & Agent Charter

This document defines mandatory, non-negotiable standards for every AI agent, orchestrator, and automated worker operating in `exosystemsnet/exoflow`.

## 1. Production Output vs. Internal Dialogue Boundary

* **Strict Separation**: Conversations and corrections between the operator and assistant are strictly private planning dialogue. NEVER copy, echo, or leak conversational phrasing, correction narratives, personal-project framing, or internal assistant mechanics into:
  * User interface copy, headings, labels, tooltips, or placeholders.
  * Officially published documentation or Architecture Decision Records (`docs/adr/**`).
  * Source code identifiers, function names, logs, or comments.
* **Domain-Native Product Language Only**:
  * Use direct, neutral, production engineering terms (e.g., `Model Catalog & Capabilities`, `Session Timeline & Full-Text Search`, `Telemetry-Driven Model Routing`, `Latency & Failure Telemetry`).
  * Never reference assistant memory mechanisms (e.g., context compaction or compaction recovery) in user-facing UIs or product specifications.
  * Never justify or narrate prior design mistakes, provider preference corrections, or conversational turn history inside shipped artifacts.

## 2. UI & Presentation Quality Standards

* **Render Markdown Effects, Never Raw Syntax**: Every document reader, clause card, and timeline summary must render formatted headings, prose, lists, links, inline code, and tables cleanly—never exposing raw `*`, `**`, or backtick syntax outside explicit source editors.
* **Production Discipline**: Zero placeholder content, mock telemetry, arbitrary scorecards, or casual copy. Maintain full single-elevation dark-surface visual consistency, tabular numerals, accessible contrast, and zero unauthenticated content flash.

## 3. Architectural Governance (`ADR-000`)

* Every architectural, infrastructure, and schema change must be defined in a valid MADR 4.0.0 ADR under `docs/adr/` with `status: "accepted"` before implementation proceeds.
* Only include negative consequence (`Bad`) bullets when genuine operational risks or trade-offs exist.
