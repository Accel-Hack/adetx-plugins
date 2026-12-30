---
name: spec-authoring
description: Design and author high-quality structured Jiku specifications in ADeT X—including page hierarchy, specification groups, choosing among the 40 structured block types instead of prose walls, token-efficient schema lookup, stable anchors, and turning confirmed issue decisions into reviewable specs. Use when writing new specifications, structuring requirements into Jiku blocks, reorganizing pages, or promoting confirmed decisions into specs.
---

Author clear, verifiable, and maintainable Jiku specifications in ADeT X by structuring requirements into purpose-built blocks instead of long narrative walls.

## Preconditions

- Call `get_project` to confirm `specs` is `active` and check whether `issues` is also `active` (to pull confirmed decisions and worksheets).
- Respect any project-level authoring conventions returned via `applied_instructions` or `get_ai_rules` (with `hook: "on_spec_author"`).
- If requirements or edge cases are still ambiguous, run `spec-grill` (or `issue-workflow` when `issues` is active) to reach an agreed decision before drafting full specifications.
- If a working code prototype or BDD test suite is already the source of truth, run `spec-from-code` to extract a Jiku draft deterministically and then apply the authoring practices below to enrich it.

## 1. Load Context and Decisions First

- Inspect existing structure with `list_spec_groups` and `search_specs` so new pages follow established `spec_key` prefixes, group keys, constitution rules (`type = constitution`), and glossary terminology (`type = glossary`).
- When promoting a confirmed issue decision into specifications, call `get_issue` (and `list_decisions` when checking project-wide rules) to carry forward `decision.summary`, `decision.rejected`, `decision.specImpact`, and agreed issue worksheets (`sheets`) as the baseline.
- When editing an existing page, call `get_spec_bundle` (use `outline: true` first on large pages, then `block_ids` to read only needed blocks, or `include_jiku: true` for canonical Jiku text) or `get_branch` to obtain the current `page_version`.

## 2. Design Page Hierarchy and Metadata

- **Page granularity**: Put overviews, flows, and cross-page indexes in parent pages; put individual screens, APIs, jobs, or operations in child pages.
- **Stable `spec_key`**: One-level unique immutable key per project (starts with an ASCII letter; letters, digits, hyphens, underscores; never `/`). Prefix keys by domain or document type when importing or scaling (for example, `auth-login`, `billing-invoice`).
- **Groups vs. hierarchy**:
  - Use `group_key` to categorize pages into document groups (up to 2 levels via `parent_group_key`).
  - Use `parent_key` and `sort_order` to define chapter numbering and breadcrumbs.
  - Ungrouped pages always sort last; place a root table-of-contents or index page inside a dedicated leading group (for example, `sort_order: 0`).
- **Special page types & lifecycle**:
  - Put project-wide invariants and design principles in `type = constitution` and shared terms in `type = glossary` so `get_spec_bundle` bundles them automatically.
  - Set `doc_status` (`draft`, `proposed`, `active`, `on_hold`, `deprecated`, `rejected`) and optional `source_commit` accurately. Remember that `doc_status = active` elevates `missing_fields` warnings during validation.

## 3. Choose Structured Blocks Over Prose Walls

Select blocks from the map below instead of dumping everything into `markdown`:

| What you are specifying | Preferred block(s) | Key authoring guidance |
| --- | --- | --- |
| Business rules & branching logic | `decision_table` | Set `hit_policy` (`unique` / `first` / `any`) and `condition_domains.*` so conflicts and coverage gaps are checked automatically. |
| Entity lifecycles & multi-axis rules | `state_transitions` | Use `mode = single` for 1 axis or `mode = multi` (`[axis #id]`, `[state]`, `[flag #id]`, and transition `requires`) for multi-axis rules. |
| Authorization & RBAC | `permission_matrix` | Define `[role #id]` and `[action]` with explicit levels so role diffs and escalation checks work automatically. |
| Acceptance examples & test cases | `acceptance_criteria` | Pair `[scenario]` (`given`/`when`/`then`, optional `ref` linking to `decision_table` or spec blocks) with executable `[case #id]` (`input.*`, `expected`, optional `requirement_ref`). |
| UI fields & wireframes | `field_definitions` + `screen_layout` + `split_view` | Keep `field_definitions` as SSOT; reference field IDs in `screen_layout` (use `kind = custom` only for complex local regions) and pair via `split_view` (`display.link_by = field_id`). Use full `html` only when custom layout covers the whole screen. |
| Screen navigation (small to 200+ screens) | `screen_flow` | Group screens with `[group #id]`, mark shared hubs `scope = shared`, classify non-UI transitions with `trigger`, and link pages via `to_ref`. |
| Logical ER & physical DB schema | `data_model` | Use `mode = logical` (`[entity]`, `[relations]`) or `mode = physical` (`[group]`, `[table]`, `[index]`, `[fk]`). |
| HTTP APIs, errors & events | `api_operation`, `error_definition`, `event_contract` | Use `description` (not `summary`) and at least one `[response "..."]` in `api_operation`. |
| Cloud infra & environment deployment | `architecture` | Use `mode = logical` or `mode = environments` with built-in cloud/generic `service` icons and `transport` (`sync`/`async`/`event`/`dlq`). |
| Batch jobs & data pipelines | `job_flow`, `data_flow` | Model schedules/DAGs/single batches in `job_flow`; model PII/stage transformations (`pipeline`) or ETL field mappings (`mapping`) in `data_flow`. |
| Requirements, ADRs, trade-offs, impact & open items | `requirements`, `decision_record`, `compare`, `impact_analysis`, `open_questions`, `checklist` | Use `[req #id]` with `goal` (not `title`), record confirmed rationale/rejected options in `decision_record`, capture change blast radius in `impact_analysis`, use `compare` (`do_dont` / `side_by_side` / `before_after`), and track tasks with `checklist` (`kind = todo` / `verify`). |
| Procedures, handoffs, ops & SLOs | `use_case`, `swimlane`, `runbook`, `slo_targets`, `crud_matrix`, `config_definitions` | Link `slo_targets` alerts to `runbook_ref` and `error_definition` for operational traceability. |
| Shared domain terminology | `glossary_items` | Define canonical project terms, aliases, and forbidden terms inside `type = glossary` pages so `get_spec_bundle` and Gatekeeper enforce terminology consistently. |
| Embedded systems, files & reports | `embedded_diagram`, `record_layout`, `report_layout` | Use `embedded_diagram` (`timing`/`bits`/`execution`/`memory`/`communication`) for embedded design. |
| Narrative, callouts, FAQs & visuals | `markdown`, `table`, `diagram`, `callout`, `disclosure`, `code_tabs`, `links`, `image` | Prefer structured blocks and built-in icons over raster images; keep uploaded images (`image` / `asset:`) to at most 5 per page when visual confirmation is essential. |

## 4. Look Up Schemas Without Wasting Context

- Do not fetch the full 40-block schema blindly on every edit.
- Pick the target block types from Section 3 first, then call `get_spec_schema` with `block_types: [...]` for only the unfamiliar types (or `list_block_types: true` to confirm exact type names).
- Call `get_authoring_guide` only when you need multi-block composition examples, `display.*` conventions, or navigation recipes not covered here.

## 5. Apply Authoring Quality Rules and Avoid Pitfalls

- **Immutable semantic `#block_id`**: Name every block with a stable English slug describing its purpose (for example, `inputs`, `shipping-rules`, `error-handling`). Never use positional numbers like `sec-01`, and never rename IDs when retitling or reordering blocks.
- **Handle unknowns honestly**: Never fill unknown recommended fields with placeholder strings like `"-"`, `"TBD"`, or `"N/A"`. Omit unconfirmed optional fields (so `missing_fields` surfaces them cleanly) or record explicit `?` / `open_questions` entries.
- **Cross-references**:
  - Internal links: `spec://<spec_key>`, `spec://<spec_key>#<block_id>`, `spec://<spec_key>#<block_id>.<item_id>` (or `.<table>.<column>` for physical DB columns).
  - External project references: `ref://<reference_key>`.
  - Code anchors: `code://<path>#L<start>-L<end>`.
- **Common Jiku syntax pitfalls**:
  - `state_transitions`: use singular `terminal = [...]` (not `terminals`), and always include `:` before edge event labels (`draft -> paid : "pay"`).
  - `api_operation`: use `description` (not `summary`) and declare at least one `[response "200"]` (or relevant status code).
  - `requirements`: use `goal` (not `title`) on `[req #id]`.
  - Keep literal escape sequences (such as `\uFEFF` or `\n` in examples) unexpanded so invisible characters (`invisible_character` lint warnings) are not injected into prose.
- **Keep `markdown` blocks concise**: If `oversized_markdown` appears or a narrative block grows long, convert structured portions into dedicated blocks or split by heading using `patch_spec` (`op: "split"`).
- **Documenting implementation details discovered later**: Never create per-PR addendum blocks. Add newly agreed implementation details directly into the relevant domain block on a follow-up branch linked to the original `issue_ids`; if an existing decision must be reversed, open a new issue instead.

## 6. Validate and Hand Off

1. Run `validate_spec_jiku` on every new or fully rewritten page (passing `branch_id` if referencing pages staged on a branch) and fix all syntax errors, broken `spec://` or `ref://` references, `invisible_character` warnings, and deterministic logic issues (`logic_checks`).
2. Hand off to `spec-change` to stage the validated page on a working branch (`create_branch` + `add_change` or targeted `patch_spec` with `issue_ids`) and resolve any `main` conflicts.
3. Hand off to `spec-verify` to check behavioral diffs, readiness (`get_spec_readiness`), BDD test oracles, `code://` drift, and record verification evidence before submitting for Admin web approval.

## Guardrails

- Never invent unconfirmed business rules, permissions, or error policies; ask the user or capture explicit `open_questions`.
- Never attempt to edit official `main` directly; all authored specifications must go through a working branch and Admin approval in the web UI.
