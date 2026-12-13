---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - dbos
  - endonous
  - exonous
  - ladybugdb
  - codebase-memory-mcp
  - mcp
---

# 003. EndoNous / ExoNous Memory Switching, DBOS Sidecar & External MCPs

## Context and Problem Statement

Cole Medin's 2nd Brain workflows supply coding agents with structured context to reduce token waste and raise precision, while durable orchestration requires complete blow-by-blow execution telemetry rather than ephemeral `SESSION.md` files. ExoFlow must support both private developer memory (`EndoNous`) and shared project/team memory (`ExoNous`), preserve every droid action and model-routing decision in durable storage, and attach graph/codebase memory tools cleanly across both server and local execution.

## Decision Drivers

* Keep `EndoNous` (personal) and `ExoNous` (shared) cleanly separated with explicit user selection for reading and writing—never attempting simultaneous dual-writes.
* Allow users to type freely into their chosen brain without forced content sanitization while keeping system secrets handled strictly by code/vault boundaries.
* Use an official DBOS sidecar backed by Neon PostgreSQL so there is zero feature regression against DBOS durable workflows, queues, and recovery, replacing `SESSION.md` and storing `AGENTS.md` in Neon.
* Connect `LadybugDB` and `codebase-memory-mcp` as external MCP servers with isolated per-project index directories on the host.

## Considered Options

* **Option 1: Pure Rust custom workflow tables + embedded memory libraries + simultaneous dual-write** — Re-implement DBOS semantics natively in Rust and mirror every write into both brains simultaneously.
* **Option 2: DBOS Sidecar + External MCPs + Exclusive `EndoNous` / `ExoNous` Toggle** — Run `@dbos-inc/dbos-sdk` as a coordinated sidecar against Neon PostgreSQL, attach `LadybugDB` and `codebase-memory-mcp` over MCP, and switch exclusively between `EndoNous` or `ExoNous` per read/write action.

## Decision Outcome

Chosen option: **Option 2 (DBOS Sidecar + External MCPs + Exclusive `EndoNous` / `ExoNous` Toggle)**, because it eliminates dual-write conflict complexity, keeps full DBOS SDK durability, and isolates memory servers cleanly for independent upgrades.

### Architectural Design

1. **Exclusive `EndoNous` vs. `ExoNous` Switching**:
   * Every project workspace and droid session exposes distinct **Read Target** (`EndoNous` or `ExoNous`) and **Write Target** (`EndoNous` or `ExoNous`) selectors.
   * Users never write to both brains simultaneously; each write targets strictly the active selected store (`endonous.db` or `exonous.db`).
   * Content entered by developers is stored as authored without automatic redaction/sanitization, while runtime API keys and OAuth tokens are handled strictly through environment/vault code paths.
2. **DBOS Sidecar (`exoflow-dbos`)**:
   * Runs `@dbos-inc/dbos-sdk` as a localhost sidecar service on `exoflow.exosystems.net` sharing Neon PostgreSQL (`DATABASE_URL_UNPOOLED`) with the Rust/Axum server.
   * Replaces static `SESSION.md` files with durable DBOS workflow histories (`dbos.*` + `exoflow.session_events`) capturing a human-readable blow-by-blow log of every droid step, prompt dispatch, tool call, model/key selection, fallback rotation, error, and outcome—inspectable in full detail in the UI.
   * Persists `AGENTS.md` agent guidelines and workspace instructions directly in Neon PostgreSQL per project/team so droids and human collaborators share an authoritative, versioned source.
3. **External MCP Integrations (`LadybugDB` & `codebase-memory-mcp`)**:
   * `LadybugDB` (knowledge/ADR/decision graph) and `codebase-memory-mcp` (AST symbol/call-graph index) run as external MCP processes invoked by droids on `exoflow.exosystems.net` (or locally when Local Execution is enabled).
   * Each registered ExoFlow project maintains its own dedicated index directory on disk (e.g., `/var/lib/exoflow/indexes/<project_id>/`) so project symbol graphs never collide.

### Consequences

* Good, because DBOS crash recovery, step memoization, and queues match upstream DBOS behavior without re-engineering durable execution primitives in Rust.
* Good, because single-target switching removes split-brain write conflicts between personal and shared memory.
* Bad, because `exoflow.exosystems.net` operates a Node/TS DBOS sidecar process alongside the Rust binary, requiring coordinated systemd supervision and localhost health checks.

### Confirmation

* Verified by DBOS sidecar startup against Neon PostgreSQL, durable replay of an interrupted droid workflow step without duplicate execution, isolated per-project MCP index creation, and UI tests confirming switching Read/Write targets hits only the selected `EndoNous` or `ExoNous` store.

## Pros and Cons of the Options

### Option 1: Pure Rust custom workflow tables + embedded memory + dual-write
* Good, because everything compiles into a single Rust binary.
* Bad, because custom workflow durability risks diverging from DBOS recovery guarantees and simultaneous dual-writes create complex merge/privacy conflicts.

### Option 2: DBOS Sidecar + External MCPs + Exclusive `EndoNous` / `ExoNous` Toggle
* Good, because DBOS durability, external MCP upgrades, and explicit brain switching remain clean and modular.
* Bad, because multi-process supervision on the host and local IPC serialization between Rust and DBOS/MCPs must be managed cleanly.
