import { describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOpenaiPluginZip, CLAUDE_PLUGIN_DIR } from "./build-openai-zip";
import {
  contrastRatio,
  validateClaudePlugin,
  validateCrossManifestConsistency,
  validateOpenaiPlugin,
  validateOpenaiStageFreshness,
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

  test("OpenAI plugin ZIP builds cleanly, excludes unused icon.svg, bundles all 9 skills, and passes submission & cross-manifest checks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-openai-test-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      const built = buildOpenaiPluginZip({ stageDir, zipPath });
      expect(built.sizeBytes).toBeGreaterThan(0);

      const stagedSkills = readdirSync(join(stageDir, "skills")).sort();
      expect(stagedSkills).toEqual(EXPECTED_SKILLS);
      expect(existsSync(join(stageDir, "assets", "icon.svg"))).toBe(false);
      expect(existsSync(join(stageDir, "assets", "icon.png"))).toBe(true);
      expect(existsSync(join(stageDir, "assets", "logo.png"))).toBe(true);

      const listProc = Bun.spawnSync(["unzip", "-Z1", zipPath], {
        stdout: "pipe",
        stderr: "pipe",
      });
      const members = listProc.stdout.toString().split(/\r?\n/).filter(Boolean);
      expect(members).not.toContain("assets/icon.svg");
      expect(members).toContain("assets/icon.png");
      expect(members).toContain("assets/logo.png");

      const result = validateOpenaiPlugin(stageDir, zipPath);
      expect(result.errors).toEqual([]);

      const cross = validateCrossManifestConsistency(CLAUDE_PLUGIN_DIR, stageDir);
      expect(cross.errors).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("brand colors satisfy OpenAI >= 2:1 contrast rules", () => {
    expect(contrastRatio("#2351EE", "#FFFFFF")).toBeGreaterThanOrEqual(2.0);
    expect(contrastRatio("#00ADEB", "#212121")).toBeGreaterThanOrEqual(2.0);
  });

  test("validator rejects OpenAI shortDescription over 30 chars, forbidden hooks, unreferenced assets, bad OAuth resource/scopes, and ZIP drift", () => {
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

      writeFileSync(join(stageDir, "assets", "icon.svg"), "<svg/>");

      const mcpPath = join(stageDir, "mcp.json");
      const mcp = JSON.parse(readFileSync(mcpPath, "utf8"));
      mcp.mcpServers.adetx.extensions["com.openai"].auth.resource =
        "https://other.example/mcp";
      mcp.mcpServers.adetx.extensions["com.openai"].auth.defaultScopes = [
        "project:read",
      ];
      writeFileSync(mcpPath, JSON.stringify(mcp, null, 2));

      const result = validateOpenaiPlugin(stageDir, zipPath);
      expect(
        result.errors.some((e) => e.includes("interface.shortDescription")),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("lifecycle hooks")),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("Unreferenced asset file")),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("auth.resource")),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("auth.defaultScopes")),
      ).toBe(true);
      expect(
        result.errors.some((e) =>
          e.includes("OpenAI ZIP file content differs from staged file"),
        ),
      ).toBe(true);
      expect(
        result.errors.some((e) =>
          e.includes("OpenAI ZIP missing staged file: assets/icon.svg"),
        ),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validator rejects Claude plugin with short README, system files, non-HTTPS MCP URL, or malformed semver suffix", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-claude-neg-"));
    try {
      const pluginCopy = join(tmp, "adetx");
      cpSync(CLAUDE_PLUGIN_DIR, pluginCopy, { recursive: true });
      const manifestPath = join(pluginCopy, ".claude-plugin", "plugin.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      manifest.version = "1.2.0not-semver";
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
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
      expect(result.errors.some((e) => e.includes("semantic version"))).toBe(true);
      expect(result.errors.some((e) => e.includes("minimum 40"))).toBe(true);
      expect(result.errors.some((e) => e.includes(".DS_Store"))).toBe(true);
      expect(result.errors.some((e) => e.includes("valid HTTPS URL"))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateCrossManifestConsistency rejects mismatched version, MCP URL, OAuth resource, and keywords", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-cross-neg-"));
    try {
      const claudeCopy = join(tmp, "claude");
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      cpSync(CLAUDE_PLUGIN_DIR, claudeCopy, { recursive: true });
      buildOpenaiPluginZip({ stageDir, zipPath });

      const openaiManifestPath = join(stageDir, "plugin.json");
      const openaiManifest = JSON.parse(readFileSync(openaiManifestPath, "utf8"));
      openaiManifest.version = "9.9.9";
      openaiManifest.keywords = ["adetx"];
      writeFileSync(openaiManifestPath, JSON.stringify(openaiManifest, null, 2));

      const openaiMcpPath = join(stageDir, "mcp.json");
      const openaiMcp = JSON.parse(readFileSync(openaiMcpPath, "utf8"));
      openaiMcp.mcpServers.adetx.url = "https://staging.adetx.cloud/mcp";
      openaiMcp.mcpServers.adetx.extensions["com.openai"].auth.resource =
        "https://staging.adetx.cloud/mcp";
      writeFileSync(openaiMcpPath, JSON.stringify(openaiMcp, null, 2));

      const cross = validateCrossManifestConsistency(claudeCopy, stageDir);
      expect(cross.errors.some((e) => e.includes("version mismatch"))).toBe(true);
      expect(cross.errors.some((e) => e.includes("keywords mismatch"))).toBe(true);
      expect(cross.errors.some((e) => e.includes("MCP server URL mismatch"))).toBe(
        true,
      );
      expect(
        cross.errors.some((e) => e.includes("MCP OAuth resource mismatch")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateOpenaiPlugin rejects ZIP symlinks pre-extraction, extra files, stray empty dirs, and stageDir symlinks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-zip-hardening-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });

      // 1. Symlink inside ZIP (created with zip -y)
      const symSrcDir = join(tmp, "sym-src");
      const symZipPath = join(tmp, "symlink.zip");
      cpSync(stageDir, symSrcDir, { recursive: true });
      symlinkSync("/etc/hosts", join(symSrcDir, "evil-link"));
      const symZipProc = Bun.spawnSync(["zip", "-r", "-y", "-q", symZipPath, "."], {
        cwd: symSrcDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(symZipProc.exitCode).toBe(0);

      const symResult = validateOpenaiPlugin(stageDir, symZipPath);
      expect(
        symResult.errors.some((e) =>
          e.includes("Symlinks are forbidden inside OpenAI ZIP: evil-link"),
        ),
      ).toBe(true);

      // 2. Extra file and stray empty directory inside ZIP
      const extraSrcDir = join(tmp, "extra-src");
      const extraZipPath = join(tmp, "extra.zip");
      cpSync(stageDir, extraSrcDir, { recursive: true });
      writeFileSync(join(extraSrcDir, "unexpected.txt"), "extra");
      mkdirSync(join(extraSrcDir, "stray-empty-dir"), { recursive: true });
      mkdirSync(join(extraSrcDir, "__MACOSX"), { recursive: true });
      writeFileSync(join(extraSrcDir, "__MACOSX", "._plugin.json"), "junk");
      const extraZipProc = Bun.spawnSync(["zip", "-r", "-q", "-X", extraZipPath, "."], {
        cwd: extraSrcDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(extraZipProc.exitCode).toBe(0);

      const extraResult = validateOpenaiPlugin(stageDir, extraZipPath);
      expect(
        extraResult.errors.some((e) =>
          e.includes("OpenAI ZIP contains unexpected extra file: unexpected.txt"),
        ),
      ).toBe(true);
      expect(
        extraResult.errors.some((e) =>
          e.includes("OpenAI ZIP contains unexpected extra directory: stray-empty-dir"),
        ),
      ).toBe(true);
      expect(
        extraResult.errors.some((e) =>
          e.includes("Forbidden system file inside ZIP: __MACOSX/._plugin.json"),
        ),
      ).toBe(true);

      // 3. Valid and broken symlinks inside stageDir are rejected cleanly without crashing
      const brokenStageDir = join(tmp, "broken-stage");
      cpSync(stageDir, brokenStageDir, { recursive: true });
      symlinkSync(join(brokenStageDir, "LICENSE"), join(brokenStageDir, "license-link"));
      symlinkSync("/nonexistent/target", join(brokenStageDir, "dangling-link"));
      const stageSymResult = validateOpenaiPlugin(brokenStageDir, zipPath);
      expect(
        stageSymResult.errors.some((e) =>
          e.includes("Symlinks are forbidden in OpenAI stage directory: license-link"),
        ),
      ).toBe(true);
      expect(
        stageSymResult.errors.some((e) =>
          e.includes("Symlinks are forbidden in OpenAI stage directory: dangling-link"),
        ),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateOpenaiPlugin rejects duplicate ZIP member paths before extraction", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-zip-dup-"));
    try {
      const stageDir = join(tmp, "stage");
      const validZipPath = join(tmp, "valid.zip");
      buildOpenaiPluginZip({ stageDir, zipPath: validZipPath });

      // Build a minimal stored ZIP containing duplicate plugin.json entries in pure TypeScript
      const crcTable = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
          c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        crcTable[i] = c >>> 0;
      }
      const crc32 = (buf: Buffer): number => {
        let c = 0xffffffff;
        for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
      };
      const entries = [
        { name: "plugin.json", data: readFileSync(join(stageDir, "plugin.json")) },
        { name: "plugin.json", data: Buffer.from('{"shadowed":true}') },
        { name: "mcp.json", data: readFileSync(join(stageDir, "mcp.json")) },
      ];
      const localChunks: Buffer[] = [];
      const centralChunks: Buffer[] = [];
      let offset = 0;
      for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, "utf8");
        const crc = crc32(entry.data);
        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(entry.data.length, 18);
        localHeader.writeUInt32LE(entry.data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localChunks.push(localHeader, nameBuf, entry.data);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(0x031e, 4); // Unix creator
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(entry.data.length, 20);
        centralHeader.writeUInt32LE(entry.data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file mode
        centralHeader.writeUInt32LE(offset, 42);
        centralChunks.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + entry.data.length;
      }
      const centralBuf = Buffer.concat(centralChunks);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(entries.length, 8);
      eocd.writeUInt16LE(entries.length, 10);
      eocd.writeUInt32LE(centralBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);

      const dupZipPath = join(tmp, "dup.zip");
      writeFileSync(dupZipPath, Buffer.concat([...localChunks, centralBuf, eocd]));

      const dupResult = validateOpenaiPlugin(stageDir, dupZipPath);
      expect(
        dupResult.errors.some((e) => e.includes("Duplicate ZIP member path: plugin.json")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateOpenaiStageFreshness detects stale or extra files in dist/openai", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-freshness-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });

      expect(validateOpenaiStageFreshness(stageDir).errors).toEqual([]);

      // Simulate stale staged skill and stale extra file
      writeFileSync(
        join(stageDir, "skills", "onboarding", "SKILL.md"),
        "stale content\n",
      );
      writeFileSync(join(stageDir, "stale-extra.txt"), "leftover");
      const stale = validateOpenaiStageFreshness(stageDir);
      expect(
        stale.errors.some((e) =>
          e.includes("out of date with source for skills/onboarding/SKILL.md"),
        ),
      ).toBe(true);
      expect(
        stale.errors.some((e) =>
          e.includes("contains stale extra file: stale-extra.txt"),
        ),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateCrossManifestConsistency rejects renamed MCP server keys and missing url/auth.resource", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-cross-keys-"));
    try {
      const claudeCopy = join(tmp, "claude");
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      cpSync(CLAUDE_PLUGIN_DIR, claudeCopy, { recursive: true });
      buildOpenaiPluginZip({ stageDir, zipPath });

      // 1. Renamed server key
      const openaiMcpPath = join(stageDir, "mcp.json");
      const openaiMcp = JSON.parse(readFileSync(openaiMcpPath, "utf8"));
      const renamed = {
        ...openaiMcp,
        mcpServers: { renamedServer: openaiMcp.mcpServers.adetx },
      };
      writeFileSync(openaiMcpPath, JSON.stringify(renamed, null, 2));
      const keyMismatch = validateCrossManifestConsistency(claudeCopy, stageDir);
      expect(
        keyMismatch.errors.some((e) => e.includes("MCP server key mismatch")),
      ).toBe(true);

      // 2. Same key, but missing OpenAI url and auth.resource
      const missingFields = JSON.parse(JSON.stringify(openaiMcp));
      delete missingFields.mcpServers.adetx.url;
      delete missingFields.mcpServers.adetx.extensions["com.openai"].auth.resource;
      writeFileSync(openaiMcpPath, JSON.stringify(missingFields, null, 2));
      const missingRes = validateCrossManifestConsistency(claudeCopy, stageDir);
      expect(
        missingRes.errors.some((e) => e.includes("missing string url")),
      ).toBe(true);
      expect(
        missingRes.errors.some((e) => e.includes("missing string auth.resource")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("SemVer 2.0.0 prerelease+build is accepted while invalid onboardingSkill and marketplace source are rejected", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-semver-mp-"));
    try {
      const pluginCopy = join(tmp, "plugins", "adetx");
      cpSync(CLAUDE_PLUGIN_DIR, pluginCopy, { recursive: true });
      const claudeManifestPath = join(pluginCopy, ".claude-plugin", "plugin.json");
      const claudeManifest = JSON.parse(readFileSync(claudeManifestPath, "utf8"));
      claudeManifest.version = "1.2.0-rc.1+build.42";
      writeFileSync(claudeManifestPath, JSON.stringify(claudeManifest, null, 2));

      // marketplace.json with non-string source triggers error
      mkdirSync(join(tmp, ".claude-plugin"), { recursive: true });
      writeFileSync(
        join(tmp, ".claude-plugin", "marketplace.json"),
        JSON.stringify({
          name: "adetx-plugins",
          plugins: [{ name: "adetx", source: 123 }],
        }),
      );
      const claudeRes = validateClaudePlugin(pluginCopy, tmp);
      expect(claudeRes.errors.some((e) => e.includes("semantic version"))).toBe(false);
      expect(
        claudeRes.errors.some((e) =>
          e.includes("must declare a valid ./-prefixed relative source path"),
        ),
      ).toBe(true);

      // onboardingSkill pointing to a directory (not a file) is rejected
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });
      const openaiManifestPath = join(stageDir, "plugin.json");
      const openaiManifest = JSON.parse(readFileSync(openaiManifestPath, "utf8"));
      openaiManifest.version = "1.2.0-rc.1+build.42";
      openaiManifest.extensions["com.openai"].onboardingSkill = "./skills/onboarding";
      writeFileSync(openaiManifestPath, JSON.stringify(openaiManifest, null, 2));
      const openaiRes = validateOpenaiPlugin(stageDir, zipPath);
      expect(openaiRes.errors.some((e) => e.includes("Invalid OpenAI semver"))).toBe(false);
      expect(
        openaiRes.errors.some((e) =>
          e.includes("onboardingSkill target must be a regular file inside package"),
        ),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
