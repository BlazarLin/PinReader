import { randomUUID } from 'crypto';
import { dirname, resolve } from 'path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  DirectorySummary,
  DocumentCategory,
  DocumentCreateInput,
  DocumentFileType,
  DocumentListFilter,
  DocumentRecord,
  DocumentStatus,
  DocumentUpdateInput,
  LinkStatus,
  ProgressType,
  ReadingProgress,
  StorageMode,
  Tag
} from '@shared/types';
import { normalizeFsPath, runInTransaction } from '../connection';
import type { TagsRepository } from './tagsRepo';

interface DocumentRow {
  id: string;
  title: string;
  file_path: string;
  normalized_path: string;
  dir_path: string;
  storage_mode: StorageMode;
  original_path: string | null;
  file_type: DocumentFileType;
  category: DocumentCategory;
  status: DocumentStatus;
  progress_type: ProgressType;
  progress_json: string;
  link_status: LinkStatus;
  summary: string;
  file_size: number;
  file_mtime_ms: number;
  content_hash: string;
  added_at: number;
  last_opened_at: number | null;
  completed_at: number | null;
  updated_at: number;
}

function defaultProgressType(fileType: DocumentFileType): ProgressType {
  if (fileType === 'pdf') return 'pdf_page';
  if (fileType === 'txt') return 'line_number';
  return 'scroll_percent';
}

function parseProgress(raw: string): ReadingProgress {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ReadingProgress) : {};
  } catch {
    return {};
  }
}

function mapDocumentRow(row: DocumentRow, tags: Tag[] = []): DocumentRecord {
  return {
    id: row.id,
    title: row.title,
    filePath: row.file_path,
    normalizedPath: row.normalized_path,
    dirPath: row.dir_path,
    storageMode: row.storage_mode,
    originalPath: row.original_path,
    fileType: row.file_type,
    category: row.category,
    status: row.status,
    progressType: row.progress_type,
    progress: parseProgress(row.progress_json),
    linkStatus: row.link_status,
    summary: row.summary,
    tags,
    fileSize: row.file_size,
    fileMtimeMs: row.file_mtime_ms,
    contentHash: row.content_hash,
    addedAt: row.added_at,
    lastOpenedAt: row.last_opened_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at
  };
}

export class DocumentsRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly tagsRepo: TagsRepository
  ) {}

  private hydrateRows(rows: DocumentRow[]): DocumentRecord[] {
    if (rows.length === 0) return [];
    const tagMap = this.tagsRepo.getTagsForDocuments(rows.map((r) => r.id));
    return rows.map((row) => mapDocumentRow(row, tagMap.get(row.id) ?? []));
  }

  create(input: DocumentCreateInput): DocumentRecord {
    const id = input.id ?? randomUUID();
    const resolvedPath = resolve(input.filePath);
    const normalizedPath = normalizeFsPath(resolvedPath);
    const dirPath = input.dirPath ? resolve(input.dirPath) : dirname(resolvedPath);
    const now = Date.now();
    const status: DocumentStatus = input.status ?? 'unread';
    const progressType = input.progressType ?? defaultProgressType(input.fileType);
    const progressJson = JSON.stringify(input.progress ?? {});

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO documents (
            id, title, file_path, normalized_path, dir_path,
            storage_mode, original_path, file_type, category, status,
            progress_type, progress_json, link_status, summary,
            file_size, file_mtime_ms, content_hash,
            added_at, last_opened_at, completed_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.title,
          resolvedPath,
          normalizedPath,
          dirPath,
          input.storageMode ?? 'linked',
          input.originalPath ?? null,
          input.fileType,
          input.category ?? 'uncategorized',
          status,
          progressType,
          progressJson,
          input.linkStatus ?? 'ok',
          input.summary ?? '',
          input.fileSize ?? 0,
          input.fileMtimeMs ?? 0,
          input.contentHash ?? '',
          now,
          null,
          status === 'done' ? now : null,
          now
        );

      if (input.tagIds && input.tagIds.length > 0) {
        this.tagsRepo.setTagsForDocument(id, input.tagIds);
      }
    });

    return this.getById(id)!;
  }

  getById(id: string): DocumentRecord | null {
    const row = this.db
      .prepare('SELECT * FROM documents WHERE id = ?')
      .get(id) as unknown as DocumentRow | undefined;
    if (!row) return null;
    return this.hydrateRows([row])[0];
  }

  getByPath(filePath: string): DocumentRecord | null {
    const normalizedPath = normalizeFsPath(filePath);
    const row = this.db
      .prepare('SELECT * FROM documents WHERE normalized_path = ?')
      .get(normalizedPath) as unknown as DocumentRow | undefined;
    if (!row) return null;
    return this.hydrateRows([row])[0];
  }

  list(filter: DocumentListFilter = {}): DocumentRecord[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];

    if (filter.status && filter.status !== 'all') {
      clauses.push('d.status = ?');
      params.push(filter.status);
    }
    if (filter.category && filter.category !== 'all') {
      clauses.push('d.category = ?');
      params.push(filter.category);
    }
    if (filter.fileType && filter.fileType !== 'all') {
      clauses.push('d.file_type = ?');
      params.push(filter.fileType);
    }
    if (filter.linkStatus && filter.linkStatus !== 'all') {
      clauses.push('d.link_status = ?');
      params.push(filter.linkStatus);
    }
    if (filter.dirPath) {
      clauses.push('LOWER(d.dir_path) = LOWER(?)');
      params.push(resolve(filter.dirPath));
    }
    if (filter.search && filter.search.trim()) {
      const pattern = `%${filter.search.trim()}%`;
      clauses.push('(d.title LIKE ? OR d.file_path LIKE ? OR d.summary LIKE ?)');
      params.push(pattern, pattern, pattern);
    }
    if (filter.tagIds && filter.tagIds.length > 0) {
      const placeholders = filter.tagIds.map(() => '?').join(', ');
      clauses.push(
        `d.id IN (
          SELECT document_id FROM document_tags
          WHERE tag_id IN (${placeholders})
          GROUP BY document_id
          HAVING COUNT(DISTINCT tag_id) = ?
        )`
      );
      params.push(...filter.tagIds, filter.tagIds.length);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const sortDir = filter.sortOrder === 'asc' ? 'ASC' : 'DESC';
    let orderBySql: string;
    switch (filter.sortBy) {
      case 'title':
        orderBySql = `d.title COLLATE NOCASE ${sortDir}`;
        break;
      case 'addedAt':
        orderBySql = `d.added_at ${sortDir}`;
        break;
      case 'updatedAt':
        orderBySql = `d.updated_at ${sortDir}`;
        break;
      case 'lastOpenedAt':
      default:
        orderBySql = `COALESCE(d.last_opened_at, d.added_at) ${sortDir}, d.added_at DESC`;
        break;
    }

    const rows = this.db
      .prepare(`SELECT d.* FROM documents d ${whereSql} ORDER BY ${orderBySql}`)
      .all(...params) as unknown as DocumentRow[];

    return this.hydrateRows(rows);
  }

  update(id: string, patch: DocumentUpdateInput): DocumentRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const sets: string[] = [];
    const params: SQLInputValue[] = [];
    const now = Date.now();

    if (patch.title !== undefined) {
      sets.push('title = ?');
      params.push(patch.title);
    }
    if (patch.filePath !== undefined) {
      const resolvedPath = resolve(patch.filePath);
      sets.push('file_path = ?', 'normalized_path = ?', 'dir_path = ?');
      params.push(
        resolvedPath,
        normalizeFsPath(resolvedPath),
        patch.dirPath ? resolve(patch.dirPath) : dirname(resolvedPath)
      );
    } else if (patch.dirPath !== undefined) {
      sets.push('dir_path = ?');
      params.push(resolve(patch.dirPath));
    }
    if (patch.storageMode !== undefined) {
      sets.push('storage_mode = ?');
      params.push(patch.storageMode);
    }
    if (patch.originalPath !== undefined) {
      sets.push('original_path = ?');
      params.push(patch.originalPath);
    }
    if (patch.category !== undefined) {
      sets.push('category = ?');
      params.push(patch.category);
    }
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
      if (patch.completedAt === undefined) {
        if (patch.status === 'done') {
          sets.push('completed_at = ?');
          params.push(now);
        } else if (patch.status === 'unread' || patch.status === 'reading') {
          sets.push('completed_at = ?');
          params.push(null);
        }
      }
    }
    if (patch.progressType !== undefined) {
      sets.push('progress_type = ?');
      params.push(patch.progressType);
    }
    if (patch.progress !== undefined) {
      sets.push('progress_json = ?');
      params.push(JSON.stringify(patch.progress));
    }
    if (patch.linkStatus !== undefined) {
      sets.push('link_status = ?');
      params.push(patch.linkStatus);
    }
    if (patch.summary !== undefined) {
      sets.push('summary = ?');
      params.push(patch.summary);
    }
    if (patch.fileSize !== undefined) {
      sets.push('file_size = ?');
      params.push(patch.fileSize);
    }
    if (patch.fileMtimeMs !== undefined) {
      sets.push('file_mtime_ms = ?');
      params.push(patch.fileMtimeMs);
    }
    if (patch.contentHash !== undefined) {
      sets.push('content_hash = ?');
      params.push(patch.contentHash);
    }
    if (patch.lastOpenedAt !== undefined) {
      sets.push('last_opened_at = ?');
      params.push(patch.lastOpenedAt);
    }
    if (patch.completedAt !== undefined) {
      sets.push('completed_at = ?');
      params.push(patch.completedAt);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(now, id);

    this.db.prepare(`UPDATE documents SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getById(id);
  }

  updateStatus(id: string, status: DocumentStatus): DocumentRecord | null {
    return this.update(id, { status });
  }

  updateCategoryBatch(ids: string[], category: DocumentCategory): DocumentRecord[] {
    if (ids.length === 0) return [];
    const now = Date.now();
    runInTransaction(this.db, () => {
      const stmt = this.db.prepare(
        'UPDATE documents SET category = ?, updated_at = ? WHERE id = ?'
      );
      for (const id of ids) {
        stmt.run(category, now, id);
      }
    });
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT * FROM documents WHERE id IN (${placeholders})`)
      .all(...ids) as unknown as DocumentRow[];
    return this.hydrateRows(rows);
  }

  updateProgress(
    documentId: string,
    progressType: ProgressType,
    progress: ReadingProgress,
    autoMarkReading = true
  ): DocumentRecord | null {
    const existing = this.getById(documentId);
    if (!existing) return null;

    const now = Date.now();
    const nextStatus =
      autoMarkReading && existing.status === 'unread' ? 'reading' : existing.status;

    this.db
      .prepare(
        `UPDATE documents
         SET progress_type = ?, progress_json = ?, status = ?, last_opened_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(progressType, JSON.stringify(progress), nextStatus, now, now, documentId);

    return this.getById(documentId);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  deleteBatch(ids: string[]): number {
    if (ids.length === 0) return 0;
    let total = 0;
    runInTransaction(this.db, () => {
      const stmt = this.db.prepare('DELETE FROM documents WHERE id = ?');
      for (const id of ids) {
        total += Number(stmt.run(id).changes);
      }
    });
    return total;
  }

  listDirectories(): DirectorySummary[] {
    const rows = this.db
      .prepare(
        `SELECT dir_path,
                COUNT(*) AS count,
                SUM(CASE WHEN status = 'unread' THEN 1 ELSE 0 END) AS unread_count
         FROM documents
         GROUP BY dir_path
         ORDER BY count DESC, dir_path ASC`
      )
      .all() as unknown as Array<{ dir_path: string; count: number; unread_count: number }>;

    return rows.map((r) => ({
      dirPath: r.dir_path,
      count: r.count,
      unreadCount: r.unread_count ?? 0
    }));
  }
}
