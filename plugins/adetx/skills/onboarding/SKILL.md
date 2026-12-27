---
name: onboarding
description: Inspect the connected ADeT X project, workspace permissions, enabled modules, existing specifications, open branches, review comments, and issues, then recommend the right Verified Development workflow. Use when connecting to ADeT X for the first time, switching projects, or orienting before starting work.
---

Orient to the connected ADeT X project and choose the right empirical development workflow before making any specification or issue changes.

## Workflow

1. Call `get_project` first to inspect the active project ID, name, workspace role (`viewer`, `editor`, or `admin`), plan, and enabled modules (`specs`, `issues`).
   - If the server instructions include a `tools_revision`, pass it as `known_tools_revision`. If `tools_changed` is `true`, tell the user to reconnect the MCP server so the client refreshes its tool list.
   - If the user wants to work on another project and project switching is enabled (`workspace` or `all` scope), call `list_projects` and pass the chosen `project_id` on subsequent tool calls.
2. If the `specs` module is `active`:
   - Call `list_spec_groups` and `search_specs` to map the specification structure.
   - Call `list_branches` (and `get_open_comments` if needed) to see active change branches and unresolved web review feedback.
3. If the `issues` module is `active`:
   - Call `list_issues`, `list_milestones`, `list_decisions`, and `list_minutes` to summarize open issues, active milestones, recent design decisions, and meeting records.
4. Present a concise summary covering:
   - Project name, role, and active vs. inactive modules.
   - Specification groups, key pages, open branches, and unresolved review comments.
   - Open issues, milestones, and recent decisions (when `issues` is active).
   - Recommended next skill from the **Verified Development Methodology** tailored to the user's goal:
     - Starting from an issue, discussion, or meeting minutes to drive a design decision → `issue-workflow` (claim issue, structured worksheets & A/B prototypes, confirm `spec_ready` / `wont_do`, track milestones).
     - Ambiguous idea or competing design trade-offs → `spec-grill` (focused interview + issue worksheets / interactive HTML Artifact prototypes + ADR).
     - Designing and writing structured Jiku specifications (or promoting a confirmed decision into specs) → `spec-authoring` (page hierarchy, 40-block selection map, token-efficient schema lookup, quality rules).
     - Starting from working code or BDD tests → `spec-from-code` (deterministic extraction without double authoring).
     - Staging edits on a working branch, patching blocks, resolving `main` conflicts, or submitting for review → `spec-change`.
     - Checking logic, readiness (`get_spec_readiness`), behavioral diff, test oracles, code drift, and attaching proof before review → `spec-verify`.
     - Resolving web reviewer comments → `review-fix`.
     - Importing OpenAPI/DDL/Markdown, inspecting impact graphs, or auditing project health and `ref://` references → `spec-analysis`.

## Notes

- If you are unsure which tool or workflow applies, call `get_service_guide` (with no arguments for the overview index, or with `topic: "workflows"` or `topic: "permissions"`).
- Official specifications (`main`) can never be overwritten directly via MCP; all edits must go through a branch and web approval by an Admin.
