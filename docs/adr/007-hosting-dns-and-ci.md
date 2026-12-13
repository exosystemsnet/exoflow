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
  - tencent-cloud
  - hostinger-dns
  - github-actions
  - systemd
  - ci-cd
---

# 007. Production Hosting (`exoflow.exosystems.net`), Hostinger DNS & GitHub Actions CI/CD

## Context and Problem Statement

ExoFlow runs in production at `https://exoflow.exosystems.net`, co-hosted on the same `2 GB` RAM Tencent Cloud Lighthouse Linux instance (`43.157.89.31`) whose permanent workload alongside ExoFlow is `exonovel` (serving on `127.0.0.1:3001`; `ExoFactory` is temporary/exploratory and will retire once ExoFlow is operational, so it is excluded from permanent capacity planning). Authoritative DNS for `exosystems.net` is hosted at **Hostinger** (`ns1.dns-parking.com`, `ns2.dns-parking.com`). All Rust/Leptos compilation and artifact packaging run in GitHub Actions under `exosystemsnet/exoflow`. Both permanent applications must remain cleanly isolated on disk, ports, systemd units, memory cgroups, and environment files, while Lighthouse firewall/host configuration uses Tencent Cloud `oc-worker` (`QcloudLighthouseFullAccess`, `QcloudCOSFullAccess`).

## Decision Drivers

* Isolate ExoFlow completely from `exonovel` on the shared `2 GB` Linux host (`/opt/exoflow/`, dedicated local ports separate from `exonovel`'s `3001`, dedicated systemd units, separate reverse-proxy vhost, and bounded systemd memory caps alongside `zram`/swap) while excluding retiring `ExoFactory` from permanent load budgets.
* Align production durability with the unified Python `dbos` + `psycopg[binary]` + `sqlite3` engine (`ADR-003` & `ADR-008`) inside an isolated `exoflow` Neon PostgreSQL database—eliminating any Node/TS sidecar rewrite or runtime drift.
* Provision DNS (`exoflow.exosystems.net` -> `43.157.89.31`) in **Hostinger DNS** (authoritative `ns1/ns2.dns-parking.com` via `HOSTINGER_API_TOKEN` or Hostinger agent) and manage Lighthouse firewall/ports (HTTP/HTTPS + `iroh-relay` ports) via active Tencent Cloud **`oc-worker`** credentials.
* Compile and test exclusively in GitHub Actions (`cargo check` SSR & WASM, `cargo test`, `cargo leptos build --release`) and deploy immutable release packages to the host via SSH (`DEPLOY_HOST`, `DEPLOY_KEY`, `DEPLOY_USER=root`).
* Publish structured CI and deploy failure diagnostics directly to GitHub Check Runs so orchestration agents read failures via API without manual log copy-pasting.

## Considered Options

* **Option 1: On-instance `cargo build` + manual Nginx/DNS edits** — Pull git directly onto the Lighthouse host and compile Rust on the production box.
* **Option 2: GitHub Actions Immutable Artifact Deploy + Isolated `/opt/exoflow/` Host Stack, Python DBOS Worker & Automated DNSPod** — Compile/test in GitHub Actions, ship verified release packages + Python `dbos` worker over SSH, isolate `/opt/exoflow/` from `/opt/exonovel/` within explicit `2 GB` cgroup/`zram` memory guardrails, and automate `exoflow.exosystems.net` DNS via Tencent `oc-worker`.

## Decision Outcome

Chosen option: **Option 2 (GitHub Actions Immutable Artifact Deploy + Isolated `/opt/exoflow/` Host Stack, Python DBOS Worker & Automated DNSPod)**, because building on GitHub runners avoids CPU/RAM spikes on the `2 GB` instance shared permanently with `exonovel` and keeps the Python DBOS runtime unified from local `/console` through production.

### Architectural Design

1. **Host Isolation & `2 GB` Memory Envelope on `43.157.89.31`**:
   * Application root: `/opt/exoflow/` (Rust binary, WASM `site/`, `docs/`, Python `dbos` worker + venv, `/opt/exoflow/env` `0600`).
   * Persistent data root: `/var/lib/exoflow/` (`exonous.db`, `endonous.db`, per-project MCP index directories, isolated droid git worktrees).
   * Coordinated systemd units with explicit `MemoryHigh`/`MemoryMax` cgroup caps and host `zram`/swap safety net:
     * `exoflow-server.service` (Leptos SSR + Axum API on `127.0.0.1:3002`, distinct from `exonovel`'s `3001`; compact static target)
     * `exoflow-dbos.service` (Python `dbos` + `psycopg[binary]` durable workflow worker on `127.0.0.1:3003`, unified with `ADR-003` & `ADR-008`)
     * `exoflow-iroh-relay.service` (Self-hosted `iroh-relay` bridged over TLS reverse proxy + required QUIC/STUN firewall ports)
     * Supervised external MCP units/runners (`LadybugDB` with `LADYBUG_MAX_OPEN_DBS=3` / `LADYBUG_IDLE_UNLOAD_SEC=900` per `ADR-003`, `codebase-memory-mcp`, and lazy-loaded optional System-1 ONNX scorer per `ADR-004`)
   * Reverse proxy vhost for `exoflow.exosystems.net` (HTTPS TLS + WebSocket/SSE pass-through + `iroh-relay` routing), never altering `exonovel`'s existing vhost or systemd configuration.
2. **DNS (Hostinger) & Cloud Firewall Automation (`oc-worker`)**:
   * Provision the DNS `A` record for `exoflow.exosystems.net` → `43.157.89.31` (TTL `300`, DNS-only / no proxy interstitial) in **Hostinger DNS** (`ns1.dns-parking.com` / `ns2.dns-parking.com`).
   * Use Tencent Cloud `oc-worker` API credentials (`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY` with Lighthouse permissions) to verify/open required HTTP/HTTPS and `iroh-relay` firewall ports on `43.157.89.31`.
3. **GitHub Actions Pipeline (`.github/workflows/deploy.yml` & `.github/dependabot.yml`)**:
   * Runs `cargo check -p exoflow-server --all-targets --features ssr`, `cargo check -p exoflow-frontend --target wasm32-unknown-unknown --features hydrate`, `cargo test`, `cargo leptos build --release`, validates Python `dbos` worker syntax (`py_compile`), and packages immutable release artifacts.
   * Deploys to `/opt/exoflow/` over SSH (`DEPLOY_HOST`, `DEPLOY_KEY`, `root`), runs `/api/health` SHA parity checks (`gitSha == github.sha`), and publishes failure diagnostics to GitHub Check Runs (`checks: write`).
   * Dependabot scoped to `versioning-strategy: "lockfile-only"` weekly for installed `Cargo.lock` and GitHub Actions (plus `cleanup-dependabot.yml` on closed PRs), leaving external/uninstalled tooling discovery to ExoFlow's Stack Scanner.
4. **AI Studio Live Preview Switch**:
   * Once `https://exoflow.exosystems.net/api/health` is verified live, activate `EXOFLOW_PROXY_ENABLED=1` in the AI Studio bridge (`ADR-001`) so the AI Studio preview renders the live `exoflow.exosystems.net` application directly.

### Consequences

* Good, because `exonovel` experiences zero port, directory, or build-CPU interference on the shared `2 GB` server while transient `ExoFactory` load does not distort permanent sizing.
* Good, because rollbacks and SHA-verified deployments remain deterministic and reproducible from GitHub Actions, and production runs the exact same Python `dbos` runtime as `ADR-008`.
* Bad, because adding an `iroh-relay`, Python `dbos` worker, and MCP runners on a `2 GB` RAM host alongside `exonovel` requires strict systemd cgroup memory bounds, idle eviction, and `zram`/swap discipline.

### Confirmation

* Verified by public DNS resolving `exoflow.exosystems.net` → `43.157.89.31`, `exoflow-server` + `exoflow-dbos` + `exoflow-iroh-relay` active in `systemd` under configured `MemoryHigh`/`MemoryMax` caps + `zram`, `https://exoflow.exosystems.net/api/health` matching `github.sha`, `exonovel` remaining healthy on `127.0.0.1:3001`, and AI Studio port `3000` proxying `exoflow.exosystems.net` cleanly.

## Pros and Cons of the Options

### Option 1: On-instance `cargo build` + manual Nginx/DNS edits
* Good, because no CI workflow setup is needed initially.
* Bad, because Rust compilation on the shared production instance risks OOM/CPU starvation for `exonovel` and leaves deployments non-reproducible.

### Option 2: GitHub Actions Immutable Artifact Deploy + Isolated `/opt/exoflow/` Host Stack & Hostinger/Lighthouse Automation
* Good, because compilation runs free on GitHub Actions, deployments are SHA-verified, and `exonovel` stays completely isolated.
* Bad, because GitHub Actions secrets (`DEPLOY_HOST`, `DEPLOY_KEY`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`) must be provisioned in `exosystemsnet/exoflow`.
