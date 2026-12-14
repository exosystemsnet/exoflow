---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "infrastructure"
tags:
  - hosting
  - dns
  - ci-cd
  - isolation
  - cgroups
---

# 007. Production Hosting Isolation, Authoritative DNS & CI/CD Artifact Deployment

## Context and Problem Statement

ExoFlow's production service co-resides on a memory-constrained shared Linux **Production Compute Host** alongside an existing permanent co-tenant application, while compilation runs exclusively on CI runners. Both permanent workloads must remain strictly isolated across disks, local ports, service supervisors, memory bounds, and configuration files, paired with automated **Authoritative DNS & Cloud Control** and reproducible immutable CI deployments.

## Decision Drivers

* Isolate ExoFlow completely from permanent co-tenant workloads on the shared host with dedicated service boundaries, local ports, proxy vhosts, and bounded cgroup memory limits backed by swap/compression.
* Run the unified **Durable Workflow Engine** connected to the isolated **Primary Relational Store** rather than duplicating separate sidecar runtimes.
* Automate DNS provisioning through the **Authoritative DNS & Cloud Control** provider and manage required firewall rules via cloud APIs.
* Compile, test, and package immutable release artifacts exclusively in CI pipelines and surface build/deploy failures directly via structured CI checks.

## Considered Options

* **Option 1: On-instance compilation + manual host/DNS configuration** — Compile source code directly on the production host and manage DNS and reverse proxies manually.
* **Option 2: CI Immutable Artifact Delivery + Isolated Host Stack & Automated DNS/Firewall** — Build and verify immutable artifacts in CI, ship releases to an isolated host footprint with cgroup memory caps, and automate DNS/firewall provisioning.

## Decision Outcome

Chosen option: **Option 2 (CI Immutable Artifact Delivery + Isolated Host Stack & Automated DNS/Firewall)**.

### Architectural Design

1. **Co-Tenant Host Isolation & Memory Envelope**:
   * ExoFlow uses dedicated application, persistent data, and secret boundaries separated cleanly from co-tenant applications and directories.
   * Individual systemd services (web server, **Durable Workflow Engine**, P2P relay, and supervised external memory tools) enforce bounded memory cgroup caps, LRU handle limits, idle eviction, and host swap safeguards.
   * Reverse-proxy configuration isolates TLS termination and streaming traffic per domain without altering co-tenant host configs.
2. **DNS & Cloud Firewall Automation**:
   * Authoritative DNS points the production domain directly to the host address without proxy interstitials.
   * Cloud firewall rules open only required HTTP/HTTPS and P2P relay transport ports via scoped provider credentials.
3. **Immutable CI/CD Pipeline**:
   * CI checks compile both server and browser targets, execute automated test suites, validate worker scripts, package immutable artifacts, deploy over SSH, verify commit parity via health checks, and publish structured diagnostics to CI check runs.
   * Automated dependency updates scope strictly to installed lockfiles so runtime tool discovery stays under Tech Stack Card governance.
4. **Preview Bridge Switch**:
   * Once production health parity verifies, the **Workbench Application** preview bridge routes traffic directly to the live production instance (`ADR-001`).

### Consequences

* Good, because co-tenant services experience zero CPU or port contention from builds, and deployments remain deterministic and rollback-safe.
* Bad, because co-hosting P2P relaying, workflow workers, and external memory services within a tight memory ceiling requires strict cgroup caps and idle unloading.

### Confirmation

* Verified by live DNS resolution, active isolated host services within memory caps, post-deploy health parity matching the released commit, intact co-tenant service health, and live preview proxying.

## Pros and Cons of the Options

### Option 1: On-instance compilation + manual host/DNS configuration
* Good, because no CI artifact packaging pipeline is needed initially.
* Bad, because remote compilation on a shared constrained host risks out-of-memory outages and non-reproducible state.

### Option 2: CI Immutable Artifact Delivery + Isolated Host Stack & Automated DNS/Firewall
* Good, because heavy compilation runs off-host, deployments verify deterministically, and co-tenants remain isolated.
* Bad, because CI secrets for deployment and database access must be maintained securely in repository automation settings.
