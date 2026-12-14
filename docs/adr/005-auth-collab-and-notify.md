---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - oauth
  - collaboration
  - chat
  - notifications
  - github-projects
---

# 005. Dual OAuth Linking, Collaborator Invites, Chat Assignment & Notifications

## Context and Problem Statement

ExoFlow supports multi-developer teams managing shared projects, assigning automated worker oversight to collaborators, linking external code repositories and cloud documents, and routing activity notifications across real-time UI, email, and Git hosting channels. Developers need a single cryptographic account capable of linking multiple OAuth identity/storage providers simultaneously without maintaining fragmented logins.

## Decision Drivers

* Allow one cryptographic user identity (`did:peer:4`) to sign in with either **Google** or **GitHub** and link the complementary provider concurrently.
* Connect Google tokens to Drive/Docs context and GitHub tokens to project repositories and optional GitHub Projects tracking.
* Support collaborator email invitations, multi-user collaboration chat with human oversight assignment, and configurable notification cadences across in-app alerts, transactional email, and GitHub issue/PR mentions.

## Considered Options

* **Option 1: Separate single-provider accounts + basic email alerts** — Require separate logins per provider without unified chat assignment or multi-channel notifications.
* **Option 2: Unified Account + Simultaneous Google/GitHub Linking, Invites & Multi-Channel Notifications** — Bind both OAuth tokens encrypted at rest to one `did:peer:4` identity, provide opt-in external project sync alongside native assignment, and unify SSE, email, and GitHub alerts.

## Decision Outcome

Chosen option: **Option 2 (Unified Account + Simultaneous Google/GitHub Linking, Invites & Multi-Channel Notifications)**.

### Architectural Design

1. **Simultaneous OAuth Linking & User Profile**:
   * Users authenticate via Google or GitHub OAuth 2.0 and connect or disconnect either provider independently in their Profile (opened via an avatar-chipped header menu alongside a real-time notification bell).
   * Encrypted OAuth tokens persist in the **Primary Relational Store**, keyed by cryptographic user identity.
   * Profile displays linked external accounts, personal execution credentials, email digest preferences, and collaborator invitation tracking (pending/accepted states, resend/revoke).
2. **Collaboration Chat & Task Assignment**:
   * Multi-user project chat enables collaborators to launch or reference worker workflows and assign human oversight to a team member.
   * Projects optionally mirror assignments to linked GitHub Projects or manage them natively within ExoFlow, with assigner-configured alerts on blockers, approval requests, completion, failure, or model failover.
3. **Notification Delivery Channels**:
   * **In-App (Instant)**: Relational database change notifications stream over SSE directly to the header bell badge and notification drawer.
   * **Transactional & Digest Email**: User Profile controls delivery toggle and cadence (`per action`, `daily`, or `weekly`) dispatched via the configured email relay through scheduled **Durable Workflow Engine** jobs.
   * **GitHub Native Notifications**: On repositories with linked GitHub access, ExoFlow triggers native notifications via issue/PR assignments and `@username` mentions from a distinct actor identity.

### Consequences

* Good, because one unified developer account bridges cloud documents, Git repositories, team chat oversight, and configurable notifications.
* Bad, because GitHub native notifications require repository linkage and permitted issue/PR events, and external OAuth token lifecycles add backend refresh handling.

### Confirmation

* Verified by linking both OAuth providers under one identity, completing a collaborator invitation flow, assigning a worker task in multi-user chat, and validating live SSE, email digest, and repository alerts.

## Pros and Cons of the Options

### Option 1: Separate single-provider accounts + basic email alerts
* Good, because token storage stays minimal.
* Bad, because developers cannot combine cloud doc context and repository automation in a single workflow.

### Option 2: Unified Account + Simultaneous Google/GitHub Linking, Invites & Multi-Channel Notifications
* Good, because unified identity, optional external issue sync, and user-controlled notifications work cohesively.
* Bad, because per-provider token refresh and digest scheduling require additional workflow state.
