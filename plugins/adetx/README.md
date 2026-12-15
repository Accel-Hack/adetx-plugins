# ADeT X

Connect your AI workspace to [ADeT X](https://web.adetx.cloud), a specification-driven development platform for structured Jiku specifications, deterministic logic verification, branch-based approval reviews, issue tracking, milestones, architectural decision records (ADRs), and meeting minutes.

Beyond exposing ADeT X tools, this plugin bundles the **Verified Development Methodology** so teams and AI agents can move from ambiguous ideas or runnable code prototypes to deterministically verified, reviewable specifications—without one-shot prose specs or token-burning qualitative debates.

## What this plugin includes

- **Remote MCP connector (`https://adetx.cloud/mcp`)**: Connects over HTTPS using OAuth 2.1 with PKCE so every action runs under your ADeT X workspace permissions and role (Viewer, Editor, or Admin).
- **Eight methodology and workflow skills**:
  - `onboarding`: Inspect the connected project, role, active modules (`specs` / `issues`), existing specifications, branches, open review comments, and issues, then route to the right Verified Development workflow.
  - `spec-grill`: Run a grill-driven discovery interview and compare concrete prototypes (`compare`, `screen_layout`, `html`, `screen_flow`, `state_transitions`, `decision_table`) before locking in a `decision_record` (ADR).
  - `spec-from-code`: Reverse-extract Jiku specification drafts from working TypeScript/JavaScript prototypes, BDD tests, OpenAPI specs, or SQL DDL via `draft-from-code` / `import_spec_draft` without double authoring.
  - `spec-change`: Read specification context, validate Jiku syntax and deterministic logic, stage changes on a working branch, resolve `main` conflicts, and submit for web review.
  - `spec-verify`: Run 0-token deterministic logic checks (`validate_spec_jiku` / `adetx verify`), inspect Behavioral Diffs (`adetx diff`), export BDD test oracles (`adetx export-cases`), detect `code://` contract drift, and attach structured Verification Evidence (`record_verification_evidence`) to the branch.
  - `review-fix`: Fetch open review comments (`get_open_comments`), reply or post new block/branch comments (`add_review_comment`), update and re-verify specifications on a branch, and resolve comments atomically or standalone (`resolve_review_comment`).
  - `issue-workflow`: Triage issues and meeting minutes, run grill-driven exploration on ambiguous topics, confirm design decisions (`spec_ready`), link verified specification branches, and manage milestones.
  - `spec-analysis`: Convert OpenAPI 3.x, SQL DDL, or Markdown into Jiku specification drafts, inspect upstream and downstream impact graphs, and audit project specification health and deterministic logic warnings.

## How to use it

1. Install the plugin and connect the bundled **ADeT X** MCP server by signing in with your ADeT X account through the OAuth consent screen.
2. Start with `onboarding` to inspect your project, specifications, open branches, and unresolved review comments.
3. Choose the entry path that fits how you build:
   - **Discovery-first**: Use `spec-grill` to interview on edge cases and compare prototypes before staging a branch.
   - **Code/BDD-first**: Prove behavior in runnable code and tests, then use `spec-from-code` to extract and enrich the Jiku specification.
4. Before submitting for approval, run `spec-verify` so Admin reviewers see a clean Behavioral Diff and factual Verification Evidence in the web review UI.

All official specification (`main`) updates go through branch staging and web approval by a workspace Admin. Destructive or overwrite actions require confirmation before execution.

## Data handling and privacy

When you connect and use this plugin, it sends only the requests and content you choose to read or write (such as specification drafts, search queries, verification evidence, review comments, issues, milestones, meeting minutes, and uploaded diagram assets) directly to your authenticated ADeT X account at `https://adetx.cloud/mcp` over HTTPS. The plugin does not store credentials or user data locally and does not send data to any third-party endpoint.

- Documentation: https://web.adetx.cloud/mcp-guide
- Privacy Policy: https://web.adetx.cloud/privacy
- Terms of Service: https://web.adetx.cloud/terms
- Support: adet@accelhack.com
