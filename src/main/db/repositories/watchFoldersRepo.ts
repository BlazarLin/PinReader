import { randomUUID } from 'crypto';
import { resolve } from 'path';
import type { DatabaseSync } from 'node:sqlite';
import type { DocumentCategory, WatchFolder } from '@shared/types';
import { normalizeFsPath } from '../connection';

interface WatchFolderRow {
  id: string;
  dir_path: string;
  normalized_path: string;
  default_category: DocumentCategory;
  default_tag_ids_json: string;
  recursive: number;
  enabled: number;
  last_scan_at: number | null;
  created_at: number;
  updated_at: number;
}

function mapWatchRow(row: WatchFolderRow): WatchFolder {
  let defaultTagIds: string[] = [];
  try {
    const parsed = JSON.parse(row.default_tag_ids_json);
    if (Array.isArray(parsed)) defaultTagIds = parsed;
  } catch {
    defaultTagIds = [];
  }
  return {
    id: row.id,
    dirPath: row.dir_path,
    normalizedPath: row.normalized_path,
    defaultCategory: row.default_category,
    defaultTagIds,
    recursive: Boolean(row.recursive),
    enabled: Boolean(row.enabled),
    lastScanAt: row.last_scan_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class WatchFoldersRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(): WatchFolder[] {
    const rows = this.db
      .prepare('SELECT * FROM watch_folders ORDER BY created_at DESC')
      .all() as unknown as WatchFolderRow[];
    return rows.map(mapWatchRow);
  }

  getById(id: string): WatchFolder | null {
    const row = this.db
      .prepare('SELECT * FROM watch_folders WHERE id = ?')
      .get(id) as unknown as WatchFolderRow | undefined;
    return row ? mapWatchRow(row) : null;
  }

  getByPath(dirPath: string): WatchFolder | null {
    const normalizedPath = normalizeFsPath(dirPath);
    const row = this.db
      .prepare('SELECT * FROM watch_folders WHERE normalized_path = ?')
      .get(normalizedPath) as unknown as WatchFolderRow | undefined;
    return row ? mapWatchRow(row) : null;
  }

  create(input: {
    dirPath: string;
    defaultCategory?: DocumentCategory;
    defaultTagIds?: string[];
    recursive?: boolean;
    enabled?: boolean;
  }): WatchFolder {
    const existing = this.getByPath(input.dirPath);
    if (existing) {
      return existing;
    }
    const id = randomUUID();
    const resolvedDir = resolve(input.dirPath);
    const normalizedPath = normalizeFsPath(resolvedDir);
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO watch_folders (
          id, dir_path, normalized_path, default_category, default_tag_ids_json,
          recursive, enabled, last_scan_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        resolvedDir,
        normalizedPath,
        input.defaultCategory ?? 'uncategorized',
        JSON.stringify(input.defaultTagIds ?? []),
        input.recursive === false ? 0 : 1,
        input.enabled === false ? 0 : 1,
        null,
        now,
        now
      );
    return this.getById(id)!;
  }

  update(input: {
    id: string;
    defaultCategory?: DocumentCategory;
    defaultTagIds?: string[];
    recursive?: boolean;
    enabled?: boolean;
    lastScanAt?: number | null;
  }): WatchFolder | null {
    const existing = this.getById(input.id);
    if (!existing) return null;

    const now = Date.now();
    this.db
      .prepare(
        `UPDATE watch_folders
         SET default_category = ?, default_tag_ids_json = ?, recursive = ?, enabled = ?, last_scan_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.defaultCategory ?? existing.defaultCategory,
        JSON.stringify(input.defaultTagIds ?? existing.defaultTagIds),
        (input.recursive ?? existing.recursive) ? 1 : 0,
        (input.enabled ?? existing.enabled) ? 1 : 0,
        input.lastScanAt !== undefined ? input.lastScanAt : existing.lastScanAt,
        now,
        input.id
      );

    return this.getById(input.id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM watch_folders WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }
}
