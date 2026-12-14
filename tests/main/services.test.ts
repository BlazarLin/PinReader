import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  registeredIpcHandlers,
  mockIpcMain,
  mockProtocol,
  mockShell,
  mockClipboard,
  mockDialog
} = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  return {
    registeredIpcHandlers: handlers,
    mockIpcMain: {
      handle: vi.fn((channel: string, fn: (...args: unknown[]) => unknown) => {
        handlers.set(channel, fn);
      }),
      removeHandler: vi.fn((channel: string) => {
        handlers.delete(channel);
      })
    },
    mockProtocol: {
      registerSchemesAsPrivileged: vi.fn(),
      handle: vi.fn()
    },
    mockShell: {
      showItemInFolder: vi.fn(),
      openPath: vi.fn(async () => '')
    },
    mockClipboard: {
      writeText: vi.fn()
    },
    mockDialog: {
      showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
    }
  };
});

vi.mock('electron', () => ({
  ipcMain: mockIpcMain,
  protocol: mockProtocol,
  shell: mockShell,
  clipboard: mockClipboard,
  dialog: mockDialog
}));

import { IPC_CHANNELS } from '@shared/ipc';
import type { WatchEventPayload } from '@shared/types';
import { WorkbenchDatabase } from '@main/db';
import { registerIpcHandlers } from '@main/ipc';
import {
  buildHtmlBridgeScript,
  buildLocalDocUrl,
  getMimeType,
  handleLocalDocRequest,
  HTML_BRIDGE_SCRIPT_MARKER,
  injectHtmlBridgeScript,
  resolveLocalDocRequest
} from '@main/protocol';
import { AiService, estimateReadMinutes } from '@main/services/aiService';
import { HealthService } from '@main/services/healthService';
import { IngestService } from '@main/services/ingestService';
import { SearchService } from '@main/services/searchService';
import { SnapshotService } from '@main/services/snapshotService';
import { parseEditorCommand } from '@main/services/systemService';
import { extractMarkdownPlainText, extractText } from '@main/services/textExtractor';
import { WatchService } from '@main/services/watchService';

/**
 * Generates a minimal, valid single-page PDF containing the given ASCII text.
 */
function createMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/([()\\])/g, '\\$1');
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

describe('Main Process Backend Services & Protocol', () => {
  let rootTmpDir: string;
  let userDataDir: string;
  let workspaceDir: string;
  let db: WorkbenchDatabase;
  let searchService: SearchService;
  let ingestService: IngestService;
  let healthService: HealthService;
  let snapshotService: SnapshotService;

  beforeEach(() => {
    rootTmpDir = mkdtempSync(join(tmpdir(), 'docwb-services-test-'));
    userDataDir = join(rootTmpDir, 'userData');
    workspaceDir = join(rootTmpDir, 'docs');
    mkdirSync(userDataDir, { recursive: true });
    mkdirSync(workspaceDir, { recursive: true });

    db = new WorkbenchDatabase(join(userDataDir, 'workbench.db'));
    searchService = new SearchService(db);
    ingestService = new IngestService(db, userDataDir, (id) =>
      searchService.indexDocument(id).then(() => undefined)
    );
    healthService = new HealthService(db, (id) =>
      searchService.indexDocument(id).then(() => undefined)
    );
    snapshotService = new SnapshotService(db);
    registeredIpcHandlers.clear();
  });

  afterEach(() => {
    db.close();
    rmSync(rootTmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('resolves local-doc:// URLs securely, blocks path traversal (403), and returns 404 on missing files', () => {
    const docDir = join(workspaceDir, 'html-guide');
    const assetsDir = join(docDir, '图片资源');
    mkdirSync(assetsDir, { recursive: true });

    const htmlPath = join(docDir, 'index.html');
    const pngPath = join(assetsDir, '架构图 01.png');
    const outsideSecret = join(workspaceDir, 'secret.txt');

    writeFileSync(htmlPath, '<html><head><title>Guide</title></head><body>Hi</body></html>');
    writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(outsideSecret, 'TOP SECRET');

    const doc = db.documents.create({
      title: 'Guide',
      filePath: htmlPath,
      fileType: 'html'
    });

    // Normal HTML & Chinese subresource path
    const htmlUrl = buildLocalDocUrl(doc.id, 'index.html');
    const resHtml = resolveLocalDocRequest(htmlUrl, db);
    expect(resHtml.ok).toBe(true);
    if (resHtml.ok) {
      expect(resHtml.mimeType).toBe('text/html; charset=utf-8');
      expect(resHtml.filePath).toBe(htmlPath);
    }

    const imgUrl = buildLocalDocUrl(doc.id, '图片资源/架构图 01.png') + '?v=2#top';
    const resImg = resolveLocalDocRequest(imgUrl, db);
    expect(resImg.ok).toBe(true);
    if (resImg.ok) {
      expect(resImg.mimeType).toBe('image/png');
      expect(resImg.filePath).toBe(pngPath);
    }

    // Windows backslash separator support
    const winSepRes = resolveLocalDocRequest(
      `local-doc://${doc.id}/${encodeURIComponent('图片资源\\架构图 01.png')}`,
      db
    );
    expect(winSepRes.ok).toBe(true);

    // Path traversal attacks -> 403
    const traversalUrls = [
      `local-doc://${doc.id}/../secret.txt`,
      `local-doc://${doc.id}/..%2Fsecret.txt`,
      `local-doc://${doc.id}/%2e%2e/secret.txt`,
      `local-doc://${doc.id}/图片资源/../../secret.txt`,
      `local-doc://${doc.id}/C:/Windows/win.ini`,
      `local-doc://${doc.id}/index.html%00.png`
    ];
    for (const url of traversalUrls) {
      const res = resolveLocalDocRequest(url, db);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(403);
      }
    }

    // Missing file & missing doc -> 404
    const missingFileRes = resolveLocalDocRequest(`local-doc://${doc.id}/not-here.css`, db);
    expect(missingFileRes.ok).toBe(false);
    if (!missingFileRes.ok) expect(missingFileRes.status).toBe(404);

    const missingDocRes = resolveLocalDocRequest('local-doc://unknown-doc-id/index.html', db);
    expect(missingDocRes.ok).toBe(false);
    if (!missingDocRes.ok) expect(missingDocRes.status).toBe(404);

    expect(getMimeType('app.mjs')).toBe('application/javascript; charset=utf-8');
    expect(getMimeType('font.woff2')).toBe('font/woff2');
    expect(getMimeType('spec.pdf')).toBe('application/pdf');
  });

  it('scans folders ignoring build/vcs dirs, ingests mixed paths with dedup, adopts managed storage, and reads content', async () => {
    const subDir = join(workspaceDir, 'project-a');
    mkdirSync(join(subDir, 'nested'), { recursive: true });
    mkdirSync(join(subDir, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(join(subDir, '.git'), { recursive: true });
    mkdirSync(join(subDir, 'dist'), { recursive: true });

    const mdFile = join(subDir, 'design.md');
    const htmlFile = join(subDir, 'nested', 'report.html');
    const txtFile = join(subDir, 'notes.txt');
    const pdfFile = join(subDir, 'spec.pdf');
    const ignoredMd = join(subDir, 'node_modules', 'pkg', 'readme.md');
    const ignoredDist = join(subDir, 'dist', 'bundle.html');
    const unsupportedFile = join(subDir, 'binary.exe');

    writeFileSync(mdFile, '---\nauthor: team\n---\n# 分布式任务调度设计\n正文内容。', 'utf8');
    writeFileSync(
      htmlFile,
      '<!doctype html><html><head><title>压测报告 &amp; 结论</title></head><body><script>var x=1;</script><p>QPS 达到 12000</p></body></html>',
      'utf8'
    );
    writeFileSync(txtFile, 'Release checklist line 1\nRelease checklist line 2', 'utf8');
    writeFileSync(pdfFile, createMinimalPdfBuffer('Hello PDF Search Token'));
    writeFileSync(ignoredMd, '# Should be ignored', 'utf8');
    writeFileSync(ignoredDist, '<title>Ignored</title>', 'utf8');
    writeFileSync(unsupportedFile, 'not a document', 'utf8');

    const scanned = ingestService.scanFolder(subDir, true);
    expect(scanned.entries).toHaveLength(4);
    expect(scanned.entries.map((e) => e.fileName).sort()).toEqual([
      'design.md',
      'notes.txt',
      'report.html',
      'spec.pdf'
    ]);
    expect(scanned.entries.every((e) => !e.alreadyExists)).toBe(true);

    const tag = db.tags.create('Architecture', '#6366f1');
    const ingestRes = await ingestService.ingestPaths({
      paths: [subDir, unsupportedFile, join(subDir, 'nonexistent.md')],
      category: 'tech',
      tagIds: [tag.id]
    });

    expect(ingestRes.added).toHaveLength(4);
    expect(ingestRes.duplicates).toHaveLength(0);
    expect(ingestRes.skipped).toHaveLength(2);
    expect(ingestRes.skipped.map((s) => s.reason).sort()).toEqual([
      'not_found',
      'unsupported_type'
    ]);

    const mdDoc = ingestRes.added.find((d) => d.fileType === 'md')!;
    const htmlDoc = ingestRes.added.find((d) => d.fileType === 'html')!;
    const txtDoc = ingestRes.added.find((d) => d.fileType === 'txt')!;
    const pdfDoc = ingestRes.added.find((d) => d.fileType === 'pdf')!;

    expect(mdDoc.title).toBe('分布式任务调度设计');
    expect(htmlDoc.title).toBe('压测报告 & 结论');
    expect(txtDoc.title).toBe('notes');
    expect(mdDoc.status).toBe('unread');
    expect(mdDoc.storageMode).toBe('linked');
    expect(mdDoc.category).toBe('tech');
    expect(mdDoc.tags.map((t) => t.id)).toEqual([tag.id]);
    expect(mdDoc.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mdDoc.fileSize).toBeGreaterThan(0);

    // Deduplication + resetDuplicateToUnread
    db.documents.updateStatus(mdDoc.id, 'done');
    const dupRes = await ingestService.ingestPaths({
      paths: [mdFile],
      resetDuplicateToUnread: true
    });
    expect(dupRes.added).toHaveLength(0);
    expect(dupRes.duplicates).toHaveLength(1);
    expect(dupRes.duplicates[0].existingDoc.status).toBe('unread');

    // Read content payload for MD and PDF
    const mdPayload = ingestService.readDocumentContent(mdDoc.id);
    expect(mdPayload.text).toContain('分布式任务调度设计');
    expect(mdPayload.protocolUrl).toBe(buildLocalDocUrl(mdDoc.id, 'design.md'));

    const pdfPayload = ingestService.readDocumentContent(pdfDoc.id);
    expect(pdfPayload.binary).toBeInstanceOf(Uint8Array);
    expect(pdfPayload.binary!.byteLength).toBeGreaterThan(50);
    expect(pdfPayload.protocolUrl).toBe(buildLocalDocUrl(pdfDoc.id, 'spec.pdf'));

    // Adopt into managed storage
    const managed = await ingestService.adoptToManagedStorage(mdDoc.id);
    expect(managed?.storageMode).toBe('managed');
    expect(managed?.originalPath).toBe(mdFile);
    expect(managed?.filePath).toContain(join('managed-docs', mdDoc.id));
    expect(existsSync(managed!.filePath)).toBe(true);

    // Deleting managed doc with deleteManagedFile removes copied file
    const managedPath = managed!.filePath;
    const delRes = ingestService.deleteDocument(mdDoc.id, true);
    expect(delRes.ok).toBe(true);
    expect(existsSync(managedPath)).toBe(false);
    // Original linked file must remain untouched!
    expect(existsSync(mdFile)).toBe(true);
  });

  it('detects missing/modified links, relinks single + batch by directory, and recovers moved/renamed files by fingerprint', async () => {
    const dirOld = join(workspaceDir, 'old-folder');
    const dirNew = join(workspaceDir, 'new-folder');
    const searchRoot = join(workspaceDir, 'archive-search');
    mkdirSync(join(dirOld, 'sub'), { recursive: true });
    mkdirSync(join(dirNew, 'sub'), { recursive: true });
    mkdirSync(join(searchRoot, 'deep'), { recursive: true });

    const docAPath = join(dirOld, 'alpha.md');
    const docBPath = join(dirOld, 'sub', 'beta.md');
    const docCPath = join(dirOld, 'gamma.txt');

    writeFileSync(docAPath, '# Alpha\nUnique content for alpha.', 'utf8');
    writeFileSync(docBPath, '# Beta\nUnique content for beta.', 'utf8');
    writeFileSync(docCPath, 'Unique fingerprint payload for gamma 9876543210!', 'utf8');

    const ingested = await ingestService.ingestPaths({ paths: [dirOld] });
    expect(ingested.added).toHaveLength(3);

    const docA = ingested.added.find((d) => basename(d.filePath) === 'alpha.md')!;
    const docB = ingested.added.find((d) => basename(d.filePath) === 'beta.md')!;
    const docC = ingested.added.find((d) => basename(d.filePath) === 'gamma.txt')!;

    // Add a note on docC to ensure notes survive missing/recovery
    db.notes.create({
      documentId: docC.id,
      title: 'Important note',
      content: 'Must survive relocation'
    });

    // 1) Modify docA on disk -> checkAll flags modified
    writeFileSync(docAPath, '# Alpha\nUpdated content with extra text!', 'utf8');
    const futureTime = new Date(Date.now() + 5000);
    utimesSync(docAPath, futureTime, futureTime);

    const modReport = healthService.checkAll();
    expect(modReport.modifiedCount).toBe(1);
    expect(db.documents.getById(docA.id)?.linkStatus).toBe('modified');

    // Acknowledge modified restores ok and updates fingerprint
    const acked = await healthService.acknowledgeModified(docA.id, true);
    expect(acked?.linkStatus).toBe('ok');
    expect(acked?.status).toBe('unread');

    // 2) Move docA & docB to dirNew, and move+rename docC into searchRoot/deep/renamed-gamma.txt
    const newDocAPath = join(dirNew, 'alpha.md');
    const newDocBPath = join(dirNew, 'sub', 'beta.md');
    const movedRenamedC = join(searchRoot, 'deep', 'renamed-gamma.txt');

    renameSync(docAPath, newDocAPath);
    renameSync(docBPath, newDocBPath);
    renameSync(docCPath, movedRenamedC);

    const missingReport = healthService.checkAll();
    expect(missingReport.missingCount).toBe(3);
    // Notes are preserved while missing
    expect(db.notes.listByDocument(docC.id)).toHaveLength(1);

    // 3) Single relink on docA reports 1 sibling batch-fixable candidate (docB in sub/)
    const singleRelink = await healthService.relinkSingle(docA.id, newDocAPath);
    expect(singleRelink.updated).toHaveLength(1);
    expect(singleRelink.updated[0].linkStatus).toBe('ok');
    expect(singleRelink.batchFixableCount).toBe(1);

    // 4) Batch relink by directory repairs docB
    const batchRelink = await healthService.relinkBatchByDir(dirOld, dirNew);
    expect(batchRelink.updated.map((d) => d.id)).toEqual([docB.id]);
    expect(batchRelink.updated[0].filePath).toBe(newDocBPath);
    expect(batchRelink.updated[0].linkStatus).toBe('ok');

    // 5) Fingerprint recovery finds renamed+moved docC
    const recovered = await healthService.recoverByFingerprint(searchRoot);
    expect(recovered.updated.map((d) => d.id)).toEqual([docC.id]);
    expect(recovered.updated[0].filePath).toBe(movedRenamedC);
    expect(recovered.updated[0].linkStatus).toBe('ok');
    expect(db.notes.listByDocument(docC.id)).toHaveLength(1);

    // Editor command parser sanity
    expect(parseEditorCommand('"C:\\Program Files\\VS Code\\Code.exe" --reuse-window')).toEqual({
      command: 'C:\\Program Files\\VS Code\\Code.exe',
      args: ['--reuse-window']
    });
  });

  it('extracts text from MD/HTML/TXT/PDF (with corrupt file fallback) and powers FTS5 full-text search', async () => {
    const mdFile = join(workspaceDir, 'arch.md');
    const htmlFile = join(workspaceDir, 'api.html');
    const pdfFile = join(workspaceDir, 'manual.pdf');
    const corruptPdf = join(workspaceDir, 'broken.pdf');

    writeFileSync(
      mdFile,
      [
        '# 微服务治理指南',
        '使用 **熔断降级**、**QUANTUM_INDEX_TOKEN** 与 `ERR_CIRCUIT_OPEN` 防止级联雪崩。',
        '配置项 file_path 与 dir_path 支持 _斜体说明_ 和 __加粗说明__。'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      htmlFile,
      '<html><head><title>API 文档</title><style>.hidden{display:none}</style></head><body><script>const secretScriptToken = 123;</script><h1>鉴权接口</h1><p>返回错误码 AUTH_TOKEN_EXPIRED 时需刷新令牌。</p></body></html>',
      'utf8'
    );
    writeFileSync(pdfFile, createMinimalPdfBuffer('PDF_UNIQUE_KEYWORD_42'));
    writeFileSync(corruptPdf, 'this is not a real pdf file', 'utf8');

    // Verify Markdown extractor preserves intra-word underscores and code identifiers while stripping emphasis
    const mdPlain = extractMarkdownPlainText(
      'Check **QUANTUM_INDEX_TOKEN**, `ERR_CIRCUIT_OPEN`, file_path & dir_path, _italic_ and __bold__.\n```ts\nconst my_var = __init__;\n```'
    );
    expect(mdPlain).toContain('QUANTUM_INDEX_TOKEN');
    expect(mdPlain).toContain('ERR_CIRCUIT_OPEN');
    expect(mdPlain).toContain('file_path & dir_path');
    expect(mdPlain).toContain('italic');
    expect(mdPlain).toContain('bold');
    expect(mdPlain).toContain('const my_var = __init__;');
    expect(mdPlain).not.toContain('**QUANTUM_INDEX_TOKEN**');

    // Verify extractText strips script/style and degrades cleanly on corrupt PDF
    const htmlExtracted = await extractText(htmlFile, 'html');
    expect(htmlExtracted).toContain('AUTH_TOKEN_EXPIRED');
    expect(htmlExtracted).not.toContain('secretScriptToken');
    expect(htmlExtracted).not.toContain('display:none');

    const pdfExtracted = await extractText(pdfFile, 'pdf');
    expect(pdfExtracted).toContain('PDF_UNIQUE_KEYWORD_42');

    const corruptExtracted = await extractText(corruptPdf, 'pdf');
    expect(corruptExtracted).toBe('');

    const missingExtracted = await extractText(join(workspaceDir, 'nope.md'), 'md');
    expect(missingExtracted).toBe('');

    // Ingest and search via SearchService
    await ingestService.ingestPaths({
      paths: [mdFile, htmlFile, pdfFile, corruptPdf],
      category: 'dev'
    });

    const zhHits = searchService.search({ query: '熔断降级' });
    expect(zhHits).toHaveLength(1);
    expect(zhHits[0].filePath).toBe(mdFile);

    const snakeTokenHits = searchService.search({ query: 'QUANTUM_INDEX_TOKEN' });
    expect(snakeTokenHits).toHaveLength(1);
    expect(snakeTokenHits[0].filePath).toBe(mdFile);

    const snakeFieldHits = searchService.search({ query: 'file_path' });
    expect(snakeFieldHits).toHaveLength(1);
    expect(snakeFieldHits[0].filePath).toBe(mdFile);

    const htmlHits = searchService.search({ query: 'AUTH_TOKEN_EXPIRED' });
    expect(htmlHits).toHaveLength(1);
    expect(htmlHits[0].filePath).toBe(htmlFile);

    const pdfHits = searchService.search({ query: 'PDF_UNIQUE_KEYWORD_42' });
    expect(pdfHits).toHaveLength(1);
    expect(pdfHits[0].filePath).toBe(pdfFile);

    const reindexRes = await searchService.reindexAll();
    expect(reindexRes.indexedCount).toBe(4);
    expect(reindexRes.failedCount).toBe(0);
  });

  it(
    'watches folders incrementally, auto-ingests new files with default category, and emits watch events',
    async () => {
      const watchDir = join(workspaceDir, 'incoming');
      mkdirSync(join(watchDir, 'node_modules'), { recursive: true });

      const events: WatchEventPayload[] = [];
      const watchService = new WatchService({
        db,
        ingestService,
        healthService,
        onWatchEvent: (payload) => {
          events.push(payload);
        }
      });

      try {
        const folder = await watchService.add({
          dirPath: watchDir,
          defaultCategory: 'requirement',
          recursive: true,
          enabled: true
        });
        await watchService.waitForWatcherReady(folder.id);
        await new Promise((resolve) => setTimeout(resolve, 150));

        // Write an ignored file and an unsupported file first
        writeFileSync(join(watchDir, 'node_modules', 'ignored.md'), '# Ignored', 'utf8');
        writeFileSync(join(watchDir, 'skip.bin'), 'binary', 'utf8');

        // Write a supported document
        const newPrd = join(watchDir, 'order-prd.md');
        writeFileSync(newPrd, '# 订单系统 V3 需求文档\n支持分阶段履约。', 'utf8');

        // Wait up to 12s for chokidar awaitWriteFinish + ingest
        await vi.waitFor(
          () => {
            expect(events.some((e) => e.eventType === 'added' && e.filePath === newPrd)).toBe(true);
          },
          { timeout: 12_000, interval: 100 }
        );

        const ingestedDoc = db.documents.getByPath(newPrd);
        expect(ingestedDoc).not.toBeNull();
        expect(ingestedDoc?.status).toBe('unread');
        expect(ingestedDoc?.category).toBe('requirement');
        expect(ingestedDoc?.title).toBe('订单系统 V3 需求文档');

        // Ignored & unsupported files must not be ingested
        expect(db.documents.list()).toHaveLength(1);

        // Removing the file marks document missing & emits removed event
        unlinkSync(newPrd);
        await vi.waitFor(
          () => {
            expect(events.some((e) => e.eventType === 'removed' && e.filePath === newPrd)).toBe(
              true
            );
          },
          { timeout: 12_000, interval: 100 }
        );
        expect(db.documents.getByPath(newPrd)?.linkStatus).toBe('missing');
      } finally {
        await watchService.dispose();
      }
    },
    25_000
  );

  it('creates text snapshots and computes structured line diffs between snapshots and live disk file', async () => {
    const mdFile = join(workspaceDir, 'changelog.md');
    const pdfFile = join(workspaceDir, 'spec.pdf');
    writeFileSync(mdFile, 'line 1\nline 2\nline 3\n', 'utf8');
    writeFileSync(pdfFile, createMinimalPdfBuffer('Binary PDF'));

    const { added } = await ingestService.ingestPaths({ paths: [mdFile, pdfFile] });
    const mdDoc = added.find((d) => d.fileType === 'md')!;
    const pdfDoc = added.find((d) => d.fileType === 'pdf')!;

    // PDF snapshot is rejected
    expect(() => snapshotService.create(pdfDoc.id, 'bad')).toThrow();

    const snap1 = snapshotService.create(mdDoc.id, 'v1.0');
    writeFileSync(mdFile, 'line 1\nline 2 edited\nline 3\nline 4 added\n', 'utf8');
    const snap2 = snapshotService.create(mdDoc.id, 'v1.1');

    // Compare two snapshots
    const diffBetween = snapshotService.diff({
      documentId: mdDoc.id,
      baseSnapshotId: snap1.id,
      targetSnapshotId: snap2.id
    });
    expect(diffBetween.additions).toBe(2);
    expect(diffBetween.deletions).toBe(1);
    expect(diffBetween.unifiedDiff).toContain('-line 2');
    expect(diffBetween.unifiedDiff).toContain('+line 2 edited');
    expect(diffBetween.unifiedDiff).toContain('+line 4 added');
    expect(diffBetween.lines.some((l) => l.type === 'removed' && l.value === 'line 2')).toBe(true);
    expect(diffBetween.lines.some((l) => l.type === 'added' && l.value === 'line 4 added')).toBe(
      true
    );

    // Edit again and compare snap1 against 'current'
    writeFileSync(mdFile, 'line 1\nline 3\n', 'utf8');
    const diffCurrent = snapshotService.diff({
      documentId: mdDoc.id,
      baseSnapshotId: snap1.id,
      targetSnapshotId: 'current'
    });
    expect(diffCurrent.targetSnapshotId).toBe('current');
    expect(diffCurrent.additions).toBe(0);
    expect(diffCurrent.deletions).toBe(1);
  });

  it('enforces AI opt-in protection when disabled and handles OpenAI & Ollama responses when enabled', async () => {
    const mdFile = join(workspaceDir, 'design-ai.md');
    writeFileSync(
      mdFile,
      '# 缓存一致性方案\n采用延迟双删与 Binlog 异步订阅保障 Redis 与 MySQL 数据最终一致。',
      'utf8'
    );
    const { added } = await ingestService.ingestPaths({ paths: [mdFile] });
    const doc = added[0];

    const fetchSpy = vi.fn();
    const aiService = new AiService(db, fetchSpy as unknown as typeof fetch);

    // Disabled by default -> zero network calls and friendly error
    const disabledSummary = await aiService.summarizeAndTriage(doc.id);
    expect(disabledSummary.ok).toBe(false);
    expect(disabledSummary.error).toContain('未启用');

    const disabledQa = await aiService.askDocument({
      documentId: doc.id,
      question: '如何保障一致性？'
    });
    expect(disabledQa.ok).toBe(false);
    expect(disabledQa.error).toContain('未启用');

    const disabledTest = await aiService.testConnection();
    expect(disabledTest.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Enable OpenAI mode and verify structured summary parsing
    const currentSettings = db.settings.getAll();
    db.settings.update({
      ai: {
        ...currentSettings.ai,
        enabled: true,
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1/',
        apiKey: 'sk-test-key',
        model: 'gpt-4o-mini'
      }
    });

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                oneLiner: '介绍 Redis 与 MySQL 缓存一致性保障策略。',
                bullets: ['使用延迟双删减少脏读', '通过 Binlog 异步补偿', '实现最终一致性'],
                estimatedReadMinutes: 2,
                suggestedCategory: 'tech',
                suggestedTags: ['Redis', 'MySQL']
              })
            }
          }
        ]
      })
    });

    const summary = await aiService.summarizeAndTriage(doc.id);
    expect(summary.ok).toBe(true);
    expect(summary.bullets).toHaveLength(3);
    expect(summary.suggestedCategory).toBe('tech');
    expect(summary.suggestedTags).toEqual(['Redis', 'MySQL']);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example.com/v1/chat/completions',
      expect.objectContaining({ method: 'POST' })
    );

    // Switch to Ollama mode and verify QA endpoint
    db.settings.update({
      ai: {
        ...db.settings.getAll().ai,
        enabled: true,
        provider: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        apiKey: '',
        model: 'qwen2.5:7b'
      }
    });

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        message: { content: '文档采用延迟双删结合 Binlog 异步订阅方案。' }
      })
    });

    const qa = await aiService.askDocument({
      documentId: doc.id,
      question: '核心方案是什么？',
      selectedText: '延迟双删与 Binlog 异步订阅'
    });
    expect(qa.ok).toBe(true);
    expect(qa.answer).toContain('延迟双删');
    expect(fetchSpy).toHaveBeenLastCalledWith(
      'http://127.0.0.1:11434/api/chat',
      expect.objectContaining({ method: 'POST' })
    );

    expect(estimateReadMinutes('中文测试'.repeat(200))).toBeGreaterThanOrEqual(3);
    expect(estimateReadMinutes('word '.repeat(500))).toBeGreaterThanOrEqual(3);
  });

  it('registers all invoke channels in IPC_CHANNELS and cleans up cleanly on dispose', () => {
    const dispose = registerIpcHandlers({
      db,
      userDataDir,
      getMainWindow: () => null
    });

    const expectedInvokeChannels = Object.values(IPC_CHANNELS).filter(
      (ch) => !ch.startsWith('event:')
    );

    expect(registeredIpcHandlers.size).toBe(expectedInvokeChannels.length);
    for (const channel of expectedInvokeChannels) {
      expect(registeredIpcHandlers.has(channel)).toBe(true);
    }

    dispose();
    expect(registeredIpcHandlers.size).toBe(0);
  });

  it('supports image formats (bmp/png/svg/avif) across ingest, protocol MIME, SVG FTS5 text extraction, and snapshot/AI guards', async () => {
    const imgDir = join(workspaceDir, 'visual-assets');
    mkdirSync(imgDir, { recursive: true });

    const bmpFile = join(imgDir, 'frame-capture.bmp');
    const pngFile = join(imgDir, 'architecture.png');
    const svgFile = join(imgDir, 'pipeline-diagram.svg');
    const avifFile = join(imgDir, 'preview.avif');

    // Minimal BMP header bytes + PNG signature bytes + SVG with title/desc/text
    writeFileSync(bmpFile, Buffer.from([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00]));
    writeFileSync(pngFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    writeFileSync(
      svgFile,
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">',
        '  <title>光学检测管线架构</title>',
        '  <desc>包含 SVG_SEARCH_TOKEN_99 与缺陷分类节点</desc>',
        '  <text x="10" y="50"><tspan>相机采集</tspan> -> 推理引擎</text>',
        '</svg>'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(avifFile, Buffer.from([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70]));

    // Folder scan & ingest
    const scanned = ingestService.scanFolder(imgDir, true);
    expect(scanned.entries).toHaveLength(4);
    expect(scanned.entries.every((e) => e.fileType === 'image')).toBe(true);

    const ingested = await ingestService.ingestPaths({ paths: [imgDir], category: 'tech' });
    expect(ingested.added).toHaveLength(4);
    expect(ingested.skipped).toHaveLength(0);

    const bmpDoc = ingested.added.find((d) => basename(d.filePath) === 'frame-capture.bmp')!;
    const pngDoc = ingested.added.find((d) => basename(d.filePath) === 'architecture.png')!;
    const svgDoc = ingested.added.find((d) => basename(d.filePath) === 'pipeline-diagram.svg')!;
    const avifDoc = ingested.added.find((d) => basename(d.filePath) === 'preview.avif')!;

    for (const d of [bmpDoc, pngDoc, svgDoc, avifDoc]) {
      expect(d.fileType).toBe('image');
      expect(d.status).toBe('unread');
      expect(d.progressType).toBe('image_view');
    }

    // readDocumentContent returns protocolUrl without loading binary into text
    const bmpPayload = ingestService.readDocumentContent(bmpDoc.id, false);
    expect(bmpPayload.fileType).toBe('image');
    expect(bmpPayload.protocolUrl).toBe(buildLocalDocUrl(bmpDoc.id, 'frame-capture.bmp'));
    expect(bmpPayload.text).toBeUndefined();
    expect(bmpPayload.binary).toBeUndefined();

    // Protocol MIME types
    expect(getMimeType('sample.bmp')).toBe('image/bmp');
    expect(getMimeType('diagram.svg')).toBe('image/svg+xml');
    expect(getMimeType('photo.png')).toBe('image/png');
    expect(getMimeType('photo.avif')).toBe('image/avif');
    expect(getMimeType('photo.jpg')).toBe('image/jpeg');
    expect(getMimeType('icon.ico')).toBe('image/x-icon');

    const bmpRes = await handleLocalDocRequest(
      new Request(buildLocalDocUrl(bmpDoc.id, 'frame-capture.bmp')),
      db
    );
    expect(bmpRes.status).toBe(200);
    expect(bmpRes.headers.get('content-type')).toBe('image/bmp');
    const bmpBytes = new Uint8Array(await bmpRes.arrayBuffer());
    expect(bmpBytes.byteLength).toBe(6);
    expect(Number(bmpRes.headers.get('content-length'))).toBe(6);

    const svgRes = await handleLocalDocRequest(
      new Request(buildLocalDocUrl(svgDoc.id, 'pipeline-diagram.svg')),
      db
    );
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get('content-type')).toBe('image/svg+xml');
    const svgBody = await svgRes.text();
    expect(svgBody).not.toContain(HTML_BRIDGE_SCRIPT_MARKER);

    // SVG text extraction + FTS5 search; bitmap returns empty string without throwing
    const svgText = await extractText(svgFile, 'image');
    expect(svgText).toContain('光学检测管线架构');
    expect(svgText).toContain('SVG_SEARCH_TOKEN_99');
    expect(svgText).toContain('相机采集');

    expect(await extractText(bmpFile, 'image')).toBe('');
    expect(await extractText(pngFile, 'image')).toBe('');

    const svgSearchHits = searchService.search({ query: 'SVG_SEARCH_TOKEN_99' });
    expect(svgSearchHits).toHaveLength(1);
    expect(svgSearchHits[0].documentId).toBe(svgDoc.id);

    // Snapshot guard: bitmap images rejected with friendly error, SVG allowed
    expect(() => snapshotService.create(bmpDoc.id, 'v1')).toThrow(/不支持文本快照与 Diff/);
    expect(() => snapshotService.create(pngDoc.id, 'v1')).toThrow(/不支持文本快照与 Diff/);
    const svgSnap = snapshotService.create(svgDoc.id, 'svg-v1');
    expect(svgSnap.content).toContain('光学检测管线架构');

    // AI guard: bitmap returns friendly error without network request
    const fetchSpy = vi.fn();
    db.settings.update({
      ai: {
        ...db.settings.getAll().ai,
        enabled: true,
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini'
      }
    });
    const aiService = new AiService(db, fetchSpy as unknown as typeof fetch);
    const bmpAiRes = await aiService.summarizeAndTriage(bmpDoc.id);
    expect(bmpAiRes.ok).toBe(false);
    expect(bmpAiRes.error).toContain('图片');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('injects cross-origin scroll bridge into local-doc HTML responses with accurate UTF-8 Content-Length', async () => {
    const htmlDir = join(workspaceDir, 'bridge-html');
    mkdirSync(htmlDir, { recursive: true });
    const htmlFile = join(htmlDir, 'guide.html');
    const originalHtml =
      '<!doctype html><html><head><meta charset="utf-8"><title>跨源进度测试文档</title></head><body><h1 id="sec-1">第一章：中文多字节内容</h1><p>确保注入脚本后字节长度完全准确，不发生任何截断！</p></body></html>';
    writeFileSync(htmlFile, originalHtml, 'utf8');

    const doc = db.documents.create({
      title: '跨源进度测试文档',
      filePath: htmlFile,
      fileType: 'html'
    });

    const url = buildLocalDocUrl(doc.id, 'guide.html');
    const response = await handleLocalDocRequest(new Request(url), db);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');

    const rawBytes = new Uint8Array(await response.arrayBuffer());
    const contentLengthHeader = Number(response.headers.get('content-length'));
    expect(contentLengthHeader).toBe(rawBytes.byteLength);

    const decoded = Buffer.from(rawBytes).toString('utf8');
    expect(decoded).toContain(HTML_BRIDGE_SCRIPT_MARKER);
    expect(decoded).toContain('第一章：中文多字节内容');
    expect(decoded).toContain('不发生任何截断！');
    expect(decoded.endsWith('</body></html>')).toBe(true);

    // Bridge script must sit strictly before </body>
    const scriptIdx = decoded.indexOf(HTML_BRIDGE_SCRIPT_MARKER);
    const bodyCloseIdx = decoded.lastIndexOf('</body>');
    expect(scriptIdx).toBeGreaterThan(0);
    expect(scriptIdx).toBeLessThan(bodyCloseIdx);

    // Extracted inline JS must be syntactically valid JavaScript and include selection + jump-quote bridge handlers
    const scriptTag = buildHtmlBridgeScript(doc.id);
    const jsBodyMatch = /<script[^>]*>([\s\S]*?)<\/script>/.exec(scriptTag);
    expect(jsBodyMatch).not.toBeNull();
    const jsBody = jsBodyMatch![1];
    expect(() => new Function(jsBody)).not.toThrow();
    expect(jsBody).toContain("type:'selection'");
    expect(jsBody).toContain('selectionchange');
    expect(jsBody).toContain('getBoundingClientRect');
    expect(jsBody).toContain("d.type==='jump-quote'");
    expect(jsBody).toContain('findElementByQuote');
    expect(jsBody).toContain("block:'center'");
    expect(jsBody).toContain('flashElement');

    // Idempotent injection + fallback when </body> is absent
    const doubleInjected = injectHtmlBridgeScript(Buffer.from(decoded, 'utf8'), doc.id);
    expect(doubleInjected.toString('utf8')).toBe(decoded);

    const noBodyHtml = '<html><h1>No Body Tag</h1></html>';
    const injectedNoBody = injectHtmlBridgeScript(Buffer.from(noBodyHtml, 'utf8'), doc.id).toString(
      'utf8'
    );
    expect(injectedNoBody).toContain(HTML_BRIDGE_SCRIPT_MARKER);
    expect(injectedNoBody.endsWith('</html>')).toBe(true);
  });

  it('resolves Markdown __up__, __abs__, and managed originalPath fallback images while blocking non-images and HTML docs', async () => {
    // 1) Set up nested hierarchy for __up__ tests
    const sharedImgDir = join(workspaceDir, 'shared-images');
    const nestedDocDir = join(workspaceDir, 'level1', 'level2');
    const externalDir = join(rootTmpDir, 'external-assets');
    mkdirSync(sharedImgDir, { recursive: true });
    mkdirSync(nestedDocDir, { recursive: true });
    mkdirSync(externalDir, { recursive: true });

    const parentSvg = join(sharedImgDir, 'diagram.svg');
    const parentSecret = join(workspaceDir, 'parent-secret.txt');
    const mdFile = join(nestedDocDir, 'guide.md');
    const htmlFile = join(nestedDocDir, 'page.html');
    const absPng = join(externalDir, '绝对路径 图 1.png');
    const absSecret = join(externalDir, 'secret.txt');

    writeFileSync(parentSvg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', 'utf8');
    writeFileSync(parentSecret, 'TOP SECRET PARENT', 'utf8');
    writeFileSync(mdFile, '# Nested Guide\n', 'utf8');
    writeFileSync(htmlFile, '<html><body>Nested HTML</body></html>', 'utf8');
    writeFileSync(absPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    writeFileSync(absSecret, 'TOP SECRET ABS', 'utf8');

    const mdDoc = db.documents.create({ title: 'Guide', filePath: mdFile, fileType: 'md' });
    const htmlDoc = db.documents.create({ title: 'Page', filePath: htmlFile, fileType: 'html' });

    // __up__: MD image allowed
    const mdUpOk = resolveLocalDocRequest(
      `local-doc://${mdDoc.id}/__up__/2/shared-images/diagram.svg`,
      db
    );
    expect(mdUpOk.ok).toBe(true);
    if (mdUpOk.ok) {
      expect(mdUpOk.status).toBe(200);
      expect(mdUpOk.mimeType).toBe('image/svg+xml');
      expect(mdUpOk.filePath).toBe(parentSvg);
    }

    // __up__: non-image -> 403, invalid depth / nested .. -> 403, HTML doc -> 403
    const forbiddenUpUrls = [
      `local-doc://${mdDoc.id}/__up__/2/parent-secret.txt`,
      `local-doc://${mdDoc.id}/__up__/0/shared-images/diagram.svg`,
      `local-doc://${mdDoc.id}/__up__/7/shared-images/diagram.svg`,
      `local-doc://${mdDoc.id}/__up__/1/../../shared-images/diagram.svg`,
      `local-doc://${htmlDoc.id}/__up__/2/shared-images/diagram.svg`
    ];
    for (const url of forbiddenUpUrls) {
      const res = resolveLocalDocRequest(url, db);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(403);
    }

    // __abs__: MD image allowed
    const encodedAbsPng = encodeURIComponent(absPng.replace(/\\/g, '/'));
    const encodedAbsSecret = encodeURIComponent(absSecret.replace(/\\/g, '/'));
    const mdAbsOk = resolveLocalDocRequest(`local-doc://${mdDoc.id}/__abs__/${encodedAbsPng}`, db);
    expect(mdAbsOk.ok).toBe(true);
    if (mdAbsOk.ok) {
      expect(mdAbsOk.status).toBe(200);
      expect(mdAbsOk.mimeType).toBe('image/png');
      expect(mdAbsOk.filePath).toBe(absPng);
    }

    // __abs__: non-image -> 403, HTML doc -> 403
    for (const url of [
      `local-doc://${mdDoc.id}/__abs__/${encodedAbsSecret}`,
      `local-doc://${htmlDoc.id}/__abs__/${encodedAbsPng}`
    ]) {
      const res = resolveLocalDocRequest(url, db);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(403);
    }

    // __abs__: missing image -> 404
    const missingAbs = encodeURIComponent(join(externalDir, 'nope.png').replace(/\\/g, '/'));
    const mdAbsMissing = resolveLocalDocRequest(`local-doc://${mdDoc.id}/__abs__/${missingAbs}`, db);
    expect(mdAbsMissing.ok).toBe(false);
    if (!mdAbsMissing.ok) expect(mdAbsMissing.status).toBe(404);

    // 2) Managed MD fallback to dirname(originalPath) for same-dir, subdir, and __up__ images
    const bookRoot = join(workspaceDir, 'orig-book');
    const bookShared = join(bookRoot, 'shared');
    const bookChapters = join(bookRoot, 'chapters');
    const bookAssets = join(bookChapters, 'assets');
    mkdirSync(bookShared, { recursive: true });
    mkdirSync(bookAssets, { recursive: true });

    const ch1Md = join(bookChapters, 'ch1.md');
    const coverPng = join(bookChapters, 'cover.png');
    const figPng = join(bookAssets, 'fig_1.png');
    const bannerSvg = join(bookShared, 'banner.svg');
    const privateTxt = join(bookChapters, 'private.txt');

    writeFileSync(ch1Md, '# Chapter 1\n![cover](cover.png)\n', 'utf8');
    writeFileSync(coverPng, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(figPng, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(bannerSvg, '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
    writeFileSync(privateTxt, 'PRIVATE NOTE', 'utf8');

    const ingested = await ingestService.ingestPaths({ paths: [ch1Md] });
    expect(ingested.added).toHaveLength(1);
    const managed = await ingestService.adoptToManagedStorage(ingested.added[0].id);
    expect(managed).not.toBeNull();
    expect(managed!.storageMode).toBe('managed');
    expect(managed!.originalPath).toBe(ch1Md);

    // Same-dir image fallback
    const sameDirRes = resolveLocalDocRequest(`local-doc://${managed!.id}/cover.png`, db);
    expect(sameDirRes.ok).toBe(true);
    if (sameDirRes.ok) {
      expect(sameDirRes.filePath).toBe(coverPng);
      expect(sameDirRes.mimeType).toBe('image/png');
    }

    // Subdir image fallback
    const subDirRes = resolveLocalDocRequest(`local-doc://${managed!.id}/assets/fig_1.png`, db);
    expect(subDirRes.ok).toBe(true);
    if (subDirRes.ok) {
      expect(subDirRes.filePath).toBe(figPng);
    }

    // Parent __up__ image fallback
    const upFallbackRes = resolveLocalDocRequest(
      `local-doc://${managed!.id}/__up__/1/shared/banner.svg`,
      db
    );
    expect(upFallbackRes.ok).toBe(true);
    if (upFallbackRes.ok) {
      expect(upFallbackRes.filePath).toBe(bannerSvg);
      expect(upFallbackRes.mimeType).toBe('image/svg+xml');
    }

    // Non-image in originalPath directory is NOT served via fallback
    const privateRes = resolveLocalDocRequest(`local-doc://${managed!.id}/private.txt`, db);
    expect(privateRes.ok).toBe(false);
    if (!privateRes.ok) expect(privateRes.status).toBe(404);
  });
});
