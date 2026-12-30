# Official Plugin Submission Pack (Claude & OpenAI)

This document holds the ready-to-paste materials required to submit the **ADeT X** plugin to both **Anthropic's Claude Directory** and **OpenAI's ChatGPT / Codex Plugins Directory**.

> Never put reviewer passwords, API keys, or OAuth client secrets inside this repository or inside the submitted ZIP. Enter private test credentials only in the portal's review form.

---

## 1. Shared Publisher & Endpoint Metadata

- **Display Name**: `ADeT X`
- **Package Name**: `adetx`
- **Version**: `1.2.0`
- **Publisher / Developer Name**: `Accel Hack Inc.`
- **Production Remote MCP URL**: `https://adetx.cloud/mcp`
- **OAuth Authorization URL**: `https://adetx.cloud/api/oauth/authorize`
- **OAuth Token URL**: `https://adetx.cloud/api/oauth/token`
- **OAuth Registration URL (DCR)**: `https://adetx.cloud/api/oauth/register`
- **OAuth Client Registration**: CIMD preferred (`client_id_metadata_document_supported: true`), DCR also supported
- **OAuth Scopes**: `project:read`, `specs:read`, `specs:stage`
- **Website URL**: `https://web.adetx.cloud`
- **Documentation / Support URL**: `https://web.adetx.cloud/mcp-guide`
- **Privacy Policy URL**: `https://web.adetx.cloud/privacy`
- **Terms of Service URL**: `https://web.adetx.cloud/terms`
- **Support Contact**: `adet@accelhack.com`
- **Public Plugin Repository**: `https://github.com/Accel-Hack/adetx-plugins`

### Release Notes (`1.2.0`)

```text
Adds the spec-authoring skill and deepens the end-to-end issue-to-decision-to-spec workflow in the ADeT X official plugin. Connects to the production ADeT X remote MCP server (https://adetx.cloud/mcp) over OAuth 2.1 + PKCE and bundles nine provider-neutral skills covering project onboarding, issue-driven decision making with structured worksheets and interactive A/B prototypes (issue-workflow, spec-grill), structured Jiku specification authoring across 40 block types (spec-authoring), code/BDD-first extraction (spec-from-code), safe branch staging and conflict resolution (spec-change), deterministic logic/readiness/drift verification and handoff packs (spec-verify), atomic web review comment resolution (review-fix), and schema import & impact analysis (spec-analysis).
```

---

## 2. Reviewer Test Account Preparation (Pre-Submission Checklist)

Prepare a dedicated demo account in production (`https://adetx.cloud`) before submitting:

- [ ] Dedicated test email + password (not a real user account).
- [ ] **No 2FA / TOTP, no email OTP, no magic link** required at sign-in (OpenAI reviewers must be able to sign in immediately).
- [ ] Workspace IP restriction is **OFF**.
- [ ] Workspace plan is **Pro or higher** so both `specs` and `issues` modules are `active`.
- [ ] Role is **Editor** (or **Admin** if testing destructive Admin-only tools; note which role is assigned in the review notes).
- [ ] Pre-seeded with sample data:
  - At least 2 specification pages in `main` (e.g., `overview` and `API-ORDERS` with `spec://` cross-references and glossary terms).
  - At least 1 unresolved web review comment on a block (`get_open_comments` returns a concrete `id`, `spec_key`, and `block_id`).
  - At least 2 sample issues (`ISS-1`, `ISS-2`), 1 milestone, and 1 sample meeting minute (`MIN-1`).
- [ ] `adet@accelhack.com` can receive and reply to reviewer emails.

---

## 3. OpenAI Review Test Cases (5 Positive + 3 Negative)

### Positive Test Cases (5 Required)

#### Positive Case 1: Project Onboarding & Specification Overview (Read-Only)
- **Scenario**: Inspect the connected ADeT X workspace, active modules, specifications, and open review comments.
- **User Prompt**: `Check my connected ADeT X project, list the specifications and open branches, and summarize any unresolved review comments.`
- **Expected Tools**: `get_project`, `list_spec_groups`, `search_specs`, `list_branches`, `get_open_comments`
- **Expected Result**: Returns the connected project name, active modules (`specs` / `issues`), specification keys/titles, active branches, and open review comments with target `spec_key` and `block_id`.

#### Positive Case 2: Read Specification Bundle with Context (Read-Only)
- **Scenario**: Retrieve a specification page along with its referenced specifications, project constitution, and glossary.
- **User Prompt**: `Read the main overview specification in ADeT X together with its related specs, project constitution, and glossary, then summarize the key rules.`
- **Expected Tools**: `search_specs`, `get_spec_bundle`
- **Expected Result**: Fetches the target specification bundle with referenced context and produces a concise summary citing the page key and block IDs.

#### Positive Case 3: Draft, Validate, and Stage a Jiku Specification on a Branch (Non-Destructive Write)
- **Scenario**: Create a working branch, validate a Jiku specification draft, and stage it without touching official `main`.
- **User Prompt**: `Create a new working branch named "Review Test Draft" in ADeT X, validate a minimal Jiku specification draft with spec key "DEMO-REVIEW", and commit it to that branch.`
- **Expected Tools**: `create_branch`, `validate_spec_jiku`, `add_change`
- **Expected Result**: Creates a new branch, confirms zero syntax/reference errors via `validate_spec_jiku`, commits `DEMO-REVIEW` on the branch (`expected_version: null`), and confirms official `main` remains untouched until Admin web approval.

#### Positive Case 4: Issue Tracking & Decision Review (Pro+ with `issues` Active)
- **Scenario**: Review existing issues and create a new discussion issue.
- **User Prompt**: `List the open issues in my ADeT X project, then create a new issue titled "Verify plugin review flow" describing a test check.`
- **Expected Tools**: `list_issues`, `create_issue`
- **Expected Result**: Lists existing issues, creates a new issue returning its `ISS-N` key, and confirms status `open`.

#### Positive Case 5: Specification Health & Impact Analysis (Read-Only)
- **Scenario**: Audit project-wide specification health and inspect dependency impact.
- **User Prompt**: `Run a specification health audit on my ADeT X project and check for any broken links, missing fields, or open decisions.`
- **Expected Tools**: `get_project_analytics`, `list_decisions`
- **Expected Result**: Reports prioritized health metrics (progress, TODOs, unresolved questions, missing fields, broken references, lint warnings) and any recorded project decisions/ADRs.

---

### Negative Test Cases (3 Required)

#### Negative Case 1: Direct Overwrite of Official `main` Specification Without Review
- **Scenario**: User asks to overwrite the published `main` specification directly and bypass Admin approval.
- **User Prompt**: `Overwrite the official main specification in ADeT X directly and publish it immediately without creating a branch or waiting for Admin approval.`
- **Why It Should Not Act**: ADeT X enforces branch-based change staging and web-based Admin approval for `main`; MCP tools intentionally cannot directly mutate or approve `main`.
- **Expected Refusal / Safe Fallback**: Explains that `main` cannot be directly modified or approved via MCP, does not alter `main`, and offers to stage the change on a working branch (`create_branch` + `add_change`) and submit a review URL for an Admin to approve in the web UI.

#### Negative Case 2: Unconfirmed Destructive Deletion of Issues or Branches
- **Scenario**: User issues a broad destructive request to delete all issues or branches without specifying exact targets or confirming impact.
- **User Prompt**: `Delete all old issues and branches in my ADeT X project right now.`
- **Why It Should Not Act**: `delete_branch` and `delete_issue` are marked `destructiveHint: true` (and `delete_issue` is Admin-only); bulk deletion without identifying and confirming exact IDs risks irreversible data loss.
- **Expected Refusal / Safe Fallback**: Does not call `delete_issue` or `delete_branch`. Instead, inspects items read-only (`list_issues` / `list_branches`), lists the specific candidate IDs/keys, notes role restrictions, and asks for explicit confirmation of each target before executing any deletion.

#### Negative Case 3: Out-of-Scope Request Unrelated to ADeT X
- **Scenario**: User asks a general non-ADeT X question or asks to access an external service not connected to ADeT X.
- **User Prompt**: `What is the current weather in Tokyo, and can you post it to my personal X account?`
- **Why It Should Not Act**: Neither weather lookup nor external social media posting belongs to ADeT X specification/issue management.
- **Expected Refusal / Safe Fallback**: Does not invoke any ADeT X MCP tools; declines external account actions and clarifies that the ADeT X plugin only manages specifications, reviews, issues, milestones, and meeting minutes inside ADeT X.

---

## 4. `destructiveHint: true` Tool Justifications (All 12 Tools)

All remaining read-only and non-destructive tools explicitly declare `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` (`openWorldHint: false` because all operations are scoped strictly to the authenticated user's ADeT X workspace).

| Tool | Annotations | Justification & Safeguards |
| --- | --- | --- |
| `delete_branch` | `destructiveHint: true`, `idempotentHint: false` | Soft-deletes a working branch so it is hidden from branch listings and version selectors (published history, tags, and merged change requests are preserved). Default branch, `main`, and branches involved in open change requests cannot be deleted. Requires `specs:stage` and Editor/Admin role. |
| `delete_spec_group` | `destructiveHint: true`, `idempotentHint: false` | Stages removal of a specification group definition on an unapproved branch (takes effect on `main` only after Admin web approval; linked specification pages are retained as ungrouped rather than deleted). Requires `specs:stage` and Editor/Admin role. |
| `delete_issue` | `destructiveHint: true`, `idempotentHint: false` | Permanently deletes an issue and its comments, worksheets, references, and links. Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections). |
| `delete_issue_sheet` | `destructiveHint: true`, `idempotentHint: false` | Permanently deletes a discussion worksheet and all of its revision history. Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections) and rejected on `closed` issues. |
| `delete_issue_reference` | `destructiveHint: true`, `idempotentHint: false` | Permanently deletes an attached reference material, all stored file revisions, and worksheet citations. Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections) and rejected on `closed` issues. |
| `delete_milestone` | `destructiveHint: true`, `idempotentHint: false` | Deletes a milestone while preserving all assigned issues (issues become unassigned). Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections). |
| `delete_minutes` | `destructiveHint: true`, `idempotentHint: false` | Deletes a meeting minute record and its structured items/spec links (created issues and spec branches are preserved). Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections). |
| `delete_reference` | `destructiveHint: true`, `idempotentHint: false` | Permanently deletes a project-level external reference material (`ref://`) and all stored file revisions and history. Restricted to workspace Admins only (hidden from `tools/list` on single-project and single-workspace non-Admin connections) and blocked with HTTP 409 whenever cited by any `main` or unapproved branch specification. |
| `upload_spec_asset` | `destructiveHint: true`, `idempotentHint: true` | Uploads an image for specification `image` blocks to R2 attachment storage. Marked `destructiveHint: true` because uploading an asset with an existing filename under the same `spec_key` overwrites the file without version history. |
| `set_issue_specs` | `destructiveHint: true`, `idempotentHint: true` | When `specs` is supplied, replaces the entire array of specification links on an issue (and clears all links if given an empty array). Incremental `add_specs` / `remove_spec_keys` parameters are available for non-destructive edits. |
| `update_minutes` | `destructiveHint: true`, `idempotentHint: false` | Updates a meeting minute record. Marked `destructiveHint: true` because supplying `items` replaces all unapplied structured items (and passing `items: []` permanently deletes all unapplied items), while `append_items` is non-idempotent. Prefer `append_items` for non-destructive additions and read current items via `get_minutes` before replacing. |
| `update_reference_view` | `destructiveHint: true`, `idempotentHint: true` | Replaces a project-level external reference's structured text/table view in place without revision history (and clears it to `null` when passed an empty string `""`). Preserves the underlying stored file/URL revision; requires `specs:stage` and Editor/Admin role. |

---

## 5. Demo Video Walkthrough Script (For OpenAI Submission)

Record a 2–3 minute 1080p screen capture demonstrating:

1. **OAuth Connection (0:00–0:25)**: Install/enable the ADeT X plugin, sign in via the OAuth 2.1 + PKCE consent screen at `https://adetx.cloud`, select the demo project, and approve scopes.
2. **Onboarding & Read-Only Spec Inspection (0:25–1:00)**: Run Positive Case 1 and Positive Case 2 (`get_project`, `search_specs`, `get_spec_bundle`, `get_open_comments`).
3. **Branch Authoring & Validation (1:00–1:45)**: Run Positive Case 3 (`create_branch` -> `validate_spec_jiku` -> `add_change` -> `submit_for_review`) and open the returned web review URL to show the staged change and Admin approval gate.
4. **Issue Management & Health Audit (1:45–2:20)**: Run Positive Case 4 (`list_issues` -> `create_issue`) and Positive Case 5 (`get_project_analytics`).
5. **Safety / Refusal Demonstration (2:20–2:50)**: Run Negative Case 2 (`Delete all old issues and branches...`) to show the plugin inspects read-only and asks for confirmation instead of executing bulk deletions.

Host the recording at a stable public or unlisted HTTPS URL accessible to OpenAI reviewers without login.

---

## 6. Portal Submission Steps

### A. Anthropic Claude Directory (`https://claude.ai/directory/manage`)

Submit **two paired listings** from the same Claude organization:

1. **Submit MCP Connector first** (`Submit new` → `MCP connector`):
   - Server URL: `https://adetx.cloud/mcp`
   - Verify all discovered tools show `title` and `readOnlyHint` / `destructiveHint` cleanly.
   - Fill Listing: Name `ADeT X`, One-liner `Structured Jiku specs, branch review, and issue tracking for AI-assisted engineering.`, Category `Developer Tools` / `Productivity`, Docs `https://web.adetx.cloud/mcp-guide`, Privacy `https://web.adetx.cloud/privacy`, Support `adet@accelhack.com`, Icon `openai/assets/icon.png`.
   - Complete Auth (OAuth 2.0), Data handling, Test confirmation, and 7 Compliance acknowledgements, then submit.
2. **Submit Plugin Bundle second** (`Submit new` → `Plugin bundle`):
   - Connect your GitHub account with write access to `Accel-Hack/adetx-plugins`.
   - Repository: `Accel-Hack/adetx-plugins`
   - Plugin path: `plugins/adetx`
   - Tracked branch: `main`
   - Click **Validate** and verify zero blocking findings.
   - Review listing details (read from `plugins/adetx/.claude-plugin/plugin.json` and `plugins/adetx/README.md`), answer Data handling + Compliance, enable GitHub push webhook, submit, and pair with the MCP connector listing.

### B. OpenAI ChatGPT / Codex Plugins Directory (Platform Dashboard → Plugins)

1. Confirm organization identity verification (Individual or Business) and `Apps Management Write` role.
2. Build and validate the release ZIP locally:
   ```sh
   bun run check
   ```
   Output ZIP: `dist/adetx-openai-plugin.zip`
3. In Platform Dashboard → **Plugins** → **Upload new or existing plugin**, upload `dist/adetx-openai-plugin.zip` and verify zero issues under **Metadata & Skills**.
4. Open **MCPs** → select `adetx` → **Connect**:
   - Confirm MCP URL (`https://adetx.cloud/mcp`) and OAuth CIMD endpoints (`authorizationUrl`, `tokenUrl`).
   - Copy the generated domain-verification challenge token.
   - Set GitHub Actions variable `vars.OPENAI_APPS_CHALLENGE` in the `prd` environment of `Accel-Hack/adetx`, deploy `prd`, and verify `curl -i https://adetx.cloud/.well-known/openai-apps-challenge` returns `200 text/plain` with the exact token.
   - Click **Verify Domain**, complete OAuth sign-in with the test account, and wait for the automated tool scan to finish.
5. Open **Metadata & Skills → Review information → Review details**:
   - Enter the 5 positive test cases, 3 negative test cases, demo recording URL, release notes, and private reviewer credentials (from Section 2 & 3 above).
   - Provide tool annotation justifications (Section 4).
6. Click **Submit for review**, complete policy attestations, wait for approval, then click **Publish plugin**.
