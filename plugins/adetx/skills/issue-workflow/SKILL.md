---
name: issue-workflow
description: Triage ADeT X issues, meeting minutes, milestones, and design decisions, run grill-driven discovery for ambiguous discussions, confirm decisions into spec_ready state, and link verified specification change branches. Use when creating or updating issues, recording meeting minutes, planning milestones, or turning discussions into verified specification updates.
---

Manage issues, decisions, milestones, and meeting minutes in ADeT X and connect empirically validated decisions to specification branches.

## Preconditions

- Call `get_project` first and confirm that the `issues` module is `active` (requires a plan that enables issue management and project module enabled) and that the user has sufficient role and scope.

## Workflows

### 1. Investigate and start an issue
1. Call `list_issues` and `get_issue` to review background, comments, worksheets, reference materials, linked specifications, and `linkedBranches`.
2. Before claiming an issue, check `status`, recent comments, and `linkedBranches` to verify nobody else is already working on it.
3. Post a brief start notice with `add_issue_comment` (moving an `open` issue into `discussing`) so concurrent sessions can see work is in progress.
4. If the issue contains unresolved trade-offs or vague requirements, run `spec-grill` (interview + concrete option comparison / prototype) or prove the behavior in code via `spec-from-code` before locking in a decision.

### 2. Record and confirm a design decision
1. Once the direction is empirically agreed with the user, call `update_issue` with `decision_summary`, `decision_rejected`, and `decision_spec_impact`, and set `confirm_decision: true` to transition the issue to `spec_ready`.
2. If the `specs` module is also `active`, create or link a specification change branch using `create_branch` (`issue_ids`) or `link_issue_branch`. Run `spec-verify` so the linked branch carries deterministic checks and verification evidence; submitting the branch moves the issue to `in_review`, and web approval closes it automatically.
3. For long-term architectural decisions, also record a `decision_record` (ADR) block in the relevant specification page.

### 3. Triage meeting minutes into issues and specs
1. Call `create_minutes` (or read existing entries via `list_minutes` / `get_minutes`) to store summaries, transcripts, and structured items (`decision`, `issue_candidate`, `spec_impact`).
2. Cross-check against existing items with `list_issues` (and `search_specs` if `specs` is active) to avoid duplicates.
3. File unresolved topics with `create_issue` / `create_issues`, add context with `add_issue_comment`, and stage verified specification updates on a branch when needed.

### 4. Track milestones
- Use `list_milestones` and `get_milestone` to inspect progress, blockers, linked specs, branches, and confirmed decisions.
- Use `create_milestone`, `update_milestone`, and `complete_milestone` (including carryover of unfinished issues) to manage release cycles.

## Safety rules

- Prefer `add_specs` and `remove_spec_keys` over full-array replacement with `set_issue_specs`. Always read current links with `get_issue` and confirm with the user before replacing or clearing links via `set_issue_specs`.
- Always confirm target keys/IDs with the user before calling Admin-only destructive tools: `delete_issue`, `delete_issue_sheet`, `delete_issue_reference`, `delete_milestone`, and `delete_minutes`.
