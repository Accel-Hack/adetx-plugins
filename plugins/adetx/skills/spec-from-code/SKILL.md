---
name: spec-from-code
description: Reverse-extract structured Jiku specifications from working code prototypes, BDD tests, OpenAPI specs, or SQL DDL into ADeT X without double authoring. Use when developing code-first or BDD-first and syncing verified implementation contracts into ADeT X.
---

Support code-first and BDD-first development cleanly: prove behavior in runnable code and tests first, then extract a validated Jiku specification draft and enrich it with business rationale in ADeT X.

## Preconditions

- Confirm project context and permissions with `get_project` (`specs` active; `editor` or `admin` with `specs:stage` to commit to a branch).
- Check existing specifications (`search_specs`, `list_spec_groups`) so extracted drafts align with existing `spec_key` conventions, project constitution, and glossary terminology.

## Workflow

1. **Identify the empirical source of truth in the prototype**
   - Locate the working code and verification assets: HTTP route handlers, TypeScript interfaces/types, BDD test suites (`describe` / `test` / `it`), OpenAPI 3.x files, or SQL DDL schemas.
   - Confirm the target `spec_key` and whether you are creating a new specification page or updating an existing one (`get_spec_bundle` / `get_branch` for `page_version`).
2. **Extract a deterministic Jiku draft (no manual transcription)**
   - For TypeScript/JavaScript prototypes and BDD tests, run the ADeT X CLI:
     - `node adetx.cjs draft-from-code <paths...> --spec-key <SPEC_KEY> --title "<Title>" --output <SPEC_KEY>.jiku`
     - Or call the local CLI MCP tool `draft_from_code` when running without shell access.
     - This deterministically extracts HTTP endpoints (`api_operation`), exported models (`field_definitions`), and BDD test scenarios (`acceptance_criteria`) linked via `code://` references.
   - For OpenAPI 3.x, SQL DDL, or Markdown inputs, call `import_spec_draft` (with `format: "openapi" | "sql" | "markdown"`).
3. **Enrich with intent that code alone cannot capture**
   - Follow `spec-authoring` conventions for page hierarchy, immutable `#block_id` slugs, and structured block selection.
   - Add business context, invariants, and rejected alternatives (`decision_record` / ADR).
   - Express complex branching rules as `decision_table`, lifecycles as `state_transitions`, and access rules as `permission_matrix` so they become machine-checkable.
   - Link related specifications (`spec://<spec_key>#<block_id>`), external reference materials (`ref://`), and exact source anchors (`code://<path>#L<start>-L<end>`).
4. **Verify deterministically before staging**
   - Validate with `validate_spec_jiku` and/or `node adetx.cjs verify <specs> --repo-root .` to confirm zero syntax errors, zero logic conflicts/deadlocks, and zero broken `code://` paths or line ranges.
   - Check `node adetx.cjs diff <specs> --branch <branch_id>` (when updating an existing spec) to inspect behavioral shifts before committing.
5. **Stage on a working branch and attach evidence**
   - Stage changes via `create_branch` + `add_change` / `patch_spec` (or CLI `push` with a short-lived push token).
   - Hand off to `spec-verify` to export test oracles, run tests, record verification evidence on the branch, and submit for Admin approval.

## Guardrails

- Treat extracted Jiku as a structured contract, not a mechanical dump of every private implementation detail: focus on externally observable interfaces, rules, states, and acceptance criteria.
- Preserve existing stable `#block_id` anchors when updating an existing specification page so incoming `spec://` references do not break.
- Never attempt to edit official `main` directly.
