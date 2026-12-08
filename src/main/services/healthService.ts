import { statSync } from 'fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'path';
import type {
  DocumentRecord,
  HealthReport,
  HealthReportItem,
  LinkStatus,
  RelocateResult
} from '@shared/types';
import { normalizeFsPath, type WorkbenchDatabase } from '../db';
import { computeFileHash, walkSupportedFiles } from './fileUtils';

export type DocumentChangedHook = (documentId: string) => Promise<void> | void;

export interface SingleRelocateResult extends RelocateResult {
  batchFixableCount: number;
  oldDirPath?: string;
  newDirPath?: string;
}

function isFilePresent(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isUnderDirectory(parentDir: string, childFilePath: string): boolean {
  const normParent = normalizeFsPath(parentDir);
  const normChild = normalizeFsPath(childFilePath);
  if (normChild === normParent) return false;
  const prefix = normParent.endsWith(sep) ? normParent : `${normParent}${sep}`;
  return normChild.startsWith(prefix);
}

export class HealthService {
  constructor(
    private readonly db: WorkbenchDatabase,
    private readonly onDocumentChanged?: DocumentChangedHook
  ) {}

  private async notifyChanged(documentId: string): Promise<void> {
    if (this.onDocumentChanged) {
      await this.onDocumentChanged(documentId);
    } else {
      this.db.syncDocumentSearchIndex(documentId);
    }
  }

  checkOne(docId: string): DocumentRecord | null {
    const doc = this.db.documents.getById(docId);
    if (!doc) return null;

    let stat;
    try {
      stat = statSync(doc.filePath);
      if (!stat.isFile()) {
        return this.db.documents.update(doc.id, { linkStatus: 'missing' });
      }
    } catch {
      if (doc.linkStatus !== 'missing') {
        return this.db.documents.update(doc.id, { linkStatus: 'missing' });
      }
      return doc;
    }

    const currentSize = stat.size;
    const currentMtimeMs = Math.round(stat.mtimeMs);
    const sizeChanged = currentSize !== doc.fileSize;
    const mtimeChanged = currentMtimeMs !== doc.fileMtimeMs;

    if (doc.linkStatus === 'missing') {
      const currentHash = computeFileHash(doc.filePath);
      if (doc.contentHash && currentHash !== doc.contentHash) {
        return this.db.documents.update(doc.id, { linkStatus: 'modified' });
      }
      return this.db.documents.update(doc.id, {
        linkStatus: 'ok',
        fileSize: currentSize,
        fileMtimeMs: currentMtimeMs,
        contentHash: currentHash
      });
    }

    if (sizeChanged || mtimeChanged || !doc.contentHash) {
      const currentHash = computeFileHash(doc.filePath);
      if (!doc.contentHash) {
        return this.db.documents.update(doc.id, {
          linkStatus: 'ok',
          fileSize: currentSize,
          fileMtimeMs: currentMtimeMs,
          contentHash: currentHash
        });
      }

      if (currentHash !== doc.contentHash) {
        if (doc.linkStatus !== 'modified') {
          return this.db.documents.update(doc.id, { linkStatus: 'modified' });
        }
        return doc;
      }

      return this.db.documents.update(doc.id, {
        linkStatus: 'ok',
        fileSize: currentSize,
        fileMtimeMs: currentMtimeMs
      });
    }

    return doc;
  }

  checkAll(): HealthReport {
    const docs = this.db.documents.list();
    const items: HealthReportItem[] = [];
    let okCount = 0;
    let missingCount = 0;
    let modifiedCount = 0;

    for (const doc of docs) {
      const previousStatus: LinkStatus = doc.linkStatus;
      const checked = this.checkOne(doc.id) ?? doc;
      const currentStatus: LinkStatus = checked.linkStatus;

      if (currentStatus === 'ok') okCount++;
      else if (currentStatus === 'missing') missingCount++;
      else if (currentStatus === 'modified') modifiedCount++;

      items.push({
        documentId: checked.id,
        title: checked.title,
        filePath: checked.filePath,
        dirPath: checked.dirPath,
        previousStatus,
        currentStatus
      });
    }

    return {
      checkedAt: Date.now(),
      totalChecked: docs.length,
      okCount,
      missingCount,
      modifiedCount,
      items
    };
  }

  async acknowledgeModified(
    docId: string,
    markUnread = false
  ): Promise<DocumentRecord | null> {
    const doc = this.db.documents.getById(docId);
    if (!doc) return null;

    let stat;
    try {
      stat = statSync(doc.filePath);
      if (!stat.isFile()) {
        return this.db.documents.update(doc.id, { linkStatus: 'missing' });
      }
    } catch {
      return this.db.documents.update(doc.id, { linkStatus: 'missing' });
    }

    const contentHash = computeFileHash(doc.filePath);
    const updated = this.db.documents.update(doc.id, {
      linkStatus: 'ok',
      fileSize: stat.size,
      fileMtimeMs: Math.round(stat.mtimeMs),
      contentHash,
      ...(markUnread ? { status: 'unread' } : {})
    });

    if (updated) {
      await this.notifyChanged(updated.id);
    }

    return updated;
  }

  countBatchRelinkCandidates(oldDirPath: string, newDirPath: string, excludeDocId?: string): number {
    const resolvedOldDir = resolve(oldDirPath);
    const resolvedNewDir = resolve(newDirPath);
    const missingDocs = this.db.documents.list({ linkStatus: 'missing' });
    let count = 0;

    for (const doc of missingDocs) {
      if (excludeDocId && doc.id === excludeDocId) continue;
      if (!isUnderDirectory(resolvedOldDir, doc.filePath)) continue;
      const rel = relative(resolvedOldDir, doc.filePath);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
      const candidate = join(resolvedNewDir, rel);
      if (isFilePresent(candidate)) {
        count++;
      }
    }

    return count;
  }

  async relinkSingle(docId: string, newFilePath: string): Promise<SingleRelocateResult> {
    const doc = this.db.documents.getById(docId);
    if (!doc) {
      return {
        updated: [],
        failed: [{ documentId: docId, reason: 'Document not found' }],
        batchFixableCount: 0
      };
    }

    const resolvedNewPath = resolve(newFilePath);
    let stat;
    try {
      stat = statSync(resolvedNewPath);
      if (!stat.isFile()) {
        return {
          updated: [],
          failed: [{ documentId: docId, reason: 'Target path is not a file' }],
          batchFixableCount: 0
        };
      }
    } catch {
      return {
        updated: [],
        failed: [{ documentId: docId, reason: 'Target file does not exist' }],
        batchFixableCount: 0
      };
    }

    const collision = this.db.documents.getByPath(resolvedNewPath);
    if (collision && collision.id !== doc.id) {
      return {
        updated: [],
        failed: [
          {
            documentId: docId,
            reason: `Target file is already tracked by document "${collision.title}"`
          }
        ],
        batchFixableCount: 0
      };
    }

    const oldDirPath = doc.dirPath;
    const newDirPath = dirname(resolvedNewPath);
    const contentHash = computeFileHash(resolvedNewPath);

    const updated = this.db.documents.update(doc.id, {
      filePath: resolvedNewPath,
      dirPath: newDirPath,
      linkStatus: 'ok',
      fileSize: stat.size,
      fileMtimeMs: Math.round(stat.mtimeMs),
      contentHash
    });

    if (!updated) {
      return {
        updated: [],
        failed: [{ documentId: docId, reason: 'Failed to update document record' }],
        batchFixableCount: 0
      };
    }

    await this.notifyChanged(updated.id);

    const batchFixableCount =
      normalizeFsPath(oldDirPath) !== normalizeFsPath(newDirPath)
        ? this.countBatchRelinkCandidates(oldDirPath, newDirPath, doc.id)
        : 0;

    return {
      updated: [updated],
      failed: [],
      batchFixableCount,
      oldDirPath,
      newDirPath
    };
  }

  async relinkBatchByDir(oldDirPath: string, newDirPath: string): Promise<RelocateResult> {
    const resolvedOldDir = resolve(oldDirPath);
    const resolvedNewDir = resolve(newDirPath);

    const allDocs = this.db.documents.list();
    const candidates = allDocs.filter(
      (doc) =>
        isUnderDirectory(resolvedOldDir, doc.filePath) &&
        (doc.linkStatus === 'missing' || !isFilePresent(doc.filePath))
    );

    const updated: DocumentRecord[] = [];
    const failed: Array<{ documentId: string; reason: string }> = [];

    for (const doc of candidates) {
      const rel = relative(resolvedOldDir, doc.filePath);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
        failed.push({ documentId: doc.id, reason: 'Could not compute relative path' });
        continue;
      }

      const targetPath = resolve(resolvedNewDir, rel);
      let stat;
      try {
        stat = statSync(targetPath);
        if (!stat.isFile()) {
          failed.push({ documentId: doc.id, reason: 'Matching path is not a file' });
          continue;
        }
      } catch {
        failed.push({ documentId: doc.id, reason: 'Matching file not found in new directory' });
        continue;
      }

      const collision = this.db.documents.getByPath(targetPath);
      if (collision && collision.id !== doc.id) {
        failed.push({
          documentId: doc.id,
          reason: `Target file is already tracked by document "${collision.title}"`
        });
        continue;
      }

      const contentHash = computeFileHash(targetPath);
      const nextDoc = this.db.documents.update(doc.id, {
        filePath: targetPath,
        dirPath: dirname(targetPath),
        linkStatus: 'ok',
        fileSize: stat.size,
        fileMtimeMs: Math.round(stat.mtimeMs),
        contentHash
      });

      if (nextDoc) {
        await this.notifyChanged(nextDoc.id);
        updated.push(nextDoc);
      } else {
        failed.push({ documentId: doc.id, reason: 'Failed to persist relocated document' });
      }
    }

    return { updated, failed };
  }

  async recoverByFingerprint(
    searchRootDir: string,
    documentIds?: string[]
  ): Promise<RelocateResult> {
    const resolvedSearchDir = resolve(searchRootDir);

    const targetDocs: DocumentRecord[] = [];
    if (documentIds && documentIds.length > 0) {
      for (const id of documentIds) {
        const doc = this.db.documents.getById(id);
        if (doc) targetDocs.push(doc);
      }
    } else {
      targetDocs.push(...this.db.documents.list({ linkStatus: 'missing' }));
    }

    const updated: DocumentRecord[] = [];
    const failed: Array<{ documentId: string; reason: string }> = [];

    if (targetDocs.length === 0) {
      return { updated, failed };
    }

    const sizeBuckets = new Map<number, DocumentRecord[]>();
    const pendingById = new Map<string, DocumentRecord>();

    for (const doc of targetDocs) {
      if (!doc.contentHash) {
        failed.push({
          documentId: doc.id,
          reason: 'Document has no recorded content fingerprint'
        });
        continue;
      }
      pendingById.set(doc.id, doc);
      const bucket = sizeBuckets.get(doc.fileSize) ?? [];
      bucket.push(doc);
      sizeBuckets.set(doc.fileSize, bucket);
    }

    if (pendingById.size === 0) {
      return { updated, failed };
    }

    const scannedFiles = walkSupportedFiles(resolvedSearchDir, true);
    const claimedPaths = new Set<string>();

    for (const file of scannedFiles) {
      if (pendingById.size === 0) break;

      const bucket = sizeBuckets.get(file.fileSize);
      if (!bucket || bucket.length === 0) {
        continue;
      }

      const normPath = normalizeFsPath(file.filePath);
      if (claimedPaths.has(normPath)) continue;

      const existingOwner = this.db.documents.getByPath(file.filePath);
      if (existingOwner && !pendingById.has(existingOwner.id)) {
        continue;
      }

      let candidateHash: string;
      try {
        candidateHash = computeFileHash(file.filePath);
      } catch {
        continue;
      }

      const matchIndex = bucket.findIndex(
        (doc) => pendingById.has(doc.id) && doc.contentHash === candidateHash
      );
      if (matchIndex < 0) continue;

      const matchedDoc = bucket[matchIndex];
      bucket.splice(matchIndex, 1);
      pendingById.delete(matchedDoc.id);
      claimedPaths.add(normPath);

      const relocated = this.db.documents.update(matchedDoc.id, {
        filePath: file.filePath,
        dirPath: dirname(file.filePath),
        linkStatus: 'ok',
        fileSize: file.fileSize,
        fileMtimeMs: file.fileMtimeMs,
        contentHash: candidateHash
      });

      if (relocated) {
        await this.notifyChanged(relocated.id);
        updated.push(relocated);
      } else {
        failed.push({
          documentId: matchedDoc.id,
          reason: 'Failed to update recovered document record'
        });
      }
    }

    for (const remaining of pendingById.values()) {
      failed.push({
        documentId: remaining.id,
        reason: 'No file with matching size and SHA-256 fingerprint found'
      });
    }

    return { updated, failed };
  }
}
