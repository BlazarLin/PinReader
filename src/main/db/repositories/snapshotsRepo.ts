import { randomUUID } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DocumentSnapshot } from '@shared/types';

interface SnapshotRow {
  id: string;
  document_id: string;
  label: string;
  content: string;
  content_hash: string;
  file_size: number;
  created_at: number;
}

function mapSnapshotRow(row: SnapshotRow): DocumentSnapshot {
  return {
    id: row.id,
    documentId: row.document_id,
    label: row.label,
    content: row.content,
    contentHash: row.content_hash,
    fileSize: row.file_size,
    createdAt: row.created_at
  };
}

export class SnapshotsRepository {
  constructor(private readonly db: DatabaseSync) {}

  listByDocument(documentId: string): DocumentSnapshot[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM document_snapshots WHERE document_id = ? ORDER BY created_at DESC'
      )
      .all(documentId) as unknown as SnapshotRow[];
    return rows.map(mapSnapshotRow);
  }

  getById(id: string): DocumentSnapshot | null {
    const row = this.db
      .prepare('SELECT * FROM document_snapshots WHERE id = ?')
      .get(id) as unknown as SnapshotRow | undefined;
    return row ? mapSnapshotRow(row) : null;
  }

  create(input: {
    documentId: string;
    label?: string;
    content: string;
    contentHash?: string;
    fileSize?: number;
  }): DocumentSnapshot {
    const id = randomUUID();
    const now = Date.now();
    const label = input.label?.trim() || new Date(now).toISOString();
    const fileSize = input.fileSize ?? Buffer.byteLength(input.content, 'utf8');

    this.db
      .prepare(
        `INSERT INTO document_snapshots (id, document_id, label, content, content_hash, file_size, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.documentId, label, input.content, input.contentHash ?? '', fileSize, now);

    return this.getById(id)!;
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM document_snapshots WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }
}
