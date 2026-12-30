---
name: spec-grill
description: Run a grill-driven discovery interview and interactive prototype comparison on ADeT X issues or draft specs before committing a specification. Use when requirements are ambiguous, design trade-offs need A/B exploration via issue worksheets or interactive HTML Artifacts, or you want empirically validated decisions before authoring specs.
---

Replace one-shot prose specifications with an empirical discovery loop: interview the user on intent and edge cases, explore concrete options and interactive prototypes on an issue (or draft), lock in the decision, and hand off cleanly to `spec-authoring`.

## Preconditions

- Call `get_project` first to inspect your role, active modules (`specs` / `issues`), and project context.
- Read relevant existing specifications (`search_specs` + `get_spec_bundle`) and prior decisions (`list_decisions` and `get_issue` when `issues` is active) before interviewing so you build on established constitution rules, glossary terms, and prior ADRs.

## Workflow

1. **Grill for intent, invariants, and failure modes**
   - Do not jump straight to drafting a full specification from a brief prompt.
   - Ask at most 3 focused, high-leverage questions per round—always offering concrete recommended options (Option A / Option B) with trade-offs—to clarify:
     - Core user goal and observable behavior (what must be true after the change).
     - Non-goals, invariants, and boundaries (what must never happen).
     - Edge cases, concurrency/conflict scenarios, permissions, and error recovery.
     - Concrete input/output examples that can become executable acceptance cases.
2. **Explore options with structured sheets and interactive prototypes**
   - When `issues` is `active`, store agreed rules and competing options directly on the linked issue using `upsert_issue_sheet` (passing `expected_revision` equal to `latestVersion` when updating) instead of burying them in long prose comments:
     - `compare`, `decision_table`, `state_transitions`, `checklist`: structured trade-offs, business rules, and lifecycle checks.
     - Interactive HTML Artifact (`block: { type: "html", interactive: true, source: "..." }`): build self-contained single-HTML Option A / Option B prototypes (`<style>` + HTML + `<script>`, zero external `fetch` or CDN calls) wired to Jiku rules via `window.adetx.evalDecision()`, `transition()`, `checkPermission()`, and `reportSnapshot()` so stakeholders can test, compare A/B side-by-side, vote, and promote winning options into specs.
   - When `issues` is not active, prototype directly with structured Jiku blocks (`compare`, `screen_layout`, `html`, `screen_flow`, `state_transitions`, `decision_table`, `acceptance_criteria`).
   - If the user prefers to prove the flow in runnable code or BDD tests first, switch to `spec-from-code` and extract the specification from the verified prototype.
3. **Iterate until ambiguities are resolved**
   - Walk through the prototype or rule table with the user, confirm edge-case outcomes, and eliminate unresolved `?` placeholders or hidden assumptions.
   - Capture remaining open questions explicitly in an `open_questions` block (or in an issue when `issues` is active) instead of guessing silently.
4. **Lock in the decision and hand off to authoring**
   - When `issues` is active, record `decision_summary`, `decision_rejected`, and `decision_spec_impact` on the linked issue via `update_issue` with `confirm_decision: true` (moving it to `spec_ready`).
   - Record long-term architectural rationale and rejected alternatives in a `decision_record` (ADR) block on the target specification page.
   - Hand off to `spec-authoring` to structure the full specification with the right blocks and validate via `validate_spec_jiku`, then proceed through `spec-change` and `spec-verify` to stage on a branch, attach verification evidence, and submit for web review.

## Guardrails

- Never invent unverified business rules, permissions, or error policies when the user has not confirmed them; ask or record an explicit open question.
- Keep interactive HTML Artifact prototypes strictly self-contained (no external network requests or CDNs).
- Never attempt to overwrite official `main` directly; all confirmed drafts must go through a working branch and Admin approval in the web UI.
