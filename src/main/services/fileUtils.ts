import { createHash } from 'crypto';
import { closeSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'fs';
import { basename, extname, join, relative, resolve, sep } from 'path';
import { IMAGE_EXTENSIONS, type DocumentFileType } from '@shared/types';

export const IGNORED_DIR_NAMES = new Set<string>([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.cache',
  '.vscode'
]);

const EXTENSION_TYPE_MAP: Record<string, DocumentFileType> = {
  '.md': 'md',
  '.markdown': 'md',
  '.html': 'html',
  '.htm': 'html',
  '.pdf': 'pdf',
  '.txt': 'txt',
  ...Object.fromEntries(IMAGE_EXTENSIONS.map((ext) => [ext, 'image' as const]))
};

export function isSvgFile(filePath: string): boolean {
  return extname(filePath).toLowerCase() === '.svg';
}

export function isBitmapImageFile(filePath: string, fileType?: DocumentFileType): boolean {
  const resolvedType = fileType ?? detectDocumentFileType(filePath);
  return resolvedType === 'image' && !isSvgFile(filePath);
}

export interface ScannedFileInfo {
  filePath: string;
  relativePath: string;
  fileName: string;
  fileType: DocumentFileType;
  fileSize: number;
  fileMtimeMs: number;
}

export function detectDocumentFileType(filePath: string): DocumentFileType | null {
  const ext = extname(filePath).toLowerCase();
  return EXTENSION_TYPE_MAP[ext] ?? null;
}

export function isSupportedDocumentFile(filePath: string): boolean {
  return detectDocumentFileType(filePath) !== null;
}

export function isIgnoredDirName(name: string): boolean {
  return IGNORED_DIR_NAMES.has(name.toLowerCase());
}

export function shouldIgnoreRelativePath(rootDir: string, targetPath: string): boolean {
  const rel = relative(resolve(rootDir), resolve(targetPath));
  if (!rel || rel.startsWith('..')) return false;
  const segments = rel.split(/[\\/]+/).filter(Boolean);
  return segments.some((seg) => isIgnoredDirName(seg));
}

export function computeBufferHash(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function computeFileHash(filePath: string): string {
  const content = readFileSync(filePath);
  return computeBufferHash(content);
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function readHeadUtf8(filePath: string, maxBytes = 65536): string {
  const fd = openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const bytesRead = readSync(fd, buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export function extractDocumentTitle(filePath: string, fileType: DocumentFileType): string {
  const fallback = basename(filePath, extname(filePath)).trim() || basename(filePath);

  try {
    if (fileType === 'html') {
      const head = readHeadUtf8(filePath);
      const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
      if (titleMatch?.[1]) {
        const cleaned = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim();
        if (cleaned) return cleaned;
      }
      return fallback;
    }

    if (fileType === 'md') {
      let head = readHeadUtf8(filePath).replace(/^\uFEFF/, '');
      // Strip optional YAML frontmatter before searching for H1 heading
      head = head.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
      const h1Match = /^[ \t]*#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(head);
      if (h1Match?.[1]) {
        const cleaned = h1Match[1].replace(/\s+/g, ' ').trim();
        if (cleaned) return cleaned;
      }
      return fallback;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export function walkSupportedFiles(rootDir: string, recursive = true): ScannedFileInfo[] {
  const resolvedRoot = resolve(rootDir);
  const results: ScannedFileInfo[] = [];
  const visitedDirs = new Set<string>();

  const walk = (currentDir: string): void => {
    let realCurrent = currentDir;
    try {
      realCurrent = realpathSync(currentDir);
    } catch {
      return;
    }
    const visitKey = process.platform === 'win32' ? realCurrent.toLowerCase() : realCurrent;
    if (visitedDirs.has(visitKey)) return;
    visitedDirs.add(visitKey);

    let entries;
    try {
      entries = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (!recursive || isIgnoredDirName(entry.name)) {
          continue;
        }
        walk(fullPath);
        continue;
      }

      if (entry.isSymbolicLink()) {
        try {
          const targetStat = statSync(fullPath);
          if (targetStat.isDirectory()) {
            if (recursive && !isIgnoredDirName(entry.name)) {
              walk(fullPath);
            }
            continue;
          }
          if (!targetStat.isFile()) continue;
          const fileType = detectDocumentFileType(fullPath);
          if (!fileType) continue;
          results.push({
            filePath: fullPath,
            relativePath: relative(resolvedRoot, fullPath).split(sep).join('/'),
            fileName: entry.name,
            fileType,
            fileSize: targetStat.size,
            fileMtimeMs: Math.round(targetStat.mtimeMs)
          });
        } catch {
          continue;
        }
        continue;
      }

      if (!entry.isFile()) continue;

      const fileType = detectDocumentFileType(fullPath);
      if (!fileType) continue;

      try {
        const stat = statSync(fullPath);
        results.push({
          filePath: fullPath,
          relativePath: relative(resolvedRoot, fullPath).split(sep).join('/'),
          fileName: entry.name,
          fileType,
          fileSize: stat.size,
          fileMtimeMs: Math.round(stat.mtimeMs)
        });
      } catch {
        continue;
      }
    }
  };

  walk(resolvedRoot);
  results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return results;
}

export function buildLocalDocUrl(docId: string, relPath: string): string {
  const segments = relPath
    .split(/[\\/]+/)
    .filter((seg) => seg.length > 0 && seg !== '.')
    .map((seg) => encodeURIComponent(seg));
  return `local-doc://${encodeURIComponent(docId)}/${segments.join('/')}`;
}
