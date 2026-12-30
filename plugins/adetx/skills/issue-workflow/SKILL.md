---
name: issue-workflow
description: Drive decisions from ADeT X issues—triage issues and meeting minutes, capture structured comparison sheets and interactive A/B prototypes on issues, confirm design decisions into spec_ready (or wont_do), promote agreed decisions into specifications via spec-authoring, and track milestones. Use when starting from an issue, facilitating a design decision, recording meeting minutes, or managing milestones.
---

Turn issues and meeting discussions in ADeT X into explicit, verifiable decisions—and promote confirmed decisions cleanly into structured specifications and linked branches.

## Preconditions

- Call `get_project` first and confirm that the `issues` module is `active` (requires a plan with issue management enabled) and that the user has sufficient role and scope.
- Check whether `specs` is also `active` when linking specifications or promoting decisions into spec branches.

## Workflows

### 1. Investigate, check prior decisions, and claim an issue
1. Call `list_issues` and `get_issue` (use `fields` and `comments_limit` to stay lightweight when only checking status) to inspect background, comments, worksheets (`sheets`), attached references, linked specifications, `linkedBranches`, and `linkedPullRequests`.
2. Call `list_decisions` (and `search_specs` / `get_spec_bundle` if `specs` is active) to confirm no existing ADR, confirmed issue decision, or constitution rule conflicts with the topic.
3. Before claiming an issue, check `status`, recent comments, and `linkedBranches` to verify nobody else is already working on it.
4. Claim an `open` issue by posting a brief start notice via `add_issue_comment` (or `update_issue` with `comment`), which advances the issue from `open` to `discussing` so concurrent sessions can see work is in progress.

### 2. Explore trade-offs on the issue with structured worksheets and references
1. If the issue contains ambiguous requirements or competing options, run `spec-grill` directly on the issue rather than debating in long comment walls.
2. Attach external source files or live URLs with `upsert_issue_reference` (pass `expected_revision` equal to `latestVersion` when uploading a new revision).
3. Save structured option comparisons, rules, or prototypes on the issue with `upsert_issue_sheet`:
   - Use `compare`, `decision_table`, `state_transitions`, `table`, or `checklist` blocks to capture concrete trade-offs and edge cases (link `source_reference_key` when derived from an attached reference).
   - For interactive UX or flow evaluation, register Option A / Option B sheets using `block: { type: "html", interactive: true, source: "..." }` (self-contained single HTML without external network calls, connected to Jiku rules via `window.adetx`) so stakeholders can compare side-by-side and vote.
   - Always pass `expected_revision: 0` (or omit) on creation and the current `latestVersion` when revising an existing sheet. Remember that `closed` issues are locked.

### 3. Confirm the decision (`spec_ready` or `wont_do`) and promote to specs
1. Once stakeholders agree on a direction, call `update_issue` with `decision_summary`, `decision_rejected`, and `decision_spec_impact`, and set `confirm_decision: true` to lock the decision and transition the issue to `spec_ready`.
   - When deciding intentionally not to implement an issue, record the rationale explicitly with `status: "wont_do"` and `decision_summary` so the rejection is preserved as a confirmed decision.
   - Use `comment` on `update_issue` to record context in the same call (do not combine `comment` and `close_note`).
2. If `specs` is `active` and specification updates are needed:
   - Hand off to `spec-authoring` to translate the confirmed decision and worksheets into structured Jiku blocks (including a `decision_record` ADR block for long-term architectural decisions).
   - Stage the updates via `spec-change` (`create_branch` with `issue_ids` or `link_issue_branch`) and run `spec-verify` before submitting. Submitting moves linked issues to `in_review`, and Admin web approval closes them automatically.

### 4. Triage meeting minutes into issues and decisions
1. Call `create_minutes` (or read existing entries via `list_minutes` / `get_minutes`) to store summaries, transcripts, and structured items (`decision`, `issue_candidate`, `spec_impact`).
2. Cross-check against existing issues (`list_issues`) and specifications (`search_specs` if `specs` is active) to avoid duplicates.
3. File unresolved topics with `create_issue` / `create_issues` (inspecting returned `similar` candidates), update existing issues via `add_issue_comment` / `update_issue`, and promote agreed spec impacts through `spec-authoring` and `spec-change`.

### 5. Track milestones
- Use `list_milestones` and `get_milestone` to inspect progress, blockers, linked specs, branches, and confirmed decisions.
- Use `create_milestone`, `update_milestone`, and `complete_milestone` (including carryover of unfinished issues) to manage release cycles.

## Safety rules

- Prefer `add_specs` and `remove_spec_keys` over full-array replacement with `set_issue_specs`. Always read current links with `get_issue` and confirm with the user before replacing or clearing links via `set_issue_specs`.
- Prefer `append_items` over full-array `items` replacement on `update_minutes` (passing `items: []` deletes all unapplied structured items); read current items via `get_minutes` and confirm before replacing.
- Always confirm exact target keys/IDs with the user before calling Admin-only destructive tools: `delete_issue`, `delete_issue_sheet`, `delete_issue_reference`, `delete_milestone`, and `delete_minutes`.
