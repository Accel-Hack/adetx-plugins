import { describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  buildOpenaiPluginZip,
  CLAUDE_PLUGIN_DIR,
  isPathInsideRoot,
  OPENAI_SOURCE_DIR,
  REPO_ROOT,
} from "./build-openai-zip";
import {
  contrastRatio,
  validateClaudePlugin,
  validateCrossManifestConsistency,
  validateOpenaiPlugin,
  validateOpenaiStageFreshness,
} from "./validate";
import {
  createZipBuffer,
  parseAndVerifyZipBuffer,
  type ZipWriteEntry,
} from "./zip-utils";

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

function collectZipEntriesFromDir(
  rootDir: string,
  curDir = rootDir,
): ZipWriteEntry[] {
  const out: ZipWriteEntry[] = [];
  for (const name of readdirSync(curDir).sort()) {
    const full = join(curDir, name);
    const rel = relative(rootDir, full).replace(/\\/g, "/");
    const st = lstatSync(full);
    if (st.isDirectory()) {
      out.push({ name: `${rel}/`, data: Buffer.alloc(0), unixMode: 0o040755 });
      out.push(...collectZipEntriesFromDir(rootDir, full));
    } else if (st.isFile()) {
      out.push({ name: rel, data: readFileSync(full), unixMode: 0o100644 });
    }
  }
  return out;
}

describe("ADeT X official plugin validation", () => {
  test("Claude plugin bundle passes all pre-submission checks and ships all 9 methodology skills", () => {
    const result = validateClaudePlugin();
    expect(result.errors).toEqual([]);
    const skills = readdirSync(join(CLAUDE_PLUGIN_DIR, "skills")).sort();
    expect(skills).toEqual(EXPECTED_SKILLS);
  });

  test("OpenAI plugin ZIP builds deterministically, excludes unused icon.svg, bundles all 9 skills, and passes submission & cross-manifest checks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-openai-test-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      const built = buildOpenaiPluginZip({ stageDir, zipPath });
      expect(built.sizeBytes).toBeGreaterThan(0);

      // Reproducible pure-TS build check
      const stageDir2 = join(tmp, "stage2");
      const zipPath2 = join(tmp, "adetx-openai-plugin-2.zip");
      buildOpenaiPluginZip({ stageDir: stageDir2, zipPath: zipPath2 });
      expect(Buffer.compare(readFileSync(zipPath), readFileSync(zipPath2))).toBe(0);

      const stagedSkills = readdirSync(join(stageDir, "skills")).sort();
      expect(stagedSkills).toEqual(EXPECTED_SKILLS);
      expect(existsSync(join(stageDir, "assets", "icon.svg"))).toBe(false);
      expect(existsSync(join(stageDir, "assets", "icon.png"))).toBe(true);
      expect(existsSync(join(stageDir, "assets", "logo.png"))).toBe(true);

      const parsed = parseAndVerifyZipBuffer(readFileSync(zipPath));
      expect(parsed.errors).toEqual([]);
      const members = parsed.entries.map((e) => e.name);
      expect(members).not.toContain("assets/icon.svg");
      expect(members).toContain("assets/icon.png");
      expect(members).toContain("assets/logo.png");

      // Optional interoperability check with system unzip when installed
      if (Bun.which("unzip")) {
        const testProc = Bun.spawnSync(["unzip", "-t", zipPath], {
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(testProc.exitCode).toBe(0);
      }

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

  test("validateOpenaiPlugin rejects ZIP symlinks, special files, extra files, stray empty dirs, and stageDir symlinks", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-zip-hardening-"));
    try {
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "adetx-openai-plugin.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });
      const baseEntries = collectZipEntriesFromDir(stageDir);

      // 1. Symlink and FIFO special file inside ZIP (synthesized with POSIX mode bits)
      const symZipPath = join(tmp, "symlink.zip");
      writeFileSync(
        symZipPath,
        createZipBuffer([
          ...baseEntries,
          { name: "evil-link", data: Buffer.from("/etc/hosts"), unixMode: 0o120777 },
          { name: "evil-fifo", data: Buffer.alloc(0), unixMode: 0o010644 },
        ]),
      );

      const symResult = validateOpenaiPlugin(stageDir, symZipPath);
      expect(
        symResult.errors.some((e) =>
          e.includes("Symlinks are forbidden inside OpenAI ZIP: evil-link"),
        ),
      ).toBe(true);
      expect(
        symResult.errors.some((e) =>
          e.includes("Unsupported special file inside OpenAI ZIP") && e.includes("evil-fifo"),
        ),
      ).toBe(true);

      // 2. Extra file, stray empty directory, and __MACOSX inside ZIP
      const extraZipPath = join(tmp, "extra.zip");
      writeFileSync(
        extraZipPath,
        createZipBuffer([
          ...baseEntries,
          { name: "unexpected.txt", data: Buffer.from("extra"), unixMode: 0o100644 },
          { name: "stray-empty-dir/", data: Buffer.alloc(0), unixMode: 0o040755 },
          { name: "__MACOSX/", data: Buffer.alloc(0), unixMode: 0o040755 },
          { name: "__MACOSX/._plugin.json", data: Buffer.from("junk"), unixMode: 0o100644 },
        ]),
      );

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

  test("validateOpenaiPlugin rejects duplicate ZIP member paths before parity check", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-zip-dup-"));
    try {
      const stageDir = join(tmp, "stage");
      const validZipPath = join(tmp, "valid.zip");
      buildOpenaiPluginZip({ stageDir, zipPath: validZipPath });

      const dupZipPath = join(tmp, "dup.zip");
      writeFileSync(
        dupZipPath,
        createZipBuffer([
          { name: "plugin.json", data: readFileSync(join(stageDir, "plugin.json")) },
          { name: "plugin.json", data: Buffer.from('{"shadowed":true}') },
          { name: "mcp.json", data: readFileSync(join(stageDir, "mcp.json")) },
        ]),
      );

      const dupResult = validateOpenaiPlugin(stageDir, dupZipPath);
      expect(
        dupResult.errors.some((e) => e.includes("Duplicate ZIP member path: plugin.json")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("validateOpenaiStageFreshness detects stale or extra files and symlinked skills dir", () => {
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

      // Symlinked source skills directory is rejected
      const fakeClaudeDir = join(tmp, "fake-claude");
      mkdirSync(fakeClaudeDir, { recursive: true });
      symlinkSync(join(CLAUDE_PLUGIN_DIR, "skills"), join(fakeClaudeDir, "skills"));
      const symFreshness = validateOpenaiStageFreshness(
        stageDir,
        OPENAI_SOURCE_DIR,
        fakeClaudeDir,
        REPO_ROOT,
      );
      expect(
        symFreshness.errors.some((e) =>
          e.includes("Source skills directory must be a regular directory"),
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

  test("R2-M19: validator handles symlink/empty ZIP without inspecting, blocks Zip Bombs & >512 entries, and never crashes on malformed mcpServers", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-r2-m19-zip-"));
    try {
      const stageDir = join(tmp, "stage");
      const validZipPath = join(tmp, "valid.zip");
      buildOpenaiPluginZip({ stageDir, zipPath: validZipPath });

      // 1. Symlinked zipPath must abort BEFORE parsing (no duplicate parse errors)
      const symZipPath = join(tmp, "link.zip");
      symlinkSync(validZipPath, symZipPath);
      const symZipRes = validateOpenaiPlugin(stageDir, symZipPath);
      expect(symZipRes.errors).toEqual([
        `OpenAI ZIP archive must be a regular file (no symlinks): ${symZipPath}`,
      ]);

      // 2. Empty zipPath must abort BEFORE parsing
      const emptyZipPath = join(tmp, "empty.zip");
      writeFileSync(emptyZipPath, "");
      const emptyZipRes = validateOpenaiPlugin(stageDir, emptyZipPath);
      expect(emptyZipRes.errors).toEqual([
        "OpenAI ZIP archive size out of bounds: 0 bytes",
      ]);

      // 3. Zip Bomb: declared uncompressed size > 100 MiB (compressed to ~100 KiB of zeros)
      const bombPayload = Buffer.alloc(101 * 1024 * 1024, 0);
      const bombZipPath = join(tmp, "bomb.zip");
      writeFileSync(
        bombZipPath,
        createZipBuffer([
          { name: "plugin.json", data: readFileSync(join(stageDir, "plugin.json")) },
          { name: "mcp.json", data: readFileSync(join(stageDir, "mcp.json")) },
          { name: "bomb.bin", data: bombPayload, method: 8 },
        ]),
      );
      const bombRes = validateOpenaiPlugin(stageDir, bombZipPath);
      expect(
        bombRes.errors.some((e) => e.includes("total uncompressed size exceeds")),
      ).toBe(true);

      // 4. Zip Bomb with lying header (declares 10 bytes, inflates to 64 KiB > 4096 budget)
      const realLarge = Buffer.alloc(64 * 1024, 0x41);
      const lyingZip = createZipBuffer([
        { name: "lying.txt", data: realLarge, method: 8 },
      ]);
      // Overwrite both LFH (offset 22) and CD (eocd cdOffset + 24) uncompressed sizes to 10
      const cdStart = lyingZip.readUInt32LE(lyingZip.length - 6);
      lyingZip.writeUInt32LE(10, 22);
      lyingZip.writeUInt32LE(10, cdStart + 24);
      const lyingParsed = parseAndVerifyZipBuffer(lyingZip, {
        maxUncompressedBytes: 4096,
      });
      expect(
        lyingParsed.errors.some((e) => e.includes("possible Zip Bomb")),
      ).toBe(true);

      // 5. > 512 entries in ZIP is rejected before extraction
      const manyEntries: ZipWriteEntry[] = [];
      for (let i = 0; i < 515; i++) {
        manyEntries.push({ name: `f${i}.txt`, data: Buffer.from("x") });
      }
      const manyZipPath = join(tmp, "many.zip");
      writeFileSync(manyZipPath, createZipBuffer(manyEntries));
      const manyRes = validateOpenaiPlugin(stageDir, manyZipPath);
      expect(
        manyRes.errors.some((e) => e.includes("exceeds maximum 512 entries limit")),
      ).toBe(true);

      // 6. Malformed mcpServers (array, null entry, non-object auth.client) never throws TypeError
      const claudeCopy = join(tmp, "claude");
      cpSync(CLAUDE_PLUGIN_DIR, claudeCopy, { recursive: true });
      writeFileSync(join(claudeCopy, ".mcp.json"), JSON.stringify({ mcpServers: [] }));
      const claudeArrRes = validateClaudePlugin(claudeCopy, tmp);
      expect(
        claudeArrRes.errors.some((e) => e.includes("must declare at least one server")),
      ).toBe(true);

      writeFileSync(
        join(claudeCopy, ".mcp.json"),
        JSON.stringify({ mcpServers: { adetx: null } }),
      );
      const claudeNullRes = validateClaudePlugin(claudeCopy, tmp);
      expect(
        claudeNullRes.errors.some((e) => e.includes("configuration must be an object")),
      ).toBe(true);

      const badStage = join(tmp, "bad-stage");
      cpSync(stageDir, badStage, { recursive: true });
      writeFileSync(
        join(badStage, "mcp.json"),
        JSON.stringify({
          $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
          mcpServers: { adetx: null },
        }),
      );
      const openaiNullRes = validateOpenaiPlugin(badStage, validZipPath);
      expect(
        openaiNullRes.errors.some((e) => e.includes("configuration must be an object")),
      ).toBe(true);

      const crossNullRes = validateCrossManifestConsistency(claudeCopy, badStage);
      expect(
        crossNullRes.errors.some((e) => e.includes('Claude .mcp.json server "adetx" configuration must be an object')),
      ).toBe(true);
      expect(
        crossNullRes.errors.some((e) => e.includes('OpenAI mcp.json server "adetx" configuration must be an object')),
      ).toBe(true);

      // Non-object auth.client does not throw on `in` operator
      const badClientMcp = JSON.parse(readFileSync(join(stageDir, "mcp.json"), "utf8"));
      badClientMcp.mcpServers.adetx.extensions["com.openai"].auth.client = "invalid";
      writeFileSync(join(badStage, "mcp.json"), JSON.stringify(badClientMcp));
      const badClientRes = validateOpenaiPlugin(badStage, validZipPath);
      expect(
        badClientRes.errors.some((e) => e.includes("client.mode must be cimd, dcr, or provided")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("R2-M19: validator rejects non-PNG icons, wrong-type optional interface fields, ${VAR}/$TOKEN creds, whitespace skill description, symlinked skills/stageDir, and missing marketplace.json", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-r2-m19-fields-"));
    try {
      // 1. OpenAI non-PNG icon + wrong-type optional interface fields + \r control char
      const stageDir = join(tmp, "stage");
      const zipPath = join(tmp, "valid.zip");
      buildOpenaiPluginZip({ stageDir, zipPath });

      writeFileSync(join(stageDir, "assets", "icon.txt"), "not a png");
      writeFileSync(join(stageDir, "assets", "bad.png"), "not a real png header");
      const manifestPath = join(stageDir, "plugin.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      const iface = manifest.extensions["com.openai"].interface;
      iface.composerIcon = "./assets/icon.txt";
      iface.logo = "./assets/bad.png";
      iface.capabilities = "not-an-array";
      iface.defaultPrompt = ["ok\rbad"];
      iface.brandColor = 123456;
      iface.brandColorDark = false;
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const res = validateOpenaiPlugin(stageDir, zipPath);
      expect(res.errors.some((e) => e.includes("interface.composerIcon must be a PNG file"))).toBe(true);
      expect(res.errors.some((e) => e.includes("interface.logo is not a valid PNG"))).toBe(true);
      expect(res.errors.some((e) => e.includes("interface.capabilities must be an array"))).toBe(true);
      expect(res.errors.some((e) => e.includes("Invalid defaultPrompt entry"))).toBe(true);
      expect(res.errors.some((e) => e.includes("interface.brandColor must be 6-digit hex"))).toBe(true);
      expect(res.errors.some((e) => e.includes("interface.brandColorDark must be 6-digit hex"))).toBe(true);

      // Symlinked stageDir is rejected immediately without traversing manifest/icons
      const symStageDir = join(tmp, "stage-link");
      symlinkSync(stageDir, symStageDir);
      const symStageRes = validateOpenaiPlugin(symStageDir, zipPath);
      expect(symStageRes.errors).toEqual([
        `OpenAI stage directory must be a regular directory (no symlinks): ${symStageDir}`,
      ]);

      // 2. Claude ${ADETX_API_KEY} in README + whitespace-only skill description + bare ${TOKEN} in SKILL.md + requireMarketplace
      const claudeCopy = join(tmp, "claude");
      cpSync(CLAUDE_PLUGIN_DIR, claudeCopy, { recursive: true });
      writeFileSync(
        join(claudeCopy, "README.md"),
        `${readFileSync(join(claudeCopy, "README.md"), "utf8")}\nUse \${ADETX_API_KEY} for auth.\n`,
      );
      writeFileSync(
        join(claudeCopy, "skills", "onboarding", "SKILL.md"),
        '---\nname: onboarding\ndescription: "   "\n---\n\nExport ${TOKEN} first.\n',
      );
      const claudeRes = validateClaudePlugin(claudeCopy, tmp, {
        requireMarketplace: true,
      });
      expect(
        claudeRes.errors.some((e) => e.includes("README.md must not reference environment credential")),
      ).toBe(true);
      expect(
        claudeRes.errors.some((e) => e.includes("Skill description must be 1..1024 non-whitespace chars")),
      ).toBe(true);
      expect(
        claudeRes.errors.some((e) => e.includes("Skill must not reference environment variable credentials")),
      ).toBe(true);
      expect(
        claudeRes.errors.some((e) => e.includes("Missing required root .claude-plugin/marketplace.json")),
      ).toBe(true);

      // 3. Symlinked skills/ directory in Claude plugin
      const symSkillsPlugin = join(tmp, "claude-sym-skills");
      cpSync(CLAUDE_PLUGIN_DIR, symSkillsPlugin, { recursive: true });
      rmSync(join(symSkillsPlugin, "skills"), { recursive: true, force: true });
      symlinkSync(join(CLAUDE_PLUGIN_DIR, "skills"), join(symSkillsPlugin, "skills"));
      const symSkillsRes = validateClaudePlugin(symSkillsPlugin, tmp);
      expect(
        symSkillsRes.errors.some((e) =>
          e.includes("Skills directory must be a regular directory (no symlinks)"),
        ),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("zip-utils hardens exact budget boundary (remainingBudget=0), smuggled directory payloads, LFH/CD desync, overlapping ranges, and empty/NUL member names", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adetx-zip-edge-"));
    try {
      const stageDir = join(tmp, "stage");
      const validZipPath = join(tmp, "valid.zip");
      buildOpenaiPluginZip({ stageDir, zipPath: validZipPath });
      const baseEntries = collectZipEntriesFromDir(stageDir);

      // 1a. Exact budget boundary: 100B entry + legitimate 0B deflated entry succeeds at maxUncompressedBytes=100
      const emptyDeflateStream = Buffer.from([0x03, 0x00]); // valid raw deflate for 0 bytes
      const boundaryZip = createZipBuffer([
        { name: "full.bin", data: Buffer.alloc(100, 0x61), method: 0 },
        { name: "empty.txt", data: emptyDeflateStream, method: 0 },
      ]);
      // Patch empty.txt entry to method=8, uncompressedSize=0, crc32=0 (keeps compressedSize=2)
      const boundaryCdOffset = boundaryZip.readUInt32LE(boundaryZip.length - 6);
      const emptyLfhOffset = 30 + "full.bin".length + 100;
      boundaryZip.writeUInt16LE(8, emptyLfhOffset + 8); // method=8
      boundaryZip.writeUInt32LE(0, emptyLfhOffset + 14); // crc=0
      boundaryZip.writeUInt32LE(0, emptyLfhOffset + 22); // uncompressed=0
      const emptyCdOffset = boundaryCdOffset + 46 + "full.bin".length;
      boundaryZip.writeUInt16LE(8, emptyCdOffset + 10);
      boundaryZip.writeUInt32LE(0, emptyCdOffset + 16);
      boundaryZip.writeUInt32LE(0, emptyCdOffset + 24);
      const boundaryOk = parseAndVerifyZipBuffer(boundaryZip, {
        maxUncompressedBytes: 100,
      });
      expect(boundaryOk.errors).toEqual([]);
      expect(boundaryOk.files.get("empty.txt")?.length).toBe(0);

      // 1b. Exact budget boundary: 100B entry + lying 0B-declared deflated bomb reports Zip Bomb (not ERR_OUT_OF_RANGE)
      const bombAfterFull = createZipBuffer([
        { name: "full.bin", data: Buffer.alloc(100, 0x61), method: 0 },
        { name: "bomb.txt", data: Buffer.alloc(64 * 1024, 0x42), method: 8 },
      ]);
      const bombCdOffset = bombAfterFull.readUInt32LE(bombAfterFull.length - 6);
      const bombLfhOffset = 30 + "full.bin".length + 100;
      const bombCd2Offset = bombCdOffset + 46 + "full.bin".length;
      bombAfterFull.writeUInt32LE(0, bombLfhOffset + 22);
      bombAfterFull.writeUInt32LE(0, bombCd2Offset + 24);
      const bombAfterFullRes = parseAndVerifyZipBuffer(bombAfterFull, {
        maxUncompressedBytes: 100,
      });
      expect(
        bombAfterFullRes.errors.some((e) => e.includes("possible Zip Bomb")),
      ).toBe(true);
      expect(
        bombAfterFullRes.errors.some((e) => e.includes("out of range")),
      ).toBe(false);

      // 2. Directory entry smuggling non-zero compressedSize payload is rejected
      const smuggleFile = createZipBuffer([
        { name: "smuggled", data: Buffer.from("hidden-payload"), method: 0 },
      ]);
      const smuggleCdOffset = smuggleFile.readUInt32LE(smuggleFile.length - 6);
      smuggleFile.writeUInt32LE(0, 22); // LFH uncompressedSize = 0 (compressedSize stays 14)
      smuggleFile.writeUInt32LE(0, smuggleCdOffset + 24); // CD uncompressedSize = 0
      smuggleFile.writeUInt32LE(((0o040755 << 16) | 0x10) >>> 0, smuggleCdOffset + 38); // directory mode
      const smuggleRes = parseAndVerifyZipBuffer(smuggleFile);
      expect(
        smuggleRes.errors.some((e) =>
          e.includes("directory entry must be empty stored metadata"),
        ),
      ).toBe(true);

      // 3a. LFH encryption flag set without CD encryption flag is rejected
      const encLfhZip = createZipBuffer([
        { name: "a.txt", data: Buffer.from("hello") },
      ]);
      encLfhZip.writeUInt16LE(0x0801, 6); // LFH encrypted bit
      const encLfhRes = parseAndVerifyZipBuffer(encLfhZip);
      expect(
        encLfhRes.errors.some((e) => e.includes("Encrypted ZIP Local File Header")),
      ).toBe(true);

      // 3b. Spoofed LFH FLAG_DATA_DESCRIPTOR (set on LFH only, or with forged non-zero LFH fields) is rejected
      const ddDesyncZip = createZipBuffer([
        { name: "a.txt", data: Buffer.from("hello") },
      ]);
      ddDesyncZip.writeUInt16LE(0x0808, 6); // LFH data-descriptor bit only
      ddDesyncZip.writeUInt32LE(0xdeadbeef, 14);
      const ddDesyncRes = parseAndVerifyZipBuffer(ddDesyncZip);
      expect(
        ddDesyncRes.errors.some((e) =>
          e.includes("data-descriptor flag disagrees with Central Directory"),
        ),
      ).toBe(true);

      // Both CD & LFH set data-descriptor bit, but LFH has forged non-zero mismatched CRC
      const ddForgedZip = createZipBuffer([
        { name: "a.txt", data: Buffer.from("hello") },
      ]);
      const ddCdOffset = ddForgedZip.readUInt32LE(ddForgedZip.length - 6);
      ddForgedZip.writeUInt16LE(0x0808, 6);
      ddForgedZip.writeUInt16LE(0x0808, ddCdOffset + 8);
      ddForgedZip.writeUInt32LE(0xdeadbeef, 14);
      const ddForgedRes = parseAndVerifyZipBuffer(ddForgedZip);
      expect(
        ddForgedRes.errors.some((e) =>
          e.includes("Local File Header metadata mismatch"),
        ),
      ).toBe(true);

      // 3c. Overlapping LFH/data ranges are rejected
      const overlapSameName = createZipBuffer([
        { name: "a.txt", data: Buffer.from("hello") },
        { name: "a.txt", data: Buffer.from("hello") },
      ]);
      const ov2CdOffset = overlapSameName.readUInt32LE(overlapSameName.length - 6);
      const ov2Cd2Offset = ov2CdOffset + 46 + "a.txt".length;
      overlapSameName.writeUInt32LE(0, ov2Cd2Offset + 42);
      const ovRes = parseAndVerifyZipBuffer(overlapSameName);
      expect(
        ovRes.errors.some((e) =>
          e.includes("Overlapping ZIP entry payload ranges detected"),
        ),
      ).toBe(true);

      // 4. Empty-name ("") and NUL-byte directory/file entries are rejected by both parser and validator
      const emptyNameZipPath = join(tmp, "empty-name.zip");
      writeFileSync(
        emptyNameZipPath,
        createZipBuffer([
          ...baseEntries,
          { name: "", data: Buffer.alloc(0), unixMode: 0o040755 },
          { name: "bad\0name.txt", data: Buffer.from("x"), unixMode: 0o100644 },
        ]),
      );
      const emptyNameRes = validateOpenaiPlugin(stageDir, emptyNameZipPath);
      expect(
        emptyNameRes.errors.some((e) => e.includes("Invalid ZIP member name")),
      ).toBe(true);
      expect(
        emptyNameRes.errors.some((e) => e.includes("Invalid ZIP member path")),
      ).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("R2-M20: buildOpenaiPluginZip rejects symlinks on plugin.json, mcp.json, LICENSE, skills/, nested skills (without wiping previous output), and intermediate asset dirs, and isPathInsideRoot handles ..-prefix names", () => {
    expect(isPathInsideRoot("/repo/openai", "/repo/openai/..valid")).toBe(true);
    expect(isPathInsideRoot("/repo/openai", "/repo/openai/../secret")).toBe(false);
    expect(isPathInsideRoot("/repo/openai", "/repo")).toBe(false);

    const tmp = mkdtempSync(join(tmpdir(), "adetx-r2-m20-build-"));
    try {
      const makeSourceTree = (name: string) => {
        const root = join(tmp, name);
        const openaiDir = join(root, "openai");
        const claudeDir = join(root, "plugins", "adetx");
        mkdirSync(root, { recursive: true });
        cpSync(OPENAI_SOURCE_DIR, openaiDir, { recursive: true });
        cpSync(CLAUDE_PLUGIN_DIR, claudeDir, { recursive: true });
        cpSync(join(REPO_ROOT, "LICENSE"), join(root, "LICENSE"));
        return {
          root,
          openaiDir,
          claudeDir,
          stageDir: join(root, "dist", "openai"),
          zipPath: join(root, "dist", "out.zip"),
        };
      };

      // 1. Symlinked plugin.json
      const t1 = makeSourceTree("t1");
      unlinkSync(join(t1.openaiDir, "plugin.json"));
      symlinkSync(join(OPENAI_SOURCE_DIR, "plugin.json"), join(t1.openaiDir, "plugin.json"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t1.stageDir,
          zipPath: t1.zipPath,
          openaiSourceDir: t1.openaiDir,
          claudePluginDir: t1.claudeDir,
          repoRoot: t1.root,
        }),
      ).toThrow(/Symlinks are forbidden/);

      // 2. Symlinked mcp.json
      const t2 = makeSourceTree("t2");
      unlinkSync(join(t2.openaiDir, "mcp.json"));
      symlinkSync(join(OPENAI_SOURCE_DIR, "mcp.json"), join(t2.openaiDir, "mcp.json"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t2.stageDir,
          zipPath: t2.zipPath,
          openaiSourceDir: t2.openaiDir,
          claudePluginDir: t2.claudeDir,
          repoRoot: t2.root,
        }),
      ).toThrow(/Symlinks are forbidden/);

      // 3. Symlinked LICENSE
      const t3 = makeSourceTree("t3");
      unlinkSync(join(t3.root, "LICENSE"));
      symlinkSync(join(REPO_ROOT, "LICENSE"), join(t3.root, "LICENSE"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t3.stageDir,
          zipPath: t3.zipPath,
          openaiSourceDir: t3.openaiDir,
          claudePluginDir: t3.claudeDir,
          repoRoot: t3.root,
        }),
      ).toThrow(/Symlinks are forbidden/);

      // 4. Symlinked skills/ directory
      const t4 = makeSourceTree("t4");
      rmSync(join(t4.claudeDir, "skills"), { recursive: true, force: true });
      symlinkSync(join(CLAUDE_PLUGIN_DIR, "skills"), join(t4.claudeDir, "skills"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t4.stageDir,
          zipPath: t4.zipPath,
          openaiSourceDir: t4.openaiDir,
          claudePluginDir: t4.claudeDir,
          repoRoot: t4.root,
        }),
      ).toThrow(/Symlinks are forbidden/);

      // 5. Nested symlink inside skills/onboarding/ fails BEFORE deleting existing stageDir / zipPath
      const t5 = makeSourceTree("t5");
      buildOpenaiPluginZip({
        stageDir: t5.stageDir,
        zipPath: t5.zipPath,
        openaiSourceDir: t5.openaiDir,
        claudePluginDir: t5.claudeDir,
        repoRoot: t5.root,
      });
      const prevZipBytes = readFileSync(t5.zipPath);
      symlinkSync("/etc/hosts", join(t5.claudeDir, "skills", "onboarding", "leak.txt"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t5.stageDir,
          zipPath: t5.zipPath,
          openaiSourceDir: t5.openaiDir,
          claudePluginDir: t5.claudeDir,
          repoRoot: t5.root,
        }),
      ).toThrow(/Symlinks are forbidden/);
      expect(existsSync(t5.zipPath)).toBe(true);
      expect(Buffer.compare(readFileSync(t5.zipPath), prevZipBytes)).toBe(0);

      // 6. Intermediate symlinked openai/assets/ directory
      const t6 = makeSourceTree("t6");
      rmSync(join(t6.openaiDir, "assets"), { recursive: true, force: true });
      symlinkSync(join(OPENAI_SOURCE_DIR, "assets"), join(t6.openaiDir, "assets"));
      expect(() =>
        buildOpenaiPluginZip({
          stageDir: t6.stageDir,
          zipPath: t6.zipPath,
          openaiSourceDir: t6.openaiDir,
          claudePluginDir: t6.claudeDir,
          repoRoot: t6.root,
        }),
      ).toThrow(/Symlinks are forbidden/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("R2-H09, R2-L12, R2-L13 & REVIEW_CHECKLIST: CI flat checksum, prerelease flag, SHA-pinned actions, skill contracts, and 12 destructive tools", () => {
    const ciYml = readFileSync(join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");
    // Flat .sha256 generation & verification inside dist/ (no dist/ prefix in published checksum)
    expect(ciYml).toContain(
      "(cd dist && sha256sum adetx-openai-plugin.zip > adetx-openai-plugin.zip.sha256)",
    );
    expect(ciYml).toContain(
      "(cd dist && sha256sum -c adetx-openai-plugin.zip.sha256)",
    );
    expect(ciYml).not.toContain("sha256sum dist/adetx-openai-plugin.zip");

    // Release step uses strict shell options and marks SemVer prerelease tags as --prerelease
    expect(ciYml).toContain('if [[ "${TAG%%+*}" == *-* ]]; then');
    expect(ciYml).toContain("CREATE_ARGS+=(--prerelease)");

    // All GitHub Actions references are pinned to 40-char commit SHAs
    const usesMatches = [...ciYml.matchAll(/uses:\s+([^\s]+)/g)].map((m) => m[1]!);
    expect(usesMatches.length).toBeGreaterThanOrEqual(4);
    for (const ref of usesMatches) {
      expect(ref).toMatch(/@[0-9a-f]{40}$/);
    }

    // Empirically verify flat .sha256 passes when downloaded into a flat release folder
    if (Bun.which("sha256sum")) {
      const tmp = mkdtempSync(join(tmpdir(), "adetx-sha256-flat-"));
      try {
        const distDir = join(tmp, "dist");
        const downloadDir = join(tmp, "release-download");
        mkdirSync(downloadDir, { recursive: true });
        buildOpenaiPluginZip({
          stageDir: join(distDir, "openai"),
          zipPath: join(distDir, "adetx-openai-plugin.zip"),
        });
        const gen = Bun.spawnSync(
          [
            "bash",
            "-euo",
            "pipefail",
            "-c",
            "(cd dist && sha256sum adetx-openai-plugin.zip > adetx-openai-plugin.zip.sha256)",
          ],
          { cwd: tmp, stdout: "pipe", stderr: "pipe" },
        );
        expect(gen.exitCode).toBe(0);
        const shaText = readFileSync(
          join(distDir, "adetx-openai-plugin.zip.sha256"),
          "utf8",
        );
        expect(shaText.trim()).toMatch(/^[0-9a-f]{64}\s+adetx-openai-plugin\.zip$/);

        // Copy both files flat (simulating GitHub Release download) and verify
        cpSync(
          join(distDir, "adetx-openai-plugin.zip"),
          join(downloadDir, "adetx-openai-plugin.zip"),
        );
        cpSync(
          join(distDir, "adetx-openai-plugin.zip.sha256"),
          join(downloadDir, "adetx-openai-plugin.zip.sha256"),
        );
        const verify = Bun.spawnSync(
          ["sha256sum", "-c", "adetx-openai-plugin.zip.sha256"],
          { cwd: downloadDir, stdout: "pipe", stderr: "pipe" },
        );
        expect(verify.exitCode).toBe(0);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }

    // R2-L12: Skill contract wording
    const authoringSkill = readFileSync(
      join(CLAUDE_PLUGIN_DIR, "skills", "spec-authoring", "SKILL.md"),
      "utf8",
    );
    expect(authoringSkill).toContain("`decision.summary`");
    expect(authoringSkill).toContain("`decision.rejected`");
    expect(authoringSkill).toContain("`decision.specImpact`");
    expect(authoringSkill).not.toContain("decision_summary");
    expect(authoringSkill).not.toContain("decision_rejected");
    expect(authoringSkill).not.toContain("decision_spec_impact");
    expect(authoringSkill).toContain("starts with an ASCII letter");

    const analysisSkill = readFileSync(
      join(CLAUDE_PLUGIN_DIR, "skills", "spec-analysis", "SKILL.md"),
      "utf8",
    );
    expect(analysisSkill).toContain("project-wide decisions");
    expect(analysisSkill).not.toContain("cross-project decisions");

    // REVIEW_CHECKLIST.md stays synced with all 12 destructiveHint: true MCP tools
    const checklist = readFileSync(join(OPENAI_SOURCE_DIR, "REVIEW_CHECKLIST.md"), "utf8");
    expect(checklist).toContain("(All 12 Tools)");
    expect(checklist).toContain("`update_reference_view`");
  });
});
