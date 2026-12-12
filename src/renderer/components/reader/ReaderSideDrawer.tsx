import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Camera,
  Check,
  Clock,
  CornerDownRight,
  Edit3,
  FileDiff,
  GitCompareArrows,
  Link2,
  Loader2,
  MessageSquareText,
  Plus,
  Quote,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  X
} from 'lucide-react';
import type {
  AiConfig,
  AiSummaryResult,
  DiffResult,
  DocumentCategory,
  DocumentLink,
  DocumentLinkRelation,
  DocumentRecord,
  DocumentSnapshot,
  NoteAnchor,
  ReadingNote,
  ReadingProgress
} from '@shared/types';
import { api } from '@renderer/lib/api';
import { formatAnchorBadge, resolveNoteDisplay } from '@shared/noteDisplay';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import type { ViewerSelectionDetail } from '@renderer/viewers/types';
import type { DrawerTab } from './ReaderToolbar';

export interface PendingAnnotateDraft {
  detail: NonNullable<ViewerSelectionDetail>;
  nonce: number;
}

export interface ReaderSideDrawerProps {
  doc: DocumentRecord;
  allDocuments?: DocumentRecord[];
  activeTab: DrawerTab;
  currentProgress: ReadingProgress;
  selectedText: string;
  selectionDetail?: ViewerSelectionDetail;
  pendingAnnotateDraft?: PendingAnnotateDraft | null;
  notesRefreshTick?: number;
  onSelectTab: (tab: DrawerTab) => void;
  onClose: () => void;
  onClearSelectedText?: () => void;
  onClearAnnotateDraft?: () => void;
  onNotesCountChange?: (count: number) => void;
  onJumpToAnchor: (anchor: NoteAnchor) => void;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onOpenDocument?: (docId: string) => void;
}

const RELATION_META: Record<DocumentLinkRelation, { label: string; badgeClass: string }> = {
  requirement: { label: '需求文档', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  design: { label: '设计方案', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' },
  implementation: { label: '开发实现', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  test: { label: '测试报告', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  reference: { label: '参考资料', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  related: { label: '相关文档', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' }
};

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  tech: '技术',
  requirement: '需求',
  dev: '开发',
  uncategorized: '未分类'
};

interface QaHistoryItem {
  id: string;
  question: string;
  selectedText?: string;
  answer: string;
  createdAt: number;
}

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isBitmapImageDoc(doc: DocumentRecord): boolean {
  return doc.fileType === 'image' && !/\.svg$/i.test(doc.filePath);
}

function buildCurrentAnchor(
  doc: DocumentRecord,
  progress: ReadingProgress,
  quote?: string
): NoteAnchor {
  const trimmedQuote = quote?.trim() ? quote.trim().slice(0, 280) : undefined;
  if (doc.fileType === 'image') {
    return {
      type: trimmedQuote ? 'selection' : 'document',
      quote: trimmedQuote
    };
  }
  if (doc.fileType === 'pdf' && typeof progress.page === 'number') {
    return {
      type: 'pdf_page',
      page: progress.page,
      percent: progress.percent,
      quote: trimmedQuote
    };
  }
  if (progress.headingId) {
    return {
      type: 'heading',
      headingId: progress.headingId,
      headingText: progress.headingText,
      percent: progress.percent,
      quote: trimmedQuote
    };
  }
  if (doc.fileType === 'txt' && typeof progress.line === 'number') {
    return {
      type: 'line',
      line: progress.line,
      percent: progress.percent,
      quote: trimmedQuote
    };
  }
  if (typeof progress.percent === 'number') {
    return {
      type: trimmedQuote ? 'selection' : 'scroll',
      percent: progress.percent,
      quote: trimmedQuote
    };
  }
  return {
    type: trimmedQuote ? 'selection' : 'document',
    quote: trimmedQuote
  };
}

export function ReaderSideDrawer({
  doc,
  allDocuments,
  activeTab,
  currentProgress,
  selectedText,
  selectionDetail,
  pendingAnnotateDraft,
  notesRefreshTick = 0,
  onSelectTab,
  onClose,
  onClearSelectedText,
  onClearAnnotateDraft,
  onNotesCountChange,
  onJumpToAnchor,
  onDocumentUpdated,
  onOpenDocument
}: ReaderSideDrawerProps) {
  const bumpNotesRevision = useWorkbenchStore((s) => s.bumpNotesRevision);
  // ---------------- Tab 1: Notes & Summary ----------------
  const [summaryDraft, setSummaryDraft] = useState<string>(doc.summary);
  const [savingSummary, setSavingSummary] = useState<boolean>(false);
  const [summarySavedTick, setSummarySavedTick] = useState<boolean>(false);

  const [notes, setNotes] = useState<ReadingNote[]>([]);
  const [notesLoading, setNotesLoading] = useState<boolean>(false);
  const [noteTitle, setNoteTitle] = useState<string>('');
  const [noteContent, setNoteContent] = useState<string>('');
  const [bindAnchor, setBindAnchor] = useState<boolean>(true);
  const [includeQuote, setIncludeQuote] = useState<boolean>(true);
  const [creatingNote, setCreatingNote] = useState<boolean>(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState<string>('');
  const [draftSelection, setDraftSelection] = useState<NonNullable<ViewerSelectionDetail> | null>(
    () => pendingAnnotateDraft?.detail ?? null
  );

  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const consumedDraftNonceRef = useRef<number>(pendingAnnotateDraft?.nonce ?? 0);
  const onNotesCountChangeRef = useRef(onNotesCountChange);
  onNotesCountChangeRef.current = onNotesCountChange;

  // ---------------- Tab 2: Document Links ----------------
  const [links, setLinks] = useState<DocumentLink[]>([]);
  const [linksLoading, setLinksLoading] = useState<boolean>(false);
  const [fallbackDocs, setFallbackDocs] = useState<DocumentRecord[]>([]);
  const [linkSearch, setLinkSearch] = useState<string>('');
  const [targetDocId, setTargetDocId] = useState<string>('');
  const [linkRelation, setLinkRelation] = useState<DocumentLinkRelation>('related');
  const [linkNote, setLinkNote] = useState<string>('');
  const [creatingLink, setCreatingLink] = useState<boolean>(false);

  // ---------------- Tab 3: Snapshots & Diff ----------------
  const [snapshots, setSnapshots] = useState<DocumentSnapshot[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState<boolean>(false);
  const [snapshotLabel, setSnapshotLabel] = useState<string>('');
  const [creatingSnapshot, setCreatingSnapshot] = useState<boolean>(false);
  const [diffBaseId, setDiffBaseId] = useState<string>('');
  const [diffTargetId, setDiffTargetId] = useState<string>('current');
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState<boolean>(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  // ---------------- Tab 4: AI Assistant ----------------
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null);
  const [aiConfigLoading, setAiConfigLoading] = useState<boolean>(false);
  const [aiSummary, setAiSummary] = useState<AiSummaryResult | null>(null);
  const [aiSummarizing, setAiSummarizing] = useState<boolean>(false);
  const [aiSummaryError, setAiSummaryError] = useState<string | null>(null);
  const [adoptingAi, setAdoptingAi] = useState<boolean>(false);
  const [adoptedHint, setAdoptedHint] = useState<string | null>(null);

  const [qaInput, setQaInput] = useState<string>('');
  const [useSelectionForQa, setUseSelectionForQa] = useState<boolean>(true);
  const [qaLoading, setQaLoading] = useState<boolean>(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaHistory, setQaHistory] = useState<QaHistoryItem[]>([]);

  // Sync summary draft & reset per-doc transient states when switching documents
  useEffect(() => {
    setSummaryDraft(doc.summary);
  }, [doc.id, doc.summary]);

  useEffect(() => {
    setDiffResult(null);
    setDiffError(null);
    setDiffBaseId('');
    setDiffTargetId('current');
    setAiSummary(null);
    setAiSummaryError(null);
    setAdoptedHint(null);
    setQaHistory([]);
    setQaError(null);
    setEditingNoteId(null);
    setDraftSelection(null);
  }, [doc.id]);

  // Apply incoming "摘录并写批注" draft and focus the annotation textarea immediately
  useEffect(() => {
    if (!pendingAnnotateDraft) return;
    if (pendingAnnotateDraft.nonce !== consumedDraftNonceRef.current || !draftSelection) {
      consumedDraftNonceRef.current = pendingAnnotateDraft.nonce;
      setDraftSelection(pendingAnnotateDraft.detail);
      setBindAnchor(true);
      setIncludeQuote(true);
    }
    if (activeTab === 'notes') {
      const raf = window.requestAnimationFrame(() => {
        noteTextareaRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [pendingAnnotateDraft, activeTab, draftSelection]);

  // Load Notes when notes tab is open or refreshed externally
  const loadNotes = useCallback(async () => {
    setNotesLoading(true);
    try {
      const list = await api.notes.list(doc.id);
      setNotes(list);
      onNotesCountChangeRef.current?.(list.length);
    } finally {
      setNotesLoading(false);
    }
  }, [doc.id]);

  useEffect(() => {
    if (activeTab === 'notes') {
      void loadNotes();
    }
  }, [activeTab, notesRefreshTick, loadNotes]);

  // Load Links & candidate documents when links tab is open
  const loadLinks = useCallback(async () => {
    setLinksLoading(true);
    try {
      const list = await api.links.listForDoc(doc.id);
      setLinks(list);
    } finally {
      setLinksLoading(false);
    }
  }, [doc.id]);

  useEffect(() => {
    if (activeTab === 'links') {
      void loadLinks();
      if (!allDocuments || allDocuments.length === 0) {
        api.docs
          .list()
          .then((list) => setFallbackDocs(list))
          .catch(() => {
            // ignore
          });
      }
    }
  }, [activeTab, allDocuments, loadLinks]);

  const isBitmapImage = isBitmapImageDoc(doc);
  const snapshotsUnsupported = doc.fileType === 'pdf' || isBitmapImage;

  // Load Snapshots when snapshots tab is open (for text formats & SVG)
  const loadSnapshots = useCallback(async () => {
    if (snapshotsUnsupported) return;
    setSnapshotsLoading(true);
    try {
      const list = await api.snapshots.list(doc.id);
      setSnapshots(list);
      if (list.length > 0 && !diffBaseId) {
        setDiffBaseId(list[0].id);
      }
    } finally {
      setSnapshotsLoading(false);
    }
  }, [doc.id, snapshotsUnsupported, diffBaseId]);

  useEffect(() => {
    if (activeTab === 'snapshots') {
      void loadSnapshots();
    }
  }, [activeTab, loadSnapshots]);

  // Load AI settings when AI tab is open
  const loadAiSettings = useCallback(async () => {
    setAiConfigLoading(true);
    try {
      const settings = await api.settings.getAll();
      setAiConfig(settings.ai);
    } finally {
      setAiConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'ai') {
      void loadAiSettings();
    }
  }, [activeTab, loadAiSettings]);

  // ---------------- Handlers: Notes ----------------
  const activeSelection = draftSelection ?? selectionDetail ?? null;
  const activeQuoteText = (activeSelection?.text ?? selectedText).trim();

  const liveAnchor = useMemo(() => {
    if (includeQuote && activeSelection) {
      return {
        ...activeSelection.anchor,
        type: 'selection' as const,
        quote: activeSelection.text.trim().slice(0, 400)
      };
    }
    return buildCurrentAnchor(doc, currentProgress, includeQuote ? activeQuoteText : undefined);
  }, [doc, currentProgress, includeQuote, activeSelection, activeQuoteText]);

  const handleSaveSummary = async () => {
    setSavingSummary(true);
    try {
      const updated = await api.docs.update(doc.id, { summary: summaryDraft.trim() });
      if (updated) {
        onDocumentUpdated?.(updated);
      }
      setSummarySavedTick(true);
      window.setTimeout(() => setSummarySavedTick(false), 1600);
    } finally {
      setSavingSummary(false);
    }
  };

  const submitCreateNote = async () => {
    const trimmedComment = noteContent.trim();
    const attachedQuote = includeQuote && activeQuoteText ? activeQuoteText : '';
    const finalContent = trimmedComment || attachedQuote;
    if (!finalContent || creatingNote) return;

    const finalAnchor = bindAnchor ? liveAnchor : null;
    const finalTitle = noteTitle.trim();

    setCreatingNote(true);
    try {
      const created = await api.notes.create({
        documentId: doc.id,
        title: finalTitle,
        content: finalContent,
        anchor: finalAnchor
      });
      setNotes((prev) => {
        const next = [created, ...prev];
        onNotesCountChangeRef.current?.(next.length);
        return next;
      });
      setNoteTitle('');
      setNoteContent('');
      setDraftSelection(null);
      onClearAnnotateDraft?.();
      onClearSelectedText?.();
      bumpNotesRevision();
    } finally {
      setCreatingNote(false);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCreateNote();
  };

  const handleSaveNoteEdit = async (noteId: string) => {
    const body = editingNoteContent.trim();
    if (!body) return;
    const updated = await api.notes.update({ id: noteId, content: body });
    if (updated) {
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      bumpNotesRevision();
    }
    setEditingNoteId(null);
  };

  const handleDeleteNote = async (noteId: string) => {
    const res = await api.notes.delete(noteId);
    if (res.ok) {
      setNotes((prev) => {
        const next = prev.filter((n) => n.id !== noteId);
        onNotesCountChangeRef.current?.(next.length);
        return next;
      });
      bumpNotesRevision();
    }
  };

  // ---------------- Handlers: Links ----------------
  const candidateDocs = useMemo(() => {
    const pool = allDocuments && allDocuments.length > 0 ? allDocuments : fallbackDocs;
    const q = linkSearch.trim().toLowerCase();
    return pool.filter((item) => {
      if (item.id === doc.id) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.filePath.toLowerCase().includes(q);
    });
  }, [allDocuments, fallbackDocs, doc.id, linkSearch]);

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetDocId) return;
    setCreatingLink(true);
    try {
      await api.links.create({
        sourceDocId: doc.id,
        targetDocId,
        relation: linkRelation,
        note: linkNote.trim() || undefined
      });
      setTargetDocId('');
      setLinkNote('');
      await loadLinks();
    } finally {
      setCreatingLink(false);
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    const res = await api.links.delete(linkId);
    if (res.ok) {
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
    }
  };

  // ---------------- Handlers: Snapshots & Diff ----------------
  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (snapshotsUnsupported) return;
    setCreatingSnapshot(true);
    try {
      const created = await api.snapshots.create({
        documentId: doc.id,
        label: snapshotLabel.trim() || undefined
      });
      setSnapshots((prev) => [created, ...prev]);
      setSnapshotLabel('');
      setDiffBaseId(created.id);
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    const res = await api.snapshots.delete(snapshotId);
    if (res.ok) {
      setSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
      if (diffBaseId === snapshotId) {
        setDiffBaseId('');
        setDiffResult(null);
      }
      if (diffTargetId === snapshotId) {
        setDiffTargetId('current');
      }
    }
  };

  const handleRunDiff = async (baseId = diffBaseId, targetId = diffTargetId) => {
    if (!baseId) return;
    setDiffLoading(true);
    setDiffError(null);
    try {
      const result = await api.snapshots.diff({
        documentId: doc.id,
        baseSnapshotId: baseId,
        targetSnapshotId: targetId
      });
      setDiffResult(result);
    } catch (err: unknown) {
      setDiffError(err instanceof Error ? err.message : '生成 Diff 失败');
    } finally {
      setDiffLoading(false);
    }
  };

  // ---------------- Handlers: AI ----------------
  const handleGenerateAiSummary = async () => {
    setAiSummarizing(true);
    setAiSummaryError(null);
    setAdoptedHint(null);
    try {
      const res = await api.ai.summarize(doc.id);
      if (!res.ok) {
        setAiSummaryError(res.error || 'AI 速读生成失败，请检查模型配置');
      } else {
        setAiSummary(res);
      }
    } catch (err: unknown) {
      setAiSummaryError(err instanceof Error ? err.message : '调用 AI 接口失败');
    } finally {
      setAiSummarizing(false);
    }
  };

  const handleAdoptAiSuggestions = async (mode: 'summary' | 'category' | 'tags' | 'all') => {
    if (!aiSummary) return;
    setAdoptingAi(true);
    setAdoptedHint(null);
    try {
      let latestDoc: DocumentRecord | null = null;

      if ((mode === 'summary' || mode === 'all') && aiSummary.oneLiner) {
        latestDoc = await api.docs.update(doc.id, { summary: aiSummary.oneLiner });
        setSummaryDraft(aiSummary.oneLiner);
      }

      if ((mode === 'category' || mode === 'all') && aiSummary.suggestedCategory) {
        const updatedList = await api.docs.updateCategory([doc.id], aiSummary.suggestedCategory);
        if (updatedList[0]) latestDoc = updatedList[0];
      }

      if (
        (mode === 'tags' || mode === 'all') &&
        aiSummary.suggestedTags &&
        aiSummary.suggestedTags.length > 0
      ) {
        const existingTags = await api.tags.list();
        const tagByName = new Map(existingTags.map((t) => [t.name.toLowerCase(), t]));
        const nextTagIds = new Set(doc.tags.map((t) => t.id));

        for (const rawName of aiSummary.suggestedTags) {
          const clean = rawName.trim();
          if (!clean) continue;
          const found = tagByName.get(clean.toLowerCase());
          if (found) {
            nextTagIds.add(found.id);
          } else {
            const createdTag = await api.tags.create(clean);
            tagByName.set(createdTag.name.toLowerCase(), createdTag);
            nextTagIds.add(createdTag.id);
          }
        }

        const taggedDoc = await api.tags.setForDoc(doc.id, Array.from(nextTagIds));
        if (taggedDoc) latestDoc = taggedDoc;
      }

      if (latestDoc) {
        onDocumentUpdated?.(latestDoc);
      }
      setAdoptedHint(
        mode === 'all'
          ? '已采纳摘要、分类与标签'
          : mode === 'summary'
            ? '已写入文档一句话摘要'
            : mode === 'category'
              ? '已更新文档分类'
              : '已写入建议标签'
      );
      window.setTimeout(() => setAdoptedHint(null), 2400);
    } finally {
      setAdoptingAi(false);
    }
  };

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = qaInput.trim();
    if (!question || qaLoading) return;

    setQaLoading(true);
    setQaError(null);
    const attachedSelection = useSelectionForQa && selectedText.trim() ? selectedText.trim() : undefined;

    try {
      const res = await api.ai.qa({
        documentId: doc.id,
        question,
        selectedText: attachedSelection
      });
      if (!res.ok) {
        setQaError(res.error || 'AI 问答调用失败');
      } else {
        setQaHistory((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            question,
            selectedText: attachedSelection,
            answer: res.answer,
            createdAt: res.generatedAt || Date.now()
          }
        ]);
        setQaInput('');
      }
    } catch (err: unknown) {
      setQaError(err instanceof Error ? err.message : 'AI 问答请求异常');
    } finally {
      setQaLoading(false);
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-slate-200 bg-white sm:w-[344px]">
      {/* Drawer Header Tabs */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/70 px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          {(
            [
              { id: 'notes', label: '笔记', icon: StickyNote },
              { id: 'links', label: '关联', icon: Link2 },
              { id: 'snapshots', label: '快照', icon: GitCompareArrows },
              { id: 'ai', label: 'AI', icon: Sparkles }
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700"
          title="收起右侧抽屉"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Drawer Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {/* ================= TAB 1: NOTES ================= */}
        {activeTab === 'notes' && (
          <div className="space-y-3">
            {/* One-liner Summary */}
            <section className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">一句话摘要</span>
                <button
                  type="button"
                  disabled={savingSummary || summaryDraft.trim() === doc.summary.trim()}
                  onClick={() => void handleSaveSummary()}
                  className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {savingSummary ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : summarySavedTick ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Save className="h-3 w-3" />
                  )}
                  <span>{summarySavedTick ? '已保存' : '保存'}</span>
                </button>
              </div>
              <textarea
                rows={2}
                value={summaryDraft}
                onChange={(e) => setSummaryDraft(e.target.value)}
                placeholder="用一句话概括这份文档的核心结论，主页卡片将优先展示..."
                className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
            </section>

            {/* New Excerpt / Note Form */}
            <section className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">新建锚点笔记 / 摘录</span>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-500">
                  <input
                    type="checkbox"
                    checked={bindAnchor}
                    onChange={(e) => setBindAnchor(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>绑定当前位置</span>
                </label>
              </div>

              {bindAnchor && (
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                    <Bookmark className="h-2.5 w-2.5" />
                    {formatAnchorBadge(liveAnchor)}
                  </span>
                </div>
              )}

              {activeQuoteText && (
                <div className="mb-1.5 rounded-lg border border-amber-200/90 bg-amber-50/70 p-2 text-[11px] text-amber-950">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="inline-flex cursor-pointer items-center gap-1 font-medium text-amber-900">
                      <input
                        type="checkbox"
                        checked={includeQuote}
                        onChange={(e) => setIncludeQuote(e.target.checked)}
                        className="rounded border-amber-300 text-amber-600"
                      />
                      <Quote className="h-3 w-3 text-amber-600" />
                      <span>已选原文摘录</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftSelection(null);
                        onClearAnnotateDraft?.();
                        onClearSelectedText?.();
                      }}
                      className="rounded p-0.5 text-amber-600 transition hover:bg-amber-100 hover:text-amber-800"
                      title="清除已选摘录"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <p className="line-clamp-3 border-l-2 border-amber-400 pl-2 leading-relaxed text-amber-900/90">
                    “{activeQuoteText}”
                  </p>
                </div>
              )}

              <form onSubmit={(e) => void handleCreateNote(e)} className="space-y-1.5">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void submitCreateNote();
                    }
                  }}
                  placeholder="笔记标题（可选）"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
                <textarea
                  ref={noteTextareaRef}
                  rows={2}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void submitCreateNote();
                    }
                  }}
                  placeholder={
                    activeQuoteText && includeQuote
                      ? '输入批注或思考（可选，Ctrl+Enter 快速保存）...'
                      : '记录思考、关键参数或待跟进事项（Ctrl+Enter 快速保存）...'
                  }
                  className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={
                    creatingNote ||
                    (!noteContent.trim() && !(includeQuote && activeQuoteText.length > 0))
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {creatingNote ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>添加摘录笔记</span>
                </button>
              </form>
            </section>

            {/* Notes List */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-700">全部摘录 ({notes.length})</span>
                {notesLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />}
              </div>

              {notes.length === 0 && !notesLoading ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                  暂无阅读笔记，在正文中划选文字即可一键加入笔记摘要
                </div>
              ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/85 bg-white">
                  {notes.map((note) => {
                    const isEditing = editingNoteId === note.id;
                    const display = resolveNoteDisplay(note);
                    const anchorBadge = formatAnchorBadge(note.anchor);

                    return (
                      <div
                        key={note.id}
                        data-testid={`drawer-note-${note.id}`}
                        onClick={() => {
                          if (!isEditing && note.anchor) {
                            onJumpToAnchor(note.anchor);
                          }
                        }}
                        className={`group px-2.5 py-2 transition hover:bg-slate-50/85 ${
                          !isEditing && note.anchor ? 'cursor-pointer' : ''
                        }`}
                      >
                        {/* Body Content */}
                        {isEditing ? (
                          <div
                            className="space-y-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {display.displayQuote && (
                              <div className="border-l-2 border-amber-400 bg-amber-50/50 py-0.5 pl-2 pr-1 text-[11px] leading-snug text-slate-500 line-clamp-2">
                                {display.displayQuote}
                              </div>
                            )}
                            <textarea
                              rows={3}
                              value={editingNoteContent}
                              onChange={(e) => setEditingNoteContent(e.target.value)}
                              onKeyDown={(e) => {
                                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveNoteEdit(note.id);
                                }
                              }}
                              className="w-full rounded-md border border-indigo-300 p-1.5 text-xs text-slate-800 focus:outline-none"
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="rounded px-2 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveNoteEdit(note.id)}
                                className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700"
                              >
                                保存
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            {display.displayTitle && (
                              <div className="mb-0.5 text-xs font-semibold leading-snug text-slate-900">
                                {display.displayTitle}
                              </div>
                            )}

                            {display.isPureExcerpt ? (
                              <p className="border-l-2 border-amber-400 pl-2 text-xs leading-[1.45] text-slate-700 whitespace-pre-wrap line-clamp-4">
                                {display.excerptBody}
                              </p>
                            ) : (
                              <>
                                {display.displayQuote && (
                                  <p className="mb-1 rounded-r border-l-2 border-amber-400 bg-amber-50/50 py-0.5 pl-2 pr-1 text-[11px] leading-snug text-slate-500 line-clamp-2">
                                    {display.displayQuote}
                                  </p>
                                )}
                                {display.displayAnnotation && (
                                  <p className="whitespace-pre-wrap text-xs leading-[1.45] text-slate-800 line-clamp-4">
                                    {display.displayAnnotation}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )}

                        {/* Compact Footer Meta + Actions */}
                        {!isEditing && (
                          <div className="mt-1.5 flex items-center justify-between gap-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {note.anchor && anchorBadge ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onJumpToAnchor(note.anchor!);
                                  }}
                                  className="inline-flex max-w-[140px] items-center gap-0.5 truncate rounded bg-indigo-50/90 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 transition hover:bg-indigo-100"
                                  title="点击跳转到原文对应段落并高亮"
                                >
                                  <Bookmark className="h-2.5 w-2.5 shrink-0" />
                                  <span className="truncate">{anchorBadge}</span>
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">文档笔记</span>
                              )}
                              <span className="shrink-0 text-[10px] text-slate-400">
                                {formatDateTime(note.updatedAt)}
                              </span>
                            </div>

                            <div
                              className="flex shrink-0 items-center gap-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {note.anchor && (
                                <button
                                  type="button"
                                  onClick={() => onJumpToAnchor(note.anchor!)}
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-amber-700 transition hover:bg-amber-50"
                                  title="跳转到原文段落并高亮"
                                >
                                  <CornerDownRight className="h-2.5 w-2.5" />
                                  <span>跳转</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(note.id);
                                  setEditingNoteContent(note.content);
                                }}
                                className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100"
                                title="编辑批注"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteNote(note.id)}
                                className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                                title="删除"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================= TAB 2: DOCUMENT LINKS ================= */}
        {activeTab === 'links' && (
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
              <div className="mb-2 text-xs font-semibold text-slate-800">新增文档关联链路</div>
              <form onSubmit={(e) => void handleCreateLink(e)} className="space-y-2">
                <input
                  type="text"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="筛选目标文档标题..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />

                <select
                  aria-label="选择目标文档"
                  value={targetDocId}
                  onChange={(e) => setTargetDocId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-400 focus:outline-none"
                >
                  <option value="">-- 选择要关联的文档 ({candidateDocs.length}) --</option>
                  {candidateDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{d.fileType.toUpperCase()}] {d.title}
                    </option>
                  ))}
                </select>

                <div className="flex gap-2">
                  <select
                    aria-label="关联关系类型"
                    value={linkRelation}
                    onChange={(e) => setLinkRelation(e.target.value as DocumentLinkRelation)}
                    className="w-28 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-indigo-400 focus:outline-none"
                  >
                    {(Object.keys(RELATION_META) as DocumentLinkRelation[]).map((rel) => (
                      <option key={rel} value={rel}>
                        {RELATION_META[rel].label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={linkNote}
                    onChange={(e) => setLinkNote(e.target.value)}
                    placeholder="备注（可选）"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={creatingLink || !targetDocId}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {creatingLink ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>建立关联</span>
                </button>
              </form>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-700">双向关联 ({links.length})</span>
                {linksLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />}
              </div>

              {links.length === 0 && !linksLoading ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                  暂无关联文档，可将需求、设计与开发文档串联成完整链路
                </div>
              ) : (
                links.map((link) => {
                  const isOutgoing = link.sourceDocId === doc.id;
                  const peerId = isOutgoing ? link.targetDocId : link.sourceDocId;
                  const peer =
                    (isOutgoing ? link.targetDoc : link.sourceDoc) ??
                    (allDocuments ?? fallbackDocs).find((d) => d.id === peerId);
                  const relMeta = RELATION_META[link.relation] ?? RELATION_META.related;

                  return (
                    <div
                      key={link.id}
                      className="group rounded-xl border border-slate-200 bg-white p-3 transition hover:border-indigo-200"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${relMeta.badgeClass}`}
                          >
                            {relMeta.label}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {isOutgoing ? '→ 关联至' : '← 来自'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLink(link.id)}
                          className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                          title="解除关联"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenDocument?.(peerId)}
                        className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-slate-800 transition hover:text-indigo-700"
                      >
                        <span className="truncate">{peer?.title ?? peerId}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>

                      {peer && (
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <span className="uppercase">{peer.fileType}</span>
                          <span>·</span>
                          <span>{CATEGORY_LABELS[peer.category]}</span>
                        </div>
                      )}

                      {link.note && (
                        <p className="mt-1.5 rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                          {link.note}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </section>
          </div>
        )}

        {/* ================= TAB 3: SNAPSHOTS & DIFF ================= */}
        {activeTab === 'snapshots' && (
          <div className="space-y-4">
            {snapshotsUnsupported ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
                <FileDiff className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                <div className="text-xs font-semibold text-slate-700">
                  {isBitmapImage
                    ? '位图图片暂不支持文本快照与 Diff'
                    : 'PDF 暂不支持行级快照 Diff'}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  {isBitmapImage
                    ? '版本快照与红绿行级差异对比仅适用于 Markdown、HTML、TXT 及 SVG 矢量图等文本类文件。位图图片（PNG/BMP/JPG/WEBP 等）可在「笔记」与「关联」中记录版本变更。'
                    : '版本快照与红绿行级差异对比适用于 Markdown、HTML、TXT 与 SVG 等文本类文档。PDF 可通过外部工具或在笔记中记录版本变更要点。'}
                </p>
              </div>
            ) : (
              <>
                {/* Create Snapshot */}
                <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
                  <div className="mb-2 text-xs font-semibold text-slate-800">保存当前版本快照</div>
                  <form onSubmit={(e) => void handleCreateSnapshot(e)} className="flex gap-1.5">
                    <input
                      type="text"
                      value={snapshotLabel}
                      onChange={(e) => setSnapshotLabel(e.target.value)}
                      placeholder="版本备注，如 v1.2 评审前"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingSnapshot}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {creatingSnapshot ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Camera className="h-3.5 w-3.5" />
                      )}
                      <span>快照</span>
                    </button>
                  </form>
                </section>

                {/* Snapshot History */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">
                      历史快照 ({snapshots.length})
                    </span>
                    {snapshotsLoading && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                    )}
                  </div>

                  {snapshots.length === 0 && !snapshotsLoading ? (
                    <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                      尚未保存快照，点击上方按钮留存当前版本用于后续 Diff 对比
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {snapshots.map((snap) => (
                        <div
                          key={snap.id}
                          className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-slate-800">
                              {snap.label || '未命名快照'}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatDateTime(snap.createdAt)} · {formatBytes(snap.fileSize)}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setDiffBaseId(snap.id);
                                setDiffTargetId('current');
                                void handleRunDiff(snap.id, 'current');
                              }}
                              className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
                              title="与当前磁盘最新文件对比"
                            >
                              对比最新
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSnapshot(snap.id)}
                              className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                              title="删除快照"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Diff Comparison Controls & Output */}
                {snapshots.length > 0 && (
                  <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="text-xs font-semibold text-slate-800">行级差异对比 (Diff)</div>
                    <div className="space-y-1.5">
                      <select
                        aria-label="基准快照"
                        value={diffBaseId}
                        onChange={(e) => setDiffBaseId(e.target.value)}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        <option value="">-- 选择基准快照 --</option>
                        {snapshots.map((s) => (
                          <option key={s.id} value={s.id}>
                            基准: {s.label || formatDateTime(s.createdAt)}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="目标版本"
                        value={diffTargetId}
                        onChange={(e) => setDiffTargetId(e.target.value)}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        <option value="current">目标: 当前磁盘最新文件</option>
                        {snapshots.map((s) => (
                          <option key={s.id} value={s.id}>
                            目标: {s.label || formatDateTime(s.createdAt)}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={!diffBaseId || diffLoading}
                        onClick={() => void handleRunDiff()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-45"
                      >
                        {diffLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <GitCompareArrows className="h-3.5 w-3.5" />
                        )}
                        <span>执行 Diff 对比</span>
                      </button>
                    </div>

                    {diffError && (
                      <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                        {diffError}
                      </div>
                    )}

                    {diffResult && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate text-slate-500">
                            {diffResult.baseLabel} → {diffResult.targetLabel}
                          </span>
                          <span className="shrink-0 font-mono font-medium">
                            <span className="text-emerald-600">+{diffResult.additions}</span>{' '}
                            <span className="text-rose-600">-{diffResult.deletions}</span>
                          </span>
                        </div>

                        {diffResult.additions === 0 && diffResult.deletions === 0 ? (
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 py-3 text-center text-xs text-emerald-700">
                            两个版本内容完全一致，无差异
                          </div>
                        ) : (
                          <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white font-mono text-[11px] leading-5">
                            {diffResult.lines.map((line, idx) => {
                              const rowClass =
                                line.type === 'added'
                                  ? 'bg-emerald-50 text-emerald-900'
                                  : line.type === 'removed'
                                    ? 'bg-rose-50 text-rose-900'
                                    : 'text-slate-600';
                              const sign =
                                line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
                              return (
                                <div key={idx} className={`flex whitespace-pre ${rowClass}`}>
                                  <span className="w-7 shrink-0 select-none border-r border-slate-200/70 pr-1 text-right text-[10px] text-slate-400">
                                    {line.oldLineNumber ?? ''}
                                  </span>
                                  <span className="w-7 shrink-0 select-none border-r border-slate-200/70 pr-1 text-right text-[10px] text-slate-400">
                                    {line.newLineNumber ?? ''}
                                  </span>
                                  <span className="w-4 shrink-0 select-none text-center font-bold">
                                    {sign}
                                  </span>
                                  <span className="pr-2">{line.value}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* ================= TAB 4: AI ASSISTANT ================= */}
        {activeTab === 'ai' && (
          <div className="space-y-4">
            {aiConfigLoading ? (
              <div className="flex h-36 items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                <span>读取 AI 配置...</span>
              </div>
            ) : !aiConfig?.enabled ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
                <Sparkles className="mx-auto mb-2 h-8 w-8 text-indigo-400" />
                <div className="text-xs font-semibold text-slate-800">AI 速读助手未启用</div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  工作台默认保持纯本地离线运行，不会向任何外部服务发送文档内容。如需使用 AI
                  三点速读、分类标签建议与选区问答，请在顶栏打开「设置 → AI 配置」开启 OpenAI
                  兼容或本地 Ollama 接口。
                </p>
                <button
                  type="button"
                  onClick={() => void loadAiSettings()}
                  className="mt-3 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>刷新配置状态</span>
                </button>
              </div>
            ) : (
              <>
                {/* One-click AI Summary & Triage */}
                <section className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-950">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                      <span>AI 速读与归类建议</span>
                    </div>
                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500">
                      {aiConfig.model}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={aiSummarizing}
                    onClick={() => void handleGenerateAiSummary()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {aiSummarizing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{aiSummary ? '重新生成 AI 速读' : '一键生成 3 条核心摘要'}</span>
                  </button>

                  {aiSummaryError && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{aiSummaryError}</span>
                    </div>
                  )}

                  {aiSummary && (
                    <div className="mt-3 space-y-2.5 rounded-lg border border-indigo-100 bg-white p-2.5 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-medium text-indigo-700">
                          <Clock className="h-3 w-3" />
                          预计阅读 {aiSummary.estimatedReadMinutes} 分钟
                        </span>
                        <button
                          type="button"
                          disabled={adoptingAi}
                          onClick={() => void handleAdoptAiSuggestions('all')}
                          className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          全部一键采纳
                        </button>
                      </div>

                      {aiSummary.oneLiner && (
                        <div className="rounded-md bg-slate-50 p-2 text-slate-700">
                          <div className="mb-0.5 flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-slate-400">
                              一句话总结
                            </span>
                            <button
                              type="button"
                              disabled={adoptingAi}
                              onClick={() => void handleAdoptAiSuggestions('summary')}
                              className="text-[10px] font-medium text-indigo-600 hover:underline"
                            >
                              写入摘要
                            </button>
                          </div>
                          <p className="leading-relaxed">{aiSummary.oneLiner}</p>
                        </div>
                      )}

                      {aiSummary.bullets.length > 0 && (
                        <ul className="space-y-1.5 pl-4 text-slate-700 list-disc">
                          {aiSummary.bullets.map((b, i) => (
                            <li key={i} className="leading-relaxed">
                              {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      {(aiSummary.suggestedCategory ||
                        (aiSummary.suggestedTags && aiSummary.suggestedTags.length > 0)) && (
                        <div className="space-y-1.5 border-t border-slate-100 pt-2">
                          {aiSummary.suggestedCategory && (
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-500">
                                建议分类：
                                <strong className="text-slate-800">
                                  {CATEGORY_LABELS[aiSummary.suggestedCategory]}
                                </strong>
                              </span>
                              <button
                                type="button"
                                disabled={adoptingAi}
                                onClick={() => void handleAdoptAiSuggestions('category')}
                                className="font-medium text-indigo-600 hover:underline"
                              >
                                采纳分类
                              </button>
                            </div>
                          )}

                          {aiSummary.suggestedTags && aiSummary.suggestedTags.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                              <div className="flex flex-wrap gap-1">
                                {aiSummary.suggestedTags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-700"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                              <button
                                type="button"
                                disabled={adoptingAi}
                                onClick={() => void handleAdoptAiSuggestions('tags')}
                                className="font-medium text-indigo-600 hover:underline"
                              >
                                采纳标签
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {adoptedHint && (
                        <div className="flex items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700">
                          <Check className="h-3 w-3" />
                          <span>{adoptedHint}</span>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Document & Selection Q&A */}
                <section className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <MessageSquareText className="h-3.5 w-3.5 text-indigo-500" />
                      <span>文档问答 / 选区提问</span>
                    </div>
                    {qaHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setQaHistory([])}
                        className="text-[11px] text-slate-400 hover:text-slate-600"
                      >
                        清空
                      </button>
                    )}
                  </div>

                  {selectedText && (
                    <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-2 text-[11px] text-indigo-900">
                      <div className="mb-1 flex items-center justify-between">
                        <label className="inline-flex cursor-pointer items-center gap-1 font-medium">
                          <input
                            type="checkbox"
                            checked={useSelectionForQa}
                            onChange={(e) => setUseSelectionForQa(e.target.checked)}
                            className="rounded border-indigo-300 text-indigo-600"
                          />
                          <span>针对选中段落提问</span>
                        </label>
                        {onClearSelectedText && (
                          <button
                            type="button"
                            onClick={onClearSelectedText}
                            className="text-indigo-500 hover:text-indigo-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <p className="line-clamp-2 text-indigo-800/80">“{selectedText}”</p>
                    </div>
                  )}

                  {qaHistory.length > 0 && (
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
                      {qaHistory.map((item) => (
                        <div key={item.id} className="space-y-1.5 text-xs">
                          <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-800">
                            {item.selectedText && (
                              <div className="mb-1 truncate border-l-2 border-indigo-300 pl-1.5 text-[10px] text-slate-500">
                                选区：{item.selectedText}
                              </div>
                            )}
                            <div className="font-medium">{item.question}</div>
                          </div>
                          <div className="whitespace-pre-wrap rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 leading-relaxed text-slate-700">
                            {item.answer}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {qaError && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                      {qaError}
                    </div>
                  )}

                  <form onSubmit={(e) => void handleAskAi(e)} className="flex gap-1.5">
                    <input
                      type="text"
                      value={qaInput}
                      onChange={(e) => setQaInput(e.target.value)}
                      placeholder={
                        selectedText && useSelectionForQa
                          ? '针对选中文本提问...'
                          : '向本文档提问...'
                      }
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={qaLoading || !qaInput.trim()}
                      className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1.5 text-white transition hover:bg-slate-800 disabled:opacity-45"
                      title="发送提问"
                    >
                      {qaLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </form>
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
