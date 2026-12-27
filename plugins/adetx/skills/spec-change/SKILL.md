---
name: spec-change
description: Stage validated Jiku specification updates safely on ADeT X working branches, apply targeted block patches, resolve main branch conflicts, stage implementation status updates, and submit for Admin web review. Use when creating branches, committing authored specs, patching existing blocks, or resolving merge conflicts.
---

Follow ADeT X's verified branch-and-review workflow whenever staging or submitting specification changes.

## Preconditions

- Confirm with `get_project` that the `specs` module is `active` and the user has `editor` or `admin` role with `specs:stage` scope.
- Never attempt to edit `main` directly; all changes must be staged on a working branch and approved in the ADeT X web UI by an Admin.
- Choose the right upstream skill before staging:
  - If requirements or design decisions are still open, run `issue-workflow` / `spec-grill` first to confirm the decision (`spec_ready`).
  - If you already have a working code prototype or BDD test suite, run `spec-from-code` to extract a Jiku draft deterministically.
  - When designing new pages, choosing among the 40 structured block types, or structuring content into Jiku, follow `spec-authoring`.

## Workflow

1. **Read current context and assess blast radius**
   - For existing pages, call `get_spec_bundle` (use `outline: true` + `block_ids` on large pages, or `include_jiku: true` for canonical Jiku) or `get_branch` (if continuing a working branch) to obtain the current `page_version`, related specs, constitution, and glossary.
   - Before modifying a widely referenced page, call `get_impact_graph` (with optional `anchor`) to inspect dependent specifications.
   - Follow `spec-authoring` rules for page hierarchy, structured block selection, immutable `#block_id` anchors, and targeted `get_spec_schema(block_types: [...])` lookups.
2. **Validate syntax, references, and deterministic logic before committing**
   - Validate full Jiku drafts with `validate_spec_jiku` to catch syntax errors, broken `spec://<spec_key>#<block_id>` or `ref://<reference_key>` links, missing uploaded images, missing recommended fields, invisible characters, and deterministic logic issues (`logic_checks`: `decision_table_conflicts`, `unreachable_transitions`, `acceptance_case_mismatches`).
   - Confirm before calling `upload_spec_asset` if an asset with the same filename already exists under the target `spec_key` (uploading overwrites without history).
3. **Create or select a branch and stage changes**
   - Call `create_branch` for new work (pass `issue_ids` when implementing decided issues so issue statuses advance automatically on submission and approval).
   - Use `add_change` for new pages (`expected_version: null`) or full-page rewrites (`expected_version: <page_version>`). If a large multi-page `dry_run` exceeds 1 MB and returns `split_plan` (`dependency_ordered: true`), follow the returned batch order.
   - Use `patch_spec` for targeted block or metadata edits without resending the whole page (`replace_text` for small wording fixes, `update_item` for single field/screen attribute updates, `split` to break `oversized_markdown` blocks by heading).
   - Use `update_spec_status` with `branch_id` when staging `impl_status` / `impl_ref` updates alongside branch edits so they apply on approval.
   - Use `dry_run: true` when you want to verify reference checks (`link_errors`) before saving. If `overlapping_branches` is returned, inform the user that another branch edits the same page.
4. **Resolve `main` conflicts when needed**
   - Call `merge_main` with `branch_id` and `expected_revision`.
   - If `status` is `needs_resolution`, inspect `base`, `proposal`, `current`, `result`, and `conflicts`, agree on the resolution with the user, and rerun `merge_main` with `expected_revision`, `expected_official_revision`, `reason`, and `resolutions` (using `action` or full `jiku`, plus `partial: true` for large conflict sets).
5. **Verify empirically and submit for review**
   - Run `spec-verify` (checking behavioral diff, `get_spec_readiness`, BDD test oracles, `code://` contract drift, and recording evidence via `record_verification_evidence`) so reviewers see factual proof alongside the diff.
   - Call `submit_for_review` with `branch_id` and `expected_revision` (or `create_change_request` when targeting another branch).
   - Share the returned web review `url` so an Admin can inspect the Behavioral Diff and Verification Evidence and approve the change into `main`.

## Safety rules

- Ask the user for explicit confirmation before calling destructive tools (`delete_branch`, `delete_spec_group`, `delete_reference`, or overwriting an existing asset via `upload_spec_asset`), naming the exact `branch_id`, `group_key`, `reference_key`, or `spec_key` / filename first.
- Preserve stable block IDs (`#block_id`) so incoming `spec://` references stay intact across edits.
