---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - memory-ui
  - observability
  - ladybugdb
  - codebase-memory-mcp
  - willow25
  - meadowcap
  - telemetry
  - leptos
---

# 009. Memory Observability, Graph Health & Development-Flow Telemetry UI

## Context and Problem Statement

Both `adamosophy/Excalidraw-rs` (`MemoryExplorer.tsx` + top-level status bar) and `exonomyapp/exonovel` (`MemoryToolingPanel.tsx` + `provider_models`) built visual explorers showing MCP server connectivity, `LadybugDB` module/ADR graphs, `codebase-memory-mcp` AST symbol counts, `Spec-to-Code` coverage bars, and System-1 decision offload ratios. Meanwhile, `coleam00/Archon` (`MetricsOverview` / `MetricsDetails`) emphasized calibrated telemetry cards directly tied to workflow outcomes rather than raw server ping lights alone. For ExoFlow developers to govern designs and diagnose bottlenecks across simultaneous droid runs, ExoFlow needs unified, idiomatic Leptos UI components that connect **memory system health** (`EndoNous`, `ExoNous`, `willow25`/Meadowcap, `LadybugDB`, `codebase-memory-mcp`, Python `dbos`, and optional `Julia-1-ONNX`) directly to **development flow outcomes**.

## Decision Drivers

* Surface whether memory tools (`LadybugDB` graph, `codebase-memory-mcp` AST, `willow25` sync, and DBOS) are genuinely accelerating droid execution or creating staleness, RAM pressure, or cold-miss retries.
* Unify the visual breakthroughs from `Excalidraw-rs` (Architecture Map DAG, Spec-to-Code dual progress bars, live pulsing MCP rows, AST/graph topology bars) and `exonovel` (persisted collapsible help-annotated cards, `provider_models` deprecation/cooldown status) inside Rust + Leptos SSR/WASM.
* Add ExoFlow-native visibility absent from both reference repos: `EndoNous` vs. `ExoNous` read/write routing, `willow25` OPFS sync lag & ephemeral Meadowcap capability leases, `LadybugDB` LRU handle pressure (`open_dbs / max_open_dbs`), index staleness (`indexed SHA vs. HEAD`), and Cole-Medin-inspired context compression ROI & first-pass verifier win rates.
* Persist panel/filter/help states in Neon PostgreSQL per authenticated `did:peer:4` with zero pre-auth UI flash (`ADR-006`).

## Considered Options

* **Option 1: Raw server health indicator strip + plain log table** — Show only green/red process status lights and text logs for MCPs and databases.
* **Option 2: Interactive Memory & Flow Telemetry Workspace in Leptos** — Combine a compact always-visible health HUD with dedicated **Memory & Telemetry** views linking `Spec-to-Code` coverage, `EndoNous`/`ExoNous` + Meadowcap leases, MCP workload/LRU telemetry, calibrated flow impact cards, and equal-footed model/key telemetry.

## Decision Outcome

Chosen option: **Option 2 (Interactive Memory & Flow Telemetry Workspace in Leptos)**, because visual graph coverage, stale-index warnings, brain routing badges, and flow-impact metrics turn passive diagnostics into actionable development control.

### Architectural Design

1. **Global Memory & Sync Status Strip (Non-Intrusive Header HUD)**:
   * Compact single-line status pills updated via per-user SSE (`PgListener`):
     * Active brain target indicator (`Read: ExoNous | Write: EndoNous` or `EndoNous / EndoNous`)
     * `willow25`: OPFS ↔ hub sync parity + active Meadowcap lease count
     * `LadybugDB`: connected / LRU open handles (`e.g., 2/3`) + idle unload timer
     * `Codebase Memory`: indexed repo status (`Fresh @ <sha>` vs. `Stale (+N commits)`)
     * `DBOS`: active durable workflows / queue depth
2. **Spec-to-Code & Architecture Governance Map (`Excalidraw-rs` evolution)**:
   * **Interactive Crate/Module Dependency DAG**: Renders project modules colored by lifecycle (`Planned` | `Written` | `Verified`), showing `DEPENDS_ON`, `GOVERNS` (ADRs), `MAPS_FROM` (upstream pattern sources), and `LESSON_FOR` guardrails on click.
   * **Per-Module Spec-to-Code Coverage Bars**: Dual horizontal progress bars comparing approved ADR specs vs. live `codebase-memory-mcp` AST symbols/edges, highlighting unimplemented specs or undocumented code immediately.
   * **Graph & AST Distribution Histograms**: Visual edge totals (`GOVERNS`, `LESSON_FOR`, `DEPENDS_ON`) and AST node breakdowns (`Function`, `Struct`, `Impl`, `Module`).
3. **`EndoNous` / `ExoNous` & Meadowcap Lease Inspector (`ADR-002` & `ADR-003`)**:
   * Displays last sync timestamp, local OPFS replica size, blind-index token count at rest on `exoflow.exosystems.net`, and a live table of active ephemeral Meadowcap capability leases (`subspace`, path prefix such as `/workflows/<id>/*`, assignee droid/collaborator, remaining TTL, and instant **Revoke Lease** control).
4. **Workload Health, Host RAM & Context ROI Telemetry (`Archon`-calibrated metrics)**:
   * **Live MCP Workload & LRU Guard**: Per-service row (`ladybug-memory`, `codebase-memory`, `exoflow-dbos`, optional `decision-model`) showing active operation indicator, organic lookup latency (`p50` / `p95` ms), handle slot count vs. `LADYBUG_MAX_OPEN_DBS`, and systemd cgroup RAM headroom (`ADR-007`).
   * **Development-Flow Impact Cards**: Measures directly whether memory improves velocity:
     * **Context Compression Ratio**: AST/graph slice tokens injected vs. full-repo raw tokens avoided.
     * **Memory-Assisted vs. Cold First-Pass Verifier Rate**: Percentage of droid runs passing the Independent Verifier (`PASS`) on attempt 1 with `LadybugDB` + `codebase-memory-mcp` hits vs. cold passes.
     * **System-1 Offload Ratio**: Classification decisions served by `Julia-1-ONNX` vs. generative LLM dispatches.
     * **Re-Index Lag**: Commits elapsed since last incremental AST/graph sync, with one-click **Re-Index Project**.
5. **Equal-Footed Model & Key Telemetry Leaderboard (`ADR-004` & `ADR-010`)**:
   * Displays OpenCode (`opencode_1`, `opencode_2`, ...) and NVIDIA NIM (`nvidia_1`, ...) peers side-by-side without provider bias, tracking organic duration distributions (`p50` / `max` ms with zero synthetic timeout masking), pass/fail rate, `429` / `404` / organic-timeout cooldown countdowns, and drill-down run logs.
6. **Universal Persisted Collapsible Panels & Drill-Down Drawers (`ADR-006` & `ADR-008`)**:
   * Every dashboard card persists collapsed/expanded state, help explainer (`?`) toggle, selected project filter, and sort order in Neon PostgreSQL keyed by `did:peer:4`—keeping the `Indexed Docs` split-pane ADR reader and `Session Timeline` one click away.

### Consequences

* Good, because developers can spot stale AST indexes, `2 GB` host LRU pressure, under-documented modules, and failing models before assigning concurrent droids.
* Good, because linking memory hits directly to Independent Verifier pass rates proves empirically which memory strategies improve code quality and speed.
* Bad, because computing AST staleness diffs and per-model latency percentiles adds lightweight aggregation queries over telemetry tables.

### Confirmation

* Verified by Leptos UI compilation in GitHub Actions, live SSE updates incrementing MCP/sync counters without page reload, verified staleness detection when a test commit advances past the last AST index SHA, live display and revocation of an ephemeral Meadowcap lease, and persisted panel states surviving browser reloads with zero pre-auth flash.

## Pros and Cons of the Options

### Option 1: Raw server health indicator strip + plain log table
* Good, because minimal frontend components are required.
* Bad, because binary up/down indicators hide stale indexes, spec-to-code gaps, brain-sync drift, LRU memory pressure, and whether memory retrieval actually improves droid success.

### Option 2: Interactive Memory & Flow Telemetry Workspace in Leptos
* Good, because it surfaces spec coverage, brain/lease governance, MCP LRU workload, and flow-impact telemetry in one persisted operator view.
* Bad, because telemetry aggregation schemas (`provider_key_models`, `memory_ops`, and lease metadata) must stay synchronized across Rust, Python DBOS, and MCP collectors.
