import { randomUUID } from 'crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  DocumentCategory,
  DocumentFileType,
  LinkStatus,
  NoteAnchor,
  NotesListAllFilter,
  NoteWithDocument,
  ReadingNote
} from '@shared/types';

interface NoteRow {
  id: string;
  document_id: string;
  title: string;
  content: string;
  anchor_json: string | null;
  created_at: number;
  updated_at: number;
}

interface NoteWithDocumentRow extends NoteRow {
  document_title: string;
  document_file_type: DocumentFileType;
  document_category: DocumentCategory;
  document_link_status: LinkStatus;
  document_file_path: string;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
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

function mapNoteWithDocumentRow(row: NoteWithDocumentRow): NoteWithDocument {
  return {
    ...mapNoteRow(row),
    documentTitle: row.document_title,
    documentFileType: row.document_file_type,
    documentCategory: row.document_category,
    documentLinkStatus: row.document_link_status,
    documentFilePath: row.document_file_path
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

  listAll(filter: NotesListAllFilter = {}): NoteWithDocument[] {
    const conditions: string[] = [];
    const params: SQLInputValue[] = [];

    if (filter.documentId) {
      conditions.push('n.document_id = ?');
      params.push(filter.documentId);
    }

    if (filter.category && filter.category !== 'all') {
      conditions.push('d.category = ?');
      params.push(filter.category);
    }

    const trimmedQuery = filter.query?.trim();
    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery.toLowerCase())}%`;
      conditions.push(
        `(LOWER(n.title) LIKE ? ESCAPE '\\' OR LOWER(n.content) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(n.anchor_json, '')) LIKE ? ESCAPE '\\' OR LOWER(d.title) LIKE ? ESCAPE '\\')`
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `
      SELECT
        n.id,
        n.document_id,
        n.title,
        n.content,
        n.anchor_json,
        n.created_at,
        n.updated_at,
        d.title AS document_title,
        d.file_type AS document_file_type,
        d.category AS document_category,
        d.link_status AS document_link_status,
        d.file_path AS document_file_path
      FROM reading_notes n
      INNER JOIN documents d ON d.id = n.document_id
      ${whereClause}
      ORDER BY n.updated_at DESC, n.created_at DESC
    `;

    const rows = this.db.prepare(sql).all(...params) as unknown as NoteWithDocumentRow[];
    return rows.map(mapNoteWithDocumentRow);
  }

  countAll(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM reading_notes')
      .get() as unknown as { count: number } | undefined;
    return Number(row?.count ?? 0);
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
