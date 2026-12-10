---
name: spec-analysis
description: Import OpenAPI 3.x, SQL DDL, or Markdown into Jiku specification drafts, inspect specification impact graphs, and audit project specification health and decisions in ADeT X. Use when onboarding existing APIs or schemas, assessing change blast radius, or checking spec completeness and broken links.
---

Analyze specification structure, dependencies, and health in ADeT X, or convert existing technical documents into validated Jiku drafts.

## Preconditions

- Call `get_project` to confirm that `specs` is `active` (and check whether `issues` is `active` if auditing cross-project decisions). Read-only analysis works with `specs:read` (Viewer and above).

## Workflows

### 1. Import existing OpenAPI, SQL DDL, or Markdown into Jiku
1. Call `import_spec_draft` with the source format (`openapi`, `ddl`, or `markdown`), input text, target `spec_key`, and (for multi-file Markdown imports) `link_map` to map relative links to `spec_key` values.
2. Review the generated Jiku draft, enrich domain rationale or constraints as requested by the user, and run `validate_spec_jiku` to confirm zero syntax or reference errors.
3. If the user wants to save the draft to ADeT X, switch to the branch-staging flow (`create_branch` -> `add_change` -> `submit_for_review`), and place an index page in the leading specification group when onboarding a multi-page documentation set.

### 2. Assess change impact before editing
1. Call `search_specs` to identify the target `spec_key`.
2. Call `get_impact_graph` to inspect upstream dependents (specifications referencing the target) and downstream dependencies.
3. Call `get_spec_bundle` on affected specifications to verify contracts, constitution rules, and glossary definitions before proposing edits.

### 3. Audit project specification health
1. Call `get_project_analytics` to review implementation progress, TODOs, unresolved questions, `missingFields`, broken `spec://` and `ref://` references, circular references, and `lintWarnings` (such as oversized Markdown blocks that should be split with `patch_spec`).
2. Call `list_references` with `attention_only: true` to find external reference materials whose latest revision has not yet been acknowledged by citing specifications (`stale`).
3. If the `issues` module is `active`, call `list_decisions` to review confirmed decisions, ADRs, and open questions across the project.
4. Report prioritized findings grouped by severity (broken links and circular references first, followed by stale `ref://` citations, missing fields, lint warnings, and open questions) with exact `spec_key`, `block_id`, and `reference_key` references.

### 4. Inspect and maintain external project references (`ref://`)
1. Call `list_references` (filterable by `query`, `kind` (`file` or `live_url`), or `attention_only`) and `get_reference` (pass `include_content: false` when only metadata, revision history, and citing specs are needed).
2. With `specs:stage` (Editor or Admin), register or replace a reference via `upsert_reference`, update its structured text/table view via `update_reference_view` without changing the source revision, and mark citing specs reviewed via `ack_reference` after verifying impact.
3. Ask the user for explicit confirmation naming the exact `reference_key` before calling `delete_reference` (workspace Admin only; blocked with HTTP 409 if still cited via `ref://` by any `main` or open branch specification).
