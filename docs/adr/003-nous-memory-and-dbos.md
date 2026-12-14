---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - workflow-engine
  - memory-switching
  - endonous
  - exonous
  - mcp
---

# 003. Exclusive Memory Switching, Durable Workflow Engine & External Graph/AST Services

## Context and Problem Statement

Structured second-brain context improves engineering precision and reduces wasted context, while durable orchestration requires complete blow-by-blow workflow history rather than static log files. ExoFlow must separate personal memory (`EndoNous`) from shared team memory (`ExoNous`), record every workflow action durably, and attach graph and structural code memory cleanly across both hosted and local runs.

## Decision Drivers

* Keep `EndoNous` (personal) and `ExoNous` (shared) strictly separate with explicit user read/write target switching and no simultaneous dual-writes.
* Store user-authored knowledge without forced sanitization while isolating runtime secrets in code and vault boundaries.
* Delegate durable workflow execution and session history to a unified **Durable Workflow Engine** backed by the **Primary Relational Store** (with **Embedded Local Store** fallback).
* Attach isolated per-project external **Knowledge Graph Service** and **Codebase Structural Index** processes bounded to host memory constraints.

## Considered Options

* **Option 1: Custom embedded workflow tables + simultaneous dual-write** — Re-implement durable replay semantics natively and mirror writes into both memory stores simultaneously.
* **Option 2: Unified Durable Workflow Engine + External Memory Services + Exclusive Target Switching** — Use an isolated **Durable Workflow Engine** backed by the **Primary Relational Store** (with **Embedded Local Store** fallback), attach external graph and codebase index services per project, and target exclusively `EndoNous` or `ExoNous` per operation.

## Decision Outcome

Chosen option: **Option 2 (Unified Durable Workflow Engine + External Memory Services + Exclusive Target Switching)**.

### Architectural Design

1. **Exclusive Memory Target Switching**:
   * Workspaces and worker sessions expose independent **Read Target** and **Write Target** selectors (`EndoNous` or `ExoNous`).
   * Each operation targets strictly one store at a time, preventing split-brain privacy or merge conflicts.
   * Encrypted `EndoNous` sync slices use blind-index capability tokens at rest on the host, while semantic and structural indexing execute exclusively inside the user-authorized context.
2. **Unified Durable Workflow Engine**:
   * Operates seamlessly across the **Primary Relational Store** in hosted deployments and an **Embedded Local Store** with full-text search for offline or standalone runs.
   * Replaces static session files with structured durable workflow histories capturing prompts, decisions, tool actions, credential selections, failovers, errors, and outcomes, while persisting project agent charters authoritatively in the store.
3. **External Graph & Structural Memory Isolation**:
   * The **Knowledge Graph Service** and **Codebase Structural Index** run as external tool services with isolated per-project index directories.
   * Active graph handles follow bounded LRU limits and automatic idle eviction to protect host memory headroom across concurrent projects.

### Consequences

* Good, because durable replay works identically across remote and local storage engines while single-target switching prevents cross-brain leakage.
* Bad, because coordinating multi-process external services on constrained hosts requires strict handle caps and process supervision.

### Approval Notes

* **Approved (2026-12-12):** Owner approved exclusive `EndoNous`/`ExoNous` switching, unified durable workflow engine architecture, and external graph/structural services.

### Confirmation

* Verified by durable workflow replay after interruption, isolated per-project index creation, and target-switching tests confirming writes reach only the selected store.

## Pros and Cons of the Options

### Option 1: Custom embedded workflow tables + simultaneous dual-write
* Good, because runtime orchestration compiles into fewer OS processes.
* Bad, because custom checkpointing risks replay divergence and dual-writing breaks personal-vs-shared isolation.

### Option 2: Unified Durable Workflow Engine + External Memory Services + Exclusive Target Switching
* Good, because workflow durability, external memory upgrades, and privacy boundaries stay clean and modular.
* Bad, because host supervision and local IPC serialization must be maintained across processes.
