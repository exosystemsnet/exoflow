---
status: "accepted"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "infrastructure"
tags:
  - container-bridge
  - model-adapter
  - repository-sync
  - reverse-proxy
---

# 001. Preview Container Bridge, Keyed Worker Dispatch & Repository Sync

## Context and Problem Statement

ExoFlow's production runtime is compiled remotely and served from the production domain, whereas the ephemeral preview container exposes a single port, runs an interpreted bridge process that holds injected runtime secrets, and loses local scratch state across container restarts. ExoFlow needs a self-recovering preview bridge that bootstraps required runtime adapters automatically, dispatches worker tasks cleanly across keyed inference services without exposing credentials, syncs workspace changes to the canonical repository, and proxies the hosted application once deployed.

## Decision Drivers

* Perform heavy compiled builds strictly in CI runners rather than inside the memory-constrained preview container.
* Prevent credential exposure in process logs, standard output, or tracked files.
* Recover external execution binaries and repository mirrors automatically after container resets.
* Reverse-proxy preview traffic to the hosted production domain once live and healthy while preserving workspace repository synchronization.

## Considered Options

* **Option 1: Passive preview page + manual shell tooling** — Leave the preview server static and rely on interactive shell commands for model runs and repository pushes.
* **Option 2: Unified Container Bridge Process** — Use the active preview server process as the authenticated bridge for adapter bootstrapping, loopback-gated keyed worker dispatch, separated repository sync, and conditional production proxying.

## Decision Outcome

Chosen option: **Option 2 (Unified Container Bridge Process)**.

### Architectural Design

1. **Automated Adapter Bootstrapping**:
   * On startup, the bridge verifies and caches required worker CLI binaries outside the tracked repository tree using checksum verification.
2. **Loopback-Gated Dispatch & Telemetry**:
   * Internal endpoints gated strictly to verified loopback requests expose live per-key model discovery, empirical latency and cooldown telemetry, and unbounded worker dispatch across active **Service Credential Accounts**.
   * Remote proxy headers are rejected on internal routes so preview visitors cannot invoke orchestrator endpoints.
3. **Isolated Repository Synchronization**:
   * Repository commits and pushes run through an isolated bare Git directory and ephemeral credential helper outside the working tree, honoring repository ignore rules strictly.
4. **Production Preview Proxying**:
   * Once the production host is healthy and proxying is enabled, preview requests proxy directly to the hosted instance with frame headers adjusted for embedded preview display.

### Consequences

* Good, because the primary orchestrator delegates bounded subtasks and pushes clean repository commits without credential leaks.
* Good, because the preview container self-heals external tooling after ephemeral resets.
* Bad, because loopback authorization and proxy-header rejection checks must be preserved strictly across container updates.

### Approval Notes

* **Approved (2026-12-12):** Owner approved ADR-001 execution.

### Confirmation

* Verified by passing static checks, loopback-gated model catalog and dispatch execution, clean repository sync pushes, and healthy preview startup.

## Pros and Cons of the Options

### Option 1: Passive preview page + manual shell tooling
* Good, because zero bridge logic is required.
* Bad, because interactive shells lack runtime secrets, breaking worker dispatch and repository sync.

### Option 2: Unified Container Bridge Process
* Good, because worker dispatch, repository synchronization, self-healing binaries, and production proxying coexist safely inside the runtime process carrying secrets.
* Bad, because internal loopback enforcement requires ongoing security regression verification.
