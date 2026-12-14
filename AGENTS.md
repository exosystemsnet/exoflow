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
  * **Single-Line Collapsed Rows & Efficient Horizontal Density**: When a list, ADR clause card, or timeline row is collapsed, render ONLY a single non-wrapping horizontal row (`title`, inline metadata using available horizontal space to the right of the title, and right-aligned action buttons on one row—never stacking status/version metadata onto an extra row beneath the title, and never using disclosure chevrons `>` or separate Hide/Show buttons). Short compact table columns (`Transition`, `Status`, `Timestamp`) MUST use `white-space: nowrap` so rows do not stretch vertically across multiple lines.
  * **Active Selection State & Zero Internal Engine Branding**: Interactive preset/filter buttons must visibly retain their selected/active state (`is-active`) paired with the active preset label beside result counts, and UI surfaces/exports must NEVER expose internal database or infrastructure brand names (`postgres`, `sqlite`, cloud providers) unless explicitly evaluated as a domain topic.
  * **Local Timestamps**: Render actual formatted local timestamps (`YYYY-MM-DD HH:mm:ss` or compact `YYYY-MM-DD HH:mm` in dense data tables with zero line-wrapping) rather than relative strings (`25m ago`).
* **Render Markdown Effects, Never Raw Syntax**: Every document reader, clause card, and expanded timeline summary must render formatted headings, prose, lists, links, inline code, and tables cleanly—never exposing raw `#`, `*`, `**`, or backtick tokens outside explicit source editors.
* **Human-Facing Labels & Zero Data Dumps**: NEVER expose raw database `snake_case` field names, internal jargon (`"slot"`, `"probe"`), unparsed JSON blobs, or mechanical slugs anywhere in UI table headers, filter dropdowns, form labels, table cells, or toast messages. Every column header, option, and cell must use clear human-friendly labels and compact formatted values, and Read-Only SQL result tables must fit cleanly without horizontal scrolling on desktop viewports.
* **Zero Unsolicited Behavioral Constraints**: NEVER invent arbitrary artificial restrictions (such as capping user-resizable sidebar widths or imposing synthetic timeouts) without explicit owner approval.
* **Mandatory Keyed Execution**: NEVER invoke OpenCode or any external inference provider anonymously without a configured API key (`OPENCODE_API_KEY`, `OPENCODE_API_KEY_2`, `NVIDIA_API_KEY`, or DB-managed keys), so all usage is attributable per account.

## 3. Production Output, Orchestration & Memory Discipline

* **Strict Separation**: Conversations and corrections between the operator and assistant are strictly private planning dialogue. NEVER copy, echo, or leak conversational phrasing, correction narratives, personal-project framing, or internal assistant mechanics into user interfaces, published ADRs (`docs/adr/**`), or source code.
* **Domain-Native Product Language Only**: Use direct, neutral production terminology only.
* **No Forced ADR Padding**: Only include negative consequence (`Bad`) bullets when genuine operational risks or trade-offs exist.
* **Mandatory Turn-Start Memory Recovery**: At the start of every task and immediately after compaction, query DBOS session context (`/internal/session/context` and `/internal/session/events`) plus active rules (`AGENTS.md`) BEFORE planning or modifying files so prior owner corrections and active constraints govern every decision.
* **Mandatory Blow-by-Blow Session Stream Capture**: Persist every substantive turn—including operator corrections, working rules, ADR proposals, decisions, changed files, and executed model attributions—into DBOS `session_events` with structured metadata (`userPrompt`, `decisions`, `openQuestions`, `files_changed`) and keep `docs/session.md` current before concluding every cycle.
* **Orchestrator Delegation & Independent Cross-Agent Review (`ADR-010`)**: Keep the primary orchestrator strictly focused on planning, architecture, ADR governance, and dispatching bounded coding/UI/verification tasks to keyed OpenCode and NVIDIA NIM models (`dispatchOpenCodeRun`). Work completed from approved ADRs MUST be audited by an independent peer model distinct from the implementer, with exact model attribution recorded in `session_events`.

