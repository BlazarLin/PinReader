import type { DatabaseSync } from 'node:sqlite';
import { openSqliteDatabase, runInTransaction } from './connection';
import { runMigrations } from './schema';
import { DocumentsRepository } from './repositories/documentsRepo';
import { TagsRepository } from './repositories/tagsRepo';
import { NotesRepository } from './repositories/notesRepo';
import { WatchFoldersRepository } from './repositories/watchFoldersRepo';
import { DocumentLinksRepository } from './repositories/linksRepo';
import { SnapshotsRepository } from './repositories/snapshotsRepo';
import { SettingsRepository } from './repositories/settingsRepo';
import { SearchRepository } from './repositories/searchRepo';

export class WorkbenchDatabase {
  public readonly raw: DatabaseSync;
  public readonly tags: TagsRepository;
  public readonly documents: DocumentsRepository;
  public readonly notes: NotesRepository;
  public readonly watchFolders: WatchFoldersRepository;
  public readonly links: DocumentLinksRepository;
  public readonly snapshots: SnapshotsRepository;
  public readonly settings: SettingsRepository;
  public readonly search: SearchRepository;

  constructor(dbPath: string) {
    this.raw = openSqliteDatabase(dbPath);
    runMigrations(this.raw);

    this.tags = new TagsRepository(this.raw);
    this.documents = new DocumentsRepository(this.raw, this.tags);
    this.notes = new NotesRepository(this.raw);
    this.watchFolders = new WatchFoldersRepository(this.raw);
    this.links = new DocumentLinksRepository(this.raw);
    this.snapshots = new SnapshotsRepository(this.raw);
    this.settings = new SettingsRepository(this.raw);
    this.search = new SearchRepository(this.raw);
  }

  transaction<T>(fn: () => T): T {
    return runInTransaction(this.raw, fn);
  }

  /**
   * Synchronizes a document's metadata, tags, notes, and extracted body into the FTS5 table.
   */
  syncDocumentSearchIndex(documentId: string, bodyContent = ''): void {
    const doc = this.documents.getById(documentId);
    if (!doc) {
      this.search.deleteIndex(documentId);
      return;
    }
    const tagsText = doc.tags.map((t) => t.name).join(' ');
    const notesText = this.notes.getCombinedNotesText(documentId);
    this.search.upsertIndex({
      documentId: doc.id,
      title: doc.title,
      filePath: doc.filePath,
      tagsText,
      notesText,
      content: [doc.summary, bodyContent].filter(Boolean).join('\n')
    });
  }

  close(): void {
    this.raw.close();
  }
}

export { normalizeFsPath } from './connection';
export { DocumentsRepository } from './repositories/documentsRepo';
export { TagsRepository } from './repositories/tagsRepo';
export { NotesRepository } from './repositories/notesRepo';
export { WatchFoldersRepository } from './repositories/watchFoldersRepo';
export { DocumentLinksRepository } from './repositories/linksRepo';
export { SnapshotsRepository } from './repositories/snapshotsRepo';
export { SettingsRepository } from './repositories/settingsRepo';
export { SearchRepository, type FtsIndexEntry } from './repositories/searchRepo';
