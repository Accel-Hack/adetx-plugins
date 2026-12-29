import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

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

export function parseStrictRelativePluginPath(rawPath: unknown): string | null {
  if (typeof rawPath !== "string") return null;
  if (!rawPath.startsWith("./") || rawPath.includes("\\")) return null;
  const withoutPrefix = rawPath.slice(2);
  if (!withoutPrefix || withoutPrefix.startsWith("/")) return null;
  const segments = withoutPrefix.split("/");
  if (
    segments.some(
      (seg) => seg.length === 0 || seg === "." || seg === "..",
    )
  ) {
    return null;
  }
  return segments.join("/");
}

export function collectReferencedOpenaiAssets(pluginJsonPath: string): string[] {
  const manifest = JSON.parse(readFileSync(pluginJsonPath, "utf8")) as {
    extensions?: {
      "com.openai"?: {
        interface?: {
          composerIcon?: unknown;
          logo?: unknown;
        };
      };
    };
  };
  const iface = manifest.extensions?.["com.openai"]?.interface;
  const relPaths = new Set<string>();
  for (const field of ["composerIcon", "logo"] as const) {
    const candidate = iface?.[field];
    const normalized = parseStrictRelativePluginPath(candidate);
    if (!normalized) {
      throw new Error(
        `Invalid or missing interface.${field} path in ${pluginJsonPath}: ${String(candidate)}`,
      );
    }
    relPaths.add(normalized);
  }
  return [...relPaths];
}

export function buildOpenaiPluginZip(options?: {
  stageDir?: string;
  zipPath?: string;
}): { stageDir: string; zipPath: string; sizeBytes: number } {
  const stageDir = resolve(options?.stageDir ?? OPENAI_STAGE_DIR);
  const zipPath = resolve(options?.zipPath ?? OPENAI_ZIP_PATH);

  rmSync(stageDir, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  mkdirSync(stageDir, { recursive: true });
  mkdirSync(dirname(zipPath), { recursive: true });

  const pluginJsonSource = join(OPENAI_SOURCE_DIR, "plugin.json");
  cpSync(pluginJsonSource, join(stageDir, "plugin.json"));
  cpSync(join(OPENAI_SOURCE_DIR, "mcp.json"), join(stageDir, "mcp.json"));
  const resolvedOpenaiSource = resolve(OPENAI_SOURCE_DIR);
  for (const relAsset of collectReferencedOpenaiAssets(pluginJsonSource)) {
    const srcPath = resolve(resolvedOpenaiSource, relAsset);
    const relCheck = relative(resolvedOpenaiSource, srcPath);
    if (relCheck.startsWith("..") || isAbsolute(relCheck)) {
      throw new Error(`Referenced asset escapes openai/ directory: ${relAsset}`);
    }
    if (!existsSync(srcPath)) {
      throw new Error(`Referenced OpenAI asset not found: ${relAsset}`);
    }
    const stat = lstatSync(srcPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(
        `Referenced OpenAI asset must be a regular file (no symlinks): ${relAsset}`,
      );
    }
    const destPath = join(stageDir, relAsset);
    mkdirSync(dirname(destPath), { recursive: true });
    cpSync(srcPath, destPath);
  }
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
