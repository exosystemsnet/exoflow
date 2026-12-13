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
  - playwright
  - browser-automation
  - multimodal
  - vision
  - audio
  - video
  - pdf
---

# 010-001. Browser Automation & Multimodal Vision/Audio/Video/PDF Delegation

## Context and Problem Statement

Accepted [ADR-010](../010-orchestrator-delegation-and-model-routing.md) establishes telemetry-driven delegation across OpenCode and NVIDIA NIM peers for 10 text/code engineering categories. Online user reports, official OpenCode documentation, and live `models.dev/api.json` capability metadata confirm that OpenCode `v2.5.1` (`--file`, `--worktree`, MCP servers, **Playwright MCP**, and **OpenCode Browse**) plus active OpenCode free and NVIDIA NIM models also natively handle **browser automation**, **image/screenshot inspection**, **video review**, **audio/speech**, and **long-context PDF ingestion**—while warning that free experimental endpoints may retain or train on submitted prompts. ExoFlow can offload substantially more visual, browser, and multimedia verification work to worker models if `server.js` and ExoFlow's orchestrator route by modality safely.

## Decision Drivers

* Expand the accepted 10-category delegation roster with **Browser Automation** (`Category 11`) and **Multimodal Vision/Video/Audio/PDF Processing** (`Category 12`) backed by verified model modalities in `models.dev/api.json`.
* Prevent failed dispatches by routing multimodal prompts strictly to verified multimodal models (`in: image | video | audio | pdf`) rather than text-only checkpoints (`opencode/big-pickle`, `opencode/flint-v1.1-free`).
* Leverage OpenCode CLI's native `--file` attachment flag, `--worktree` isolation, local `@playwright/mcp` (headless Chromium already present in `/root/.cache/ms-playwright`), and developer-side **OpenCode Browse** (with human 2FA/CAPTCHA handoff in Local CLI mode).
* Enforce data-handling boundaries flagged in OpenCode community disclosures: never route private `EndoNous` data, credentials, or confidential inputs through free experimental tiers that may retain/train on prompts.

## Considered Options

* **Option 1: Restrict peer delegation to text-only code/docs** — Keep screenshot/UI checks, browser E2E testing, and PDF/media analysis on the primary orchestrator or manual steps.
* **Option 2: Modality-Aware Browser (`@playwright/mcp` + Browse) & Multimodal Peer Delegation** — Index exact input/output modalities (`text`, `image`, `video`, `audio`, `pdf`, `tool_call`) per model slot from `models.dev/api.json` + NVIDIA `/v1/models` and expand ExoFlow's delegation catalog to include browser testing and multimedia workflows.

## Decision Outcome

Chosen option: **Option 2 (Modality-Aware Browser & Multimodal Peer Delegation)**, because offloading browser journeys, screenshot/CSS regression checks, screencast bug triage, audio/voice ingestion, and large PDF analysis removes major visual and interactive verification load from the primary orchestrator at zero additional API cost.

### Verified Live Multimodal Roster (`models.dev/api.json` & NVIDIA NIM)

* **Vision + Tools (`image -> text`, UI screenshots, layout/DOM debugging, diagrams):**
  * OpenCode Free: `opencode/deepseek-v4.1-flash-free`, `opencode/nemotron-3.5-super-vl-free`, `opencode/hy4-flash-free`, `opencode/muse-ember-1.1-free`, `opencode/mimo-v2.6-flash-free`, `opencode/subq-savant-1.4-free`
  * NVIDIA NIM: `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/moonshotai/kimi-k3.1-pro`, `nvidia/mistralai/mistral-large-4-1t-a52b`, `nvidia/z-ai/glm-5.3-flash`, `nvidia/minimaxai/minimax-m3.1-flash`, `nvidia/stepfun-ai/step-5-preview`
* **Video + Audio Omni Reasoning (`video`/`audio -> text`, Playwright run recordings, voice notes):**
  * OpenCode Free: `opencode/mimo-v2.6-flash-free` (`text, image, audio, video`), `opencode/muse-ember-1.1-free` (`text, image, video, pdf`)
  * NVIDIA NIM: `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (`text, image, video, audio`), `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/moonshotai/kimi-k3.1-pro`, `nvidia/minimaxai/minimax-m3.1-flash`
* **Audio Transcription / TTS & Image Editing Specialists (NVIDIA NIM):**
  * `nvidia/openai/whisper-large-v3` (speech-to-text), `nvidia/nvidia/magpie-tts-zeroshot` (text-to-speech), `nvidia/qwen/qwen-image-edit` / `nvidia/black-forest-labs/flux_2-klein-4b` (UI/asset mockups when invoked directly)
* **Long-Context PDF & RFC Analysis (`pdf -> text`, up to 1M–4M context):**
  * `opencode/muse-ember-1.1-free` (`1,048,576` context), `opencode/subq-savant-1.4-free` (`4,194,304` context)

### Architectural Additions to Delegation & Routing

1. **Category 11 — Browser Automation (`@playwright/mcp` & OpenCode Browse)**:
   * **Automated Headless Verification (`@playwright/mcp --isolated`)**: Connected via `opencode.jsonc` MCP config (`browser_navigate`, `browser_click`, `browser_type`, `browser_take_screenshot`, console/network inspection) using headless Chromium for E2E verification, CSS/responsive layout audits, public release-note scraping, and automated UI repro captures (`--save-video`).
   * **Developer Workstation Interactive Browser (`OpenCode Browse`, `ADR-002` Local CLI)**: In Local Execution mode, developers may authorize the Chrome/Chromium **OpenCode Browse** extension so worker agents automate authenticated console flows cleanly in background tab groups while handing control back to the human whenever 2FA/CAPTCHA/login is encountered.
2. **Category 12 — Multimodal Inspection & Media Pipelines (`--file`)**:
   * **UI Visual Diff & Accessibility Audit**: Independent Verifier attaches rendered desktop/mobile screenshots (`opencode run --file ...`) to verify zero overlap, contrast compliance, and layout parity alongside `cargo check`/DOM tests.
   * **Bug Reproduction & Video Triage**: Attaches failed Playwright screencasts to video-capable Omni peers (`mimo-v2.6-flash-free`, `nemotron-3-nano-omni-30b-a3b-reasoning`, `kimi-k3.1-pro`) to localize failing state transitions.
   * **Voice & PDF Context Ingestion**: Converts developer audio briefs (`whisper-large-v3` / `mimo-v2.6-flash-free`) or large RFC PDFs (`muse-ember-1.1-free`, `subq-savant-1.4-free`) into structured MADR 4 requirements for orchestrator review.
3. **Modality-Filtered Catalog & Prompt Retention Guardrail**:
   * `server.js` and ExoFlow persist each model's `modalities.input` / `modalities.output` / `attachment` / `structured_output` flags from `models.dev/api.json` alongside key-slot health (`ADR-004`). Dispatches requesting `modalities: ["image"]` or `files` filter out text-only models automatically.
   * **Retention Guardrail**: Free/stealth external endpoints are restricted strictly to non-confidential public code, public docs, and synthetic/test UI captures—never `EndoNous` private secrets or credentials (`ADR-003`).

### Consequences

* Good, because the primary orchestrator offloads live browser E2E testing, screenshot visual verification, screencast debugging, PDF analysis, and voice transcription across verified OpenCode and NVIDIA multimodal models.
* Good, because explicit modality filtering prevents silent failures when sending images, PDFs, or audio to text-only models.
* Bad, because adding `@playwright/mcp` headless Chromium instances increases transient memory usage and must run bounded single-instance scopes on the `2 GB` production host (`ADR-007`).

### Approval Notes

* **Approved (2026-12-12):** Owner approved ADR-010-001 expanding peer delegation across browser automation and multimodal tasks.

### Confirmation

* Verified by `GET /internal/opencode/models` exposing `modalities` + `attachment` metadata per key/model, a live `--file` screenshot inspection test passing via an `image`-capable OpenCode or NVIDIA peer model, and a headless `@playwright/mcp` verification capture against the local preview page without memory leaks.

## Pros and Cons of the Options

### Option 1: Restrict peer delegation to text-only code/docs
* Good, because routing logic needs no modality metadata.
* Bad, because browser verification, UI screenshot audits, video bug triage, and PDF ingestion remain stuck on the primary orchestrator or manual review.

### Option 2: Modality-Aware Browser (`@playwright/mcp` + Browse) & Multimodal Peer Delegation
* Good, because it safely unlocks ExoFlow's verified vision, video, audio, PDF, and Playwright capabilities across telemetry-ranked OpenCode and NVIDIA models.
* Bad, because headless browser workers require concurrency bounds on low-RAM hosts and strict non-confidential scope filtering on free endpoints.
