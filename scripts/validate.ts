import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import {
  CLAUDE_PLUGIN_DIR,
  collectReferencedOpenaiAssets,
  isPathInsideRoot,
  OPENAI_SOURCE_DIR,
  OPENAI_STAGE_DIR,
  OPENAI_ZIP_PATH,
  parseStrictRelativePluginPath,
  REPO_ROOT,
} from "./build-openai-zip";
import {
  MAX_ZIP_ENTRIES,
  MAX_ZIP_FILE_BYTES,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  parseAndVerifyZipBuffer,
} from "./zip-utils";

const EXPECTED_OAUTH_SCOPES = ["project:read", "specs:read", "specs:stage"] as const;
const SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const FORBIDDEN_SYSTEM_FILES = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  "__MACOSX",
]);

const FORBIDDEN_LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "bun.lock",
  "bun.lockb",
  "yarn.lock",
  "pnpm-lock.yaml",
]);

const OPENAI_SUPPORTED_CATEGORIES = new Set([
  "Productivity",
  "Creativity",
  "Developer Tools",
  "Business & Operations",
  "Data & Analytics",
  "Communication",
  "Education & Research",
  "Security",
  "Finance",
  "Healthcare",
  "Travel",
  "Entertainment",
  "Other",
]);

const PROVIDER_SPECIFIC_PATTERNS = [
  /\bclaude\b/i,
  /\banthropic\b/i,
  /\bchatgpt\b/i,
  /\bopenai\b/i,
  /\bcodex\b/i,
];

const ENV_CREDENTIAL_PATTERN =
  /\$(?:\{)?(?:[A-Z][A-Z0-9_]*)?(?:TOKEN|KEY|SECRET|PASSWORD)/;

export type ValidationResult = {
  errors: string[];
  warnings: string[];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasForbiddenSystemSegment(relPath: string): boolean {
  return relPath
    .split(/[\\/]/)
    .filter(Boolean)
    .some((part) => FORBIDDEN_SYSTEM_FILES.has(part));
}

function hasSymlinkSegment(rootDir: string, relPosixPath: string): boolean {
  const segments = relPosixPath.split("/").filter(Boolean);
  let current = resolve(rootDir);
  try {
    if (lstatSync(current).isSymbolicLink()) return true;
  } catch {
    return false;
  }
  for (const seg of segments) {
    current = join(current, seg);
    try {
      if (lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

function parseJsonFile(path: string, errors: string[]): Record<string, unknown> | null {
  let st: ReturnType<typeof lstatSync>;
  try {
    st = lstatSync(path);
  } catch {
    errors.push(`Missing required JSON file: ${path}`);
    return null;
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    errors.push(`JSON file must be a regular file (no symlinks): ${path}`);
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (!isPlainObject(parsed)) {
      errors.push(`JSON root must be an object: ${path}`);
      return null;
    }
    return parsed;
  } catch (error) {
    errors.push(`Invalid JSON in ${path}: ${String(error)}`);
    return null;
  }
}

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = lstatSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function walkDirs(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = lstatSync(full);
    if (stat.isDirectory()) {
      results.push(full);
      results.push(...walkDirs(full));
    }
  }
  return results;
}

function parseSkillFrontmatter(content: string): {
  name?: string;
  description?: string;
  body: string;
} | null {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return null;
  const rawYaml = match[1] ?? "";
  const body = (match[2] ?? "").trim();
  const fields: Record<string, string> = {};
  for (const line of rawYaml.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const sep = trimmed.indexOf(":");
    if (sep <= 0) return null;
    const key = trimmed.slice(0, sep).trim();
    const rawVal = trimmed.slice(sep + 1).trim();
    if (rawVal.startsWith("[") || rawVal.startsWith("-")) {
      return null;
    }
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    fields[key] = unquoted;
  }
  return {
    name: fields.name,
    description: fields.description,
    body,
  };
}

function countMarkdownWordsOutsideCodeBlocks(markdown: string): number {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ");
  const words = withoutCode
    .replace(/[#>*_`[\]()|]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  return words.length;
}

function isValidHttpsUrl(value: unknown, maxLength: number): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    return false;
  }
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && Boolean(url.hostname);
}

function hexToRelativeLuminance(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const linearize = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexToRelativeLuminance(hexA);
  const l2 = hexToRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function readPngDimensions(path: string): { width: number; height: number } | null {
  const buf = readFileSync(path);
  if (buf.length < 24) return null;
  // PNG magic signature + IHDR chunk header
  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < pngSig.length; i++) {
    if (buf[i] !== pngSig[i]) return null;
  }
  const ihdrTag = [0x49, 0x48, 0x44, 0x52];
  for (let i = 0; i < ihdrTag.length; i++) {
    if (buf[12 + i] !== ihdrTag[i]) return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

function validateSkillsDir(
  skillsDir: string,
  pluginName: string,
  errors: string[],
): string[] {
  try {
    const skillsStat = lstatSync(skillsDir);
    if (skillsStat.isSymbolicLink() || !skillsStat.isDirectory()) {
      errors.push(
        `Skills directory must be a regular directory (no symlinks): ${skillsDir}`,
      );
      return [];
    }
  } catch {
    errors.push(`Missing skills directory: ${skillsDir}`);
    return [];
  }
  const skillNames: string[] = [];
  const entries = readdirSync(skillsDir);
  if (entries.length === 0) {
    errors.push(`Skills directory must contain at least one skill: ${skillsDir}`);
    return [];
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) {
      errors.push(`Hidden skill directory not allowed: ${entry}`);
      continue;
    }
    const dir = join(skillsDir, entry);
    const lstat = lstatSync(dir);
    if (lstat.isSymbolicLink() || !lstat.isDirectory()) {
      errors.push(`Skill entry must be a regular directory: ${dir}`);
      continue;
    }
    const skillMd = join(dir, "SKILL.md");
    try {
      const skillMdStat = lstatSync(skillMd);
      if (skillMdStat.isSymbolicLink() || !skillMdStat.isFile()) {
        errors.push(`SKILL.md must be a regular file (no symlinks): ${skillMd}`);
        continue;
      }
    } catch {
      errors.push(`Missing SKILL.md in ${dir}`);
      continue;
    }
    const raw = readFileSync(skillMd, "utf8");
    const parsed = parseSkillFrontmatter(raw);
    if (!parsed) {
      errors.push(`Invalid YAML frontmatter in ${skillMd}`);
      continue;
    }
    if (!parsed.name || parsed.name !== entry) {
      errors.push(
        `Skill frontmatter name (${parsed.name ?? "missing"}) must match folder name (${entry}) in ${skillMd}`,
      );
    }
    if (
      !parsed.description ||
      parsed.description.trim().length === 0 ||
      parsed.description.length > 1024
    ) {
      errors.push(
        `Skill description must be 1..1024 non-whitespace chars in ${skillMd}`,
      );
    }
    if (!parsed.body) {
      errors.push(`Skill body must not be empty in ${skillMd}`);
    }
    if (`${pluginName}:${entry}`.length > 64) {
      errors.push(
        `Combined plugin:skill name exceeds 64 chars: ${pluginName}:${entry}`,
      );
    }
    for (const pattern of PROVIDER_SPECIFIC_PATTERNS) {
      if (pattern.test(raw)) {
        errors.push(
          `Skill must remain provider-neutral (matched ${pattern}) in ${skillMd}`,
        );
      }
    }
    if (ENV_CREDENTIAL_PATTERN.test(raw)) {
      errors.push(
        `Skill must not reference environment variable credentials in ${skillMd}`,
      );
    }
    skillNames.push(entry);
  }
  return skillNames;
}

export function validateClaudePlugin(
  pluginDir = CLAUDE_PLUGIN_DIR,
  repoRoot = REPO_ROOT,
  options?: { requireMarketplace?: boolean },
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const pluginStat = lstatSync(pluginDir);
    if (pluginStat.isSymbolicLink() || !pluginStat.isDirectory()) {
      errors.push(
        `Claude plugin directory must be a regular directory (no symlinks): ${pluginDir}`,
      );
      return { errors, warnings };
    }
  } catch {
    errors.push(`Missing Claude plugin directory: ${pluginDir}`);
    return { errors, warnings };
  }

  // 1. Manifest
  const manifestPath = join(pluginDir, ".claude-plugin", "plugin.json");
  const manifest = parseJsonFile(manifestPath, errors);
  const pluginName = typeof manifest?.name === "string" ? manifest.name : "";

  if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(pluginName)) {
    errors.push(
      `Claude plugin name must be lowercase alphanumeric + hyphens (1..64 chars): ${pluginName}`,
    );
  }
  if (
    typeof manifest?.version !== "string" ||
    !SEMVER_PATTERN.test(manifest.version)
  ) {
    errors.push(`Claude plugin version must be semantic version: ${String(manifest?.version)}`);
  }
  if (typeof manifest?.description !== "string" || manifest.description.trim().length === 0) {
    errors.push("Claude plugin description is required");
  }
  if (typeof manifest?.displayName !== "string" || manifest.displayName.trim().length === 0) {
    errors.push("Claude plugin displayName is required");
  }

  // 2. README >= 40 words outside code blocks + LICENSE
  const readmePath = join(pluginDir, "README.md");
  try {
    const readmeStat = lstatSync(readmePath);
    if (readmeStat.isSymbolicLink() || !readmeStat.isFile()) {
      errors.push(`README.md must be a regular file (no symlinks): ${readmePath}`);
    } else {
      const readme = readFileSync(readmePath, "utf8");
      const wordCount = countMarkdownWordsOutsideCodeBlocks(readme);
      if (wordCount < 40) {
        errors.push(`Claude plugin README.md has only ${wordCount} words outside code blocks (minimum 40)`);
      }
      if (ENV_CREDENTIAL_PATTERN.test(readme)) {
        errors.push("Claude plugin README.md must not reference environment credential variables");
      }
    }
  } catch {
    errors.push(`Missing README.md in ${pluginDir}`);
  }
  const licensePath = join(pluginDir, "LICENSE");
  let hasRegularLicenseFile = false;
  try {
    const licenseStat = lstatSync(licensePath);
    if (licenseStat.isSymbolicLink() || !licenseStat.isFile()) {
      errors.push(`LICENSE must be a regular file (no symlinks): ${licensePath}`);
    } else {
      hasRegularLicenseFile = true;
    }
  } catch {
    hasRegularLicenseFile = false;
  }
  const hasManifestLicense =
    typeof manifest?.license === "string" && manifest.license.trim().length > 0;
  if (!hasRegularLicenseFile && !hasManifestLicense) {
    errors.push(`Missing LICENSE file or license field in ${pluginDir}`);
  }

  // 3. .mcp.json
  const mcpPath = join(pluginDir, ".mcp.json");
  const mcp = parseJsonFile(mcpPath, errors);
  const servers = mcp?.mcpServers;
  if (!isPlainObject(servers) || Object.keys(servers).length === 0) {
    errors.push(`.mcp.json must declare at least one server in mcpServers: ${mcpPath}`);
  } else {
    for (const [serverName, cfg] of Object.entries(servers)) {
      if (!isPlainObject(cfg)) {
        errors.push(`.mcp.json server ${serverName} configuration must be an object`);
        continue;
      }
      if (cfg.type !== "http" && cfg.type !== "sse" && cfg.type !== "ws") {
        errors.push(`.mcp.json server ${serverName} must use http/sse/ws type`);
      }
      if (!isValidHttpsUrl(cfg.url, 2048)) {
        errors.push(`.mcp.json server ${serverName} url must be a valid HTTPS URL`);
      }
      if ("headers" in cfg) {
        errors.push(`.mcp.json server ${serverName} must not embed static headers/secrets`);
      }
    }
  }

  // 4. Folder hygiene & security scan guardrails
  if (existsSync(join(pluginDir, "bin"))) {
    errors.push("Claude plugin folder must not contain a top-level bin/ directory");
  }
  const allFiles = walkFiles(pluginDir);
  if (allFiles.length > 512) {
    errors.push(`Claude plugin exceeds 512 files limit (${allFiles.length})`);
  }
  for (const dirPath of walkDirs(pluginDir)) {
    const relDir = relative(pluginDir, dirPath);
    if (hasForbiddenSystemSegment(relDir)) {
      errors.push(`Forbidden system directory in Claude plugin folder: ${relDir}`);
    }
  }
  for (const filePath of allFiles) {
    const rel = relative(pluginDir, filePath);
    const lstat = lstatSync(filePath);
    if (lstat.isSymbolicLink()) {
      errors.push(`Symlinks are forbidden in Claude plugin folder: ${rel}`);
    } else if (!lstat.isFile()) {
      errors.push(`Non-regular file forbidden in Claude plugin folder: ${rel}`);
    }
    const base = rel.split(/[\\/]/).pop() ?? "";
    if (hasForbiddenSystemSegment(rel)) {
      errors.push(`Forbidden system file in Claude plugin folder: ${rel}`);
    }
    if (FORBIDDEN_LOCKFILES.has(base) || base === "package.json") {
      errors.push(`Avoid package.json/lockfiles inside Claude plugin folder (triggers reviewer hold): ${rel}`);
    }
    const ext = extname(base).toLowerCase();
    const isImage = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext);
    if (!isImage && lstat.size > 256 * 1024) {
      errors.push(`Non-image file exceeds 256 KiB Claude scanner threshold: ${rel}`);
    }
  }

  // 5. Skills
  validateSkillsDir(join(pluginDir, "skills"), pluginName || "adetx", errors);

  // 6. Root marketplace.json consistency check
  const requireMarketplace =
    options?.requireMarketplace ?? resolve(repoRoot) === resolve(REPO_ROOT);
  const marketplacePath = join(repoRoot, ".claude-plugin", "marketplace.json");
  let marketplaceExists = false;
  try {
    const mpStat = lstatSync(marketplacePath);
    if (mpStat.isSymbolicLink() || !mpStat.isFile()) {
      errors.push(
        `Root .claude-plugin/marketplace.json must be a regular file (no symlinks): ${marketplacePath}`,
      );
    } else {
      marketplaceExists = true;
    }
  } catch {
    if (requireMarketplace) {
      errors.push(`Missing required root .claude-plugin/marketplace.json: ${marketplacePath}`);
    }
  }
  if (marketplaceExists) {
    const mp = parseJsonFile(marketplacePath, errors);
    const plugins = Array.isArray(mp?.plugins) ? mp.plugins : [];
    const entry = plugins.find(
      (p): p is Record<string, unknown> => isPlainObject(p) && p.name === pluginName,
    );
    if (!entry) {
      errors.push(`Root .claude-plugin/marketplace.json missing entry matching plugin name "${pluginName}"`);
    } else {
      const relSource = parseStrictRelativePluginPath(entry.source);
      if (!relSource) {
        errors.push(
          `marketplace.json entry for "${pluginName}" must declare a valid ./-prefixed relative source path: ${String(entry.source)}`,
        );
      } else {
        const resolvedSource = resolve(repoRoot, relSource);
        if (!isPathInsideRoot(repoRoot, resolvedSource)) {
          errors.push(
            `marketplace.json source escapes repository root: ${String(entry.source)}`,
          );
        } else {
          if (!existsSync(join(resolvedSource, ".claude-plugin", "plugin.json"))) {
            errors.push(
              `marketplace.json source does not point to a valid plugin folder: ${String(entry.source)}`,
            );
          }
          if (resolvedSource !== resolve(pluginDir)) {
            errors.push(
              `marketplace.json source (${String(entry.source)}) does not match validated plugin directory (${pluginDir})`,
            );
          }
        }
      }
    }
  }

  return { errors, warnings };
}

export function validateOpenaiPlugin(
  stageDir = OPENAI_STAGE_DIR,
  zipPath = OPENAI_ZIP_PATH,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Validate stageDir root BEFORE traversing any files inside it (rejecting symlinks & non-dirs)
  const stageRelMap = new Map<string, string>();
  const stageDirs = new Set<string>();
  let stageExists = false;
  try {
    const stageRootStat = lstatSync(stageDir);
    if (stageRootStat.isSymbolicLink() || !stageRootStat.isDirectory()) {
      errors.push(`OpenAI stage directory must be a regular directory (no symlinks): ${stageDir}`);
    } else {
      stageExists = true;
      for (const fullDir of walkDirs(stageDir)) {
        const relDir = relative(stageDir, fullDir).replace(/\\/g, "/");
        if (hasForbiddenSystemSegment(relDir)) {
          errors.push(`Forbidden system directory in OpenAI stage directory: ${relDir}`);
        }
        stageDirs.add(relDir);
      }
      for (const full of walkFiles(stageDir)) {
        const rel = relative(stageDir, full).replace(/\\/g, "/");
        const st = lstatSync(full);
        if (st.isSymbolicLink()) {
          errors.push(`Symlinks are forbidden in OpenAI stage directory: ${rel}`);
          continue;
        }
        if (!st.isFile()) {
          errors.push(`Non-regular file forbidden in OpenAI stage directory: ${rel}`);
          continue;
        }
        if (hasForbiddenSystemSegment(rel)) {
          errors.push(`Forbidden system file in OpenAI stage directory: ${rel}`);
        }
        stageRelMap.set(rel, full);
      }
    }
  } catch {
    errors.push(`Missing OpenAI stage directory: ${stageDir} (run bun run build:openai first)`);
  }

  if (stageExists) {
    const manifest = parseJsonFile(join(stageDir, "plugin.json"), errors);
    if (manifest) {
      if (manifest.$schema !== "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json") {
        errors.push(`OpenAI plugin.json must declare Agent Plugins 1.0.0 schema`);
      }
      const name = manifest.name;
      if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) {
        errors.push(`Invalid OpenAI package name: ${String(name)}`);
      }
      if (
        typeof manifest.version !== "string" ||
        manifest.version.length > 64 ||
        !SEMVER_PATTERN.test(manifest.version)
      ) {
        errors.push(`Invalid OpenAI semver version: ${String(manifest.version)}`);
      }
      if (
        typeof manifest.description !== "string" ||
        manifest.description.trim().length === 0 ||
        manifest.description.length > 1024
      ) {
        errors.push("OpenAI plugin.json description must be 1..1024 chars");
      }
      const author = isPlainObject(manifest.author) ? manifest.author : undefined;
      if (!author || typeof author.name !== "string" || author.name.trim().length === 0) {
        errors.push("OpenAI plugin.json author.name is required");
      }
      if (author?.url !== undefined && !isValidHttpsUrl(author.url, 2048)) {
        errors.push("OpenAI plugin.json author.url must be HTTPS");
      }

      const manifestExtensions = isPlainObject(manifest.extensions)
        ? manifest.extensions
        : undefined;
      const openaiExt = isPlainObject(manifestExtensions?.["com.openai"])
        ? manifestExtensions["com.openai"]
        : undefined;
      if (!openaiExt) {
        errors.push('OpenAI plugin.json must include extensions["com.openai"]');
      } else {
        if ("hooks" in openaiExt) {
          errors.push("Public OpenAI directory submissions must not include lifecycle hooks");
        }
        if ("apps" in openaiExt) {
          errors.push("Public OpenAI directory submissions must not include apps/.app.json references");
        }
        if (openaiExt.onboardingSkill !== undefined) {
          const relSkill = parseStrictRelativePluginPath(openaiExt.onboardingSkill);
          if (!relSkill) {
            errors.push(
              `onboardingSkill must be a ./-prefixed relative path without traversal: ${String(openaiExt.onboardingSkill)}`,
            );
          } else if (hasSymlinkSegment(stageDir, relSkill)) {
            errors.push(
              `onboardingSkill target must be a regular file inside package: ${String(openaiExt.onboardingSkill)}`,
            );
          } else {
            const full = join(stageDir, relSkill);
            let ok = false;
            try {
              const st = lstatSync(full);
              ok = !st.isSymbolicLink() && st.isFile();
            } catch {
              ok = false;
            }
            if (!ok) {
              errors.push(
                `onboardingSkill target must be a regular file inside package: ${String(openaiExt.onboardingSkill)}`,
              );
            }
          }
        }

        const iface = isPlainObject(openaiExt.interface)
          ? openaiExt.interface
          : undefined;
        if (!iface) {
          errors.push('extensions["com.openai"].interface is required');
        } else {
          const checkSingleLine = (field: string, maxLen: number) => {
            const v = iface[field];
            if (typeof v !== "string" || v.trim().length === 0 || v.includes("\n") || v.includes("\r") || v.length > maxLen) {
              errors.push(`interface.${field} must be non-empty single-line <= ${maxLen} chars (got ${typeof v === "string" ? v.length : typeof v})`);
            }
          };
          checkSingleLine("displayName", 30);
          checkSingleLine("shortDescription", 30);
          checkSingleLine("developerName", 80);

          if (
            typeof iface.longDescription !== "string" ||
            iface.longDescription.trim().length === 0 ||
            iface.longDescription.length > 4000
          ) {
            errors.push("interface.longDescription must be 1..4000 chars");
          }
          if (
            typeof iface.category !== "string" ||
            !OPENAI_SUPPORTED_CATEGORIES.has(iface.category)
          ) {
            errors.push(`Unsupported OpenAI category: ${String(iface.category)}`);
          }
          if (iface.capabilities !== undefined) {
            if (!Array.isArray(iface.capabilities)) {
              errors.push("interface.capabilities must be an array of strings");
            } else {
              if (iface.capabilities.length > 20) {
                errors.push("interface.capabilities must have <= 20 entries");
              }
              for (const cap of iface.capabilities) {
                if (
                  typeof cap !== "string" ||
                  cap.trim().length === 0 ||
                  cap.includes("\n") ||
                  cap.includes("\r") ||
                  cap.length > 120
                ) {
                  errors.push(`Invalid capability entry: ${String(cap)}`);
                }
              }
            }
          }
          for (const urlField of ["websiteURL", "privacyPolicyURL", "termsOfServiceURL", "supportURL"]) {
            if (!isValidHttpsUrl(iface[urlField], 1024)) {
              errors.push(`interface.${urlField} must be a valid HTTPS URL <= 1024 chars`);
            }
          }
          if (iface.defaultPrompt !== undefined) {
            if (!Array.isArray(iface.defaultPrompt)) {
              errors.push("interface.defaultPrompt must be an array of strings");
            } else {
              if (iface.defaultPrompt.length > 3) {
                errors.push("interface.defaultPrompt must have <= 3 prompts");
              }
              const seen = new Set<string>();
              for (const prompt of iface.defaultPrompt) {
                if (
                  typeof prompt !== "string" ||
                  prompt.trim().length === 0 ||
                  prompt.includes("\n") ||
                  prompt.includes("\r") ||
                  prompt.length > 128 ||
                  /@\w+/.test(prompt)
                ) {
                  errors.push(`Invalid defaultPrompt entry: ${String(prompt)}`);
                } else {
                  const norm = prompt.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
                  if (seen.has(norm)) {
                    errors.push(`Duplicate defaultPrompt entry: ${prompt}`);
                  }
                  seen.add(norm);
                }
              }
            }
          }
          if (iface.brandColor !== undefined) {
            if (
              typeof iface.brandColor !== "string" ||
              !/^#[0-9A-Fa-f]{6}$/.test(iface.brandColor)
            ) {
              errors.push(
                `interface.brandColor must be 6-digit hex: ${String(iface.brandColor)}`,
              );
            } else if (contrastRatio(iface.brandColor, "#FFFFFF") < 2.0) {
              errors.push(`interface.brandColor contrast against #FFFFFF must be >= 2:1`);
            }
          }
          if (iface.brandColorDark !== undefined) {
            if (
              typeof iface.brandColorDark !== "string" ||
              !/^#[0-9A-Fa-f]{6}$/.test(iface.brandColorDark)
            ) {
              errors.push(
                `interface.brandColorDark must be 6-digit hex: ${String(iface.brandColorDark)}`,
              );
            } else if (contrastRatio(iface.brandColorDark, "#212121") < 2.0) {
              errors.push(`interface.brandColorDark contrast against #212121 must be >= 2:1`);
            }
          }
          const referencedAssets = new Set<string>();
          for (const iconField of ["composerIcon", "logo"]) {
            const relPath = iface[iconField];
            const normalizedRel = parseStrictRelativePluginPath(relPath);
            if (!normalizedRel) {
              errors.push(
                `interface.${iconField} must be a ./-prefixed relative path without traversal`,
              );
              continue;
            }
            referencedAssets.add(normalizedRel);
            if (hasSymlinkSegment(stageDir, normalizedRel)) {
              errors.push(
                `interface.${iconField} must be a regular file (no symlinks): ${String(relPath)}`,
              );
              continue;
            }
            const full = join(stageDir, normalizedRel);
            let iconStat: ReturnType<typeof lstatSync>;
            try {
              iconStat = lstatSync(full);
            } catch {
              errors.push(`interface.${iconField} file missing: ${String(relPath)}`);
              continue;
            }
            if (iconStat.isSymbolicLink() || !iconStat.isFile()) {
              errors.push(
                `interface.${iconField} must be a regular file (no symlinks): ${String(relPath)}`,
              );
              continue;
            }
            if (iconStat.size > 5 * 1024 * 1024) {
              errors.push(`interface.${iconField} exceeds 5 MiB limit`);
            }
            if (extname(full).toLowerCase() !== ".png") {
              errors.push(
                `interface.${iconField} must be a PNG file (.png): ${String(relPath)}`,
              );
            } else {
              const dims = readPngDimensions(full);
              if (!dims) {
                errors.push(`interface.${iconField} is not a valid PNG: ${String(relPath)}`);
              } else if (dims.width !== dims.height || dims.width < 48 || dims.width > 4096) {
                errors.push(
                  `interface.${iconField} must be square 48..4096px (got ${dims.width}x${dims.height})`,
                );
              }
            }
          }
          const assetsDir = join(stageDir, "assets");
          let assetsDirStat: ReturnType<typeof lstatSync> | null = null;
          try {
            assetsDirStat = lstatSync(assetsDir);
          } catch {
            assetsDirStat = null;
          }
          if (assetsDirStat) {
            if (assetsDirStat.isSymbolicLink() || !assetsDirStat.isDirectory()) {
              errors.push("OpenAI package assets/ must be a regular directory (no symlinks)");
            } else {
              for (const assetFile of walkFiles(assetsDir)) {
                const relAsset = relative(stageDir, assetFile).replace(/\\/g, "/");
                if (lstatSync(assetFile).isSymbolicLink()) {
                  errors.push(`Symlinks are forbidden in OpenAI package assets: ${relAsset}`);
                  continue;
                }
                if (!referencedAssets.has(relAsset)) {
                  errors.push(`Unreferenced asset file in OpenAI package: ${relAsset}`);
                }
              }
            }
          }
        }
      }

      validateSkillsDir(
        join(stageDir, "skills"),
        typeof manifest.name === "string" ? manifest.name : "adetx",
        errors,
      );
    }

    // Validate mcp.json
    const mcp = parseJsonFile(join(stageDir, "mcp.json"), errors);
    if (mcp) {
      if (mcp.$schema !== "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json") {
        errors.push("OpenAI mcp.json must declare Agent Plugins 1.0.0 MCP schema");
      }
      const servers = mcp.mcpServers;
      if (!isPlainObject(servers) || Object.keys(servers).length !== 1) {
        errors.push("OpenAI mcp.json must declare exactly one remote MCP server");
      } else {
        for (const [serverName, cfg] of Object.entries(servers)) {
          if (!isPlainObject(cfg)) {
            errors.push(`OpenAI mcp.json server ${serverName} configuration must be an object`);
            continue;
          }
          if (cfg.type !== "streamable-http") {
            errors.push(`OpenAI mcp.json server ${serverName} must use type "streamable-http"`);
          }
          if (!isValidHttpsUrl(cfg.url, 2048)) {
            errors.push(`OpenAI mcp.json server ${serverName} url must be HTTPS`);
          }
          const cfgExt = isPlainObject(cfg.extensions) ? cfg.extensions : undefined;
          const cfgOpenai = isPlainObject(cfgExt?.["com.openai"])
            ? cfgExt["com.openai"]
            : undefined;
          const auth = isPlainObject(cfgOpenai?.auth) ? cfgOpenai.auth : undefined;
          if (!auth || (auth.type !== "oauth" && auth.type !== "mixed" && auth.type !== "none")) {
            errors.push(`OpenAI mcp.json server ${serverName} missing valid extensions["com.openai"].auth.type`);
          } else if (auth.type === "oauth" || auth.type === "mixed") {
            if (!isValidHttpsUrl(auth.authorizationUrl, 2048)) {
              errors.push("OpenAI OAuth auth.authorizationUrl must be HTTPS");
            }
            if (!isValidHttpsUrl(auth.tokenUrl, 2048)) {
              errors.push("OpenAI OAuth auth.tokenUrl must be HTTPS");
            }
            if (!isValidHttpsUrl(auth.resource, 2048)) {
              errors.push("OpenAI OAuth auth.resource must be HTTPS");
            } else if (typeof cfg.url === "string" && auth.resource !== cfg.url) {
              errors.push(
                `OpenAI OAuth auth.resource (${String(auth.resource)}) must match server url (${cfg.url})`,
              );
            }
            const scopes = auth.defaultScopes;
            if (
              !Array.isArray(scopes) ||
              scopes.length !== EXPECTED_OAUTH_SCOPES.length ||
              !EXPECTED_OAUTH_SCOPES.every((scope, idx) => scopes[idx] === scope)
            ) {
              errors.push(
                `OpenAI OAuth auth.defaultScopes must equal [${EXPECTED_OAUTH_SCOPES.join(", ")}]`,
              );
            }
            const client = isPlainObject(auth.client) ? auth.client : undefined;
            const mode = client?.mode;
            if (!client || (mode !== "cimd" && mode !== "dcr" && mode !== "provided")) {
              errors.push(`OpenAI OAuth client.mode must be cimd, dcr, or provided (got ${String(mode)})`);
            } else {
              if (mode === "cimd" && Object.keys(client).length !== 1) {
                errors.push("OpenAI OAuth client object for cimd must contain only mode");
              }
              if (mode === "dcr" && !isValidHttpsUrl(auth.registrationUrl, 2048)) {
                errors.push("OpenAI OAuth dcr mode requires HTTPS registrationUrl");
              }
              if ("clientSecret" in client || "client_secret" in client) {
                errors.push("Never include OAuth client secrets in mcp.json");
              }
            }
          }
        }
      }
    }
  }

  // Validate ZIP archive integrity and exact parity with stageDir in-memory (no disk extraction)
  let zipStat: ReturnType<typeof lstatSync> | null = null;
  try {
    zipStat = lstatSync(zipPath);
  } catch {
    errors.push(`Missing OpenAI ZIP archive: ${zipPath} (run bun run build:openai first)`);
  }
  if (zipStat) {
    if (zipStat.isSymbolicLink() || !zipStat.isFile()) {
      errors.push(`OpenAI ZIP archive must be a regular file (no symlinks): ${zipPath}`);
    } else if (zipStat.size === 0 || zipStat.size > MAX_ZIP_FILE_BYTES) {
      errors.push(`OpenAI ZIP archive size out of bounds: ${zipStat.size} bytes`);
    } else {
      const zipBuf = readFileSync(zipPath);
      const parsed = parseAndVerifyZipBuffer(zipBuf, {
        maxEntries: MAX_ZIP_ENTRIES,
        maxUncompressedBytes: MAX_ZIP_UNCOMPRESSED_BYTES,
      });
      errors.push(...parsed.errors);

      if (parsed.entries.length > 0 || parsed.errors.length === 0) {
        const hasPluginJson = parsed.entries.some(
          (entry) => entry.name === "plugin.json" && entry.kind === "file",
        );
        const hasMcpJson = parsed.entries.some(
          (entry) => entry.name === "mcp.json" && entry.kind === "file",
        );
        if (!hasPluginJson) {
          errors.push("OpenAI ZIP must contain plugin.json at archive root");
        }
        if (!hasMcpJson) {
          errors.push("OpenAI ZIP must contain mcp.json at archive root");
        }

        let unsafeMember = parsed.unsafe;
        const seenMembers = new Set<string>();
        for (const entry of parsed.entries) {
          const member = entry.name;
          const normalizedMember = member.replace(/\/+$/, "");
          const rawSegments = normalizedMember.split("/");
          if (
            normalizedMember.length === 0 ||
            member.includes("\0") ||
            member.includes("\\") ||
            member.startsWith("/") ||
            member.includes("//") ||
            rawSegments.some((seg) => seg === "." || seg === "..")
          ) {
            errors.push(`Invalid ZIP member path: ${member}`);
            unsafeMember = true;
          }
          if (normalizedMember.length > 0) {
            if (seenMembers.has(normalizedMember)) {
              errors.push(`Duplicate ZIP member path: ${member}`);
              unsafeMember = true;
            }
            seenMembers.add(normalizedMember);
          }
          if (hasForbiddenSystemSegment(member)) {
            errors.push(`Forbidden system file inside ZIP: ${member}`);
          }
        }

        if (!unsafeMember && stageExists) {
          for (const [rel, stageFull] of stageRelMap) {
            const zipData = parsed.files.get(rel);
            if (!zipData) {
              errors.push(`OpenAI ZIP missing staged file: ${rel}`);
              continue;
            }
            if (Buffer.compare(zipData, readFileSync(stageFull)) !== 0) {
              errors.push(
                `OpenAI ZIP file content differs from staged file: ${rel}`,
              );
            }
          }
          for (const rel of parsed.files.keys()) {
            if (!stageRelMap.has(rel)) {
              errors.push(`OpenAI ZIP contains unexpected extra file: ${rel}`);
            }
          }
          for (const dir of stageDirs) {
            if (!parsed.dirs.has(dir)) {
              errors.push(`OpenAI ZIP missing staged directory: ${dir}`);
            }
          }
          for (const dir of parsed.dirs) {
            if (!stageDirs.has(dir)) {
              errors.push(`OpenAI ZIP contains unexpected extra directory: ${dir}`);
            }
          }
        }
      }
    }
  }

  return { errors, warnings };
}

export function validateCrossManifestConsistency(
  claudePluginDir = CLAUDE_PLUGIN_DIR,
  openaiDir = OPENAI_STAGE_DIR,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const claudeManifest = parseJsonFile(
    join(claudePluginDir, ".claude-plugin", "plugin.json"),
    errors,
  );
  const openaiManifest = parseJsonFile(join(openaiDir, "plugin.json"), errors);
  const claudeMcp = parseJsonFile(join(claudePluginDir, ".mcp.json"), errors);
  const openaiMcp = parseJsonFile(join(openaiDir, "mcp.json"), errors);

  if (claudeManifest && openaiManifest) {
    if (claudeManifest.name !== openaiManifest.name) {
      errors.push(
        `Plugin name mismatch between Claude (${String(claudeManifest.name)}) and OpenAI (${String(openaiManifest.name)})`,
      );
    }
    if (claudeManifest.version !== openaiManifest.version) {
      errors.push(
        `Plugin version mismatch between Claude (${String(claudeManifest.version)}) and OpenAI (${String(openaiManifest.version)})`,
      );
    }
    const claudeKeywords = Array.isArray(claudeManifest.keywords)
      ? claudeManifest.keywords.map(String).sort()
      : [];
    const openaiKeywords = Array.isArray(openaiManifest.keywords)
      ? openaiManifest.keywords.map(String).sort()
      : [];
    if (JSON.stringify(claudeKeywords) !== JSON.stringify(openaiKeywords)) {
      errors.push(
        `Plugin keywords mismatch between Claude (${claudeKeywords.join(",")}) and OpenAI (${openaiKeywords.join(",")})`,
      );
    }
  }

  if (claudeMcp && openaiMcp) {
    const claudeServers = isPlainObject(claudeMcp.mcpServers)
      ? claudeMcp.mcpServers
      : undefined;
    const openaiServers = isPlainObject(openaiMcp.mcpServers)
      ? openaiMcp.mcpServers
      : undefined;
    const claudeKeys = claudeServers ? Object.keys(claudeServers).sort() : [];
    const openaiKeys = openaiServers ? Object.keys(openaiServers).sort() : [];

    if (claudeKeys.length === 0 || openaiKeys.length === 0) {
      errors.push(
        `MCP server definitions missing in cross-manifest check (Claude: [${claudeKeys.join(",")}], OpenAI: [${openaiKeys.join(",")}])`,
      );
    } else if (JSON.stringify(claudeKeys) !== JSON.stringify(openaiKeys)) {
      errors.push(
        `MCP server key mismatch between Claude ([${claudeKeys.join(",")}]) and OpenAI ([${openaiKeys.join(",")}])`,
      );
    } else {
      for (const serverKey of claudeKeys) {
        const rawClaudeServer = claudeServers?.[serverKey];
        const rawOpenaiServer = openaiServers?.[serverKey];
        const claudeServer = isPlainObject(rawClaudeServer)
          ? rawClaudeServer
          : undefined;
        const openaiServer = isPlainObject(rawOpenaiServer)
          ? rawOpenaiServer
          : undefined;

        if (!claudeServer) {
          errors.push(
            `Claude .mcp.json server "${serverKey}" configuration must be an object`,
          );
        }
        if (!openaiServer) {
          errors.push(
            `OpenAI mcp.json server "${serverKey}" configuration must be an object`,
          );
        }
        if (!claudeServer || !openaiServer) continue;

        const claudeUrl = claudeServer.url;
        const openaiUrl = openaiServer.url;
        const openaiExt = isPlainObject(openaiServer.extensions)
          ? openaiServer.extensions
          : undefined;
        const openaiCom = isPlainObject(openaiExt?.["com.openai"])
          ? openaiExt["com.openai"]
          : undefined;
        const openaiAuth = isPlainObject(openaiCom?.auth)
          ? openaiCom.auth
          : undefined;

        if (typeof claudeUrl !== "string" || claudeUrl.trim().length === 0) {
          errors.push(`Claude .mcp.json server "${serverKey}" missing string url`);
        }
        if (typeof openaiUrl !== "string" || openaiUrl.trim().length === 0) {
          errors.push(`OpenAI mcp.json server "${serverKey}" missing string url`);
        }
        if (
          typeof claudeUrl === "string" &&
          typeof openaiUrl === "string" &&
          claudeUrl !== openaiUrl
        ) {
          errors.push(
            `MCP server URL mismatch for "${serverKey}" between Claude (${claudeUrl}) and OpenAI (${openaiUrl})`,
          );
        }
        if (!openaiAuth) {
          errors.push(
            `OpenAI mcp.json server "${serverKey}" missing extensions["com.openai"].auth`,
          );
        } else if (openaiAuth.type !== "none") {
          if (
            typeof openaiAuth.resource !== "string" ||
            openaiAuth.resource.trim().length === 0
          ) {
            errors.push(
              `OpenAI mcp.json server "${serverKey}" missing string auth.resource`,
            );
          } else if (typeof claudeUrl === "string" && claudeUrl !== openaiAuth.resource) {
            errors.push(
              `MCP OAuth resource mismatch for "${serverKey}" between Claude URL (${claudeUrl}) and OpenAI resource (${openaiAuth.resource})`,
            );
          }
        }
      }
    }
  }

  return { errors, warnings };
}

export function validateOpenaiStageFreshness(
  stageDir = OPENAI_STAGE_DIR,
  openaiSourceDir = OPENAI_SOURCE_DIR,
  claudePluginDir = CLAUDE_PLUGIN_DIR,
  repoRoot = REPO_ROOT,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const stageStat = lstatSync(stageDir);
    if (stageStat.isSymbolicLink() || !stageStat.isDirectory()) {
      errors.push(`OpenAI stage directory must be a regular directory: ${stageDir}`);
      return { errors, warnings };
    }
  } catch {
    errors.push(`Missing OpenAI stage directory: ${stageDir} (run bun run build:openai first)`);
    return { errors, warnings };
  }

  const expectedFiles = new Map<string, string>();
  const expectedDirs = new Set<string>();
  const addParentDirs = (relPath: string) => {
    const parts = relPath.split("/");
    for (let i = 1; i < parts.length; i++) {
      expectedDirs.add(parts.slice(0, i).join("/"));
    }
  };
  const registerExpectedFile = (relDest: string, srcFull: string) => {
    let st: ReturnType<typeof lstatSync>;
    try {
      st = lstatSync(srcFull);
    } catch {
      errors.push(`Missing source file required for OpenAI package: ${srcFull}`);
      return;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      errors.push(`Source file for OpenAI package must be a regular file (no symlinks): ${srcFull}`);
      return;
    }
    expectedFiles.set(relDest, srcFull);
    addParentDirs(relDest);
  };

  const pluginJsonSource = join(openaiSourceDir, "plugin.json");
  registerExpectedFile("plugin.json", pluginJsonSource);
  registerExpectedFile("mcp.json", join(openaiSourceDir, "mcp.json"));
  registerExpectedFile("LICENSE", join(repoRoot, "LICENSE"));

  if (expectedFiles.has("plugin.json")) {
    try {
      const resolvedOpenaiSource = resolve(openaiSourceDir);
      for (const relAsset of collectReferencedOpenaiAssets(pluginJsonSource)) {
        const srcFull = resolve(resolvedOpenaiSource, relAsset);
        if (!isPathInsideRoot(resolvedOpenaiSource, srcFull)) {
          errors.push(`Referenced OpenAI asset escapes source directory: ${relAsset}`);
          continue;
        }
        if (hasSymlinkSegment(resolvedOpenaiSource, relAsset)) {
          errors.push(`Referenced OpenAI asset must not traverse symlinks: ${relAsset}`);
          continue;
        }
        registerExpectedFile(relAsset, srcFull);
      }
    } catch (error) {
      errors.push(
        `Failed to resolve referenced OpenAI source assets: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const sourceSkillsDir = join(claudePluginDir, "skills");
  let sourceSkillsValid = false;
  try {
    const skillsStat = lstatSync(sourceSkillsDir);
    if (skillsStat.isSymbolicLink() || !skillsStat.isDirectory()) {
      errors.push(`Source skills directory must be a regular directory (no symlinks): ${sourceSkillsDir}`);
    } else {
      sourceSkillsValid = true;
    }
  } catch {
    errors.push(`Missing source skills directory: ${sourceSkillsDir}`);
  }
  if (sourceSkillsValid) {
    expectedDirs.add("skills");
    for (const fullDir of walkDirs(sourceSkillsDir)) {
      const relDir = relative(sourceSkillsDir, fullDir).replace(/\\/g, "/");
      if (hasForbiddenSystemSegment(relDir)) continue;
      expectedDirs.add(`skills/${relDir}`);
    }
    for (const fullFile of walkFiles(sourceSkillsDir)) {
      const relFile = relative(sourceSkillsDir, fullFile).replace(/\\/g, "/");
      if (hasForbiddenSystemSegment(relFile)) continue;
      registerExpectedFile(`skills/${relFile}`, fullFile);
    }
  }

  const stagedFiles = new Map<string, string>();
  for (const full of walkFiles(stageDir)) {
    const rel = relative(stageDir, full).replace(/\\/g, "/");
    const st = lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile()) {
      errors.push(`OpenAI stage contains non-regular file or symlink: ${rel}`);
      continue;
    }
    stagedFiles.set(rel, full);
  }
  const stagedDirs = new Set(
    walkDirs(stageDir).map((full) => relative(stageDir, full).replace(/\\/g, "/")),
  );

  for (const [rel, srcFull] of expectedFiles) {
    const stagedFull = stagedFiles.get(rel);
    if (!stagedFull) {
      errors.push(`Staged OpenAI package missing source file: ${rel} (run bun run build:openai)`);
      continue;
    }
    if (Buffer.compare(readFileSync(stagedFull), readFileSync(srcFull)) !== 0) {
      errors.push(
        `Staged OpenAI package is out of date with source for ${rel} (run bun run build:openai)`,
      );
    }
  }
  for (const rel of stagedFiles.keys()) {
    if (!expectedFiles.has(rel)) {
      errors.push(
        `Staged OpenAI package contains stale extra file: ${rel} (run bun run build:openai)`,
      );
    }
  }
  for (const dir of expectedDirs) {
    if (!stagedDirs.has(dir)) {
      errors.push(`Staged OpenAI package missing source directory: ${dir} (run bun run build:openai)`);
    }
  }
  for (const dir of stagedDirs) {
    if (!expectedDirs.has(dir)) {
      errors.push(
        `Staged OpenAI package contains stale extra directory: ${dir} (run bun run build:openai)`,
      );
    }
  }

  return { errors, warnings };
}

if (import.meta.main) {
  const claude = validateClaudePlugin();
  const freshness = validateOpenaiStageFreshness();
  const openai = validateOpenaiPlugin();
  const cross = validateCrossManifestConsistency();
  const allErrors = [
    ...claude.errors.map((e) => `[Claude] ${e}`),
    ...freshness.errors.map((e) => `[OpenAI Freshness] ${e}`),
    ...openai.errors.map((e) => `[OpenAI] ${e}`),
    ...cross.errors.map((e) => `[Cross-Manifest] ${e}`),
  ];
  const allWarnings = [
    ...claude.warnings.map((w) => `[Claude] ${w}`),
    ...freshness.warnings.map((w) => `[OpenAI Freshness] ${w}`),
    ...openai.warnings.map((w) => `[OpenAI] ${w}`),
    ...cross.warnings.map((w) => `[Cross-Manifest] ${w}`),
  ];
  for (const w of allWarnings) console.warn(`WARN: ${w}`);
  if (allErrors.length > 0) {
    for (const e of allErrors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log("✔ Claude plugin bundle and OpenAI plugin ZIP passed all validation checks.");
}
