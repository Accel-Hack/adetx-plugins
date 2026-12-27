import { describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOpenaiPluginZip, CLAUDE_PLUGIN_DIR } from "./build-openai-zip";
import {
  contrastRatio,
  validateClaudePlugin,
  validateOpenaiPlugin,
} from "./validate";

const EXPECTED_SKILLS = [
  "issue-workflow",
  "onboarding",
  "review-fix",
  "spec-analysis",
  "spec-authoring",
  "spec-change",
  "spec-from-code",
  "spec-grill",
  "spec-verify",
];

describe("ADeT X official plugin validation", () => {
  test("Claude plugin bundle passes all pre-submission checks and ships all 9 methodology skills", () => {
    const result = validateClaudePlugin();
    expect(result.errors).toEqual([]);
    const skills = readdirSync(join(CLAUDE_PLUGIN_DIR, "skills")).sort();
    expect(skills).toEqual(EXPECTED_SKILLS);
  });

  test("OpenAI plugin ZIP builds cleanly, bundles all 9 skills, and passes all submission checks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-openai-test-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      const built = buildOpenaiPluginZip({ stageDir, zipPath });
      expect(built.sizeBytes).toBeGreaterThan(0);

      const stagedSkills = readdirSync(join(stageDir, "skills")).sort();
      expect(stagedSkills).toEqual(EXPECTED_SKILLS);

      const result = validateOpenaiPlugin(stageDir, zipPath);
      expect(result.errors).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("brand colors satisfy OpenAI >= 2:1 contrast rules", () => {
    expect(contrastRatio("#2351EE", "#FFFFFF")).toBeGreaterThanOrEqual(2.0);
    expect(contrastRatio("#00ADEB", "#212121")).toBeGreaterThanOrEqual(2.0);
  });

  test("validator rejects OpenAI shortDescription over 30 chars and forbidden hooks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-openai-neg-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });

      const manifestPath = join(stageDir, "plugin.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      manifest.extensions["com.openai"].interface.shortDescription =
        "This short description is definitely longer than thirty characters";
      manifest.extensions["com.openai"].hooks = "./hooks/hooks.json";
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const result = validateOpenaiPlugin(stageDir, zipPath);
      expect(
        result.errors.some((e) => e.includes("interface.shortDescription")),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("lifecycle hooks")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validator rejects Claude plugin with short README, system files, or non-HTTPS MCP URL", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-claude-neg-"));
    try {
      const pluginCopy = join(tmp, "adetx");
      cpSync(CLAUDE_PLUGIN_DIR, pluginCopy, { recursive: true });
      writeFileSync(join(pluginCopy, "README.md"), "# Too short\nOnly five words.\n");
      writeFileSync(join(pluginCopy, ".DS_Store"), "junk");
      writeFileSync(
        join(pluginCopy, ".mcp.json"),
        JSON.stringify({
          mcpServers: {
            adetx: { type: "http", url: "http://adetx.cloud/mcp" },
          },
        }),
      );

      const result = validateClaudePlugin(pluginCopy, tmp);
      expect(result.errors.some((e) => e.includes("minimum 40"))).toBe(true);
      expect(result.errors.some((e) => e.includes(".DS_Store"))).toBe(true);
      expect(result.errors.some((e) => e.includes("valid HTTPS URL"))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
