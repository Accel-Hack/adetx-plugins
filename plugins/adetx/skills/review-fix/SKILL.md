---
name: review-fix
description: Fetch unresolved web review comments in ADeT X, update the referenced specification blocks on a branch, verify deterministic logic and behavioral diffs, and resolve the addressed comments atomically. Use when addressing reviewer feedback or cleaning up open review comments.
---

Address web review feedback cleanly so specification edits, deterministic checks, verification evidence, and comment resolutions stay in sync.

## Preconditions

- Verify with `get_project` that the `specs` module is `active` and the user has `editor` or `admin` role with `specs:stage` scope.

## Workflow

1. **Fetch open review comments**
   - Call `get_open_comments` (filter by `spec_key` or `branch_id` when targeting a specific page or branch) to obtain each comment's `id`, target `spec_key`, immutable `block_id`, and feedback text.
   - Separate mechanical/deterministic findings (e.g., Gate 1.5 logic conflicts, unreachable transitions, acceptance mismatches, broken links) from qualitative design ambiguities.
2. **Read the current specification**
   - If a working branch already exists for the feedback, call `get_branch` to read the branch state and `page_version`.
   - Otherwise, call `get_spec_bundle` for the official page and create a new working branch with `create_branch`.
3. **Prepare and deterministically verify the fixes**
   - Summarize the planned change for each open comment and confirm which comments will be resolved.
   - If a reviewer comment exposes an unconfirmed requirement trade-off rather than a clear fix, run a short `spec-grill` round with the user before editing.
   - For targeted block updates, prepare `patch_spec` operations against the exact immutable `block_id`.
   - For full-page rewrites (or edits touching `decision_table`, `state_transitions`, `permission_matrix`, or `acceptance_criteria`), validate with `validate_spec_jiku` and confirm zero `logic_checks` issues and no unintended behavioral regressions.
4. **Commit fixes, reply, and resolve comments**
   - When a comment requires a specification edit, call `patch_spec` or `add_change` with `resolve_comment_ids` listing only the comment IDs fully addressed by the change. Because validation failure rolls back both the document update and comment resolution, fix any reported errors and retry rather than resolving comments separately.
   - When replying to a branch or change-request review thread, call `add_review_comment` with `parent_id` (and omit `spec_key`/`block_id`); when posting a follow-up note on an official specification block comment, call `add_review_comment` with `spec_key` and `block_id` instead of `parent_id`. For feedback that requires no specification edit (such as clarifications or already-satisfied items), post a reply/note via `add_review_comment` and close the thread individually with `resolve_review_comment`.
5. **Refresh verification evidence and resubmit if needed**
   - If logic, contracts, or tests were updated, re-run `spec-verify` (including `record_verification_evidence`) so the latest branch revision carries fresh empirical proof.
   - Check the branch status with `get_branch` and call `submit_for_review` if the branch is ready for Admin approval, sharing the web review URL with the user.

## Safety rules

- Never include a comment ID in `resolve_comment_ids` or call `resolve_review_comment` unless the corresponding feedback has actually been addressed or explicitly clarified.
- If a reviewer comment raises a design ambiguity rather than a clear fix, ask the user how to resolve it before modifying the specification.
