import { randomUUID } from 'crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'fs';
import { basename, dirname, join, resolve } from 'path';
import type { ConfirmFolderIngestRequest, IngestPathsRequest } from '@shared/ipc';
import type {
  DocumentCategory,
  DocumentContentPayload,
  DocumentRecord,
  FolderScanEntry,
  IngestDuplicateItem,
  IngestResult,
  IngestSkippedItem
} from '@shared/types';
import { normalizeFsPath, type WorkbenchDatabase } from '../db';
import {
  buildLocalDocUrl,
  computeFileHash,
  detectDocumentFileType,
  extractDocumentTitle,
  walkSupportedFiles
} from './fileUtils';

export type IndexDocumentHook = (documentId: string) => Promise<void> | void;

export class IngestService {
  private readonly managedRootDir: string;

  constructor(
    private readonly db: WorkbenchDatabase,
    userDataDir: string,
    private readonly onDocumentIndexed?: IndexDocumentHook
  ) {
    this.managedRootDir = resolve(userDataDir, 'managed-docs');
  }

  private async triggerIndex(documentId: string): Promise<void> {
    if (this.onDocumentIndexed) {
      await this.onDocumentIndexed(documentId);
    } else {
      this.db.syncDocumentSearchIndex(documentId);
    }
  }

  scanFolder(
    dirPath: string,
    recursive = true
  ): { dirPath: string; entries: FolderScanEntry[] } {
    const resolvedDir = resolve(dirPath);
    const scanned = walkSupportedFiles(resolvedDir, recursive);

    const entries: FolderScanEntry[] = scanned.map((item) => {
      const existing = this.db.documents.getByPath(item.filePath);
      return {
        filePath: item.filePath,
        relativePath: item.relativePath,
        fileName: item.fileName,
        fileType: item.fileType,
        fileSize: item.fileSize,
        fileMtimeMs: item.fileMtimeMs,
        alreadyExists: Boolean(existing),
        ...(existing ? { existingDocId: existing.id } : {})
      };
    });

    return { dirPath: resolvedDir, entries };
  }

  async ingestPaths(req: IngestPathsRequest): Promise<IngestResult> {
    const added: DocumentRecord[] = [];
    const duplicates: IngestDuplicateItem[] = [];
    const skipped: IngestSkippedItem[] = [];
    const batchId = randomUUID();
    const seenNormalized = new Set<string>();

    const defaultCategory: DocumentCategory =
      req.category ?? this.db.settings.getAll().defaultCategory ?? 'uncategorized';

    const candidateFiles: string[] = [];

    for (const rawPath of req.paths) {
      if (!rawPath || !rawPath.trim()) continue;
      const resolved = resolve(rawPath);

      let stat;
      try {
        stat = statSync(resolved);
      } catch (err) {
        skipped.push({
          filePath: resolved,
          reason: 'not_found',
          message: err instanceof Error ? err.message : 'File not found'
        });
        continue;
      }

      if (stat.isDirectory()) {
        const scanned = walkSupportedFiles(resolved, true);
        for (const item of scanned) {
          candidateFiles.push(item.filePath);
        }
      } else if (stat.isFile()) {
        candidateFiles.push(resolved);
      } else {
        skipped.push({
          filePath: resolved,
          reason: 'unsupported_type',
          message: 'Unsupported file system entry'
        });
      }
    }

    for (const filePath of candidateFiles) {
      const normalized = normalizeFsPath(filePath);
      if (seenNormalized.has(normalized)) {
        continue;
      }
      seenNormalized.add(normalized);

      const fileType = detectDocumentFileType(filePath);
      if (!fileType) {
        skipped.push({
          filePath,
          reason: 'unsupported_type',
          message: 'Unsupported file extension'
        });
        continue;
      }

      const existing = this.db.documents.getByPath(filePath);
      if (existing) {
        const duplicateDoc = req.resetDuplicateToUnread
          ? (this.db.documents.updateStatus(existing.id, 'unread') ?? existing)
          : existing;
        duplicates.push({
          filePath,
          existingDoc: duplicateDoc
        });
        continue;
      }

      try {
        const stat = statSync(filePath);
        const contentHash = computeFileHash(filePath);
        const title = extractDocumentTitle(filePath, fileType);

        const created = this.db.documents.create({
          title,
          filePath,
          dirPath: dirname(filePath),
          storageMode: 'linked',
          fileType,
          category: defaultCategory,
          status: 'unread',
          progressType: fileType === 'image' ? 'image_view' : undefined,
          linkStatus: 'ok',
          tagIds: req.tagIds,
          fileSize: stat.size,
          fileMtimeMs: Math.round(stat.mtimeMs),
          contentHash
        });

        await this.triggerIndex(created.id);
        added.push(created);
      } catch (err) {
        skipped.push({
          filePath,
          reason: 'read_error',
          message: err instanceof Error ? err.message : 'Failed to ingest file'
        });
      }
    }

    return {
      added,
      duplicates,
      skipped,
      batchId
    };
  }

  async confirmFolderIngest(req: ConfirmFolderIngestRequest): Promise<IngestResult> {
    return this.ingestPaths({
      paths: req.filePaths,
      category: req.category,
      tagIds: req.tagIds
    });
  }

  undoBatch(documentIds: string[]): { removedCount: number } {
    const removedCount = this.db.documents.deleteBatch(documentIds);
    return { removedCount };
  }

  async adoptToManagedStorage(docId: string): Promise<DocumentRecord | null> {
    const doc = this.db.documents.getById(docId);
    if (!doc) return null;

    if (doc.storageMode === 'managed') {
      try {
        statSync(doc.filePath);
        return doc;
      } catch {
        // Managed file missing; fall through if originalPath exists
      }
    }

    const sourcePath = doc.filePath;
    let sourceStat;
    try {
      sourceStat = statSync(sourcePath);
      if (!sourceStat.isFile()) {
        throw new Error(`Source path is not a file: ${sourcePath}`);
      }
    } catch (err) {
      throw new Error(
        `Cannot adopt document into managed storage; source file missing: ${sourcePath}`,
        { cause: err }
      );
    }

    const targetDir = join(this.managedRootDir, doc.id);
    mkdirSync(targetDir, { recursive: true });
    const targetPath = join(targetDir, basename(sourcePath));

    copyFileSync(sourcePath, targetPath);

    const copiedStat = statSync(targetPath);
    const contentHash = computeFileHash(targetPath);

    const updated = this.db.documents.update(doc.id, {
      filePath: targetPath,
      dirPath: targetDir,
      storageMode: 'managed',
      originalPath: doc.originalPath ?? sourcePath,
      linkStatus: 'ok',
      fileSize: copiedStat.size,
      fileMtimeMs: Math.round(copiedStat.mtimeMs),
      contentHash
    });

    if (updated) {
      await this.triggerIndex(updated.id);
    }

    return updated;
  }

  deleteDocument(id: string, deleteManagedFile = false): { ok: boolean } {
    const doc = this.db.documents.getById(id);
    if (!doc) return { ok: false };

    const ok = this.db.documents.delete(id);
    if (ok && deleteManagedFile && doc.storageMode === 'managed') {
      this.removeManagedFolder(doc.id);
    }
    return { ok };
  }

  deleteDocumentBatch(ids: string[], deleteManagedFiles = false): { deletedCount: number } {
    const managedIdsToDelete: string[] = [];
    if (deleteManagedFiles) {
      for (const id of ids) {
        const doc = this.db.documents.getById(id);
        if (doc && doc.storageMode === 'managed') {
          managedIdsToDelete.push(doc.id);
        }
      }
    }

    const deletedCount = this.db.documents.deleteBatch(ids);
    for (const docId of managedIdsToDelete) {
      this.removeManagedFolder(docId);
    }
    return { deletedCount };
  }

  private removeManagedFolder(docId: string): void {
    const targetDir = resolve(this.managedRootDir, docId);
    const normalizedRoot = normalizeFsPath(this.managedRootDir);
    const normalizedTarget = normalizeFsPath(targetDir);
    if (!normalizedTarget.startsWith(normalizedRoot)) {
      return;
    }
    try {
      rmSync(targetDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup failures
    }
  }

  readDocumentContent(docId: string, includeBinary?: boolean): DocumentContentPayload {
    const doc = this.db.documents.getById(docId);
    if (!doc) {
      throw new Error(`Document not found: ${docId}`);
    }

    let stat;
    try {
      stat = statSync(doc.filePath);
      if (!stat.isFile()) {
        throw new Error(`Document path is not a file: ${doc.filePath}`);
      }
    } catch {
      this.db.documents.update(doc.id, { linkStatus: 'missing' });
      throw new Error(`Document file is missing: ${doc.filePath}`);
    }

    const protocolUrl = buildLocalDocUrl(doc.id, basename(doc.filePath));
    const payload: DocumentContentPayload = {
      documentId: doc.id,
      fileType: doc.fileType,
      filePath: doc.filePath,
      dirPath: doc.dirPath,
      protocolUrl,
      fileSize: stat.size,
      fileMtimeMs: Math.round(stat.mtimeMs)
    };

    if (doc.fileType === 'pdf') {
      if (includeBinary !== false) {
        const buf = readFileSync(doc.filePath);
        payload.binary = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
    } else if (doc.fileType === 'image') {
      if (includeBinary === true) {
        const buf = readFileSync(doc.filePath);
        payload.binary = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
    } else {
      payload.text = readFileSync(doc.filePath, 'utf8');
      if (includeBinary === true) {
        const buf = readFileSync(doc.filePath);
        payload.binary = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
    }

    return payload;
  }
}
