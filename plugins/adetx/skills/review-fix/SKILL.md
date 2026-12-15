---
name: review-fix
description: Fetch unresolved web review comments in ADeT X, reply or post new block/branch comments, update referenced specification blocks on a branch with deterministic verification, and resolve addressed comments atomically or standalone. Use when addressing reviewer feedback, discussing review threads, or cleaning up open review comments.
---

Address web review feedback cleanly so specification edits, review discussions, deterministic checks, verification evidence, and comment resolutions stay in sync.

## Preconditions

- Verify with `get_project` that the `specs` module is `active` and the user has `editor` or `admin` role with `specs:stage` scope.

## Workflow

1. **Fetch open review comments**
   - Call `get_open_comments` (filter by `spec_key` or `branch_id` when targeting a specific page or branch) to obtain each comment's `id`, `source` (`spec_block` or `branch`), target `spec_key`, immutable `block_id`, `branch_id`, and feedback text (plus existing `replies` on branch threads).
   - Separate comments into:
     - **Spec edits needed** (mechanical/deterministic findings such as Gate 1.5 logic conflicts, unreachable transitions, acceptance mismatches, broken links, or requested content changes), and
     - **Discussion / no-spec-change items** (questions to answer, clarifications, already-addressed feedback, or new review notes to post).
2. **Read the current specification**
   - If a working branch already exists for the feedback, call `get_branch` to read the branch state and `page_version`.
   - Otherwise, call `get_spec_bundle` for the official page and create a new working branch with `create_branch` if specification edits are required.
3. **Prepare and deterministically verify the fixes**
   - Summarize the planned action for each open comment (edit + atomic resolve, reply only, or reply + standalone resolve) and confirm which comments will be resolved.
   - If a reviewer comment exposes an unconfirmed requirement trade-off rather than a clear fix, run a short `spec-grill` round with the user before editing (or post clarifying questions back on the thread via `add_review_comment`).
   - For targeted block updates, prepare `patch_spec` operations against the exact immutable `block_id`.
   - For full-page rewrites (or edits touching `decision_table`, `state_transitions`, `permission_matrix`, or `acceptance_criteria`), validate with `validate_spec_jiku` and confirm zero `logic_checks` issues and no unintended behavioral regressions.
4. **Commit fixes or reply / resolve comments**
   - **When a specification edit addresses the comment**: call `patch_spec` or `add_change` with `resolve_comment_ids` listing only the comment IDs fully addressed by that commit. Because validation failure rolls back both the document update and comment resolution, fix any reported errors and retry rather than resolving separately.
   - **To reply or post new comments**: call `add_review_comment`:
     - Reply to an existing branch/change-request thread with `parent_id` (works on any non-deleted branch, whether or not a change request exists).
     - Post a new comment on any non-deleted branch/change request with `branch_id` (add `spec_key` + `block_id` to anchor to a changed block on that branch).
     - Post a new official specification block comment with `spec_key` + `block_id` (omit `branch_id`; passing the initial virtual `main:<project_id>` before any default-branch switch also routes to the official spec block).
   - **When no specification edit is needed**: optionally reply via `add_review_comment`, then call `resolve_review_comment` (`comment_id`, default `status: "resolved"`, or `status: "open"` to reopen) to update the comment state standalone without touching the spec.
5. **Refresh verification evidence and resubmit if needed**
   - If logic, contracts, or tests were updated, re-run `spec-verify` (including `record_verification_evidence`) so the latest branch revision carries fresh empirical proof.
   - Check the branch status with `get_branch` and call `submit_for_review` if the branch is ready for Admin approval, sharing the web review URL with the user.

## Safety rules

- Never include a comment ID in `resolve_comment_ids` unless the corresponding feedback has actually been addressed in that commit.
- Never resolve a comment standalone with `resolve_review_comment` when a specification change is still required; fix the spec and use `resolve_comment_ids` instead.
- If a reviewer comment raises a design ambiguity rather than a clear fix, ask the user how to resolve it before modifying the specification or resolving the thread.
