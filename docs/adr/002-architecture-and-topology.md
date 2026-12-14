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

# 002. Decentralized P2P Architecture, Rust/Leptos WASM Runtime & Local Execution Toggle

## Context and Problem Statement

ExoFlow must present the collective engineering memory of a team while enabling individual developers to manage multiple projects seamlessly. Developers require offline-capable personal knowledge (`EndoNous`) that survives browser resets, always-available team memory (`ExoNous`) for cross-project indexing, and flexibility to run workers either on the hosted instance or locally on their own workstation.

## Decision Drivers

* Build ExoFlow and its worker runtime idiomatically in Rust and Leptos (WASM client with SSR hydration), compiled exclusively in CI pipelines.
* Decentralize peer identity and memory synchronization using `did:peer:4`, `iroh`, `willow25`, and `meadowcap`.
* Restore `EndoNous` automatically across devices after browser storage resets while keeping `ExoNous` online for collective indexing.
* Support a per-project toggle between **Instance Execution** and offline-capable **Local Execution**.

## Considered Options

* **Option 1: Centralized server storage only** — Store all personal and shared workspace knowledge exclusively in centralized relational tables without P2P protocols or a local CLI runner.
* **Option 2: Leptos WASM + Self-Hosted P2P Relay/Namespaces + Local CLI Toggle** — Pair Rust/Leptos WASM peers speaking `iroh`, `willow25`, and `meadowcap` under `did:peer:4` with the hosted synchronization hub, **Primary Relational Store**, and an optional native workstation CLI.

## Decision Outcome

Chosen option: **Option 2 (Leptos WASM + Self-Hosted P2P Relay/Namespaces + Local CLI Toggle)**.

### Architectural Design

1. **Identity, P2P Sync & Blind Indexing**:
   * Users authenticate under `did:peer:4` identities across a self-hosted `iroh` relay and always-on `willow25` peers for **Shared Memory Store** (`ExoNous`) and capability-partitioned **Personal Memory Store** (`EndoNous`).
   * **Blind Indexing & Ephemeral Leases**: Encrypted `EndoNous` slices carry keyed blind-index metadata under `meadowcap` so the hosted instance matches and replicates slices without decryption keys and supports time-bounded, path-scoped least-privilege worker leases.
   * Browser clients persist local `EndoNous` replicas in browser storage and restore state automatically on identity sign-in.
2. **Per-Project Execution Mode Toggle**:
   * **Instance Execution (Default)**: Workers execute on the hosted instance while any running workstation CLI acts as a passive `iroh`/`willow25` replica.
   * **Local Execution**: Workers execute via the native CLI on the developer's workstation with local access to `EndoNous`, working trees, and personal credentials, persisting across browser tab closes.
   * **Offline Local Checkpoint Queue**: When disconnected in Local Execution, the CLI queues checkpoints in an **Embedded Local Store** and flushes them to the **Durable Workflow Engine** and **Primary Relational Store** on reconnect.
3. **Primary Relational Store Role**:
   * Stores durable workflow state, agent charters, identity profiles, ADR records, notification queues, and relational index metadata requiring transactional SQL and real-time notifications.

### Consequences

* Good, because browsers act as encrypted P2P peers with seamless cross-device `EndoNous` recovery and optional workstation execution.
* Bad, because offline local execution introduces delayed checkpoint reconciliation until network connectivity resumes.

### Approval Notes

* **Approved (2026-12-12):** Owner approved the Rust/Leptos WASM, `iroh`/`willow25`/`meadowcap`, and Local CLI architecture.

### Confirmation

* Verified by CI Rust workspace SSR/WASM builds, live relay handshakes between browser peers and the hosted hub, and `EndoNous` recovery after browser storage reset.

## Pros and Cons of the Options

### Option 1: Centralized server storage only
* Good, because centralized SQL queries require no peer synchronization.
* Bad, because it sacrifices P2P data ownership, capability-scoped subspaces, and offline local execution.

### Option 2: Leptos WASM + Self-Hosted P2P Relay/Namespaces + Local CLI Toggle
* Good, because it unifies local-first P2P ownership, team memory indexing, and local workstation execution.
* Bad, because browser constraints require operating a hosted relay and hub peer.
