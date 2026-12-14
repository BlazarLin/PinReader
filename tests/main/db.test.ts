import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkbenchDatabase } from '@main/db';

describe('WorkbenchDatabase (SQLite + FTS5)', () => {
  let db: WorkbenchDatabase;

  beforeEach(() => {
    db = new WorkbenchDatabase(':memory:');
  });

  afterEach(() => {
    db.close();
  });

  it('initializes schema cleanly and runs migrations idempotently on file-backed DB', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docwb-db-test-'));
    const dbPath = join(dir, 'nested', 'workbench.db');
    try {
      const first = new WorkbenchDatabase(dbPath);
      const doc = first.documents.create({
        title: 'Persistence Spec',
        filePath: 'E:\\Docs\\spec.md',
        fileType: 'md'
      });
      first.close();

      // Re-opening should skip already-applied migration and preserve data
      const second = new WorkbenchDatabase(dbPath);
      const loaded = second.documents.getById(doc.id);
      expect(loaded?.title).toBe('Persistence Spec');
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('supports documents CRUD, path deduplication, status flow, progress, and directory summary', () => {
    const doc1 = db.documents.create({
      title: '订单模块需求说明书',
      filePath: 'E:\\Projects\\OrderApp\\docs\\PRD-v2.pdf',
      fileType: 'pdf',
      category: 'requirement',
      fileSize: 102400,
      fileMtimeMs: 1700000000000,
      contentHash: 'hash-prd-v2'
    });

    expect(doc1.status).toBe('unread');
    expect(doc1.storageMode).toBe('linked');
    expect(doc1.linkStatus).toBe('ok');
    expect(doc1.progressType).toBe('pdf_page');

    // Path deduplication lookup (case-insensitive on Windows)
    const foundByPath = db.documents.getByPath('e:/projects/orderapp/docs/prd-v2.pdf');
    expect(foundByPath?.id).toBe(doc1.id);

    // Duplicate normalized_path insert violates UNIQUE constraint
    expect(() =>
      db.documents.create({
        title: 'Duplicate PRD',
        filePath: 'e:\\projects\\orderapp\\docs\\PRD-v2.pdf',
        fileType: 'pdf'
      })
    ).toThrow();

    // Progress update auto-promotes unread -> reading
    const readingDoc = db.documents.updateProgress(
      doc1.id,
      'pdf_page',
      { page: 14, totalPages: 36, zoom: 1.25, percent: 38.9 },
      true
    );
    expect(readingDoc?.status).toBe('reading');
    expect(readingDoc?.progress.page).toBe(14);
    expect(readingDoc?.lastOpenedAt).not.toBeNull();

    // Mark done sets completedAt
    const doneDoc = db.documents.updateStatus(doc1.id, 'done');
    expect(doneDoc?.status).toBe('done');
    expect(doneDoc?.completedAt).not.toBeNull();

    // Add second doc in same dir and third in another dir
    const doc2 = db.documents.create({
      title: '架构设计文档',
      filePath: 'E:\\Projects\\OrderApp\\docs\\arch.md',
      fileType: 'md',
      category: 'tech'
    });
    const doc3 = db.documents.create({
      title: '构建压测报告',
      filePath: 'E:\\Reports\\bench.html',
      fileType: 'html',
      category: 'dev'
    });

    // Filter queries
    expect(db.documents.list({ status: 'unread' }).map((d) => d.id)).toHaveLength(2);
    expect(db.documents.list({ category: 'tech' }).map((d) => d.id)).toEqual([doc2.id]);
    expect(db.documents.list({ fileType: 'html' }).map((d) => d.id)).toEqual([doc3.id]);

    // Batch category update
    const updatedBatch = db.documents.updateCategoryBatch([doc2.id, doc3.id], 'requirement');
    expect(updatedBatch.every((d) => d.category === 'requirement')).toBe(true);

    // Directory summaries
    const dirs = db.documents.listDirectories();
    expect(dirs).toHaveLength(2);
    expect(dirs[0].count).toBe(2);
    expect(dirs[0].unreadCount).toBe(1);

    // Delete & batch delete
    expect(db.documents.delete(doc3.id)).toBe(true);
    expect(db.documents.getById(doc3.id)).toBeNull();
    expect(db.documents.deleteBatch([doc1.id, doc2.id])).toBe(2);
    expect(db.documents.list()).toHaveLength(0);
  });

  it('supports tags CRUD and many-to-many document filtering', () => {
    const tBackend = db.tags.create('Backend', '#10b981');
    const tUrgent = db.tags.create('v2.1', '#ef4444');
    // Case-insensitive dedup returns existing tag
    expect(db.tags.create('backend').id).toBe(tBackend.id);

    const doc1 = db.documents.create({
      title: 'API Gateway Design',
      filePath: 'E:\\Docs\\gateway.md',
      fileType: 'md',
      tagIds: [tBackend.id, tUrgent.id]
    });
    const doc2 = db.documents.create({
      title: 'Frontend Guide',
      filePath: 'E:\\Docs\\frontend.md',
      fileType: 'md',
      tagIds: [tUrgent.id]
    });

    expect(doc1.tags.map((t) => t.name)).toEqual(['Backend', 'v2.1']);
    expect(db.documents.list({ tagIds: [tBackend.id, tUrgent.id] }).map((d) => d.id)).toEqual([
      doc1.id
    ]);
    expect(db.documents.list({ tagIds: [tUrgent.id] })).toHaveLength(2);

    const listedTags = db.tags.list();
    const urgentCount = listedTags.find((t) => t.id === tUrgent.id)?.documentCount;
    expect(urgentCount).toBe(2);

    // Update & delete tag cascades document_tags
    const renamed = db.tags.update(tBackend.id, { name: 'Core-Backend', color: '#6366f1' });
    expect(renamed?.name).toBe('Core-Backend');
    expect(db.tags.delete(tUrgent.id)).toBe(true);
    expect(db.documents.getById(doc2.id)?.tags).toHaveLength(0);
  });

  it('supports reading notes with structured anchors and cascade deletion', () => {
    const doc = db.documents.create({
      title: 'Protocol Spec',
      filePath: 'E:\\Docs\\protocol.pdf',
      fileType: 'pdf'
    });

    const note = db.notes.create({
      documentId: doc.id,
      title: '重试策略注意点',
      content: '指数退避最大 30s，需区分幂等与非幂等接口。',
      anchor: { type: 'pdf_page', page: 12, quote: 'Exponential backoff capped at 30s' }
    });

    expect(note.anchor?.page).toBe(12);
    expect(db.notes.listByDocument(doc.id)).toHaveLength(1);

    const updated = db.notes.update({
      id: note.id,
      content: '更新后的结论：指数退避最大 60s。'
    });
    expect(updated?.content).toContain('60s');
    expect(db.notes.getCombinedNotesText(doc.id)).toContain('重试策略注意点');

    db.documents.delete(doc.id);
    expect(db.notes.listByDocument(doc.id)).toHaveLength(0);
  });

  it('supports cross-document notes listAll filtering, countAll, update anchor preservation, and delete', () => {
    const docTech = db.documents.create({
      title: '分布式锁实现原理',
      filePath: 'E:\\Docs\\dist-lock.md',
      fileType: 'md',
      category: 'tech'
    });
    const docReq = db.documents.create({
      title: '库存扣减需求文档',
      filePath: 'E:\\Docs\\stock-prd.pdf',
      fileType: 'pdf',
      category: 'requirement'
    });

    const n1 = db.notes.create({
      documentId: docTech.id,
      title: 'Redlock 争议要点',
      content: '时钟漂移可能导致锁提前失效',
      anchor: {
        type: 'heading',
        headingId: 'clock-drift',
        headingText: '时钟漂移',
        percent: 42,
        quote: 'Clock drift across nodes breaks lease safety'
      }
    });
    const n2 = db.notes.create({
      documentId: docReq.id,
      title: '超卖兜底规则',
      content: '数据库乐观锁版本号校验必须开启',
      anchor: {
        type: 'pdf_page',
        page: 5,
        quote: 'Optimistic locking prevents oversell'
      }
    });

    expect(db.notes.countAll()).toBe(2);
    const all = db.notes.listAll();
    expect(all).toHaveLength(2);
    expect(all.find((n) => n.id === n1.id)?.documentTitle).toBe('分布式锁实现原理');
    expect(all.find((n) => n.id === n1.id)?.documentFileType).toBe('md');
    expect(all.find((n) => n.id === n1.id)?.documentCategory).toBe('tech');
    expect(all.find((n) => n.id === n1.id)?.documentLinkStatus).toBe('ok');
    expect(all.find((n) => n.id === n1.id)?.documentFilePath).toBe('E:\\Docs\\dist-lock.md');

    // Filter by documentId
    expect(db.notes.listAll({ documentId: docReq.id }).map((n) => n.id)).toEqual([n2.id]);

    // Filter by category
    expect(db.notes.listAll({ category: 'tech' }).map((n) => n.id)).toEqual([n1.id]);
    expect(db.notes.listAll({ category: 'dev' })).toHaveLength(0);

    // Query fuzzy match across title, content, anchor_json (quote), and document title
    expect(db.notes.listAll({ query: 'Redlock' }).map((n) => n.id)).toEqual([n1.id]);
    expect(db.notes.listAll({ query: '乐观锁' }).map((n) => n.id)).toEqual([n2.id]);
    expect(db.notes.listAll({ query: 'lease safety' }).map((n) => n.id)).toEqual([n1.id]);
    expect(db.notes.listAll({ query: '库存扣减' }).map((n) => n.id)).toEqual([n2.id]);

    // Update preserves anchor coordinates while updating title/content/quote
    const updated = db.notes.update({
      id: n1.id,
      title: 'Redlock 争议要点（已复核）',
      content: '时钟漂移与 GC 停顿都需考虑',
      anchor: {
        ...n1.anchor!,
        quote: 'Updated quote on lease safety'
      }
    });
    expect(updated?.title).toBe('Redlock 争议要点（已复核）');
    expect(updated?.anchor?.headingId).toBe('clock-drift');
    expect(updated?.anchor?.percent).toBe(42);
    expect(updated?.anchor?.quote).toBe('Updated quote on lease safety');

    // Delete removes single note and updates countAll
    expect(db.notes.delete(n2.id)).toBe(true);
    expect(db.notes.countAll()).toBe(1);
    expect(db.notes.listAll().map((n) => n.id)).toEqual([n1.id]);
  });

  it('supports watch folders CRUD and path deduplication', () => {
    const wf = db.watchFolders.create({
      dirPath: 'E:\\Incoming\\PRDs',
      defaultCategory: 'requirement',
      recursive: true,
      enabled: true
    });
    expect(wf.defaultCategory).toBe('requirement');
    expect(wf.recursive).toBe(true);

    // Duplicate path returns existing record
    expect(db.watchFolders.create({ dirPath: 'e:/incoming/prds' }).id).toBe(wf.id);

    const toggled = db.watchFolders.update({ id: wf.id, enabled: false, lastScanAt: 1700000123 });
    expect(toggled?.enabled).toBe(false);
    expect(toggled?.lastScanAt).toBe(1700000123);

    expect(db.watchFolders.list()).toHaveLength(1);
    expect(db.watchFolders.delete(wf.id)).toBe(true);
    expect(db.watchFolders.list()).toHaveLength(0);
  });

  it('supports bidirectional document links with peer hydration and self-link guard', () => {
    const prd = db.documents.create({
      title: '支付重构 PRD',
      filePath: 'E:\\Docs\\pay-prd.pdf',
      fileType: 'pdf',
      category: 'requirement'
    });
    const design = db.documents.create({
      title: '支付状态机架构设计',
      filePath: 'E:\\Docs\\pay-design.md',
      fileType: 'md',
      category: 'tech'
    });

    expect(() =>
      db.links.create({ sourceDocId: prd.id, targetDocId: prd.id, relation: 'related' })
    ).toThrow();

    const link = db.links.create({
      sourceDocId: prd.id,
      targetDocId: design.id,
      relation: 'design',
      note: '对应技术设计方案'
    });

    // Duplicate link is idempotent
    expect(
      db.links.create({ sourceDocId: prd.id, targetDocId: design.id, relation: 'design' }).id
    ).toBe(link.id);

    // Visible from both ends with hydrated peer summaries
    const fromPrd = db.links.listForDocument(prd.id);
    const fromDesign = db.links.listForDocument(design.id);
    expect(fromPrd).toHaveLength(1);
    expect(fromDesign).toHaveLength(1);
    expect(fromPrd[0].targetDoc?.title).toBe('支付状态机架构设计');
    expect(fromDesign[0].sourceDoc?.title).toBe('支付重构 PRD');

    expect(db.links.delete(link.id)).toBe(true);
    expect(db.links.listForDocument(prd.id)).toHaveLength(0);
  });

  it('supports document snapshots and app settings / session persistence', () => {
    const doc = db.documents.create({
      title: 'Release Notes',
      filePath: 'E:\\Docs\\release.txt',
      fileType: 'txt'
    });

    const snap1 = db.snapshots.create({
      documentId: doc.id,
      label: 'v1.0',
      content: 'line 1\nline 2',
      contentHash: 'h1'
    });
    const snap2 = db.snapshots.create({
      documentId: doc.id,
      label: 'v1.1',
      content: 'line 1\nline 2 updated\nline 3',
      contentHash: 'h2'
    });

    const snaps = db.snapshots.listByDocument(doc.id);
    expect(snaps).toHaveLength(2);
    expect(snaps.map((s) => s.id)).toContain(snap1.id);
    expect(snaps.map((s) => s.id)).toContain(snap2.id);

    // Settings merge & session save
    const defaults = db.settings.getAll();
    expect(defaults.ai.enabled).toBe(false);
    expect(defaults.externalEditorCommand).toBe('code');

    const updatedSettings = db.settings.update({
      theme: 'dark',
      ai: {
        ...defaults.ai,
        enabled: true,
        provider: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:7b'
      }
    });
    expect(updatedSettings.theme).toBe('dark');
    expect(updatedSettings.ai.provider).toBe('ollama');
    expect(db.settings.getAll().ai.model).toBe('qwen2.5:7b');

    const savedSession = db.settings.saveSession({
      activeView: 'reader',
      tabs: [{ documentId: doc.id, openedAt: 1700000000 }],
      activeTabDocId: doc.id,
      splitEnabled: true,
      secondaryTabDocId: null,
      sidebarCollapsed: false,
      notesPanelOpen: true
    });
    expect(savedSession.splitEnabled).toBe(true);
    expect(db.settings.getSession().activeTabDocId).toBe(doc.id);
  });

  it('supports FTS5 full-text search (Chinese trigram, English, short-term fallback, filters, and delete trigger)', () => {
    const tagSqlite = db.tags.create('SQLite');
    const doc1 = db.documents.create({
      title: 'Electron 工作台架构方案',
      filePath: 'E:\\Docs\\arch\\workbench.md',
      fileType: 'md',
      category: 'tech',
      tagIds: [tagSqlite.id],
      summary: '基于 Electron 与本地数据库的文档管理方案'
    });
    db.notes.create({
      documentId: doc1.id,
      title: '索引备注',
      content: '记得验证中文全文检索与高亮片段'
    });
    db.syncDocumentSearchIndex(
      doc1.id,
      '# 架构说明\n使用 SQLite FTS5 trigram 实现毫秒级全文检索，并支持 local-doc 协议隔离。'
    );

    const doc2 = db.documents.create({
      title: '订单超时退款 PRD',
      filePath: 'E:\\Docs\\prd\\refund.pdf',
      fileType: 'pdf',
      category: 'requirement'
    });
    db.syncDocumentSearchIndex(
      doc2.id,
      '当用户支付超时 15 分钟后自动关闭订单并触发错误码 ERR_ORDER_TIMEOUT 告警。'
    );

    // 1) Chinese >= 3 chars via FTS5 trigram
    const zhHits = db.search.search({ query: '全文检索' });
    expect(zhHits).toHaveLength(1);
    expect(zhHits[0].documentId).toBe(doc1.id);
    expect(zhHits[0].matchedIn).toContain('content');
    expect(zhHits[0].matchedIn).toContain('notes');
    expect(zhHits[0].snippet).toContain('<mark>全文检索</mark>');

    // 2) English error code via FTS5 trigram
    const codeHits = db.search.search({ query: 'ERR_ORDER_TIMEOUT' });
    expect(codeHits).toHaveLength(1);
    expect(codeHits[0].documentId).toBe(doc2.id);

    // 3) Short 2-char Chinese query via transparent LIKE fallback
    const shortHits = db.search.search({ query: '架构' });
    expect(shortHits).toHaveLength(1);
    expect(shortHits[0].documentId).toBe(doc1.id);
    expect(shortHits[0].matchedIn).toContain('title');

    // 4) Filter narrowing by category / tag
    expect(db.search.search({ query: '架构', category: 'requirement' })).toHaveLength(0);
    expect(db.search.search({ query: '全文检索', tagIds: [tagSqlite.id] })).toHaveLength(1);

    // 5) Deleting document automatically removes FTS5 entry via trigger
    db.documents.delete(doc1.id);
    expect(db.search.search({ query: '全文检索' })).toHaveLength(0);
  });
});
