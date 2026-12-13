---
status: "proposed"
date: 2026-12-12
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "architecture"
tags:
  - auth
  - google-oauth
  - github-oauth
  - brevo
  - chat
  - notifications
  - github-projects
---

# 005. Dual OAuth Linking, Collaborator Invites, Chat Assignment & Notifications

## Context and Problem Statement

ExoFlow is a collaborative multi-developer factory where team members manage multiple projects together, assign ExoDroid workflows to human managers, link external repositories and documents (GitHub and Google Drive/Docs), and stay informed across in-app, email, and GitHub channels. Because `exonovel` on the shared instance holds no reusable OAuth credentials for ExoFlow, ExoFlow must establish its own Google and GitHub OAuth apps while linking both providers cleanly to a single `did:peer:4` identity.

## Decision Drivers

* Allow one ExoFlow account (`did:peer:4`) to sign in via either **Google** or **GitHub** and simultaneously connect the other provider.
* Use the Google OAuth token for **Google Drive and Google Docs** integration, and the GitHub OAuth token for assigning repositories to ExoFlow projects and optional per-project **GitHub Projects** tracking.
* Provide collaborator email invites via **Brevo** with acceptance status tracked on the user's Profile page (opened from an avatar-chipped dropdown user menu).
* Support 2+ user collaboration chat with ExoDroid-to-human-manager workflow assignment, independent assignee management, and configurable assigner notification rules.
* Deliver instant in-app bell-icon notifications, Profile-configured Brevo email digests (`per_action`, `daily`, `weekly`, or off), and native GitHub notifications when a GitHub token and repo are linked.

## Considered Options

* **Option 1: Separate single-provider accounts + basic email alerts** — Force users to maintain separate Google and GitHub logins without cross-channel notification preferences.
* **Option 2: Unified `did:peer:4` Account with Simultaneous Google/GitHub Linking, Brevo Invites & Multi-Channel Notifications** — Bind multiple OAuth connections to one `did:peer:4` identity, provide per-repo GitHub Projects opt-in (with native ExoFlow assignment fallback), and unify SSE, Brevo, and GitHub notifications.

## Decision Outcome

Chosen option: **Option 2 (Unified `did:peer:4` Account with Simultaneous Google/GitHub Linking, Brevo Invites & Multi-Channel Notifications)**, because developers routinely need Google Docs context and GitHub repo/Project sync under a single team identity.

### Architectural Design

1. **Manual OAuth Clients & Simultaneous Linking**:
   * **Google OAuth 2.0 Web Client** (created manually under `exosystemsnet@gmail.com` in Google Cloud Console):
     * Callback URI: `https://exoflow.exosystems.net/api/auth/google/callback`
     * Identity scopes (`openid email profile`) plus incremental offline consent (`access_type=offline`, `prompt=consent`) for Google Drive and Google Docs (`drive.file`, `documents.readonly` / `drive.readonly` as approved in consent).
   * **GitHub OAuth App** (created manually under `exosystemsnet`):
     * Callback URI: `https://exoflow.exosystems.net/api/auth/github/callback`
     * Scopes: `read:user`, `user:email`, `repo`, `project` (for assigning repos and optional GitHub Projects sync).
   * Both tokens persist encrypted at rest in Neon PostgreSQL (`connected_apps` keyed by `did_peer`), allowing users to connect, inspect, or disconnect either provider independently from their Profile page.
2. **Avatar-Chipped User Menu & Profile**:
   * Header renders an avatar-chipped dropdown user menu linking to the Profile page (plus a header **bell icon** with live unread badge).
   * Profile displays linked Google/GitHub accounts, personal execution API keys, email notification cadence, and **Brevo collaborator invitations** (sent status, pending/accepted timestamps, resend/revoke).
3. **Collaboration Chat & Task Assignment**:
   * Multi-user (2+) project chat allows any collaborator to spin up or reference an ExoDroid workflow and assign human oversight to a collaborator.
   * **Per-Project GitHub Projects Choice**: If a GitHub token is linked and the project opts into GitHub Projects sync, assignments mirror to GitHub Issues/Projects; otherwise, collaborator-to-droid assignment runs natively inside ExoFlow.
   * **Independent Management + Notification Rules**: Once assigned, the assignee manages the droid workflow independently, while the assigner attaches notification triggers (on blocker, ADR approval needed, completion, failure, or model fallback).
4. **Notification Delivery Channels**:
   * **In-App (Instant)**: PostgreSQL `NOTIFY` (`PgListener` over `DATABASE_URL_UNPOOLED`) → SSE pushes events immediately to increment the header bell icon and notification drawer.
   * **Brevo Email**: User Profile selects `enabled` (`yes`/`no`) and frequency (`per_action` | `daily` | `weekly`); DBOS scheduled/transactional jobs dispatch via `BREVO_API_KEY`.
   * **GitHub Native Notifications**: When a project links a GitHub repository and token, ExoFlow triggers native GitHub notifications indirectly via GitHub Issue/PR assignments and `@username` comments (performed under an actor token distinct from the recipient, because GitHub's API provides no standalone arbitrary notification endpoint and suppresses self-notifications).

### Consequences

* Good, because one developer identity spans Google Docs, GitHub repos/Projects, collaborator chat, and local/remote droid execution seamlessly.
* Good, because notification cadence respects user attention while keeping in-app bell alerts instantaneous.
* Bad, because GitHub native notifications only fire on projects linked to a GitHub repository where Issue/PR events are permitted.

### Confirmation

* Verified by linking both Google and GitHub OAuth tokens onto one `did:peer:4` profile, sending and accepting a Brevo collaborator invite, assigning a droid task in 2+ user chat, verifying instant SSE bell increment + Brevo delivery according to Profile cadence, and toggling per-project GitHub Projects sync.

## Pros and Cons of the Options

### Option 1: Separate single-provider accounts + basic email alerts
* Good, because OAuth token storage is simpler.
* Bad, because developers cannot combine Google Docs context with GitHub repo/Project tracking in one workflow.

### Option 2: Unified `did:peer:4` Account with Simultaneous Google/GitHub Linking, Brevo Invites & Multi-Channel Notifications
* Good, because it delivers unified identity, optional GitHub Projects integration, Brevo invite tracking, and configurable notifications.
* Bad, because OAuth token refresh, per-provider revocation, and digest scheduling add backend state in Neon/DBOS.
