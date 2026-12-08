import type { SearchHit, SearchQuery } from '@shared/types';
import type { WorkbenchDatabase } from '../db';
import { extractText } from './textExtractor';

export class SearchService {
  constructor(private readonly db: WorkbenchDatabase) {}

  async indexDocument(documentId: string): Promise<boolean> {
    const doc = this.db.documents.getById(documentId);
    if (!doc) {
      this.db.search.deleteIndex(documentId);
      return false;
    }

    const bodyContent =
      doc.linkStatus === 'missing' ? '' : await extractText(doc.filePath, doc.fileType);
    this.db.syncDocumentSearchIndex(doc.id, bodyContent);
    return true;
  }

  async reindexAll(): Promise<{ indexedCount: number; failedCount: number }> {
    const docs = this.db.documents.list();
    let indexedCount = 0;
    let failedCount = 0;

    for (const doc of docs) {
      try {
        const ok = await this.indexDocument(doc.id);
        if (ok) {
          indexedCount++;
        } else {
          failedCount++;
        }
      } catch {
        failedCount++;
      }
    }

    return { indexedCount, failedCount };
  }

  search(query: SearchQuery): SearchHit[] {
    return this.db.search.search(query);
  }
}
