---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - browser-automation
  - multimodal
  - vision
  - audio
  - video
  - pdf
  - security-boundary
---

# 010-001. Browser Automation & Multimodal Vision/Audio/Video/PDF Delegation

## Context and Problem Statement

Accepted [ADR-010](../010-orchestrator-delegation-and-model-routing.md) establishes telemetry-driven delegation across text and code tasks. Active **Model Execution Adapters** and endpoints verified via the **Model Capability Registry** also support **Browser Automation Engine** workflows alongside native **image**, **video**, **audio/speech**, and **long-context PDF** processing, while community disclosures caution that free experimental endpoints may retain or train on submitted prompts. ExoFlow needs modality-aware routing and strict privacy filtering to offload visual, browser, and multimedia tasks safely.

## Decision Drivers

* Extend the worker delegation catalog with **Browser Automation** (`Category 11`) and **Multimodal Vision/Video/Audio/PDF Processing** (`Category 12`).
* Prevent silent failures by matching multimodal dispatches strictly to models whose live **Model Capability Registry** metadata advertises the required input/output modalities and attachment support.
* Leverage headless **Browser Automation Engine** sessions in isolated worktrees alongside optional developer-authorized interactive workstation browsing (supporting human handoff for login or CAPTCHA flows in Local Execution mode).
* Protect confidentiality by blocking private `EndoNous` content, secrets, or sensitive data from external free/experimental endpoints (`ADR-003`).

## Considered Options

* **Option 1: Restrict delegation to text-only workflows** — Leave UI visual checks, browser E2E testing, and multimedia ingestion on the orchestrator or manual operator steps.
* **Option 2: Modality-Aware Browser & Multimodal Worker Delegation** — Index input/output modalities (`text`, `image`, `video`, `audio`, `pdf`, `tool-call`) per active `(key, model)` catalog entry and expand delegation safely to browser and multimedia categories.

## Decision Outcome

Chosen option: **Option 2 (Modality-Aware Browser & Multimodal Worker Delegation)**.

### Architectural Additions

1. **Category 11 — Browser Automation**:
   * **Automated Headless Verification**: Runs isolated **Browser Automation Engine** instances for E2E user journeys, responsive layout/CSS checks, console/network diagnostics, public release inspection, and screencast failure capture.
   * **Workstation Interactive Browsing (Local CLI)**: In Local Execution mode (`ADR-002`), developers may authorize interactive browser automation that hands control seamlessly to the human operator when authentication challenges occur.
2. **Category 12 — Multimodal Inspection & Media Pipelines**:
   * **UI Visual & Accessibility Audits**: Independent Verifier attaches rendered screenshots to vision-capable peers to validate contrast, alignment, and non-overlap alongside compiler/DOM checks.
   * **Screencast Bug Triage**: Routes recorded browser failure captures to video-capable Omni peers to pinpoint failing state transitions.
   * **Voice & Long-Context PDF Ingestion**: Transcribes audio briefs via speech-capable specialists and distills large technical PDFs into structured MADR 4 requirements for orchestrator review.
3. **Modality Filtering & Data-Retention Guardrail**:
   * **Model Capability Registry** sync records input/output modalities, attachment support, context limits, and structured-output capabilities per credential account, excluding incompatible text-only endpoints when media attachments are requested.
   * External free/experimental tiers are restricted strictly to non-confidential public code, public docs, and synthetic/test captures—never private `EndoNous` data or credentials.

### Consequences

* Good, because the primary orchestrator offloads browser verification, screenshot audits, video bug triage, voice transcription, and long-document ingestion without added credential costs.
* Bad, because headless browser workers increase transient host memory load and require bounded concurrency on constrained hosts (`ADR-007`), alongside strict confidentiality filtering for free tiers.

### Approval Notes

* **Approved (2026-12-12):** Owner approved expanding delegation to browser automation and multimodal tasks under modality filtering and retention guardrails.

### Confirmation

* Verified by live catalog metadata exposing per-model modalities, passing an attached screenshot inspection through a vision-capable peer, and completing an isolated headless browser verification run cleanly.

## Pros and Cons of the Options

### Option 1: Restrict delegation to text-only workflows
* Good, because routing requires no modality filtering.
* Bad, because browser testing, visual diffs, video bug triage, and PDF ingestion remain unautomated bottlenecks.

### Option 2: Modality-Aware Browser & Multimodal Worker Delegation
* Good, because verified multimodal and browser capabilities offload visual and media verification safely.
* Bad, because browser instances require host concurrency bounds and free endpoints require strict non-confidential scope gating.
