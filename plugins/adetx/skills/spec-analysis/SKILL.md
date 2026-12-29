---
name: spec-analysis
description: Import OpenAPI 3.x, SQL DDL, or Markdown into Jiku specification drafts, inspect specification impact graphs, and audit project specification health, deterministic logic warnings, and decisions in ADeT X. Use when onboarding existing APIs or schemas, assessing change blast radius, or checking spec completeness and broken links.
---

Analyze specification structure, dependencies, and deterministic quality health in ADeT X, or convert existing technical documents into validated Jiku drafts.

## Preconditions

- Call `get_project` to confirm that `specs` is `active` (and check whether `issues` is `active` if auditing cross-project decisions). Read-only analysis works with `specs:read` (Viewer and above).

## Workflows

### 1. Import existing OpenAPI, SQL DDL, or Markdown into Jiku
1. Call `import_spec_draft` with the source format (`openapi`, `sql`, or `markdown`), input text, target `spec_key`, and (for multi-file Markdown imports) `link_map` to map relative links to `spec_key` values.
   - If the source of truth is a working TypeScript/JavaScript prototype or BDD test suite rather than OpenAPI/SQL/Markdown, use `spec-from-code` (`draft-from-code`) instead.
2. Review the generated Jiku draft, enrich domain rationale or constraints following `spec-authoring`, and run `validate_spec_jiku` to confirm zero syntax, reference, or deterministic logic errors (`logic_checks`).
3. If the user wants to save the draft to ADeT X, switch to `spec-change` and `spec-verify` (`create_branch` -> `add_change` -> `record_verification_evidence` -> `submit_for_review`), and place an index page in the leading specification group when onboarding a multi-page documentation set.

### 2. Assess change impact before editing
1. Call `search_specs` to identify the target `spec_key`.
2. Call `get_impact_graph` to inspect upstream dependents (specifications referencing the target) and downstream dependencies.
3. Call `get_spec_bundle` on affected specifications to verify contracts, constitution rules, and glossary definitions before proposing edits.

### 3. Audit project specification health
1. Call `get_project_analytics` to review implementation progress, TODOs, unresolved questions, `missingFields`, broken `spec://` references, circular references, and `lintWarnings` (including logic issues such as `decision_table_conflict`, `state_unreachable_transition`, `acceptance_case_mismatch`, and oversized Markdown blocks that should be split with `patch_spec`). Use `validate_spec_jiku` on individual pages when checking `ref://` reference validity.
2. Call `list_references` with `attention_only: true` to find external reference materials whose latest revision has not yet been acknowledged by citing specifications (`stale`).
3. If local `.jiku` files and a code repository are available, pair this audit with `spec-verify` (`node adetx.cjs verify <specs> --repo-root .`) to detect `code://` contract drift and cross-page acceptance mismatches.
4. If the `issues` module is `active`, call `list_decisions` to review confirmed decisions, ADRs, and open questions across the project.
5. Report prioritized findings grouped by severity (deterministic logic contradictions, broken links, and circular references first, followed by code drift, stale `ref://` citations, missing fields, lint warnings, and open questions) with exact `spec_key`, `block_id`, and `reference_key` references.

### 4. Inspect and maintain external project references (`ref://`)
1. Call `list_references` (filterable by `query`, `kind` (`file` or `live_url`), or `attention_only`) and `get_reference` (pass `include_content: false` when only metadata, revision history, and citing specs are needed).
2. With `specs:stage` (Editor or Admin), register or replace a reference via `upsert_reference`, update its structured text/table view via `update_reference_view` without changing the source revision, and mark citing specs reviewed via `ack_reference` after verifying impact.
3. Ask the user for explicit confirmation naming the exact `reference_key` before calling `delete_reference` (workspace Admin only; blocked with HTTP 409 if still cited via `ref://` by any `main` or open branch specification).
