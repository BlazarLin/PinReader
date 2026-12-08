import { randomUUID } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Tag } from '@shared/types';
import { runInTransaction } from '../connection';

interface TagRow {
  id: string;
  name: string;
  color: string;
  created_at: number;
  document_count?: number;
}

function mapTagRow(row: TagRow): Tag {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    ...(row.document_count !== undefined ? { documentCount: row.document_count } : {})
  };
}

export class TagsRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(): Tag[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, t.created_at, COUNT(dt.document_id) AS document_count
         FROM tags t
         LEFT JOIN document_tags dt ON dt.tag_id = t.id
         GROUP BY t.id
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all() as unknown as TagRow[];
    return rows.map(mapTagRow);
  }

  getById(id: string): Tag | null {
    const row = this.db
      .prepare('SELECT id, name, color, created_at FROM tags WHERE id = ?')
      .get(id) as unknown as TagRow | undefined;
    return row ? mapTagRow(row) : null;
  }

  getByName(name: string): Tag | null {
    const row = this.db
      .prepare('SELECT id, name, color, created_at FROM tags WHERE name = ? COLLATE NOCASE')
      .get(name.trim()) as unknown as TagRow | undefined;
    return row ? mapTagRow(row) : null;
  }

  create(name: string, color = '#3b82f6'): Tag {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Tag name cannot be empty');
    }
    const existing = this.getByName(trimmed);
    if (existing) {
      return existing;
    }
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)')
      .run(id, trimmed, color, now);
    return { id, name: trimmed, color, createdAt: now, documentCount: 0 };
  }

  update(id: string, patch: { name?: string; color?: string }): Tag | null {
    const current = this.getById(id);
    if (!current) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!nextName) {
      throw new Error('Tag name cannot be empty');
    }
    const nextColor = patch.color ?? current.color;

    this.db
      .prepare('UPDATE tags SET name = ?, color = ? WHERE id = ?')
      .run(nextName, nextColor, id);
    return this.getById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  getTagsForDocuments(documentIds: string[]): Map<string, Tag[]> {
    const map = new Map<string, Tag[]>();
    if (documentIds.length === 0) return map;

    const placeholders = documentIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT dt.document_id, t.id, t.name, t.color, t.created_at
         FROM document_tags dt
         JOIN tags t ON t.id = dt.tag_id
         WHERE dt.document_id IN (${placeholders})
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all(...documentIds) as unknown as Array<TagRow & { document_id: string }>;

    for (const row of rows) {
      const list = map.get(row.document_id) ?? [];
      list.push(mapTagRow(row));
      map.set(row.document_id, list);
    }
    return map;
  }

  setTagsForDocument(documentId: string, tagIds: string[]): void {
    const uniqueTagIds = Array.from(new Set(tagIds.filter(Boolean)));
    runInTransaction(this.db, () => {
      this.db.prepare('DELETE FROM document_tags WHERE document_id = ?').run(documentId);
      const insertStmt = this.db.prepare(
        'INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)'
      );
      for (const tagId of uniqueTagIds) {
        insertStmt.run(documentId, tagId);
      }
    });
  }
}
