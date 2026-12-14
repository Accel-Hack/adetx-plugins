---
name: spec-grill
description: Run a grill-driven discovery interview and interactive prototype comparison before committing a specification in ADeT X. Use when requirements are ambiguous, design trade-offs need exploration, or you want empirically validated flows, rules, and decisions before staging a branch.
---

Replace one-shot prose specifications with an empirical discovery loop: interview the user on intent and edge cases, explore concrete prototypes and executable rules, and record agreed decisions in ADeT X.

## Preconditions

- Call `get_project` first to inspect your role, active modules (`specs` / `issues`), and project context.
- Read relevant existing specifications (`search_specs` + `get_spec_bundle`) and prior decisions (`list_decisions` when `issues` is active) before interviewing so you build on established constitution rules and glossary terms.

## Workflow

1. **Grill for intent, invariants, and failure modes**
   - Do not jump straight to drafting a full specification from a brief prompt.
   - Ask focused, high-leverage questions (in short batches) to clarify:
     - Core user goal and observable behavior (what must be true after the change).
     - Non-goals, invariants, and boundaries (what must never happen).
     - Edge cases, concurrency/conflict scenarios, permissions, and error recovery.
     - Concrete input/output examples that can become executable acceptance cases.
2. **Explore options with empirical prototypes rather than abstract prose**
   - When multiple designs or user flows are viable, compare 2–3 concrete options using structured Jiku building blocks instead of long narrative walls:
     - `compare`: side-by-side trade-offs for architecture or UX alternatives.
     - `screen_layout` / `html` mock / `screen_flow`: concrete UI structure and navigation flows that stakeholders can inspect visually.
     - `state_transitions`: lifecycle states, guards, multi-axis constraints, and terminal states.
     - `decision_table` + `acceptance_criteria` (`[case]`): explicit business rules paired with concrete test cases.
   - If the user prefers to prove the flow in runnable code or BDD tests first, switch to the `spec-from-code` workflow and extract the specification from the verified prototype.
3. **Iterate until ambiguities are resolved**
   - Walk through the prototype or rule table with the user, confirm edge-case outcomes, and eliminate unresolved `?` placeholders or open assumptions.
   - Capture remaining open questions explicitly in an `open_questions` block (or in an issue when `issues` is active) instead of guessing silently.
4. **Lock in the decision and hand off to staging**
   - Record the chosen design, rationale, and rejected alternatives in a `decision_record` (ADR) block—and if `issues` is active, record and confirm the decision on the linked issue (`update_issue` with `confirm_decision: true`).
   - Run `validate_spec_jiku` to confirm zero syntax, reference, or deterministic logic conflicts (`decision_table_conflict`, `state_unreachable_transition`, `acceptance_case_mismatch`).
   - Hand off to `spec-change` and `spec-verify` to stage the validated specification on a working branch, attach verification evidence, and submit for web review.

## Guardrails

- Never invent unverified business rules, permissions, or error policies when the user has not confirmed them; ask or record an explicit open question.
- Never attempt to overwrite official `main` directly; all confirmed drafts must go through a working branch and Admin approval in the web UI.
