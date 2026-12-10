import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dir, "..");
export const CLAUDE_PLUGIN_DIR = join(REPO_ROOT, "plugins", "adetx");
export const OPENAI_SOURCE_DIR = join(REPO_ROOT, "openai");
export const DIST_DIR = join(REPO_ROOT, "dist");
export const OPENAI_STAGE_DIR = join(DIST_DIR, "openai");
export const OPENAI_ZIP_PATH = join(DIST_DIR, "adetx-openai-plugin.zip");

const IGNORED_NAMES = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  "__MACOSX",
]);

function filterCleanEntry(src: string): boolean {
  const parts = src.split(/[\\/]/);
  return !parts.some((part) => IGNORED_NAMES.has(part));
}

export function buildOpenaiPluginZip(options?: {
  stageDir?: string;
  zipPath?: string;
}): { stageDir: string; zipPath: string; sizeBytes: number } {
  const stageDir = options?.stageDir ?? OPENAI_STAGE_DIR;
  const zipPath = options?.zipPath ?? OPENAI_ZIP_PATH;

  rmSync(stageDir, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  mkdirSync(stageDir, { recursive: true });

  cpSync(join(OPENAI_SOURCE_DIR, "plugin.json"), join(stageDir, "plugin.json"));
  cpSync(join(OPENAI_SOURCE_DIR, "mcp.json"), join(stageDir, "mcp.json"));
  cpSync(join(OPENAI_SOURCE_DIR, "assets"), join(stageDir, "assets"), {
    recursive: true,
    filter: filterCleanEntry,
  });
  cpSync(join(CLAUDE_PLUGIN_DIR, "skills"), join(stageDir, "skills"), {
    recursive: true,
    filter: filterCleanEntry,
  });
  cpSync(join(REPO_ROOT, "LICENSE"), join(stageDir, "LICENSE"));

  const result = Bun.spawnSync(
    ["zip", "-r", "-q", "-X", zipPath, "."],
    {
      cwd: stageDir,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to create ZIP archive (${result.exitCode}): ${result.stderr.toString()}`,
    );
  }
  if (!existsSync(zipPath)) {
    throw new Error(`Expected ZIP output not found: ${zipPath}`);
  }

  return {
    stageDir,
    zipPath,
    sizeBytes: statSync(zipPath).size,
  };
}

if (import.meta.main) {
  const output = buildOpenaiPluginZip();
  console.log(
    `Built OpenAI plugin archive: ${output.zipPath} (${output.sizeBytes} bytes)`,
  );
}
