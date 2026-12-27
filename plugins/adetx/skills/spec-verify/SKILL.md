---
name: spec-verify
description: Run deterministic logic verification, pre-code readiness diagnosis, behavioral diff review, BDD test-oracle export, code-contract drift detection, First-Commit Handoff Pack generation, and verification evidence recording for ADeT X specifications. Use before submitting a branch for review or starting implementation.
---

Verify specifications empirically and deterministically before spending human or AI review effort on prose debate.

## Preconditions

- Call `get_project` to confirm `specs` is `active` and check whether you have `specs:stage` (`editor` or `admin`) to record verification evidence on a branch.
- Identify the target working branch (`list_branches` / `get_branch`) and local `.jiku` files (if running CLI checks).

## Workflow

1. **Run 0-token deterministic syntax, logic, and readiness checks**
   - Call `validate_spec_jiku` on edited pages and inspect `warnings`, `lint_warnings`, and `logic_checks`:
     - `decision_table_conflicts`: overlapping rules under `unique` or conflicting `any` hit policy.
     - `unreachable_transitions`: transitions or multi-axis states that can never fire (including deadlocks).
     - `acceptance_case_mismatches`: concrete `[case]` expectations that contradict the referenced `decision_table`.
   - Call `get_spec_readiness` (passing `branch_id` when checking a working branch) to inspect the project-wide pre-code readiness score (0–100), complexity metrics, decision-table gaps, state deadlocks, APIs lacking permissions, unresolved questions, and Mock API catalog.
   - When working with local `.jiku` files and a code repository, run:
     - `node adetx.cjs verify <spec-paths...> --repo-root <repo-root>` (or local CLI MCP `verify_specs`).
     - This checks Jiku syntax, all Layer 3 logic rules, cross-page `acceptance_criteria` vs. `decision_table` consistency, and `code://` contract drift (missing files or out-of-range `#L<start>-L<end>` anchors).
   - Fix all deterministic errors and logic contradictions first before requesting qualitative review.
2. **Review behavioral diff instead of scanning raw text**
   - Run `node adetx.cjs diff <spec-paths...> --branch <branch_id>` (or omit `--branch` to compare with official `main`) and inspect the `[振る舞い]` behavioral diff summary lines for `decision_table`, `state_transitions`, and `permission_matrix` blocks.
   - Verify that every changed decision outcome, newly added or removed transition, deadlock delta, or permission change matches user intent.
3. **Export BDD test oracles or First-Commit Handoff Pack**
   - Run `node adetx.cjs export-cases <spec-paths...> --output test-oracles.json --check` (or local CLI MCP `export_cases`) to extract machine-readable test fixtures:
     - Decision table rules, conflicts, and coverage gaps.
     - State machine covering traces (positive paths) and blocked negative cases.
     - Acceptance test cases (`[case]`) and permission matrix assertions.
   - When handing off approved or verified specs for implementation, call `get_handoff_pack` (optionally with `branch_id`) to generate the dependency-ordered 4-wave build plan, deterministic test oracles, and shared agent instructions.
   - Run the project's test suite against the exported fixtures or implementation prototype to confirm empirical pass/fail results.
4. **Record structured verification evidence on the branch**
   - Call `record_verification_evidence` (or run `node adetx.cjs verify <spec-paths...> --repo-root <repo-root> --record --branch <branch_id>`) to attach verifiable evidence to the working branch:
     - `status` (`passed` or `failed`), `summary`, `verified_at`, `commit_sha`, `command`, `prototype_url` (when a live mock/prototype exists), `logic_checks`, `code_drift`, and `oracle_counts`.
   - The recorded evidence surfaces directly in the ADeT X web review screen so Admin reviewers can approve based on facts.
5. **Submit or iterate**
   - If verification passes and no deterministic conflicts or unintended behavioral shifts remain, proceed with `submit_for_review` (passing `branch_id` and `expected_revision`) and share the web review URL.
   - If verification fails, summarize the exact failing rule, state deadlock, test case, or drifted `code://` pointer and fix before submitting.

## Guardrails

- Never fabricate verification results, commit SHAs, or passing test counts; record only outputs actually observed from tool or test runs.
- Resolve deterministic logic contradictions before escalating to qualitative review so review discussions focus on intent and trade-offs rather than mechanical mistakes.
