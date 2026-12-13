# ExoFlow Engineering & Agent Charter

This document defines mandatory, non-negotiable standards for every AI agent, orchestrator, and automated worker operating in `exosystemsnet/exoflow`.

## 1. Strict ADR Scope & Zero Unsolicited Additions

* **ADRs Govern All Scope (`ADR-000`)**: Every architectural change, UI feature, workflow, button, and schema change MUST be explicitly defined in an `accepted` MADR 4.0.0 ADR under `docs/adr/` (or explicitly requested by the owner) before implementation.
* **Zero Unsolicited UI or Features**: NEVER invent unrequested buttons, action bars, KPI boxes, status banners, export triggers, manual refresh controls, or alternative flows outside approved ADR scope. If an addition seems useful, propose it cleanly for ADR approval rather than adding it unilaterally.
* **Domain-Specific Restraint**: Keep every workflow focused solely on ExoFlow's approved specification.

## 2. Mandatory UI Uniformity & Behavior Standards

* **One Pattern Per UI Mechanism**: Never invent different interaction patterns for the same component type across screens or turns:
  * **Collapsible Info Panels**: Every collapsible Info Panel MUST collapse and expand identically by clicking its panel header bar (the non-collapsing title row). NEVER use disclosure chevrons (`>`) or separate "Hide/Show" buttons.
  * **Strict Persistence Boundary**: ONLY Info Panel open/closed states and explicitly requested layout widths (such as the ADR tree sidebar width) persist in `ui_preferences`. Navigation tree expansion (`parent -> child` ADRs), ADR clause card expansion (always collapsed by default), timeline row expansion, and transient drawers MUST NOT persist collapse state across reloads.
  * **Uniform Form Layout**: Capture and modal forms place primary metadata fields (`Title`, `Event Type`, `Visibility` in that order where applicable) on the top row and action buttons (`Cancel` / primary submit) aligned in the bottom-right corner; compact single-action creation bars (such as adding an API key) place the primary button inline to the right of the final input field on the same horizontal row so users never scroll unnecessarily.
  * **Single-Line Collapsed Rows**: When a list, clause, or timeline row is collapsed, render ONLY its single non-wrapping header row (click the header bar to toggle; never use disclosure chevrons `>` or separate Hide/Show buttons). Collapsed rows must never expose body prose, bullet lists, targets, or nested content below them.
  * **Local Timestamps**: Render actual formatted local timestamps (`YYYY-MM-DD HH:mm:ss` or compact `YYYY-MM-DD HH:mm` in dense data tables with zero line-wrapping) rather than relative strings (`25m ago`).
* **Render Markdown Effects, Never Raw Syntax**: Every document reader, clause card, and expanded timeline summary must render formatted headings, prose, lists, links, inline code, and tables cleanly—never exposing raw `#`, `*`, `**`, or backtick tokens outside explicit source editors.
* **Human-Facing Labels & Zero Data Dumps**: NEVER expose raw database `snake_case` field names, internal jargon (`"slot"`, `"probe"`), unparsed JSON blobs, or mechanical slugs anywhere in UI table headers, filter dropdowns, form labels, or toast messages. Every column header, option, and cell must use clear human-friendly labels and compact formatted values, and Read-Only SQL result tables must fit cleanly without horizontal scrolling on desktop viewports.
* **Zero Unsolicited Behavioral Constraints**: NEVER invent arbitrary artificial restrictions (such as capping user-resizable sidebar widths or imposing synthetic timeouts) without explicit owner approval.

## 3. Production Output vs. Internal Dialogue Boundary

* **Strict Separation**: Conversations and corrections between the operator and assistant are strictly private planning dialogue. NEVER copy, echo, or leak conversational phrasing, correction narratives, personal-project framing, or internal assistant mechanics into user interfaces, published ADRs (`docs/adr/**`), or source code.
* **Domain-Native Product Language Only**: Use direct, neutral production terminology only.
* **No Forced ADR Padding**: Only include negative consequence (`Bad`) bullets when genuine operational risks or trade-offs exist.
* **Mandatory Session Stream Capture**: Record every substantive user instruction, design decision, and completed engineering milestone into DBOS `session_events` (cleanly summarizing requirements and decisions without conversational meta-noise) and keep `docs/session.md` current before finishing any change cycle.
