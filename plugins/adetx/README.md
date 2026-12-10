# ADeT X

Connect your AI workspace to [ADeT X](https://web.adetx.cloud), a specification-driven development platform for structured Jiku specifications, branch-based approval reviews, issue tracking, milestones, architectural decision records (ADRs), and meeting minutes.

## What this plugin includes

- **Remote MCP connector (`https://adetx.cloud/mcp`)**: Connects over HTTPS using OAuth 2.1 with PKCE so every action runs under your ADeT X workspace permissions and role (Viewer, Editor, or Admin).
- **Five workflow skills**:
  - `onboarding`: Inspect the connected project, role, active modules (`specs` / `issues`), existing specifications, branches, open review comments, and issues.
  - `spec-change`: Read specification context, validate Jiku syntax and `spec://` references, stage changes on a branch, resolve `main` conflicts, and submit for web review.
  - `review-fix`: Fetch open block-level review comments from the web viewer, update the specification on a branch, and resolve addressed comments atomically.
  - `issue-workflow`: Triage issues and meeting minutes, record and confirm design decisions (`spec_ready`), link specification change branches, and manage milestones.
  - `spec-analysis`: Convert OpenAPI 3.x, SQL DDL, or Markdown into Jiku specification drafts, inspect upstream and downstream impact graphs, and audit project specification health.

## How to use it

1. Install the plugin and connect the bundled **ADeT X** MCP server by signing in with your ADeT X account through the OAuth consent screen.
2. Start by asking for an overview of your connected project, specifications, and open review comments.
3. Ask the assistant to draft or update a specification on a new branch, resolve web review feedback, triage meeting minutes into issues, or analyze specification impact before making changes.

All official specification (`main`) updates go through branch staging and web approval by a workspace Admin. Destructive or overwrite actions require confirmation before execution.

## Data handling and privacy

When you connect and use this plugin, it sends only the requests and content you choose to read or write (such as specification drafts, search queries, review comments, issues, milestones, meeting minutes, and uploaded diagram assets) directly to your authenticated ADeT X account at `https://adetx.cloud/mcp` over HTTPS. The plugin does not store credentials or user data locally and does not send data to any third-party endpoint.

- Documentation: https://web.adetx.cloud/mcp-guide
- Privacy Policy: https://web.adetx.cloud/privacy
- Terms of Service: https://web.adetx.cloud/terms
- Support: adet@accelhack.com
