# ADeT X Official Plugins

Official plugin distribution repository for **[ADeT X](https://web.adetx.cloud)** — structured Jiku specifications, branch-based approval reviews, issue tracking, milestones, ADRs, and meeting minutes over the Model Context Protocol (MCP).

This repository maintains a single source of truth for provider-neutral workflow skills (`plugins/adetx/skills/`) and packages official plugins for both **Anthropic Claude** and **OpenAI ChatGPT / Codex**.

## Repository Structure

```text
.
├── .claude-plugin/marketplace.json   # Claude Code marketplace catalog (for direct testing/install)
├── plugins/adetx/                    # Claude Directory official Plugin bundle (Plugin path: plugins/adetx)
│   ├── .claude-plugin/plugin.json
│   ├── .mcp.json                     # Points to https://adetx.cloud/mcp (OAuth 2.1 + PKCE)
│   ├── README.md
│   ├── LICENSE
│   └── skills/                       # Single source of truth (SSOT) provider-neutral skills
│       ├── onboarding/SKILL.md
│       ├── spec-change/SKILL.md
│       ├── review-fix/SKILL.md
│       ├── issue-workflow/SKILL.md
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

| Skill | Purpose |
| --- | --- |
| `onboarding` | Inspect the connected ADeT X project, role, active modules (`specs` / `issues`), specifications, branches, open review comments, and issues. |
| `spec-change` | Read specification bundles, validate Jiku syntax and `spec://` links, stage changes on a working branch, resolve `main` conflicts, and submit for web approval. |
| `review-fix` | Fetch open web review comments (`get_open_comments`), apply targeted block fixes, and resolve addressed comments atomically. |
| `issue-workflow` | Triage issues, milestones, design decisions (`spec_ready`), and meeting minutes, and link them to specification branches. |
| `spec-analysis` | Import OpenAPI 3.x, SQL DDL, or Markdown into Jiku drafts, inspect impact graphs, and audit project specification health. |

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

## Links & Support

- **Service Website**: https://web.adetx.cloud
- **MCP Integration Guide**: https://web.adetx.cloud/mcp-guide
- **Privacy Policy**: https://web.adetx.cloud/privacy
- **Terms of Service**: https://web.adetx.cloud/terms
- **Support**: adet@accelhack.com

## License

MIT — Copyright (c) 2026 AccelHack. See [LICENSE](LICENSE).