import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  DocumentCategory,
  DocumentFileType,
  DocumentStatus,
  SearchHit,
  SearchQuery
} from '@shared/types';
import { runInTransaction } from '../connection';

export interface FtsIndexEntry {
  documentId: string;
  title: string;
  filePath: string;
  tagsText: string;
  notesText: string;
  content: string;
}

interface SearchRow {
  document_id: string;
  title: string;
  file_path: string;
  file_type: DocumentFileType;
  category: DocumentCategory;
  status: DocumentStatus;
  tags_text: string;
  notes_text: string;
  content: string;
  snippet_text?: string;
  rank: number;
}

function detectMatchedFields(
  row: Pick<SearchRow, 'title' | 'file_path' | 'tags_text' | 'notes_text' | 'content'>,
  terms: string[]
): Array<'title' | 'path' | 'tags' | 'notes' | 'content'> {
  const matched: Array<'title' | 'path' | 'tags' | 'notes' | 'content'> = [];
  const lowerTerms = terms.map((t) => t.toLowerCase());
  const checks: Array<['title' | 'path' | 'tags' | 'notes' | 'content', string]> = [
    ['title', row.title.toLowerCase()],
    ['path', row.file_path.toLowerCase()],
    ['tags', row.tags_text.toLowerCase()],
    ['notes', row.notes_text.toLowerCase()],
    ['content', row.content.toLowerCase()]
  ];
  for (const [field, haystack] of checks) {
    if (lowerTerms.some((term) => haystack.includes(term))) {
      matched.push(field);
    }
  }
  return matched;
}

function buildFallbackSnippet(row: SearchRow, terms: string[]): string {
  const sources = [row.content, row.notes_text, row.title, row.file_path];
  const lowerTerms = terms.map((t) => t.toLowerCase());

  for (const source of sources) {
    if (!source) continue;
    const lower = source.toLowerCase();
    for (const term of lowerTerms) {
      const idx = lower.indexOf(term);
      if (idx >= 0) {
        const start = Math.max(0, idx - 32);
        const end = Math.min(source.length, idx + term.length + 64);
        const prefix = start > 0 ? '...' : '';
        const suffix = end < source.length ? '...' : '';
        const slice = source.slice(start, end).replace(/\s+/g, ' ');
        return `${prefix}${slice}${suffix}`;
      }
    }
  }
  return row.title;
}

function buildFilterSql(
  query: SearchQuery,
  params: SQLInputValue[]
): string[] {
  const clauses: string[] = [];
  if (query.category && query.category !== 'all') {
    clauses.push('d.category = ?');
    params.push(query.category);
  }
  if (query.status && query.status !== 'all') {
    clauses.push('d.status = ?');
    params.push(query.status);
  }
  if (query.fileType && query.fileType !== 'all') {
    clauses.push('d.file_type = ?');
    params.push(query.fileType);
  }
  if (query.tagIds && query.tagIds.length > 0) {
    const placeholders = query.tagIds.map(() => '?').join(', ');
    clauses.push(
      `d.id IN (
        SELECT document_id FROM document_tags
        WHERE tag_id IN (${placeholders})
        GROUP BY document_id
        HAVING COUNT(DISTINCT tag_id) = ?
      )`
    );
    params.push(...query.tagIds, query.tagIds.length);
  }
  return clauses;
}

export class SearchRepository {
  constructor(private readonly db: DatabaseSync) {}

  upsertIndex(entry: FtsIndexEntry): void {
    runInTransaction(this.db, () => {
      this.db
        .prepare('DELETE FROM documents_fts WHERE document_id = ?')
        .run(entry.documentId);
      this.db
        .prepare(
          `INSERT INTO documents_fts (document_id, title, file_path, tags_text, notes_text, content)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          entry.documentId,
          entry.title,
          entry.filePath,
          entry.tagsText,
          entry.notesText,
          entry.content
        );
    });
  }

  deleteIndex(documentId: string): void {
    this.db.prepare('DELETE FROM documents_fts WHERE document_id = ?').run(documentId);
  }

  clearIndex(): void {
    this.db.exec('DELETE FROM documents_fts');
  }

  search(query: SearchQuery): SearchHit[] {
    const raw = query.query.trim();
    if (!raw) return [];

    const terms = raw.split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const limit = Math.max(1, Math.min(query.limit ?? 50, 200));
    const canUseTrigramFts = terms.every((t) => Array.from(t).length >= 3);

    if (canUseTrigramFts) {
      const ftsMatch = terms
        .map((term) => `"${term.replace(/"/g, '""')}"`)
        .join(' ');
      const params: SQLInputValue[] = [ftsMatch];
      const filterClauses = buildFilterSql(query, params);
      const extraWhere = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';
      params.push(limit);

      const rows = this.db
        .prepare(
          `SELECT
             f.document_id,
             d.title,
             d.file_path,
             d.file_type,
             d.category,
             d.status,
             f.tags_text,
             f.notes_text,
             f.content,
             COALESCE(
               NULLIF(snippet(documents_fts, 5, '<mark>', '</mark>', '...', 18), ''),
               NULLIF(snippet(documents_fts, 4, '<mark>', '</mark>', '...', 18), ''),
               snippet(documents_fts, 1, '<mark>', '</mark>', '...', 12)
             ) AS snippet_text,
             bm25(documents_fts, 0.0, 5.0, 2.0, 3.0, 2.5, 1.0) AS rank
           FROM documents_fts f
           JOIN documents d ON d.id = f.document_id
           WHERE documents_fts MATCH ?
           ${extraWhere}
           ORDER BY rank ASC
           LIMIT ?`
        )
        .all(...params) as unknown as SearchRow[];

      return rows.map((row) => ({
        documentId: row.document_id,
        title: row.title,
        filePath: row.file_path,
        fileType: row.file_type,
        category: row.category,
        status: row.status,
        snippet: row.snippet_text || buildFallbackSnippet(row, terms),
        matchedIn: detectMatchedFields(row, terms),
        rank: row.rank
      }));
    }

    // Fallback for 1-2 character terms where SQLite FTS5 trigram tokenizer cannot match
    const params: SQLInputValue[] = [];
    const termClauses: string[] = [];
    for (const term of terms) {
      const likePattern = `%${term}%`;
      termClauses.push(
        '(f.title LIKE ? OR f.file_path LIKE ? OR f.tags_text LIKE ? OR f.notes_text LIKE ? OR f.content LIKE ?)'
      );
      params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
    }

    const filterClauses = buildFilterSql(query, params);
    const whereClauses = [...termClauses, ...filterClauses];
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT
           f.document_id,
           d.title,
           d.file_path,
           d.file_type,
           d.category,
           d.status,
           f.tags_text,
           f.notes_text,
           f.content,
           0 AS rank
         FROM documents_fts f
         JOIN documents d ON d.id = f.document_id
         WHERE ${whereClauses.join(' AND ')}
         ORDER BY d.updated_at DESC
         LIMIT ?`
      )
      .all(...params) as unknown as SearchRow[];

    return rows.map((row) => {
      const matchedIn = detectMatchedFields(row, terms);
      const score =
        (matchedIn.includes('title') ? -5 : 0) +
        (matchedIn.includes('tags') ? -3 : 0) +
        (matchedIn.includes('notes') ? -2 : 0) +
        (matchedIn.includes('content') ? -1 : 0);
      return {
        documentId: row.document_id,
        title: row.title,
        filePath: row.file_path,
        fileType: row.file_type,
        category: row.category,
        status: row.status,
        snippet: buildFallbackSnippet(row, terms),
        matchedIn,
        rank: score
      };
    });
  }
}
