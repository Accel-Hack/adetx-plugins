import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createZipBuffer, type ZipWriteEntry } from "./zip-utils";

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

export function isPathInsideRoot(
  rootDir: string,
  candidatePath: string,
): boolean {
  const rel = relative(resolve(rootDir), resolve(candidatePath));
  return (
    rel === "" ||
    (rel !== ".." &&
      !rel.startsWith("../") &&
      !rel.startsWith("..\\") &&
      !isAbsolute(rel))
  );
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

function assertRegularDirRoot(dirPath: string, label: string): string {
  const resolved = resolve(dirPath);
  let st: ReturnType<typeof lstatSync>;
  try {
    st = lstatSync(resolved);
  } catch {
    throw new Error(`Required ${label} directory not found: ${resolved}`);
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(
      `Required ${label} must be a regular directory (no symlinks): ${resolved}`,
    );
  }
  return resolved;
}

function assertNoSymlinkChain(
  rootDir: string,
  relPosixPath: string,
  leafType: "file" | "dir",
  label: string,
): string {
  const resolvedRoot = assertRegularDirRoot(rootDir, `${label} root`);
  const segments = relPosixPath.split("/").filter(Boolean);
  if (segments.length === 0) {
    throw new Error(`Invalid relative path for ${label}: ${relPosixPath}`);
  }
  let current = resolvedRoot;
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i]!);
    if (!isPathInsideRoot(resolvedRoot, current)) {
      throw new Error(`Path for ${label} escapes root directory: ${relPosixPath}`);
    }
    let st: ReturnType<typeof lstatSync>;
    try {
      st = lstatSync(current);
    } catch {
      throw new Error(`Required ${label} not found: ${relPosixPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new Error(
        `Symlinks are forbidden for ${label}: ${relPosixPath}`,
      );
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (!st.isDirectory()) {
        throw new Error(
          `Intermediate path segment for ${label} is not a regular directory: ${relPosixPath}`,
        );
      }
    } else if (leafType === "file" && !st.isFile()) {
      throw new Error(
        `Required ${label} must be a regular file (no symlinks): ${relPosixPath}`,
      );
    } else if (leafType === "dir" && !st.isDirectory()) {
      throw new Error(
        `Required ${label} must be a regular directory (no symlinks): ${relPosixPath}`,
      );
    }
  }
  return current;
}

function copyRegularFileSafe(srcPath: string, destPath: string): void {
  mkdirSync(dirname(destPath), { recursive: true });
  writeFileSync(destPath, readFileSync(srcPath));
}

function assertDirTreeNoSymlinks(srcDir: string, label: string): void {
  for (const entry of readdirSync(srcDir).sort()) {
    if (IGNORED_NAMES.has(entry)) continue;
    const srcEntry = join(srcDir, entry);
    const st = lstatSync(srcEntry);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden in ${label}: ${srcEntry}`);
    }
    if (st.isDirectory()) {
      assertDirTreeNoSymlinks(srcEntry, label);
    } else if (!st.isFile()) {
      throw new Error(`Non-regular file forbidden in ${label}: ${srcEntry}`);
    }
  }
}

function copyDirSafeNoSymlinks(
  srcDir: string,
  destDir: string,
  label: string,
): void {
  mkdirSync(destDir, { recursive: true });
  for (const entry of readdirSync(srcDir).sort()) {
    if (IGNORED_NAMES.has(entry)) continue;
    const srcEntry = join(srcDir, entry);
    const destEntry = join(destDir, entry);
    const st = lstatSync(srcEntry);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden in ${label}: ${srcEntry}`);
    }
    if (st.isDirectory()) {
      copyDirSafeNoSymlinks(srcEntry, destEntry, label);
    } else if (st.isFile()) {
      writeFileSync(destEntry, readFileSync(srcEntry));
    } else {
      throw new Error(`Non-regular file forbidden in ${label}: ${srcEntry}`);
    }
  }
}

function collectStageZipEntries(
  rootDir: string,
  currentDir: string,
  entries: ZipWriteEntry[],
): void {
  for (const entry of readdirSync(currentDir).sort()) {
    const full = join(currentDir, entry);
    const rel = relative(rootDir, full).replace(/\\/g, "/");
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden in staged OpenAI package: ${rel}`);
    }
    if (st.isDirectory()) {
      entries.push({
        name: `${rel}/`,
        data: Buffer.alloc(0),
        unixMode: 0o040755,
      });
      collectStageZipEntries(rootDir, full, entries);
    } else if (st.isFile()) {
      entries.push({
        name: rel,
        data: readFileSync(full),
        unixMode: 0o100644,
      });
    } else {
      throw new Error(`Non-regular file forbidden in staged OpenAI package: ${rel}`);
    }
  }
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
  openaiSourceDir?: string;
  claudePluginDir?: string;
  repoRoot?: string;
}): { stageDir: string; zipPath: string; sizeBytes: number } {
  const stageDir = resolve(options?.stageDir ?? OPENAI_STAGE_DIR);
  const zipPath = resolve(options?.zipPath ?? OPENAI_ZIP_PATH);
  const openaiSourceDir = resolve(options?.openaiSourceDir ?? OPENAI_SOURCE_DIR);
  const claudePluginDir = resolve(options?.claudePluginDir ?? CLAUDE_PLUGIN_DIR);
  const repoRoot = resolve(options?.repoRoot ?? REPO_ROOT);

  // Validate ALL source inputs (including nested skills/**) BEFORE touching output paths
  const pluginJsonSource = assertNoSymlinkChain(
    openaiSourceDir,
    "plugin.json",
    "file",
    "OpenAI plugin.json",
  );
  const mcpJsonSource = assertNoSymlinkChain(
    openaiSourceDir,
    "mcp.json",
    "file",
    "OpenAI mcp.json",
  );
  const referencedAssets = collectReferencedOpenaiAssets(pluginJsonSource);
  const resolvedAssetSources = referencedAssets.map((relAsset) => ({
    relAsset,
    srcPath: assertNoSymlinkChain(
      openaiSourceDir,
      relAsset,
      "file",
      `OpenAI asset (${relAsset})`,
    ),
  }));
  const sourceSkillsDir = assertNoSymlinkChain(
    claudePluginDir,
    "skills",
    "dir",
    "skills directory",
  );
  assertDirTreeNoSymlinks(sourceSkillsDir, "skills");
  const licenseSource = assertNoSymlinkChain(
    repoRoot,
    "LICENSE",
    "file",
    "LICENSE",
  );

  rmSync(stageDir, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  mkdirSync(stageDir, { recursive: true });
  mkdirSync(dirname(zipPath), { recursive: true });

  copyRegularFileSafe(pluginJsonSource, join(stageDir, "plugin.json"));
  copyRegularFileSafe(mcpJsonSource, join(stageDir, "mcp.json"));
  for (const { relAsset, srcPath } of resolvedAssetSources) {
    copyRegularFileSafe(srcPath, join(stageDir, relAsset));
  }
  copyDirSafeNoSymlinks(sourceSkillsDir, join(stageDir, "skills"), "skills");
  copyRegularFileSafe(licenseSource, join(stageDir, "LICENSE"));

  const zipEntries: ZipWriteEntry[] = [];
  collectStageZipEntries(stageDir, stageDir, zipEntries);
  const zipBuffer = createZipBuffer(zipEntries);
  writeFileSync(zipPath, zipBuffer);

  if (!existsSync(zipPath)) {
    throw new Error(`Expected ZIP output not found: ${zipPath}`);
  }

  return {
    stageDir,
    zipPath,
    sizeBytes: zipBuffer.length,
  };
}

if (import.meta.main) {
  const output = buildOpenaiPluginZip();
  console.log(
    `Built OpenAI plugin archive: ${output.zipPath} (${output.sizeBytes} bytes)`,
  );
}
