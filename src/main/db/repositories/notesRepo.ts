import { randomUUID } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { NoteAnchor, ReadingNote } from '@shared/types';

interface NoteRow {
  id: string;
  document_id: string;
  title: string;
  content: string;
  anchor_json: string | null;
  created_at: number;
  updated_at: number;
}

function parseAnchor(raw: string | null): NoteAnchor | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as NoteAnchor;
  } catch {
    return null;
  }
}

function mapNoteRow(row: NoteRow): ReadingNote {
  return {
    id: row.id,
    documentId: row.document_id,
    title: row.title,
    content: row.content,
    anchorJson: row.anchor_json,
    anchor: parseAnchor(row.anchor_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class NotesRepository {
  constructor(private readonly db: DatabaseSync) {}

  listByDocument(documentId: string): ReadingNote[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM reading_notes WHERE document_id = ? ORDER BY created_at DESC'
      )
      .all(documentId) as unknown as NoteRow[];
    return rows.map(mapNoteRow);
  }

  getById(id: string): ReadingNote | null {
    const row = this.db
      .prepare('SELECT * FROM reading_notes WHERE id = ?')
      .get(id) as unknown as NoteRow | undefined;
    return row ? mapNoteRow(row) : null;
  }

  create(input: {
    documentId: string;
    title?: string;
    content: string;
    anchor?: NoteAnchor | null;
  }): ReadingNote {
    const id = randomUUID();
    const now = Date.now();
    const anchorJson = input.anchor ? JSON.stringify(input.anchor) : null;
    this.db
      .prepare(
        `INSERT INTO reading_notes (id, document_id, title, content, anchor_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.documentId, input.title ?? '', input.content, anchorJson, now, now);
    return this.getById(id)!;
  }

  update(input: {
    id: string;
    title?: string;
    content?: string;
    anchor?: NoteAnchor | null;
  }): ReadingNote | null {
    const existing = this.getById(input.id);
    if (!existing) return null;

    const now = Date.now();
    const nextTitle = input.title !== undefined ? input.title : existing.title;
    const nextContent = input.content !== undefined ? input.content : existing.content;
    const nextAnchorJson =
      input.anchor === undefined
        ? existing.anchorJson
        : input.anchor === null
          ? null
          : JSON.stringify(input.anchor);

    this.db
      .prepare(
        `UPDATE reading_notes
         SET title = ?, content = ?, anchor_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextTitle, nextContent, nextAnchorJson, now, input.id);
    return this.getById(input.id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM reading_notes WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  getCombinedNotesText(documentId: string): string {
    const rows = this.db
      .prepare('SELECT title, content FROM reading_notes WHERE document_id = ?')
      .all(documentId) as unknown as Array<{ title: string; content: string }>;
    return rows
      .map((r) => [r.title, r.content].filter(Boolean).join('\n'))
      .join('\n\n');
  }
}
