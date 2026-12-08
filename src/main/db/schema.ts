import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from './connection';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_workbench_schema_and_fts5',
    sql: `
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_path TEXT NOT NULL,
        normalized_path TEXT NOT NULL UNIQUE,
        dir_path TEXT NOT NULL,
        storage_mode TEXT NOT NULL DEFAULT 'linked',
        original_path TEXT,
        file_type TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'uncategorized',
        status TEXT NOT NULL DEFAULT 'unread',
        progress_type TEXT NOT NULL DEFAULT 'scroll_percent',
        progress_json TEXT NOT NULL DEFAULT '{}',
        link_status TEXT NOT NULL DEFAULT 'ok',
        summary TEXT NOT NULL DEFAULT '',
        file_size INTEGER NOT NULL DEFAULT 0,
        file_mtime_ms INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL DEFAULT '',
        added_at INTEGER NOT NULL,
        last_opened_at INTEGER,
        completed_at INTEGER,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
      CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
      CREATE INDEX IF NOT EXISTS idx_documents_file_type ON documents(file_type);
      CREATE INDEX IF NOT EXISTS idx_documents_link_status ON documents(link_status);
      CREATE INDEX IF NOT EXISTS idx_documents_dir_path ON documents(dir_path);
      CREATE INDEX IF NOT EXISTS idx_documents_last_opened ON documents(last_opened_at DESC);

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS document_tags (
        document_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (document_id, tag_id),
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_document_tags_tag_id ON document_tags(tag_id);

      CREATE TABLE IF NOT EXISTS reading_notes (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        anchor_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_reading_notes_doc ON reading_notes(document_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS watch_folders (
        id TEXT PRIMARY KEY,
        dir_path TEXT NOT NULL,
        normalized_path TEXT NOT NULL UNIQUE,
        default_category TEXT NOT NULL DEFAULT 'uncategorized',
        default_tag_ids_json TEXT NOT NULL DEFAULT '[]',
        recursive INTEGER NOT NULL DEFAULT 1,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_scan_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS document_links (
        id TEXT PRIMARY KEY,
        source_doc_id TEXT NOT NULL,
        target_doc_id TEXT NOT NULL,
        relation TEXT NOT NULL DEFAULT 'related',
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        CHECK (source_doc_id <> target_doc_id),
        UNIQUE (source_doc_id, target_doc_id, relation),
        FOREIGN KEY (source_doc_id) REFERENCES documents(id) ON DELETE CASCADE,
        FOREIGN KEY (target_doc_id) REFERENCES documents(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_document_links_source ON document_links(source_doc_id);
      CREATE INDEX IF NOT EXISTS idx_document_links_target ON document_links(target_doc_id);

      CREATE TABLE IF NOT EXISTS document_snapshots (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        content_hash TEXT NOT NULL DEFAULT '',
        file_size INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_document_snapshots_doc ON document_snapshots(document_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        document_id UNINDEXED,
        title,
        file_path,
        tags_text,
        notes_text,
        content,
        tokenize='trigram'
      );

      CREATE TRIGGER IF NOT EXISTS trg_documents_after_delete_fts
      AFTER DELETE ON documents
      BEGIN
        DELETE FROM documents_fts WHERE document_id = OLD.id;
      END;
    `
  }
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    runInTransaction(db, () => {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(migration.version, migration.name, Date.now());
    });
  }
}
