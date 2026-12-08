import { protocol } from 'electron';
import { realpathSync, statSync } from 'fs';
import { readFile } from 'fs/promises';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'path';
import type { WorkbenchDatabase } from '../db';

export const LOCAL_DOC_SCHEME = 'local-doc';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.markdown': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

export interface LocalDocResolutionSuccess {
  ok: true;
  status: 200;
  filePath: string;
  mimeType: string;
  fileSize: number;
}

export interface LocalDocResolutionError {
  ok: false;
  status: 400 | 403 | 404;
  error: string;
}

export type LocalDocResolution = LocalDocResolutionSuccess | LocalDocResolutionError;

export function getMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * Builds a canonical local-doc://<docId>/<encodedRelPath> URL.
 */
export function buildLocalDocUrl(docId: string, relPath: string): string {
  const normalizedSegments = relPath
    .split(/[\\/]+/)
    .filter((seg) => seg.length > 0 && seg !== '.')
    .map((seg) => encodeURIComponent(seg));
  const encodedPath = normalizedSegments.join('/');
  return `${LOCAL_DOC_SCHEME}://${encodeURIComponent(docId)}/${encodedPath}`;
}

function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const rel = relative(rootDir, candidatePath);
  if (rel === '') return true;
  if (rel === '..' || rel.startsWith(`..${sep}`) || rel.startsWith('../')) {
    return false;
  }
  return !isAbsolute(rel);
}

/**
 * Parses and validates a local-doc://<docId>/<relPath> URL against the database
 * with strict directory jail / path-traversal checks.
 */
export function resolveLocalDocRequest(
  rawUrl: string,
  db: WorkbenchDatabase
): LocalDocResolution {
  // Parse raw scheme + authority before URL lowercasing, while still supporting URL parsing.
  const schemePrefix = `${LOCAL_DOC_SCHEME}://`;
  if (!rawUrl.toLowerCase().startsWith(schemePrefix)) {
    return { ok: false, status: 400, error: 'Invalid protocol scheme.' };
  }

  const afterScheme = rawUrl.slice(schemePrefix.length);
  const queryOrHashIdx = afterScheme.search(/[?#]/);
  const authorityAndPath = queryOrHashIdx >= 0 ? afterScheme.slice(0, queryOrHashIdx) : afterScheme;
  const firstSlashIdx = authorityAndPath.indexOf('/');

  const rawDocId = firstSlashIdx >= 0 ? authorityAndPath.slice(0, firstSlashIdx) : authorityAndPath;
  const rawRelPath = firstSlashIdx >= 0 ? authorityAndPath.slice(firstSlashIdx + 1) : '';

  let docId: string;
  let decodedRelPath: string;
  try {
    docId = decodeURIComponent(rawDocId).trim();
    decodedRelPath = decodeURIComponent(rawRelPath);
  } catch {
    return { ok: false, status: 400, error: 'Malformed URL encoding.' };
  }

  if (!docId) {
    return { ok: false, status: 404, error: 'Missing document identifier.' };
  }

  const doc =
    db.documents.getById(docId) ??
    (docId !== docId.toLowerCase() ? db.documents.getById(docId.toLowerCase()) : null);
  if (!doc) {
    return { ok: false, status: 404, error: 'Document not found.' };
  }

  // Reject null bytes and absolute/drive-prefixed paths immediately before resolving.
  if (decodedRelPath.includes('\0')) {
    return { ok: false, status: 403, error: 'Invalid null byte in path.' };
  }

  const normalizedSlashes = decodedRelPath.replace(/\\/g, '/');
  if (
    normalizedSlashes.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalizedSlashes)
  ) {
    return { ok: false, status: 403, error: 'Absolute paths are forbidden.' };
  }

  // Default empty relative path to the document's own file name.
  const effectiveRelPath =
    normalizedSlashes.trim() === '' ? basename(doc.filePath) : normalizedSlashes;

  const rootDir = resolve(doc.dirPath);
  const resolvedTarget = resolve(rootDir, effectiveRelPath);

  if (!isPathInsideRoot(rootDir, resolvedTarget)) {
    return { ok: false, status: 403, error: 'Path traversal outside document directory is forbidden.' };
  }

  let stat;
  try {
    stat = statSync(resolvedTarget);
  } catch {
    return { ok: false, status: 404, error: 'Requested file does not exist.' };
  }

  if (!stat.isFile()) {
    return { ok: false, status: 404, error: 'Requested resource is not a file.' };
  }

  // Re-verify after resolving symlinks so symlinks cannot escape the document directory.
  try {
    const realRoot = realpathSync(rootDir);
    const realTarget = realpathSync(resolvedTarget);
    if (!isPathInsideRoot(realRoot, realTarget)) {
      return { ok: false, status: 403, error: 'Symlink target outside document directory is forbidden.' };
    }
  } catch {
    return { ok: false, status: 404, error: 'Requested file cannot be accessed.' };
  }

  return {
    ok: true,
    status: 200,
    filePath: resolvedTarget,
    mimeType: getMimeType(resolvedTarget),
    fileSize: stat.size
  };
}

/**
 * Registers the privileged scheme metadata synchronously before app.whenReady().
 */
export function registerDocSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: LOCAL_DOC_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

/**
 * Registers the read-only local-doc:// protocol handler after app.whenReady().
 */
export function registerDocProtocol(db: WorkbenchDatabase): void {
  protocol.handle(LOCAL_DOC_SCHEME, async (request) => {
    const resolution = resolveLocalDocRequest(request.url, db);
    if (!resolution.ok) {
      return new Response(resolution.error, {
        status: resolution.status,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8'
        }
      });
    }

    try {
      const data = await readFile(resolution.filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (match) {
          const total = data.byteLength;
          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;

          if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && start < total) {
            const chunk = data.subarray(start, end + 1);
            return new Response(new Uint8Array(chunk), {
              status: 206,
              headers: {
                'Content-Type': resolution.mimeType,
                'Content-Length': String(chunk.byteLength),
                'Content-Range': `bytes ${start}-${end}/${total}`,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-store'
              }
            });
          }
        }
      }

      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': resolution.mimeType,
          'Content-Length': String(data.byteLength),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      });
    } catch {
      return new Response('Failed to read requested file.', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8'
        }
      });
    }
  });
}
