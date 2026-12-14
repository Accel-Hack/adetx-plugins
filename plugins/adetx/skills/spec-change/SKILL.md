---
name: spec-change
description: Create or update structured Jiku specifications in ADeT X safely using branches, deterministic syntax and logic validation, behavioral diff review, conflict resolution, and web review submission. Use when drafting new specs, editing existing specification pages, or resolving branch conflicts.
---

Follow ADeT X's verified branch-and-review workflow whenever creating or modifying specifications.

## Preconditions

- Confirm with `get_project` that the `specs` module is `active` and the user has `editor` or `admin` role with `specs:stage` scope.
- Never attempt to edit `main` directly; all changes must be staged on a working branch and approved in the ADeT X web UI by an Admin.
- Choose the right entry point before writing full Jiku:
  - If requirements or edge cases are still ambiguous, run `spec-grill` first to interview the user and compare concrete prototypes before authoring.
  - If you already have a working code prototype or BDD test suite, run `spec-from-code` to extract a Jiku draft deterministically rather than transcribing by hand.

## Workflow

1. **Understand Jiku syntax and existing context**
   - Call `get_authoring_guide` or `get_spec_schema` (optionally filtered with `block_types`) when drafting unfamiliar block types.
   - For existing pages, call `get_spec_bundle` (or `get_branch` if continuing an existing branch) to read the current Jiku source, related specs, project constitution, glossary, and `page_version`.
   - Before modifying a widely referenced page, call `get_impact_graph` to inspect dependent specifications.
   - Express business rules, lifecycles, permissions, and examples in machine-checkable blocks (`decision_table`, `state_transitions`, `permission_matrix`, `acceptance_criteria` with `[case]`) instead of prose alone so Gate 1.5 and CLI verification can check them with zero AI tokens.
2. **Validate syntax, references, and deterministic logic before committing**
   - Validate full Jiku drafts with `validate_spec_jiku` to catch syntax errors, broken `spec://<spec_key>#<block_id>` or `ref://<reference_key>` links, missing uploaded images, missing recommended fields, invisible characters, and deterministic logic issues (`logic_checks`: `decision_table_conflicts`, `unreachable_transitions`, `acceptance_case_mismatches`).
   - Confirm before calling `upload_spec_asset` if an asset with the same filename already exists under the target `spec_key` (uploading overwrites without history).
3. **Create or select a branch and stage changes**
   - Call `create_branch` for new work (pass `issue_ids` when implementing decided issues so issue statuses advance automatically on submission and approval).
   - Use `add_change` for new pages (`expected_version: null`) or full-page rewrites (`expected_version: <page_version>`).
   - Use `patch_spec` for targeted block or metadata edits without resending the whole page (prefer `replace_text` inside `block_ops` for small wording fixes).
   - Use `dry_run: true` when you want to verify reference checks (`link_errors`) before saving. If `overlapping_branches` is returned, inform the user that another branch edits the same page.
4. **Resolve `main` conflicts when needed**
   - Call `merge_main` with `branch_id` and `expected_revision`.
   - If `status` is `needs_resolution`, inspect `base`, `proposal`, `current`, `result`, and `conflicts`, agree on the resolution with the user, and rerun `merge_main` with `expected_revision`, `expected_official_revision`, `reason`, and `resolutions`.
5. **Verify empirically and submit for review**
   - Run `spec-verify` (checking behavioral diff, exporting BDD test oracles if logic changed, checking `code://` contract drift, and recording evidence via `record_verification_evidence`) so reviewers see factual proof alongside the diff.
   - Call `submit_for_review` with `branch_id` and `expected_revision` (or `create_change_request` when targeting another branch).
   - Share the returned web review `url` so an Admin can inspect the Behavioral Diff and Verification Evidence and approve the change into `main`.

## Safety rules

- Ask the user for explicit confirmation before calling destructive tools (`delete_branch`, `delete_spec_group`, `delete_reference`, or overwriting an existing asset via `upload_spec_asset`), naming the exact `branch_id`, `group_key`, `reference_key`, or `spec_key` / filename first.
- Preserve stable block IDs (`#block_id`) so incoming `spec://` references stay intact across edits.
