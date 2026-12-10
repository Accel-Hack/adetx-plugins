---
name: review-fix
description: Fetch unresolved web review comments in ADeT X, update the referenced specification blocks on a branch, and resolve the addressed comments atomically. Use when addressing reviewer feedback or cleaning up open review comments.
---

Address web review feedback cleanly so specification edits and comment resolutions stay in sync.

## Preconditions

- Verify with `get_project` that the `specs` module is `active` and the user has `editor` or `admin` role with `specs:stage` scope.

## Workflow

1. **Fetch open review comments**
   - Call `get_open_comments` (filter by `spec_key` or `branch_id` when targeting a specific page or branch) to obtain each comment's `id`, target `spec_key`, immutable `block_id`, and feedback text.
2. **Read the current specification**
   - If a working branch already exists for the feedback, call `get_branch` to read the branch state and `page_version`.
   - Otherwise, call `get_spec_bundle` for the official page and create a new working branch with `create_branch`.
3. **Prepare and verify the fixes**
   - Summarize the planned change for each open comment and verify which comments will be resolved.
   - For targeted block updates, prepare `patch_spec` operations against the exact immutable `block_id`.
   - For full-page rewrites, validate the updated Jiku with `validate_spec_jiku` before committing.
4. **Commit fixes and resolve comments atomically**
   - Call `patch_spec` or `add_change` with `resolve_comment_ids` listing only the comment IDs fully addressed by the change.
   - Because validation failure rolls back both the document update and comment resolution, fix any reported errors and retry rather than resolving comments separately.
5. **Resubmit if needed**
   - Check the branch status with `get_branch` and call `submit_for_review` if the branch is ready for Admin approval, sharing the web review URL with the user.

## Safety rules

- Never include a comment ID in `resolve_comment_ids` unless the corresponding feedback has actually been addressed in that commit.
- If a reviewer comment raises a design ambiguity rather than a clear fix, ask the user how to resolve it before modifying the specification.
