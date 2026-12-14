---
status: "accepted"
date: 2026-12-14
decision-makers:
  - exonomyapp / exosystemsnet
consulted: []
informed: []
type: "governance"
tags:
  - adr-standards
  - documentation
  - glossary
  - spec
  - plan
---

# 012. Timeless Documentation Standards, Canonical Glossary & Companion Spec Folders

## Context and Problem Statement

Architectural Decision Records lose clarity and become prematurely obsolete when overloaded with specific model rosters, environment variable names, concrete runtime paths, database column definitions, or step-by-step build recipes. Repeating rationale across sections further bloats documents that should concisely state architectural intent, trade-offs, and required outcomes. ExoFlow needs strict separation between timeless architectural assertions, canonical cross-document terminology, and concrete implementation artifacts.

## Decision Drivers

* Keep every ADR timeless so its assertions remain valid even as models, tools, storage engines, schemas, or file layouts evolve.
* Separate **Architectural Decision Records** (desired end state and governance constraints) from companion **Specification** and **Plan** documents.
* Eliminate cross-section repetition so ADRs remain concise, readable, and free of incidental system internals.
* Anchor recurring operational concepts to a single canonical vocabulary maintained alongside current concrete mappings in a repository glossary.
* Organize growing ADR families cleanly so parent ADRs, child subADRs, Specifications, and Plans cross-reference predictably.

## Considered Options

* **Option 1: Keep all technical specs, tool/model names, and variables inside monolithic ADRs** — Combine intent, schema details, and step-by-step plans inside each ADR file.
* **Option 2: Timeless Outcome-Only ADRs + Repository Glossary + Folder-Scoped Companion Specs & Plans** — Restrict ADRs to timeless outcomes using canonical terminology, define concrete mappings in a repository glossary, and house companion Specification and Plan documents inside parent ADR folders whenever subADRs exist.

## Decision Outcome

Chosen option: **Option 2 (Timeless Outcome-Only ADRs + Repository Glossary + Folder-Scoped Companion Specs & Plans)**.

### Standards & Rules

1. **Timeless, Outcome-Focused ADRs**:
   * ADRs declare strategic intent, desired system capabilities, operational invariants, and decision trade-offs.
   * ADRs MUST NOT name specific AI models, expose environment variables or credentials, cite filesystem/code/UI/schema internals as examples, or embed step-by-step implementation plans.
   * Named technologies appear in ADRs strictly when selecting a core architecture or protocol intentionally; ongoing operations reference canonical terms defined in the repository glossary.
   * Keep prose concise—state each driver, design rule, consequence, and confirmation criterion once without restating identical reasoning across sections.
2. **Repository Glossary Bridge**:
   * A dedicated repository glossary maps every canonical term used across ADRs (such as **Durable Workflow Engine**, **Primary Relational Store**, **Embedded Local Store**, **Knowledge Graph Service**, **Codebase Structural Index**, **Model Execution Adapter**, **Service Credential Account**, and **Browser Automation Engine**) to current concrete implementations, configuration keys, and file paths.
   * When an underlying tool or database changes, only the glossary and companion plan change; ADRs remain valid unless the architectural outcome changes.
3. **Parent ADR Folders & Companion Documents**:
   * Standalone ADRs reside as single files until they birth child subADRs.
   * Whenever an ADR births subADRs, it opens a dedicated subfolder containing its child subADRs along with the parent ADR's companion **Specification** and **Plan** documents.
   * Companion Specification and Plan documents carry all concrete behavioral details, schemas, contracts, and execution steps and cross-reference their parent ADR and sibling subADRs directly.

### Consequences

* Good, because architectural decisions stay durable and auditable independent of library upgrades, database swaps, or AI model turnover.
* Good, because operators and automated agents locate concise intent in ADRs, concrete tooling bridges in the glossary, and build specifics in companion Specifications and Plans.
* Bad, because contributors and authoring agents must verify during document updates that concrete implementation details go into companion documents rather than creeping back into ADRs.

### Approval Notes

* **Approved (2026-12-14):** Owner approved timeless outcome-only ADRs, canonical glossary bridging, and subfolder companion Specification and Plan governance.

### Confirmation

* Verified by presence of the repository glossary, subfolder Specification and Plan support in Workbench parsing, and redundant cross-account audits confirming zero model rosters, secret/variable names, or redundant prose inside ADR documents.

## Pros and Cons of the Options

### Option 1: Keep all technical specs, tool/model names, and variables inside monolithic ADRs
* Good, because only one document per topic exists initially.
* Bad, because ADRs quickly rot into verbose build logs tied to ephemeral models, variable names, and schemas.

### Option 2: Timeless Outcome-Only ADRs + Repository Glossary + Folder-Scoped Companion Specs & Plans
* Good, because every document class serves one clear purpose without repetition or premature staleness.
* Neutral, because maintaining the glossary and companion documents adds lightweight editorial hygiene when stack tools change.
