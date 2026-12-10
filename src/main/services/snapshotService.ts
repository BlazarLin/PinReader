import { createTwoFilesPatch, diffLines } from 'diff';
import { readFileSync } from 'fs';
import type { DiffSnapshotRequest } from '@shared/ipc';
import type { DiffHunkLine, DiffResult, DocumentSnapshot } from '@shared/types';
import type { WorkbenchDatabase } from '../db';
import { computeBufferHash, isBitmapImageFile } from './fileUtils';

function splitDiffChunkLines(value: string): string[] {
  if (!value) return [];
  const parts = value.split(/\r?\n/);
  if (value.endsWith('\n')) {
    parts.pop();
  }
  return parts;
}

export class SnapshotService {
  constructor(private readonly db: WorkbenchDatabase) {}

  list(documentId: string): DocumentSnapshot[] {
    return this.db.snapshots.listByDocument(documentId);
  }

  create(documentId: string, label?: string): DocumentSnapshot {
    const doc = this.db.documents.getById(documentId);
    if (!doc) {
      throw new Error(`Document not found: ${documentId}`);
    }
    if (doc.fileType === 'pdf') {
      throw new Error('Snapshots are only supported for text-based documents (md, html, txt, svg).');
    }
    if (isBitmapImageFile(doc.filePath, doc.fileType)) {
      throw new Error('位图图片不支持文本快照与 Diff（仅支持文本类文档与 SVG）。');
    }

    let content: string;
    try {
      content = readFileSync(doc.filePath, 'utf8');
    } catch (err) {
      throw new Error(`Failed to read document file for snapshot: ${doc.filePath}`, {
        cause: err
      });
    }

    const contentHash = computeBufferHash(content);
    const fileSize = Buffer.byteLength(content, 'utf8');

    return this.db.snapshots.create({
      documentId: doc.id,
      label,
      content,
      contentHash,
      fileSize
    });
  }

  delete(id: string): boolean {
    return this.db.snapshots.delete(id);
  }

  diff(req: DiffSnapshotRequest): DiffResult {
    const baseSnapshot = this.db.snapshots.getById(req.baseSnapshotId);
    if (!baseSnapshot || baseSnapshot.documentId !== req.documentId) {
      throw new Error(`Base snapshot not found: ${req.baseSnapshotId}`);
    }

    let targetContent: string;
    let targetLabel: string;

    if (req.targetSnapshotId === 'current') {
      const doc = this.db.documents.getById(req.documentId);
      if (!doc) {
        throw new Error(`Document not found: ${req.documentId}`);
      }
      if (doc.fileType === 'pdf') {
        throw new Error('Diff is only supported for text-based documents (md, html, txt, svg).');
      }
      if (isBitmapImageFile(doc.filePath, doc.fileType)) {
        throw new Error('位图图片不支持文本快照与 Diff（仅支持文本类文档与 SVG）。');
      }
      try {
        targetContent = readFileSync(doc.filePath, 'utf8');
      } catch (err) {
        throw new Error(`Failed to read current file content for diff: ${doc.filePath}`, {
          cause: err
        });
      }
      targetLabel = '当前文件内容';
    } else {
      const targetSnapshot = this.db.snapshots.getById(req.targetSnapshotId);
      if (!targetSnapshot || targetSnapshot.documentId !== req.documentId) {
        throw new Error(`Target snapshot not found: ${req.targetSnapshotId}`);
      }
      targetContent = targetSnapshot.content;
      targetLabel = targetSnapshot.label;
    }

    const changes = diffLines(baseSnapshot.content, targetContent);
    const lines: DiffHunkLine[] = [];
    let oldLineNumber = 1;
    let newLineNumber = 1;
    let additions = 0;
    let deletions = 0;

    for (const part of changes) {
      const chunkLines = splitDiffChunkLines(part.value);
      if (part.added) {
        for (const line of chunkLines) {
          lines.push({
            type: 'added',
            value: line,
            newLineNumber: newLineNumber++
          });
          additions++;
        }
      } else if (part.removed) {
        for (const line of chunkLines) {
          lines.push({
            type: 'removed',
            value: line,
            oldLineNumber: oldLineNumber++
          });
          deletions++;
        }
      } else {
        for (const line of chunkLines) {
          lines.push({
            type: 'context',
            value: line,
            oldLineNumber: oldLineNumber++,
            newLineNumber: newLineNumber++
          });
        }
      }
    }

    const unifiedDiff = createTwoFilesPatch(
      baseSnapshot.label,
      targetLabel,
      baseSnapshot.content,
      targetContent
    );

    return {
      documentId: req.documentId,
      baseSnapshotId: baseSnapshot.id,
      baseLabel: baseSnapshot.label,
      targetSnapshotId: req.targetSnapshotId,
      targetLabel,
      additions,
      deletions,
      unifiedDiff,
      lines
    };
  }
}
