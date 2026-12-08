import { randomUUID } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DocumentCategory,
  DocumentFileType,
  DocumentLink,
  DocumentLinkRelation,
  DocumentStatus,
  LinkStatus
} from '@shared/types';

interface HydratedLinkRow {
  id: string;
  source_doc_id: string;
  target_doc_id: string;
  relation: DocumentLinkRelation;
  note: string;
  created_at: number;
  s_title: string;
  s_file_type: DocumentFileType;
  s_category: DocumentCategory;
  s_status: DocumentStatus;
  s_link_status: LinkStatus;
  t_title: string;
  t_file_type: DocumentFileType;
  t_category: DocumentCategory;
  t_status: DocumentStatus;
  t_link_status: LinkStatus;
}

function mapHydratedRow(row: HydratedLinkRow): DocumentLink {
  return {
    id: row.id,
    sourceDocId: row.source_doc_id,
    targetDocId: row.target_doc_id,
    relation: row.relation,
    note: row.note,
    createdAt: row.created_at,
    sourceDoc: {
      id: row.source_doc_id,
      title: row.s_title,
      fileType: row.s_file_type,
      category: row.s_category,
      status: row.s_status,
      linkStatus: row.s_link_status
    },
    targetDoc: {
      id: row.target_doc_id,
      title: row.t_title,
      fileType: row.t_file_type,
      category: row.t_category,
      status: row.t_status,
      linkStatus: row.t_link_status
    }
  };
}

const HYDRATED_SELECT = `
  SELECT l.id, l.source_doc_id, l.target_doc_id, l.relation, l.note, l.created_at,
         s.title AS s_title, s.file_type AS s_file_type, s.category AS s_category,
         s.status AS s_status, s.link_status AS s_link_status,
         t.title AS t_title, t.file_type AS t_file_type, t.category AS t_category,
         t.status AS t_status, t.link_status AS t_link_status
  FROM document_links l
  JOIN documents s ON s.id = l.source_doc_id
  JOIN documents t ON t.id = l.target_doc_id
`;

export class DocumentLinksRepository {
  constructor(private readonly db: DatabaseSync) {}

  listForDocument(documentId: string): DocumentLink[] {
    const rows = this.db
      .prepare(
        `${HYDRATED_SELECT}
         WHERE l.source_doc_id = ? OR l.target_doc_id = ?
         ORDER BY l.created_at DESC`
      )
      .all(documentId, documentId) as unknown as HydratedLinkRow[];
    return rows.map(mapHydratedRow);
  }

  getById(id: string): DocumentLink | null {
    const row = this.db
      .prepare(`${HYDRATED_SELECT} WHERE l.id = ?`)
      .get(id) as unknown as HydratedLinkRow | undefined;
    return row ? mapHydratedRow(row) : null;
  }

  create(input: {
    sourceDocId: string;
    targetDocId: string;
    relation: DocumentLinkRelation;
    note?: string;
  }): DocumentLink {
    if (input.sourceDocId === input.targetDocId) {
      throw new Error('Cannot link a document to itself');
    }

    const existing = this.db
      .prepare(
        'SELECT id FROM document_links WHERE source_doc_id = ? AND target_doc_id = ? AND relation = ?'
      )
      .get(input.sourceDocId, input.targetDocId, input.relation) as unknown as
      | { id: string }
      | undefined;

    if (existing) {
      return this.getById(existing.id)!;
    }

    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO document_links (id, source_doc_id, target_doc_id, relation, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.sourceDocId, input.targetDocId, input.relation, input.note ?? '', now);

    return this.getById(id)!;
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM document_links WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }
}
