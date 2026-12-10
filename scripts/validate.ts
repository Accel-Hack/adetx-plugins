import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { extname, join, relative } from "node:path";
import {
  CLAUDE_PLUGIN_DIR,
  OPENAI_STAGE_DIR,
  OPENAI_ZIP_PATH,
  REPO_ROOT,
} from "./build-openai-zip";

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

const ENV_CREDENTIAL_PATTERN = /\$[A-Z][A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD)/;

export type ValidationResult = {
  errors: string[];
  warnings: string[];
};

function parseJsonFile(path: string, errors: string[]): Record<string, unknown> | null {
  if (!existsSync(path)) {
    errors.push(`Missing required JSON file: ${path}`);
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      errors.push(`JSON root must be an object: ${path}`);
      return null;
    }
    return parsed as Record<string, unknown>;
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
  // PNG magic signature
  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < pngSig.length; i++) {
    if (buf[i] !== pngSig[i]) return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function validateSkillsDir(
  skillsDir: string,
  pluginName: string,
  errors: string[],
): string[] {
  if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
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
    if (!existsSync(skillMd) || !lstatSync(skillMd).isFile()) {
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
    if (!parsed.description || parsed.description.length > 1024) {
      errors.push(
        `Skill description must be 1..1024 chars in ${skillMd}`,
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
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Manifest
  const manifestPath = join(pluginDir, ".claude-plugin", "plugin.json");
  const manifest = parseJsonFile(manifestPath, errors);
  const pluginName = typeof manifest?.name === "string" ? manifest.name : "";

  if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(pluginName)) {
    errors.push(
      `Claude plugin name must be lowercase alphanumeric + hyphens (1..64 chars): ${pluginName}`,
    );
  }
  if (typeof manifest?.version !== "string" || !/^\d+\.\d+\.\d+/.test(manifest.version)) {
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
  if (!existsSync(readmePath)) {
    errors.push(`Missing README.md in ${pluginDir}`);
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
  const licensePath = join(pluginDir, "LICENSE");
  if (!existsSync(licensePath) && typeof manifest?.license !== "string") {
    errors.push(`Missing LICENSE file or license field in ${pluginDir}`);
  }

  // 3. .mcp.json
  const mcpPath = join(pluginDir, ".mcp.json");
  const mcp = parseJsonFile(mcpPath, errors);
  const servers = mcp?.mcpServers as Record<string, Record<string, unknown>> | undefined;
  if (!servers || typeof servers !== "object" || Object.keys(servers).length === 0) {
    errors.push(`.mcp.json must declare at least one server in mcpServers: ${mcpPath}`);
  } else {
    for (const [serverName, cfg] of Object.entries(servers)) {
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
  for (const filePath of allFiles) {
    const rel = relative(pluginDir, filePath);
    const lstat = lstatSync(filePath);
    if (lstat.isSymbolicLink()) {
      errors.push(`Symlinks are forbidden in Claude plugin folder: ${rel}`);
    }
    const base = rel.split(/[\\/]/).pop() ?? "";
    if (FORBIDDEN_SYSTEM_FILES.has(base)) {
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
  const marketplacePath = join(repoRoot, ".claude-plugin", "marketplace.json");
  if (existsSync(marketplacePath)) {
    const mp = parseJsonFile(marketplacePath, errors);
    const plugins = Array.isArray(mp?.plugins) ? mp.plugins : [];
    const entry = plugins.find(
      (p): p is Record<string, unknown> =>
        Boolean(p) && typeof p === "object" && (p as Record<string, unknown>).name === pluginName,
    );
    if (!entry) {
      errors.push(`Root .claude-plugin/marketplace.json missing entry matching plugin name "${pluginName}"`);
    } else if (typeof entry.source === "string") {
      if (entry.source.includes("..")) {
        errors.push(`marketplace.json source must not contain "..": ${entry.source}`);
      }
      const resolvedSource = join(repoRoot, entry.source);
      if (!existsSync(join(resolvedSource, ".claude-plugin", "plugin.json"))) {
        errors.push(`marketplace.json source does not point to a valid plugin folder: ${entry.source}`);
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
      !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version)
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
    const author = manifest.author as Record<string, unknown> | undefined;
    if (!author || typeof author.name !== "string" || author.name.trim().length === 0) {
      errors.push("OpenAI plugin.json author.name is required");
    }
    if (author?.url !== undefined && !isValidHttpsUrl(author.url, 2048)) {
      errors.push("OpenAI plugin.json author.url must be HTTPS");
    }

    const openaiExt = (manifest.extensions as Record<string, unknown> | undefined)?.[
      "com.openai"
    ] as Record<string, unknown> | undefined;
    if (!openaiExt || typeof openaiExt !== "object") {
      errors.push('OpenAI plugin.json must include extensions["com.openai"]');
    } else {
      if ("hooks" in openaiExt) {
        errors.push("Public OpenAI directory submissions must not include lifecycle hooks");
      }
      if ("apps" in openaiExt) {
        errors.push("Public OpenAI directory submissions must not include apps/.app.json references");
      }
      if (typeof openaiExt.onboardingSkill === "string") {
        if (!openaiExt.onboardingSkill.startsWith("./") || openaiExt.onboardingSkill.includes("..")) {
          errors.push(`onboardingSkill must be a ./-prefixed relative path: ${openaiExt.onboardingSkill}`);
        } else if (!existsSync(join(stageDir, openaiExt.onboardingSkill))) {
          errors.push(`onboardingSkill target not found: ${openaiExt.onboardingSkill}`);
        }
      }

      const iface = openaiExt.interface as Record<string, unknown> | undefined;
      if (!iface || typeof iface !== "object") {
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
        if (Array.isArray(iface.capabilities)) {
          if (iface.capabilities.length > 20) {
            errors.push("interface.capabilities must have <= 20 entries");
          }
          for (const cap of iface.capabilities) {
            if (typeof cap !== "string" || cap.trim().length === 0 || cap.includes("\n") || cap.length > 120) {
              errors.push(`Invalid capability entry: ${String(cap)}`);
            }
          }
        }
        for (const urlField of ["websiteURL", "privacyPolicyURL", "termsOfServiceURL", "supportURL"]) {
          if (!isValidHttpsUrl(iface[urlField], 1024)) {
            errors.push(`interface.${urlField} must be a valid HTTPS URL <= 1024 chars`);
          }
        }
        if (Array.isArray(iface.defaultPrompt)) {
          if (iface.defaultPrompt.length > 3) {
            errors.push("interface.defaultPrompt must have <= 3 prompts");
          }
          const seen = new Set<string>();
          for (const prompt of iface.defaultPrompt) {
            if (
              typeof prompt !== "string" ||
              prompt.trim().length === 0 ||
              prompt.includes("\n") ||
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
        if (typeof iface.brandColor === "string") {
          if (!/^#[0-9A-Fa-f]{6}$/.test(iface.brandColor)) {
            errors.push(`interface.brandColor must be 6-digit hex: ${iface.brandColor}`);
          } else if (contrastRatio(iface.brandColor, "#FFFFFF") < 2.0) {
            errors.push(`interface.brandColor contrast against #FFFFFF must be >= 2:1`);
          }
        }
        if (typeof iface.brandColorDark === "string") {
          if (!/^#[0-9A-Fa-f]{6}$/.test(iface.brandColorDark)) {
            errors.push(`interface.brandColorDark must be 6-digit hex: ${iface.brandColorDark}`);
          } else if (contrastRatio(iface.brandColorDark, "#212121") < 2.0) {
            errors.push(`interface.brandColorDark contrast against #212121 must be >= 2:1`);
          }
        }
        for (const iconField of ["composerIcon", "logo"]) {
          const relPath = iface[iconField];
          if (typeof relPath !== "string" || !relPath.startsWith("./") || relPath.includes("..")) {
            errors.push(`interface.${iconField} must be a ./-prefixed relative path`);
            continue;
          }
          const full = join(stageDir, relPath);
          if (!existsSync(full) || !lstatSync(full).isFile()) {
            errors.push(`interface.${iconField} file missing: ${relPath}`);
            continue;
          }
          if (statSync(full).size > 5 * 1024 * 1024) {
            errors.push(`interface.${iconField} exceeds 5 MiB limit`);
          }
          if (extname(full).toLowerCase() === ".png") {
            const dims = readPngDimensions(full);
            if (!dims) {
              errors.push(`interface.${iconField} is not a valid PNG: ${relPath}`);
            } else if (dims.width !== dims.height || dims.width < 48 || dims.width > 4096) {
              errors.push(
                `interface.${iconField} must be square 48..4096px (got ${dims.width}x${dims.height})`,
              );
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
    const servers = mcp.mcpServers as Record<string, Record<string, unknown>> | undefined;
    if (!servers || typeof servers !== "object" || Object.keys(servers).length !== 1) {
      errors.push("OpenAI mcp.json must declare exactly one remote MCP server");
    } else {
      for (const [serverName, cfg] of Object.entries(servers)) {
        if (cfg.type !== "streamable-http") {
          errors.push(`OpenAI mcp.json server ${serverName} must use type "streamable-http"`);
        }
        if (!isValidHttpsUrl(cfg.url, 2048)) {
          errors.push(`OpenAI mcp.json server ${serverName} url must be HTTPS`);
        }
        const auth = ((cfg.extensions as Record<string, unknown> | undefined)?.[
          "com.openai"
        ] as Record<string, unknown> | undefined)?.auth as Record<string, unknown> | undefined;
        if (!auth || (auth.type !== "oauth" && auth.type !== "mixed" && auth.type !== "none")) {
          errors.push(`OpenAI mcp.json server ${serverName} missing valid extensions["com.openai"].auth.type`);
        } else if (auth.type === "oauth" || auth.type === "mixed") {
          if (!isValidHttpsUrl(auth.authorizationUrl, 2048)) {
            errors.push("OpenAI OAuth auth.authorizationUrl must be HTTPS");
          }
          if (!isValidHttpsUrl(auth.tokenUrl, 2048)) {
            errors.push("OpenAI OAuth auth.tokenUrl must be HTTPS");
          }
          const client = auth.client as Record<string, unknown> | undefined;
          const mode = client?.mode;
          if (mode !== "cimd" && mode !== "dcr" && mode !== "provided") {
            errors.push(`OpenAI OAuth client.mode must be cimd, dcr, or provided (got ${String(mode)})`);
          }
          if (mode === "cimd" && Object.keys(client ?? {}).length !== 1) {
            errors.push("OpenAI OAuth client object for cimd must contain only mode");
          }
          if (mode === "dcr" && !isValidHttpsUrl(auth.registrationUrl, 2048)) {
            errors.push("OpenAI OAuth dcr mode requires HTTPS registrationUrl");
          }
          if ("clientSecret" in (client ?? {}) || "client_secret" in (client ?? {})) {
            errors.push("Never include OAuth client secrets in mcp.json");
          }
        }
      }
    }
  }

  // Validate ZIP archive integrity
  if (!existsSync(zipPath)) {
    errors.push(`Missing OpenAI ZIP archive: ${zipPath} (run bun run build:openai first)`);
  } else {
    const zipStat = statSync(zipPath);
    if (zipStat.size === 0 || zipStat.size > 100 * 1024 * 1024) {
      errors.push(`OpenAI ZIP archive size out of bounds: ${zipStat.size} bytes`);
    }
    const listProc = Bun.spawnSync(["unzip", "-Z1", zipPath], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (listProc.exitCode !== 0) {
      errors.push(`Failed to inspect ZIP archive: ${listProc.stderr.toString()}`);
    } else {
      const members = listProc.stdout
        .toString()
        .split(/\r?\n/)
        .filter((line) => line.length > 0);
      if (!members.includes("plugin.json")) {
        errors.push("OpenAI ZIP must contain plugin.json at archive root");
      }
      if (!members.includes("mcp.json")) {
        errors.push("OpenAI ZIP must contain mcp.json at archive root");
      }
      for (const member of members) {
        if (member.includes("\\") || member.startsWith("/") || member.includes("..")) {
          errors.push(`Invalid ZIP member path: ${member}`);
        }
        const base = member.split("/").filter(Boolean).pop() ?? "";
        if (FORBIDDEN_SYSTEM_FILES.has(base)) {
          errors.push(`Forbidden system file inside ZIP: ${member}`);
        }
      }
    }
  }

  return { errors, warnings };
}

if (import.meta.main) {
  const claude = validateClaudePlugin();
  const openai = validateOpenaiPlugin();
  const allErrors = [
    ...claude.errors.map((e) => `[Claude] ${e}`),
    ...openai.errors.map((e) => `[OpenAI] ${e}`),
  ];
  const allWarnings = [
    ...claude.warnings.map((w) => `[Claude] ${w}`),
    ...openai.warnings.map((w) => `[OpenAI] ${w}`),
  ];
  for (const w of allWarnings) console.warn(`WARN: ${w}`);
  if (allErrors.length > 0) {
    for (const e of allErrors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log("✔ Claude plugin bundle and OpenAI plugin ZIP passed all validation checks.");
}
