---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - rust
  - leptos
  - wasm
  - iroh
  - willow25
  - did-peer-4
  - p2p
---

# 002. Decentralized P2P Architecture, Rust/Leptos WASM Runtime & Local CLI Execution Toggle

## Context and Problem Statement

Inspired by Cole Medin's Factory, Archon orchestrator, 2nd Brain context provisioning, and performance telemetry—yet intentionally departing from centralized single-machine TypeScript tooling—ExoFlow must present the collective mind of a collaborating engineering team on a project while letting each developer manage multiple projects in one UI. Users need offline-capable personal knowledge (`EndoNous`) synced across devices, shared team knowledge (`ExoNous`) always available for cross-project indexing, and the choice to run droids either on `exoflow.exosystems.net` or locally on their own workstation.

## Decision Drivers

* Compile ExoFlow and ExoDroid idiomatically in Rust + Leptos (delivered as a WASM browser app with SSR/hydration), built exclusively in GitHub Actions rather than inside AI Studio.
* Decentralize peer identity and knowledge storage using `did:peer:4`, `iroh`, `willow25`, and `meadowcap`.
* Ensure `EndoNous` survives browser cache clears by syncing automatically to `endonous.db` on `exoflow.exosystems.net` under `did:peer:4`, while keeping `ExoNous` (`exonous.db`) online on `exoflow.exosystems.net` for cross-project full-text indexing and collective memory.
* Support a per-project toggle between **Instance Execution** (`exoflow.exosystems.net`) and **Local Execution** (developer workstation CLI) without losing active workflows when browser tabs close.

## Considered Options

* **Option 1: Centralized web app + Postgres-only storage** — Host all user and team data strictly in centralized SQL tables without `iroh`, `willow25`, or a local CLI runner.
* **Option 2: Leptos WASM + Self-Hosted `iroh-relay` & `willow25` Stores + Native Local CLI Toggle** — Deliver ExoFlow as a Leptos WASM app speaking `iroh` (relay-only mode in browser) and `willow25`/`meadowcap` under `did:peer:4`, backed by `exoflow.exosystems.net` (`iroh-relay`, `exonous.db`, `endonous.db`, Neon Postgres) and an optional native Rust CLI companion.

## Decision Outcome

Chosen option: **Option 2 (Leptos WASM + Self-Hosted `iroh-relay` & `willow25` Stores + Native Local CLI Toggle)**, because it preserves browser local-first ownership, keeps `exonous.db` and `endonous.db` syncable when peers go offline, and lets developers offload droid execution to their own workstation seamlessly.

### Architectural Design

1. **Repository & Ownership**:
   * Canonical repository: `https://github.com/exosystemsnet/exoflow` under primary account `exosystemsnet@gmail.com`.
   * Idiomatic Rust workspace layout (`crates/app`, `crates/frontend`, `crates/server`, `crates/cli`) with shared domain models and strict `ssr` / `hydrate` feature parity.
2. **Identity (`did:peer:4`), P2P Sync (`iroh` + `willow25`) & Meadowcap Blind Indexing**:
   * Users authenticate into a `did:peer:4` cryptographic identity (short-form SHA-256 hash + long-form multikey genesis document with Ed25519 signing and X25519 key agreement).
   * `exoflow.exosystems.net` runs a self-hosted `iroh-relay` (bridging browser WASM peers over HTTPS/WebSocket with end-to-end encryption) plus always-on Willow25 peers for **`exonous.db`** (shared hub store) and **`endonous.db`** (user-partitioned subspaces governed by `meadowcap` capabilities).
   * **Meadowcap Blind Indexing & Ephemeral Capability Leases**: Encrypted `EndoNous` entries stored on `exoflow.exosystems.net` attach capability-scoped metadata and keyed blind-index path/tag tokens (`namespace`, `subspace`, blinded path prefix, `timestamp_us`, `payload_digest`), allowing the instance to index, match, and reconcile slices blindly without holding decryption keys—while enabling time-bounded, path-scoped **least-privilege leases** (e.g., granting a temporary droid or collaborator access strictly to `/workflows/<id>/*` until expiry) without exposing the rest of `EndoNous`.
   * In the browser, Leptos WASM runs an `iroh` client peer (`default-features = false` for `wasm32-unknown-unknown`) storing the local `EndoNous` replica in browser OPFS/IndexedDB and syncing automatically to `exoflow.exosystems.net` so clearing browser data or switching machines restores `EndoNous` upon `did:peer:4` sign-in.
3. **Per-Project Execution Mode Toggle (`Instance` vs. `Local CLI`)**:
   * **Online / Instance Execution (Default)**: Droids execute directly on `exoflow.exosystems.net`. If the developer runs the native ExoFlow CLI on their workstation, the CLI operates as a passive `iroh` + `willow25` peer keeping their on-disk `endonous.db` file synced.
   * **Local Execution**: Droids execute via the native ExoFlow CLI on the developer's workstation (with direct access to local `endonous.db`, local git working trees, local MCPs, and the developer's Profile API keys). Closing the browser tab does not interrupt local droids; reopening the browser reconnects immediately to the CLI/server stream.
   * **Offline-Capable Local Queue (Option A)**: While running in Local Execution without connectivity, the CLI records durable checkpoints into a local SQLite queue and flushes them to `exoflow.exosystems.net` (DBOS + Neon PostgreSQL) once reconnected.
4. **Neon PostgreSQL Role**:
   * Neon PostgreSQL stores DBOS durable workflow state, `AGENTS.md`, auth/collaborator profiles, ADR records, notification queues, and `willow_*`-aligned index metadata where SQL querying and `PgListener` SSE are required.

### Consequences

* Good, because browsers participate directly as encrypted `iroh` + `willow25` peers without third-party relay dependencies or unrecoverable browser-storage loss.
* Good, because developers can switch any project between server-hosted droids and offline-capable local CLI execution without changing workflows.
* Bad, because offline local droid runs introduce delayed checkpoint reconciliation into central DBOS until connectivity resumes.

### Approval Notes

* **Approved (2026-12-12):** Owner approved ADR-002 establishing the Rust/Leptos WASM + `iroh` + `willow25`/`meadowcap` + Local CLI architecture.

### Confirmation

* Verified by Rust workspace compilation in GitHub Actions (`cargo check` for server SSR and `wasm32-unknown-unknown` WASM frontend, `cargo test`), live `iroh-relay` handshake between WASM client and `exoflow.exosystems.net`, and end-to-end `willow25` sync recovery after browser storage reset.

## Pros and Cons of the Options

### Option 1: Centralized web app + Postgres-only storage
* Good, because single-database queries require no peer reconciliation.
* Bad, because it abandons decentralized P2P ownership, `willow25` subspace capabilities, and offline local CLI execution.

### Option 2: Leptos WASM + Self-Hosted `iroh-relay` & `willow25` Stores + Native Local CLI Toggle
* Good, because it satisfies P2P ownership, browser recovery, server-side `ExoNous` indexing, and local workstation execution in one unified model.
* Bad, because browser WASM cannot host an `iroh` relay itself, requiring `exoflow.exosystems.net` to operate the relay and hub peer.
