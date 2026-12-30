import { deflateRawSync, inflateRawSync } from "node:zlib";

export const MAX_ZIP_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;

// Fixed DOS date/time (1980-01-01 00:00:00) for reproducible archive output.
const FIXED_DOS_TIME = 0x0000;
const FIXED_DOS_DATE = 0x0021;

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipWriteEntry = {
  /** Normalized POSIX relative path (trailing "/" for directories). */
  name: string;
  /** Raw uncompressed entry bytes (empty Buffer for directories). */
  data: Buffer;
  /** Optional explicit POSIX mode (defaults to 0o040755 for dir, 0o100644 for file). */
  unixMode?: number;
  /** Force store (0) or deflate (8); default auto (uses deflate if strictly smaller). */
  method?: 0 | 8;
};

/**
 * Creates a deterministic, standard PKZIP 2.0 archive in pure TypeScript with
 * zero dependency on external `zip` binaries (cross-platform Linux/macOS/Windows/BusyBox).
 */
export function createZipBuffer(entries: readonly ZipWriteEntry[]): Buffer {
  if (entries.length >= 0xffff) {
    throw new Error(`ZIP entry count must be < 65535 (${entries.length})`);
  }

  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    if (nameBuf.length >= 0xffff) {
      throw new Error(`ZIP member name exceeds 65534 bytes: ${entry.name}`);
    }
    const isDir = entry.name.endsWith("/");
    const data = isDir ? Buffer.alloc(0) : entry.data;
    if (data.length >= 0xffffffff) {
      throw new Error(`ZIP member exceeds 32-bit PKZIP limit: ${entry.name}`);
    }

    let method: 0 | 8 = 0;
    let compressed: Buffer = data;
    if (!isDir && data.length > 0) {
      if (entry.method === 8) {
        method = 8;
        compressed = deflateRawSync(data, { level: 9 });
      } else if (entry.method === 0) {
        method = 0;
        compressed = data;
      } else {
        const deflated = deflateRawSync(data, { level: 9 });
        if (deflated.length < data.length) {
          method = 8;
          compressed = deflated;
        }
      }
    }

    if (offset >= 0xffffffff || compressed.length >= 0xffffffff) {
      throw new Error("ZIP archive offset or entry size exceeds 32-bit PKZIP limit");
    }

    const checksum = crc32(data);
    const unixMode = entry.unixMode ?? (isDir ? 0o040755 : 0o100644);
    const dosAttr = isDir ? 0x10 : 0x00;
    const externalAttrs = ((unixMode << 16) | dosAttr) >>> 0;
    const versionNeeded = 20;
    const versionMadeBy = 0x0314; // Unix (3) + PKZIP 2.0 (20)

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(versionNeeded, 4);
    localHeader.writeUInt16LE(FLAG_UTF8, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(FIXED_DOS_TIME, 10);
    localHeader.writeUInt16LE(FIXED_DOS_DATE, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(versionMadeBy, 4);
    centralHeader.writeUInt16LE(versionNeeded, 6);
    centralHeader.writeUInt16LE(FLAG_UTF8, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(FIXED_DOS_TIME, 12);
    centralHeader.writeUInt16LE(FIXED_DOS_DATE, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(externalAttrs, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralChunks);
  if (offset >= 0xffffffff || centralBuf.length >= 0xffffffff) {
    throw new Error("ZIP archive central directory exceeds 32-bit PKZIP limit");
  }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralBuf, eocd]);
}

export type ZipEntryKind = "file" | "directory" | "symlink" | "special";

export type ParsedZipEntryMeta = {
  name: string;
  kind: ZipEntryKind;
  unixMode: number;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  dataStart: number;
};

export type ParsedZipResult = {
  entries: ParsedZipEntryMeta[];
  files: Map<string, Buffer>;
  dirs: Set<string>;
  errors: string[];
  unsafe: boolean;
};

function classifyEntryKind(
  name: string,
  versionMadeBy: number,
  externalAttrs: number,
): { kind: ZipEntryKind; unixMode: number } {
  const hostOs = versionMadeBy >> 8;
  const unixMode = (externalAttrs >>> 16) & 0xffff;
  const unixFileType = unixMode & 0o170000;
  const dosAttr = externalAttrs & 0xff;

  if (unixFileType !== 0) {
    if (unixFileType === 0o120000) return { kind: "symlink", unixMode };
    if (unixFileType === 0o040000) return { kind: "directory", unixMode };
    if (unixFileType === 0o100000) return { kind: "file", unixMode };
    return { kind: "special", unixMode };
  }

  // DOS/NTFS/VFAT or Unix entries without POSIX type bits
  const isDosDir = hostOs !== 3 && (dosAttr & 0x10) !== 0;
  if (isDosDir || name.endsWith("/")) {
    return { kind: "directory", unixMode };
  }
  return { kind: "file", unixMode };
}

function findEocdOffset(buf: Buffer): number {
  if (buf.length < 22) return -1;
  const minOffset = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Pure TypeScript ZIP parser & in-memory verifier.
 * Inspects Central Directory & Local File Headers and enforces member count,
 * symlink/special-file prohibition, non-overlapping LFH/data ranges, and
 * declared + actual uncompressed byte limits (Zip Bomb defense) BEFORE
 * inflating any payload, with zero extraction to disk and zero dependency
 * on external `unzip` binaries.
 */
export function parseAndVerifyZipBuffer(
  buf: Buffer,
  options?: {
    maxEntries?: number;
    maxUncompressedBytes?: number;
    extractFiles?: boolean;
  },
): ParsedZipResult {
  const maxEntries = options?.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxUncompressedBytes =
    options?.maxUncompressedBytes ?? MAX_ZIP_UNCOMPRESSED_BYTES;
  const shouldExtract = options?.extractFiles ?? true;

  const entries: ParsedZipEntryMeta[] = [];
  const files = new Map<string, Buffer>();
  const dirs = new Set<string>();
  const errors: string[] = [];
  let unsafe = false;

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    errors.push("Invalid ZIP archive: End of Central Directory record not found");
    return { entries, files, dirs, errors, unsafe: true };
  }

  const diskNumber = buf.readUInt16LE(eocdOffset + 4);
  const cdStartDisk = buf.readUInt16LE(eocdOffset + 6);
  const diskEntries = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber === 0xffff ||
    cdStartDisk === 0xffff ||
    diskEntries === 0xffff ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    errors.push("Unsupported ZIP64 archive format");
    return { entries, files, dirs, errors, unsafe: true };
  }

  if (diskNumber !== 0 || cdStartDisk !== 0 || diskEntries !== totalEntries) {
    errors.push("Multi-disk ZIP archives are not supported");
    return { entries, files, dirs, errors, unsafe: true };
  }

  if (cdOffset + cdSize !== eocdOffset) {
    errors.push("Corrupt ZIP archive: Central Directory bounds do not match EOCD");
    return { entries, files, dirs, errors, unsafe: true };
  }

  if (totalEntries > maxEntries) {
    errors.push(
      `OpenAI ZIP exceeds maximum ${maxEntries} entries limit (${totalEntries})`,
    );
    return { entries, files, dirs, errors, unsafe: true };
  }

  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let declaredTotalUncompressed = 0;
  let declaredOverflowReported = false;
  const occupiedRanges: Array<{ start: number; end: number; name: string }> = [];

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > cdEnd || buf.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      errors.push(`Corrupt ZIP Central Directory header at entry ${idx}`);
      return { entries, files, dirs, errors, unsafe: true };
    }

    const versionMadeBy = buf.readUInt16LE(cursor + 4);
    const flags = buf.readUInt16LE(cursor + 8);
    const method = buf.readUInt16LE(cursor + 10);
    const entryCrc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const recordEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (recordEnd > cdEnd) {
      errors.push(`Truncated ZIP Central Directory entry at index ${idx}`);
      return { entries, files, dirs, errors, unsafe: true };
    }

    const cdNameBytes = buf.subarray(cursor + 46, cursor + 46 + nameLen);
    const name = cdNameBytes.toString("utf8");
    cursor = recordEnd;

    if (nameLen === 0 || cdNameBytes.includes(0)) {
      errors.push(`Invalid ZIP member name (empty or NUL byte) at entry ${idx}`);
      unsafe = true;
    }

    const { kind, unixMode } = classifyEntryKind(name, versionMadeBy, externalAttrs);

    if (kind === "symlink") {
      errors.push(`Symlinks are forbidden inside OpenAI ZIP: ${name}`);
      unsafe = true;
    } else if (kind === "special") {
      errors.push(
        `Unsupported special file inside OpenAI ZIP (0o${unixMode.toString(8)}): ${name}`,
      );
      unsafe = true;
    } else if (kind === "file" && name.endsWith("/")) {
      errors.push(`ZIP file entry has trailing slash: ${name}`);
      unsafe = true;
    } else if (
      kind === "directory" &&
      (uncompressedSize !== 0 ||
        compressedSize !== 0 ||
        entryCrc !== 0 ||
        method !== 0)
    ) {
      errors.push(
        `ZIP directory entry must be empty stored metadata (no payload): ${name}`,
      );
      unsafe = true;
    }

    if ((flags & FLAG_ENCRYPTED) !== 0) {
      errors.push(`Encrypted ZIP entry is not supported: ${name}`);
      unsafe = true;
    }

    if (method !== 0 && method !== 8) {
      errors.push(`Unsupported ZIP compression method (${method}) for ${name}`);
      unsafe = true;
    }

    declaredTotalUncompressed += uncompressedSize;
    if (declaredTotalUncompressed > maxUncompressedBytes) {
      if (!declaredOverflowReported) {
        errors.push(
          `OpenAI ZIP total uncompressed size exceeds ${maxUncompressedBytes} bytes limit`,
        );
        declaredOverflowReported = true;
      }
      unsafe = true;
    }

    // Validate matching Local File Header
    let dataStart = -1;
    if (
      localHeaderOffset + 30 > cdOffset ||
      buf.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIG
    ) {
      errors.push(`Corrupt ZIP Local File Header for ${name}`);
      unsafe = true;
    } else {
      const lfhFlags = buf.readUInt16LE(localHeaderOffset + 6);
      const lfhMethod = buf.readUInt16LE(localHeaderOffset + 8);
      const lfhCrc = buf.readUInt32LE(localHeaderOffset + 14);
      const lfhCompSize = buf.readUInt32LE(localHeaderOffset + 18);
      const lfhUncompSize = buf.readUInt32LE(localHeaderOffset + 22);
      const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const lfhDataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;

      if (lfhDataStart + compressedSize > cdOffset) {
        errors.push(`ZIP member payload extends past Central Directory: ${name}`);
        unsafe = true;
      } else {
        const lfhNameBytes = buf.subarray(
          localHeaderOffset + 30,
          localHeaderOffset + 30 + lfhNameLen,
        );
        if (Buffer.compare(cdNameBytes, lfhNameBytes) !== 0) {
          errors.push(
            `ZIP Local File Header name (${lfhNameBytes.toString("utf8")}) disagrees with Central Directory (${name})`,
          );
          unsafe = true;
        }
        if ((lfhFlags & FLAG_ENCRYPTED) !== 0) {
          errors.push(`Encrypted ZIP Local File Header is not supported: ${name}`);
          unsafe = true;
        }
        if (lfhMethod !== method) {
          errors.push(`ZIP Local File Header compression method mismatch for ${name}`);
          unsafe = true;
        }
        const cdHasDd = (flags & FLAG_DATA_DESCRIPTOR) !== 0;
        const lfhHasDd = (lfhFlags & FLAG_DATA_DESCRIPTOR) !== 0;
        if (cdHasDd !== lfhHasDd) {
          errors.push(
            `ZIP Local File Header data-descriptor flag disagrees with Central Directory for ${name}`,
          );
          unsafe = true;
        } else if (!lfhHasDd) {
          if (
            lfhCrc !== entryCrc ||
            lfhCompSize !== compressedSize ||
            lfhUncompSize !== uncompressedSize
          ) {
            errors.push(`ZIP Local File Header metadata mismatch for ${name}`);
            unsafe = true;
          }
        } else {
          // Per PKZIP APPNOTE 4.3.9, LFH sizes/CRC with data descriptor must be 0 (or match CD)
          if (
            (lfhCrc !== 0 && lfhCrc !== entryCrc) ||
            (lfhCompSize !== 0 && lfhCompSize !== compressedSize) ||
            (lfhUncompSize !== 0 && lfhUncompSize !== uncompressedSize)
          ) {
            errors.push(`ZIP Local File Header metadata mismatch for ${name}`);
            unsafe = true;
          }
        }
        dataStart = lfhDataStart;
        occupiedRanges.push({
          start: localHeaderOffset,
          end: lfhDataStart + compressedSize,
          name,
        });
      }
    }

    entries.push({
      name,
      kind,
      unixMode,
      method,
      flags,
      crc32: entryCrc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      dataStart,
    });
  }

  if (cursor !== cdEnd) {
    errors.push("Trailing unparsed bytes found in ZIP Central Directory");
    unsafe = true;
  }

  // Reject overlapping LFH/data ranges (prevents ZIP polyglot / overlapping payload tricks)
  if (occupiedRanges.length > 1) {
    occupiedRanges.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 1; i < occupiedRanges.length; i++) {
      const prev = occupiedRanges[i - 1]!;
      const cur = occupiedRanges[i]!;
      if (prev.end > cur.start) {
        errors.push(
          `Overlapping ZIP entry payload ranges detected (${prev.name} and ${cur.name})`,
        );
        unsafe = true;
        break;
      }
    }
  }

  if (unsafe || !shouldExtract) {
    return { entries, files, dirs, errors, unsafe };
  }

  // Decompress in-memory under strict cumulative uncompressed budget (Zip Bomb defense)
  let actualTotalUncompressed = 0;
  for (const entry of entries) {
    if (entry.kind === "directory") {
      const normalizedDir = entry.name.replace(/\/+$/, "");
      if (normalizedDir.length > 0) {
        dirs.add(normalizedDir);
      }
      continue;
    }
    if (entry.kind !== "file") continue;

    const remainingBudget = maxUncompressedBytes - actualTotalUncompressed;
    if (remainingBudget < 0) {
      errors.push(
        `OpenAI ZIP total uncompressed size exceeds ${maxUncompressedBytes} bytes limit`,
      );
      unsafe = true;
      break;
    }

    const compressedSlice = buf.subarray(
      entry.dataStart,
      entry.dataStart + entry.compressedSize,
    );
    let inflated: Buffer;
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        errors.push(`Stored ZIP entry size mismatch for ${entry.name}`);
        unsafe = true;
        continue;
      }
      if (compressedSlice.length > remainingBudget) {
        errors.push(
          `OpenAI ZIP total uncompressed size exceeds ${maxUncompressedBytes} bytes limit`,
        );
        unsafe = true;
        break;
      }
      inflated = Buffer.from(compressedSlice);
    } else {
      // node:zlib requires maxOutputLength >= 1; when remainingBudget === 0, allow 1 byte
      // so legitimate 0-byte deflated entries succeed while any >=1-byte payload trips Zip Bomb detection.
      const inflateLimit = remainingBudget === 0 ? 1 : remainingBudget;
      try {
        inflated = inflateRawSync(compressedSlice, {
          maxOutputLength: inflateLimit,
        });
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code === "ERR_BUFFER_TOO_LARGE") {
          errors.push(
            `OpenAI ZIP actual uncompressed size exceeds ${maxUncompressedBytes} bytes limit (possible Zip Bomb) on ${entry.name}`,
          );
          unsafe = true;
          break;
        }
        errors.push(
          `Failed to decompress ZIP entry ${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
        unsafe = true;
        continue;
      }
      if (inflated.length > remainingBudget) {
        errors.push(
          `OpenAI ZIP actual uncompressed size exceeds ${maxUncompressedBytes} bytes limit (possible Zip Bomb) on ${entry.name}`,
        );
        unsafe = true;
        break;
      }
    }

    if (inflated.length !== entry.uncompressedSize) {
      errors.push(
        `ZIP entry uncompressed length mismatch for ${entry.name} (declared ${entry.uncompressedSize}, actual ${inflated.length})`,
      );
      unsafe = true;
      continue;
    }
    if (crc32(inflated) !== entry.crc32) {
      errors.push(`ZIP entry CRC-32 mismatch for ${entry.name}`);
      unsafe = true;
      continue;
    }

    actualTotalUncompressed += inflated.length;
    files.set(entry.name, inflated);

    // Record implicit parent directories for parity with stage directory tree
    const parts = entry.name.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parentDir = parts.slice(0, i).join("/");
      if (parentDir.length > 0) dirs.add(parentDir);
    }
  }

  return { entries, files, dirs, errors, unsafe };
}
