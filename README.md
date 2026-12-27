# ADeT X Official Plugins

Official plugin distribution repository for **[ADeT X](https://web.adetx.cloud)** — structured Jiku specifications, deterministic logic verification, branch-based approval reviews, issue tracking, milestones, ADRs, and meeting minutes over the Model Context Protocol (MCP).

This repository maintains a single source of truth for provider-neutral **Verified Development Methodology** skills (`plugins/adetx/skills/`) and packages official plugins for both **Anthropic Claude** and **OpenAI ChatGPT / Codex**.

Rather than stopping at tool usage instructions, the bundled skills guide teams and AI agents through an empirical development loop:

> **Issue & Decision** (`issue-workflow` / `spec-grill`) → **Structured Spec Authoring** (`spec-authoring`) or **Code / BDD Extraction** (`spec-from-code`) → **Branch Staging** (`spec-change`) → **0-Token Logic, Readiness & Drift Verification** (`spec-verify`) → **Review Fix & Admin Web Approval** (`review-fix`)

## Repository Structure

```text
.
├── .claude-plugin/marketplace.json   # Claude Code marketplace catalog (for direct testing/install)
├── plugins/adetx/                    # Claude Directory official Plugin bundle (Plugin path: plugins/adetx)
│   ├── .claude-plugin/plugin.json
│   ├── .mcp.json                     # Points to https://adetx.cloud/mcp (OAuth 2.1 + PKCE)
│   ├── README.md
│   ├── LICENSE
│   └── skills/                       # Single source of truth (SSOT) provider-neutral Agent Skills
│       ├── onboarding/SKILL.md
│       ├── issue-workflow/SKILL.md
│       ├── spec-grill/SKILL.md
│       ├── spec-authoring/SKILL.md
│       ├── spec-from-code/SKILL.md
│       ├── spec-change/SKILL.md
│       ├── spec-verify/SKILL.md
│       ├── review-fix/SKILL.md
│       └── spec-analysis/SKILL.md
├── openai/                           # OpenAI ChatGPT / Codex Agent Plugins 1.0 manifest & assets
│   ├── plugin.json
│   ├── mcp.json                      # Streamable HTTP + OAuth CIMD config for https://adetx.cloud/mcp
│   ├── assets/                       # Square 512x512 PNG icons & SVG symbol
│   └── REVIEW_CHECKLIST.md           # Ready-to-submit test cases (5 positive + 3 negative), justifications & portal steps
└── scripts/
    ├── build-openai-zip.ts           # Assembles dist/adetx-openai-plugin.zip
    ├── validate.ts                   # Validates both Claude & OpenAI submission requirements
    └── validate.test.ts              # Automated test suite
```

## Included Skills

| Skill | Phase | Purpose |
| --- | --- | --- |
| `onboarding` | Orient | Inspect the connected ADeT X project, role, active modules (`specs` / `issues`), specifications, branches, open review comments, and issues, and pick the right workflow. |
| `issue-workflow` | Issue & Decide | Drive decisions from issues and meeting minutes—capture structured worksheets and interactive A/B prototypes (`upsert_issue_sheet`), confirm `spec_ready` / `wont_do`, promote to `spec-authoring`, and track milestones. |
| `spec-grill` | Discover & Prototype | Grill ambiguous requirements (max 3 questions per round with Option A / B trade-offs), build issue worksheets or interactive HTML Artifact prototypes (`window.adetx`), and lock in ADRs (`decision_record`). |
| `spec-authoring` | Author & Structure | Design page hierarchy (`spec_key`, `group_key`, `parent_key`), select among ADeT X's 40 structured block types over prose walls, look up targeted schemas (`get_spec_schema`), preserve immutable `#block_id` anchors, and turn confirmed decisions into Jiku specs. |
| `spec-from-code` | Code / BDD First | Reverse-extract validated Jiku specification drafts from working code prototypes, BDD tests, OpenAPI specs, or SQL DDL (`draft-from-code` / `import_spec_draft`) without double authoring. |
| `spec-change` | Stage & Submit | Stage validated Jiku pages on working branches (`add_change` / `patch_spec` / `update_spec_status`), follow dependency-ordered `split_plan` batches, resolve `main` conflicts, and submit for web approval. |
| `spec-verify` | Verify & Prove | Run 0-token logic checks (`validate_spec_jiku` / `adetx verify`), pre-code readiness diagnosis (`get_spec_readiness`), Behavioral Diffs (`adetx diff`), BDD test-oracle export (`adetx export-cases`), First-Commit Handoff Packs (`get_handoff_pack`), `code://` drift checks, and Verification Evidence (`record_verification_evidence`). |
| `review-fix` | Review Loop | Fetch open web review comments (`get_open_comments`), apply and re-verify targeted block fixes, refresh evidence, and resolve addressed comments atomically. |
| `spec-analysis` | Import & Audit | Import OpenAPI 3.x, SQL DDL, or Markdown into Jiku drafts, inspect impact graphs, audit project specification health, and manage external `ref://` references. |

## Install & Test

### Claude Code / Claude.ai

- **Test locally with Claude Code**:
  ```sh
  claude plugin validate ./plugins/adetx
  claude --plugin-dir ./plugins/adetx
  ```
- **Install from this repository as a marketplace**:
  ```sh
  claude plugin marketplace add Accel-Hack/adetx-plugins
  claude plugin install adetx@adetx-plugins
  ```
- **Submit to Anthropic Directory**: Open [claude.ai/directory/manage](https://claude.ai/directory/manage) and submit both:
  1. **MCP connector**: `https://adetx.cloud/mcp`
  2. **Plugin bundle**: Repository `Accel-Hack/adetx-plugins`, Plugin path `plugins/adetx` (paired with the MCP connector).

### ChatGPT / Codex (OpenAI Plugins Directory)

Build and validate the Agent Plugins 1.0 ZIP package:

```sh
bun run check
```

This generates `dist/adetx-openai-plugin.zip` and verifies every Claude and OpenAI directory requirement. See [`openai/REVIEW_CHECKLIST.md`](openai/REVIEW_CHECKLIST.md) for the complete portal submission checklist, domain verification (`/.well-known/openai-apps-challenge`), 5 positive + 3 negative test cases, destructive tool justifications, and demo video outline.

### Standalone Agent Skills (Any Agent Workspace)

Because every skill under `plugins/adetx/skills/*/SKILL.md` is strictly provider-neutral, you can also distribute or install individual skills (such as `issue-workflow`, `spec-grill`, and `spec-authoring`) directly into any Agent Skills-compatible workspace (for example `.claude/skills/`, `.cursor/skills/`, `.agents/skills/`, or `.gemini/skills/`) alongside your ADeT X MCP connection (`https://adetx.cloud/mcp`).

## Links & Support

- **Service Website**: https://web.adetx.cloud
- **MCP Integration Guide**: https://web.adetx.cloud/mcp-guide
- **Privacy Policy**: https://web.adetx.cloud/privacy
- **Terms of Service**: https://web.adetx.cloud/terms
- **Support**: adet@accelhack.com

## License

MIT — Copyright (c) 2026 AccelHack. See [LICENSE](LICENSE).