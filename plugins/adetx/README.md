# ADeT X

Connect your AI workspace to [ADeT X](https://web.adetx.cloud), a specification-driven development platform for structured Jiku specifications, deterministic logic verification, branch-based approval reviews, issue tracking, milestones, architectural decision records (ADRs), and meeting minutes.

Beyond exposing ADeT X tools, this plugin bundles the **Verified Development Methodology** so teams and AI agents can move from ambiguous ideas or runnable code prototypes to deterministically verified, reviewable specifications—without one-shot prose specs or token-burning qualitative debates.

## What this plugin includes

- **Remote MCP connector (`https://adetx.cloud/mcp`)**: Connects over HTTPS using OAuth 2.1 with PKCE so every action runs under your ADeT X workspace permissions and role (Viewer, Editor, or Admin).
- **Nine methodology and workflow skills**:
  - `onboarding`: Inspect the connected project, role, active modules (`specs` / `issues`), existing specifications, branches, open review comments, and issues, then route to the right Verified Development workflow.
  - `issue-workflow`: Drive design decisions from issues and meeting minutes—capture structured comparison sheets and interactive A/B prototypes (`upsert_issue_sheet`), confirm decisions into `spec_ready` (or `wont_do`), promote agreed decisions to `spec-authoring`, and track milestones.
  - `spec-grill`: Run a grill-driven discovery interview and build concrete option comparisons or self-contained interactive HTML Artifact prototypes (`window.adetx`) on issues or drafts before locking in a decision and ADR.
  - `spec-authoring`: Design and write structured Jiku specifications across ADeT X's 40 block types—choosing page hierarchy, specification groups, verifiable blocks over prose walls, token-efficient schema lookups, and stable `#block_id` anchors.
  - `spec-from-code`: Reverse-extract Jiku specification drafts from working TypeScript/JavaScript prototypes, BDD tests, OpenAPI specs, or SQL DDL via `draft-from-code` / `import_spec_draft` without double authoring.
  - `spec-change`: Stage validated Jiku updates safely on working branches (`add_change` / `patch_spec` / `update_spec_status`), resolve `main` conflicts, and submit for web review.
  - `spec-verify`: Run 0-token deterministic logic checks (`validate_spec_jiku` / `adetx verify`), pre-code readiness diagnosis (`get_spec_readiness`), Behavioral Diffs (`adetx diff`), BDD test-oracle exports (`adetx export-cases`), `code://` contract drift checks, First-Commit Handoff Packs (`get_handoff_pack`), and structured Verification Evidence (`record_verification_evidence`).
  - `review-fix`: Fetch open block-level review comments from the web viewer, update and re-verify the specification on a branch, and resolve addressed comments atomically.
  - `spec-analysis`: Convert OpenAPI 3.x, SQL DDL, or Markdown into Jiku specification drafts, inspect upstream and downstream impact graphs, audit project specification health, and maintain external `ref://` references.

## How to use it

1. Install the plugin and connect the bundled **ADeT X** MCP server by signing in with your ADeT X account through the OAuth consent screen.
2. Start with `onboarding` to inspect your project, specifications, open branches, unresolved review comments, and issues.
3. Choose the entry path that fits how you build:
   - **Issue & Decision-first**: Use `issue-workflow` + `spec-grill` to compare structured worksheets and interactive prototypes on an issue, confirm the decision (`spec_ready`), and promote it into specs via `spec-authoring`.
   - **Direct Spec Authoring**: Use `spec-authoring` to structure pages and choose verifiable blocks instead of prose walls, then stage changes with `spec-change`.
   - **Code/BDD-first**: Prove behavior in runnable code and tests, then use `spec-from-code` to extract and enrich the Jiku specification.
4. Before submitting for approval, run `spec-verify` so Admin reviewers see a clean Behavioral Diff, readiness score, and factual Verification Evidence in the web review UI.

All official specification (`main`) updates go through branch staging and web approval by a workspace Admin. Destructive or overwrite actions require confirmation before execution.

## Data handling and privacy

When you connect and use this plugin, it sends only the requests and content you choose to read or write (such as specification drafts, search queries, verification evidence, review comments, issues, milestones, meeting minutes, and uploaded diagram assets) directly to your authenticated ADeT X account at `https://adetx.cloud/mcp` over HTTPS. The plugin does not store credentials or user data locally and does not send data to any third-party endpoint.

- Documentation: https://web.adetx.cloud/mcp-guide
- Privacy Policy: https://web.adetx.cloud/privacy
- Terms of Service: https://web.adetx.cloud/terms
- Support: adet@accelhack.com
